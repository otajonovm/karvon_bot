const { Markup } = require('telegraf');
const { wizardSlugToLabel, isAdmin } = require('../config/constants');
const { DRIVER_WIZARD_REGIONS } = require('../config/constants');
const {
  brokerCarKeyboard,
  brokerRegionKeyboard,
  brokerSummaryKeyboard,
  brokerCabinetKeyboard,
} = require('../lib/menus');
const { getUserById } = require('../lib/users');
const { ensureBroker, markBrokerIntroSeen, shouldShowBrokerIntro } = require('../lib/brokers');
const { canPublishOrder, reserveOrderSlot, releaseOrderSlot, getSubscriptionUser, subscriptionStatusText } = require('../lib/subscriptions');
const { insertBrokerOrder } = require('../lib/orders');
const { postOrderToRoyalGroup } = require('../lib/royalGroupPost');
const { crosspostToDm } = require('../lib/crosspost');
const { getActiveClient } = require('../lib/userbotClient');
const { matchAndNotifyDrivers } = require('../lib/notifications');
const { formatDispatcherReport } = require('../lib/dispatchReport');
const { displayPrice } = require('../lib/price');
const { listOwnActiveOrders, closeOwnOrder, updateOwnOrder } = require('../lib/brokerAds');
const { regionBySlug } = require('../lib/driverRoutes');
const { wizardState, FLOWS } = require('./sessionApi');
const { editWizard, sendMainMenu, askSharePhone, PHONE_HINT } = require('./ui');

const CAR_SLUG = { fura: 'Fura', isuzu: 'Isuzu', gazel: 'Gazel', labo: 'Labo/Damas' };

const BROKER_INTRO =
  "📦 <b>E'lon berish</b>\n\n" +
  "✅ E'lon rasmiy guruhga chiqadi.\n" +
  "📡 Mos haydovchilarga PUSH boradi.\n" +
  "💳 Kuniga 1 ta bepul, keyin tarif.";

const BROKER_BACK = {
  from_region: 'car_type',
  to_region: 'from_region',
  details: 'to_region',
  confirm: 'details',
};

function getBroker(userId) {
  return wizardState.get(userId, FLOWS.BROKER);
}
function setBroker(userId, session) {
  return wizardState.set(userId, FLOWS.BROKER, session);
}
function clearBroker(userId) {
  wizardState.clear(userId, FLOWS.BROKER);
}

function summaryText(session) {
  const price = displayPrice({ cargo_details: session.cargo_details });
  return (
    "📋 <b>E'lon xulosasi</b>\n\n" +
    `🚚 Mashina: <b>${session.truck_type}</b>\n` +
    `📍 Yuklash: <b>${session.from_region}</b>\n` +
    `🏁 Tushirish: <b>${session.to_region}</b>\n` +
    `📝 ${session.cargo_details}\n` +
    `💰 Narx: <b>${price}</b>\n` +
    `📞 ${session.phone}`
  );
}

async function showSummary(ctx, session) {
  const next = setBroker(ctx.from.id, { ...session, step: 'confirm' });
  await editWizard(ctx, next, summaryText(next), brokerSummaryKeyboard({ editing: Boolean(next.editingOrderId) }));
}

async function replySubscriptionRequired(ctx) {
  const { replyTariffsMenu } = require('./payments');
  await ctx.reply("⚠️ <b>Kunlik bepul limitingiz tugadi!</b>\n\nTarifni tanlang:", { parse_mode: 'HTML' });
  await replyTariffsMenu(ctx);
}

async function beginBrokerWizard(ctx, phone, prefill = null) {
  const userId = ctx.from.id;
  await ensureBroker(userId, phone);
  await markBrokerIntroSeen(userId);
  if (prefill) {
    const sent = await ctx.reply(summaryText({ ...prefill, phone }), {
      parse_mode: 'HTML',
      ...brokerSummaryKeyboard({ editing: Boolean(prefill.editingOrderId) }),
    });
    setBroker(userId, { ...prefill, phone, step: 'confirm', chatId: sent.chat.id, messageId: sent.message_id });
    return;
  }
  const sent = await ctx.reply('🚚 Mashina turi:', { ...brokerCarKeyboard() });
  setBroker(userId, { step: 'car_type', phone, chatId: sent.chat.id, messageId: sent.message_id });
}

async function startBrokerFlow(ctx) {
  const userId = ctx.from.id;
  const user = await getUserById(userId);
  if (!user?.phone) {
    wizardState.patchFlags(userId, { pendingBroker: true });
    return askSharePhone(ctx, `📱 Davom etish uchun telefon raqamingizni yuboring.\n\n${PHONE_HINT}`);
  }
  const access = await canPublishOrder(userId);
  if (!access.allowed) {
    await replySubscriptionRequired(ctx);
    return;
  }
  if (await shouldShowBrokerIntro(userId)) {
    await ctx.reply(BROKER_INTRO, {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([[Markup.button.callback("🚀 E'lon berishni boshlash", 'broker_start_wizard')]]),
    });
    return;
  }
  await beginBrokerWizard(ctx, user.phone);
}

async function publishFields(ctx, session) {
  const userId = ctx.from.id;
  let slot = null;
  try {
    slot = await reserveOrderSlot(userId);
    if (!slot.allowed) {
      await replySubscriptionRequired(ctx);
      return null;
    }
    const order = await insertBrokerOrder({
      truck_type: session.truck_type,
      from_region: session.from_region,
      to_region: session.to_region,
      cargo_details: session.cargo_details,
      broker_phone: session.phone,
      broker_user_id: userId,
    });
    clearBroker(userId);
    const royal = await postOrderToRoyalGroup(ctx.telegram, order);
    const dmClient = getActiveClient();
    if (dmClient) {
      crosspostToDm(dmClient, order).catch((err) => console.error('[crosspost_dm]', err.message));
    }
    let pushResult = { matchedCount: 0, notifiedCount: 0, notifiedDriverIds: [] };
    try {
      pushResult = (await matchAndNotifyDrivers(ctx.telegram, order)) || pushResult;
    } catch (err) {
      console.error('[brk_publish] push:', err.message);
    }
    await ctx.reply(formatDispatcherReport(order, pushResult), {
      parse_mode: 'HTML',
      ...(await require('./ui').menuFor(ctx)),
    });
    if (!royal.ok && royal.error && royal.error !== 'ROYAL_CARGO_GROUP_ID_EMPTY') {
      await ctx.reply(
        royal.error === 'ADMIN_RIGHTS_REQUIRED'
          ? "⚠️ Bot guruhda admin emas — e'lon guruhga chiqmadi, lekin haydovchilarga yuborildi."
          : `⚠️ Guruhga chiqarishda xatolik: ${royal.error}`
      );
    }
    return order;
  } catch (err) {
    if (slot?.reserved) await releaseOrderSlot(userId, slot.reason);
    console.error('[brk_publish]', err.message);
    await ctx.reply("Saqlashda xatolik. Qayta urinib ko'ring.");
    return null;
  }
}

async function showMyAds(ctx) {
  const orders = await listOwnActiveOrders(ctx.from.id, 8);
  if (!orders.length) {
    await ctx.reply("📋 Faol e'lonlaringiz yo'q. «📦 E'lon berish» orqali yangisini joylang.");
    return;
  }
  await ctx.reply(`📋 <b>Mening e'lonlarim</b> — ${orders.length} ta faol`, { parse_mode: 'HTML' });
  for (const order of orders) {
    const price = displayPrice(order);
    const text =
      `📍 <b>${order.from_region}</b> → <b>${order.to_region}</b>\n` +
      `🚚 ${order.car_type}\n📝 ${order.cargo_details}\n💰 ${price}`;
    await ctx.reply(text, {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([
        [
          Markup.button.callback('✅ Yopish', `ads_close_${order.id}`),
          Markup.button.callback('🔁 Qayta joylash', `ads_repost_${order.id}`),
        ],
        [Markup.button.callback('✏️ Tahrirlash', `ads_edit_${order.id}`)],
      ]),
    });
  }
}

async function replyBrokerCabinet(ctx) {
  const user = await getUserById(ctx.from.id);
  const sub = await getSubscriptionUser(ctx.from.id).catch(() => null);
  const orders = await listOwnActiveOrders(ctx.from.id, 20).catch(() => []);
  const name = [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ') || '—';
  const text =
    '🪪 <b>Kabinet</b>\n' +
    '━━━━━━━━━━━━━━━━━━\n' +
    `👤 <b>Ism:</b> ${name}\n` +
    `📱 <b>Tel:</b> <code>${user?.phone || '—'}</code>\n` +
    `📦 <b>Faol e'lonlar:</b> ${orders.length}\n\n` +
    (sub ? subscriptionStatusText(sub) : "Obuna holati hozircha yo'q.");
  await ctx.reply(text, { parse_mode: 'HTML', ...brokerCabinetKeyboard() });
}

async function handleBrokerText(ctx) {
  const userId = ctx.from.id;
  const text = ctx.message.text?.trim() || '';
  const session = getBroker(userId);
  if (session?.step !== 'details') return false;
  if (text.length < 5) {
    await ctx.reply('Iltimos, yuk haqida batafsil yozing (turi, vazn, narx).');
    return true;
  }
  await showSummary(ctx, { ...session, cargo_details: text });
  return true;
}

function registerBroker(bot) {
  bot.action('broker_start_wizard', async (ctx) => {
    try {
      const user = await getUserById(ctx.from.id);
      if (!user?.phone) return ctx.answerCbQuery('Avval telefon raqamingizni ulang', { show_alert: true });
      const access = await canPublishOrder(ctx.from.id);
      if (!access.allowed) {
        await ctx.answerCbQuery();
        await replySubscriptionRequired(ctx);
        return;
      }
      await ctx.answerCbQuery();
      await beginBrokerWizard(ctx, user.phone);
    } catch (err) {
      console.error('[broker_start_wizard]', err.message);
      await ctx.answerCbQuery('Xatolik yuz berdi');
    }
  });

  bot.action('broker_my_ads', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await showMyAds(ctx);
    } catch (err) {
      console.error('[broker_my_ads]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^brk_car_(.+)$/, async (ctx) => {
    const carType = CAR_SLUG[ctx.match[1]];
    if (!carType) return ctx.answerCbQuery("Noto'g'ri tanlov");
    const session = getBroker(ctx.from.id) || {};
    await ctx.answerCbQuery();
    if (session.returnToConfirm) {
      await showSummary(ctx, { ...session, truck_type: carType, returnToConfirm: false });
      return;
    }
    const next = setBroker(ctx.from.id, { ...session, step: 'from_region', truck_type: carType });
    await editWizard(
      ctx,
      next,
      `🚚 Mashina: <b>${carType}</b>\n\n🔄 <b>Yuklash viloyati:</b>`,
      brokerRegionKeyboard('brk_from')
    );
  });

  bot.action(/^brk_from_(.+)$/, async (ctx) => {
    const slug = ctx.match[1];
    const session = getBroker(ctx.from.id);
    if (!session?.truck_type) return ctx.answerCbQuery('Avval mashina tanlang');
    if (!DRIVER_WIZARD_REGIONS.some((r) => r.slug === slug)) return ctx.answerCbQuery("Noto'g'ri viloyat");
    const fromLabel = wizardSlugToLabel(slug);
    await ctx.answerCbQuery();
    if (session.returnToConfirm) {
      await showSummary(ctx, { ...session, from_region: fromLabel, returnToConfirm: false });
      return;
    }
    const next = setBroker(ctx.from.id, { ...session, step: 'to_region', from_region: fromLabel });
    await editWizard(
      ctx,
      next,
      `🚚 ${session.truck_type} | Yuklash: <b>${fromLabel}</b>\n\n🏁 <b>Tushirish viloyati:</b>`,
      brokerRegionKeyboard('brk_to')
    );
  });

  bot.action(/^brk_to_(.+)$/, async (ctx) => {
    const slug = ctx.match[1];
    const session = getBroker(ctx.from.id);
    if (!session?.from_region) return ctx.answerCbQuery('Avval yuklash viloyatini tanlang');
    if (!DRIVER_WIZARD_REGIONS.some((r) => r.slug === slug)) return ctx.answerCbQuery("Noto'g'ri viloyat");
    const toLabel = wizardSlugToLabel(slug);
    await ctx.answerCbQuery();
    if (session.returnToConfirm && session.cargo_details) {
      await showSummary(ctx, { ...session, to_region: toLabel, returnToConfirm: false });
      return;
    }
    const next = setBroker(ctx.from.id, { ...session, step: 'details', to_region: toLabel });
    await editWizard(
      ctx,
      next,
      `🚚 ${session.truck_type}\nMarshrut: <b>${session.from_region}</b> ➔ <b>${toLabel}</b>\n\n` +
        "📝 Yuk turi, vazni va taklif narxini bitta xabarda yozing.\n<i>Misol: Mebel, 20 tn, 6 mln so'm</i>",
      Markup.inlineKeyboard([
        [
          Markup.button.callback('⬅️ Orqaga', 'brk_back'),
          Markup.button.callback('❌ Bekor qilish', 'brk_cancel'),
        ],
      ])
    );
  });

  bot.action('brk_edit_car', async (ctx) => editField(ctx, 'car_type'));
  bot.action('brk_edit_from', async (ctx) => editField(ctx, 'from_region'));
  bot.action('brk_edit_to', async (ctx) => editField(ctx, 'to_region'));
  bot.action('brk_edit_details', async (ctx) => editField(ctx, 'details'));

  async function editField(ctx, step) {
    const session = getBroker(ctx.from.id);
    if (!session?.from_region && step !== 'car_type') return ctx.answerCbQuery('Sessiya tugagan');
    await ctx.answerCbQuery();
    const next = { ...session, step, returnToConfirm: true };
    setBroker(ctx.from.id, next);
    if (step === 'car_type') {
      await editWizard(ctx, next, '🚚 Mashina turi:', brokerCarKeyboard());
      return;
    }
    if (step === 'from_region') {
      await editWizard(ctx, next, '🔄 <b>Yuklash viloyati:</b>', brokerRegionKeyboard('brk_from'));
      return;
    }
    if (step === 'to_region') {
      await editWizard(ctx, next, '🏁 <b>Tushirish viloyati:</b>', brokerRegionKeyboard('brk_to'));
      return;
    }
    await ctx.reply(
      "📝 Yuk turi, vazni va narxini qayta yozing:",
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback('⬅️ Orqaga', 'brk_back'),
            Markup.button.callback('❌ Bekor qilish', 'brk_cancel'),
          ],
        ]),
      }
    );
  }

  bot.action('brk_back', async (ctx) => {
    const session = getBroker(ctx.from.id);
    if (!session) return ctx.answerCbQuery('Sessiya tugagan — qaytadan boshlang');
    try {
      await ctx.answerCbQuery();
      if (session.returnToConfirm && session.step !== 'confirm' && session.cargo_details) {
        await showSummary(ctx, { ...session, returnToConfirm: false, step: 'confirm' });
        return;
      }
      const prev = BROKER_BACK[session.step];
      if (!prev) {
        clearBroker(ctx.from.id);
        await sendMainMenu(ctx, '🏠 Asosiy menyu');
        return;
      }
      const next = { ...session, step: prev, returnToConfirm: false };
      setBroker(ctx.from.id, next);
      if (prev === 'car_type') {
        await editWizard(ctx, next, '🚚 Mashina turi:', brokerCarKeyboard());
      } else if (prev === 'from_region') {
        await editWizard(ctx, next, `🚚 Mashina: <b>${session.truck_type}</b>\n\n🔄 <b>Yuklash viloyati:</b>`, brokerRegionKeyboard('brk_from'));
      } else if (prev === 'to_region') {
        await editWizard(
          ctx,
          next,
          `🚚 ${session.truck_type} | Yuklash: <b>${session.from_region}</b>\n\n🏁 <b>Tushirish viloyati:</b>`,
          brokerRegionKeyboard('brk_to')
        );
      } else if (prev === 'details') {
        await editWizard(
          ctx,
          next,
          "📝 Yuk turi, vazni va taklif narxini yozing:",
          Markup.inlineKeyboard([[Markup.button.callback('⬅️ Orqaga', 'brk_back'), Markup.button.callback('❌ Bekor qilish', 'brk_cancel')]])
        );
      }
    } catch (err) {
      console.error('[brk_back]', err.message);
    }
  });

  bot.action('brk_cancel', async (ctx) => {
    clearBroker(ctx.from.id);
    await ctx.answerCbQuery('Bekor qilindi');
    try {
      await ctx.editMessageText("❌ E'lon bekor qilindi.");
    } catch {
      /* ignore */
    }
    await sendMainMenu(ctx, '🏠 Asosiy menyu');
  });

  bot.action('brk_publish', async (ctx) => {
    const session = getBroker(ctx.from.id);
    if (!session || session.step !== 'confirm') return ctx.answerCbQuery("Avval e'lonni to'ldiring");
    await ctx.answerCbQuery('Joylanmoqda...');
    await ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => {});
    await publishFields(ctx, session);
  });

  bot.action('brk_save_edit', async (ctx) => {
    const session = getBroker(ctx.from.id);
    if (!session?.editingOrderId) return ctx.answerCbQuery('Tahrir topilmadi');
    try {
      await ctx.answerCbQuery('Saqlanmoqda...');
      const updated = await updateOwnOrder(ctx.from.id, session.editingOrderId, session);
      clearBroker(ctx.from.id);
      if (!updated) {
        await ctx.reply("E'lon topilmadi yoki yopilgan.");
        return;
      }
      await ctx.reply("✅ E'lon yangilandi.", { parse_mode: 'HTML' });
      await showMyAds(ctx);
    } catch (err) {
      console.error('[brk_save_edit]', err.message);
      await ctx.reply("Saqlashda xatolik. Qayta urinib ko'ring.");
    }
  });

  bot.action(/^ads_close_(.+)$/, async (ctx) => {
    try {
      const closed = await closeOwnOrder(ctx.from.id, ctx.match[1]);
      await ctx.answerCbQuery(closed ? 'Yopildi' : 'Topilmadi');
      if (closed) await ctx.editMessageText("✅ E'lon yopildi.").catch(() => {});
    } catch (err) {
      console.error('[ads_close]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^ads_repost_(.+)$/, async (ctx) => {
    try {
      const orders = await listOwnActiveOrders(ctx.from.id, 20);
      const order = orders.find((row) => row.id === ctx.match[1]);
      if (!order) return ctx.answerCbQuery('E\'lon topilmadi', { show_alert: true });
      const user = await getUserById(ctx.from.id);
      await ctx.answerCbQuery('Qayta joylanmoqda...');
      const created = await publishFields(ctx, {
        truck_type: order.car_type,
        from_region: order.from_region,
        to_region: order.to_region,
        cargo_details: order.cargo_details,
        phone: user?.phone || order.phone_number,
      });
      if (created) await closeOwnOrder(ctx.from.id, order.id);
    } catch (err) {
      console.error('[ads_repost]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^ads_edit_(.+)$/, async (ctx) => {
    try {
      const orders = await listOwnActiveOrders(ctx.from.id, 20);
      const order = orders.find((row) => row.id === ctx.match[1]);
      if (!order) return ctx.answerCbQuery('E\'lon topilmadi', { show_alert: true });
      const user = await getUserById(ctx.from.id);
      await ctx.answerCbQuery();
      await beginBrokerWizard(ctx, user?.phone || order.phone_number, {
        editingOrderId: order.id,
        truck_type: order.car_type,
        from_region: order.from_region,
        to_region: order.to_region,
        cargo_details: order.cargo_details,
      });
    } catch (err) {
      console.error('[ads_edit]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });
}

module.exports = {
  registerBroker,
  startBrokerFlow,
  handleBrokerText,
  replyBrokerCabinet,
  showMyAds,
  regionBySlug,
  isAdmin,
};

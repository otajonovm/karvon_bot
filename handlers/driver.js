const { Markup } = require('telegraf');
const { BODY_TYPES, DRIVER_STATUS, isAdmin } = require('../config/constants');
const {
  driverCarKeyboard,
  driverBodyKeyboard,
  driverNameKeyboard,
  driverRegionKeyboard,
  driverRoutePresetKeyboard,
  driverPlateKeyboard,
  cabinetInlineKeyboard,
} = require('../lib/menus');
const { upsertDriverProfile, setDriverStatus, getDriverProfile } = require('../lib/drivers');
const { getUserById } = require('../lib/users');
const { buildStatusMessage, ensureDriverRole, hasRouteProfile } = require('../lib/statusPanel');
const { ANY_DEST, buildSaveFields, regionBySlug, formatRouteLabel } = require('../lib/driverRoutes');
const { formatDriverCard, telegramDisplayName } = require('../lib/driverCard');
const { pushRecentMatchingOrders, listMatchingLiveOrders, formatOrderMessage, orderActionKeyboard } = require('../lib/notifications');
const { isOrderActive, EXPIRED_USER_MSG } = require('../lib/orders');
const { wizardState, FLOWS } = require('./sessionApi');
const { editWizard, sendMainMenu, askSharePhone, menuFor } = require('./ui');

const CAR_SLUG = { fura: 'Fura', isuzu: 'Isuzu', gazel: 'Gazel', labo: 'Labo/Damas' };
const BODY_SLUG = Object.fromEntries(BODY_TYPES.map((b) => [b.slug, b.label]));
const STATUS_TOAST = 'Holatingiz yangilandi!';

const DRIVER_BACK = {
  car_type: 'full_name',
  body_type: 'car_type',
  location: 'body_type',
  route_preset: 'location',
  to_region: 'route_preset',
  return_opt: 'to_region',
  truck_number: 'body_type',
  ch_dest: 'ch_loc',
  ch_return: 'ch_dest',
};

function previousDriverStep(step) {
  return DRIVER_BACK[step] || null;
}

function getProfile(userId) {
  return wizardState.get(userId, FLOWS.PROFILE);
}
function setProfile(userId, session) {
  return wizardState.set(userId, FLOWS.PROFILE, session);
}
function clearProfile(userId) {
  wizardState.clear(userId, FLOWS.PROFILE);
}

async function persistSessionRoute(userId, session, extra = {}) {
  const existing = await getDriverProfile(userId);
  const fields = buildSaveFields({
    presetId: session.presetId || 'custom',
    current_location: session.current_location || session.from_region,
    dest: session.to_region,
    truck_type: extra.truck_type || session.car_type || existing?.truck_type,
    truck_number: extra.truck_number ?? session.truck_number ?? existing?.truck_number,
    status: extra.status || existing?.status || DRIVER_STATUS.ACTIVE,
    acceptsReturn: Boolean(session.accepts_return),
  });
  return upsertDriverProfile(userId, {
    ...fields,
    full_name: extra.full_name || session.full_name || existing?.full_name,
    body_type: extra.body_type || session.body_type || existing?.body_type,
    is_verified: existing?.is_verified ?? false,
    rating: existing?.rating ?? 5,
    completed_trips: existing?.completed_trips ?? 0,
  });
}

async function renderDriverStep(ctx, session) {
  const id = ctx.from.id;
  const next = setProfile(id, session);
  const tgName = telegramDisplayName(ctx.from);
  if (session.step === 'full_name') {
    await editWizard(
      ctx,
      next,
      '🪪 <b>Haydovchi guvohnomasi</b>\n\n👤 Ismingizni yozing yoki Telegram ismini tanlang.',
      driverNameKeyboard(tgName)
    );
    return;
  }
  if (session.step === 'car_type') {
    await editWizard(
      ctx,
      next,
      `👤 <b>${session.full_name || tgName}</b>\n\n🚚 Mashina turini tanlang:`,
      driverCarKeyboard()
    );
    return;
  }
  if (session.step === 'body_type') {
    await editWizard(
      ctx,
      next,
      `Mashina: <b>${session.car_type}</b>\n\n📦 Kuzov turini tanlang:`,
      driverBodyKeyboard()
    );
    return;
  }
  if (session.step === 'truck_number') {
    await editWizard(
      ctx,
      next,
      `Mashina: <b>${session.car_type}</b> · ${session.body_type || ''}\n\n` +
        '📝 Davlat raqami ixtiyoriy. Yozing yoki keyinroq kiriting.\n' +
        '<i>Misol: 01 A 777 AA</i>',
      driverPlateKeyboard()
    );
    return;
  }
  if (session.step === 'location' || session.step === 'ch_loc') {
    const prefix = session.step === 'ch_loc' ? 'ch_loc' : 'drv_loc';
    const extra =
      session.mode === 'change'
        ? [[Markup.button.callback("🌍 Butun O'zbekiston", 'ch_rt_all')]]
        : [];
    await editWizard(
      ctx,
      next,
      '📍 Hozir qayerdasiz?',
      driverRegionKeyboard(prefix, { extra, backAction: 'drv_back' })
    );
    return;
  }
  if (session.step === 'route_preset') {
    await editWizard(
      ctx,
      next,
      `📍 Joylashuv: <b>${session.current_location || session.from_region}</b>\n\n` +
        "🔄 Qaysi yo'nalishda yuk olasiz?",
      driverRoutePresetKeyboard()
    );
    return;
  }
  if (session.step === 'to_region' || session.step === 'ch_dest') {
    const prefix = session.step === 'ch_dest' ? 'ch_dest' : 'drv_dest';
    await editWizard(
      ctx,
      next,
      `📍 Hozir: <b>${session.current_location || session.from_region}</b>\n\n🏁 Qayerga qatnaysiz?`,
      driverRegionKeyboard(prefix, {
        backAction: 'drv_back',
        extra: [[Markup.button.callback('🌍 Istalgan viloyatga', `${prefix === 'ch_dest' ? 'ch_dest_any' : 'drv_dest_any'}`)]],
      })
    );
    return;
  }
  if (session.step === 'return_opt' || session.step === 'ch_return') {
    const yes = session.step === 'ch_return' ? 'ch_return_yes' : 'drv_return_yes';
    const no = session.step === 'ch_return' ? 'ch_return_no' : 'drv_return_no';
    await editWizard(
      ctx,
      next,
      `🔁 <b>${session.current_location || session.from_region}</b> → <b>${session.to_region}</b>\n\n` +
        "Qaytish reysini (teskari yo'nalish) ham olasizmi?",
      Markup.inlineKeyboard([
        [Markup.button.callback('🔁 Ha, ikkala tomonga', yes)],
        [Markup.button.callback("➡️ Faqat borish", no)],
        [
          Markup.button.callback('⬅️ Orqaga', 'drv_back'),
          Markup.button.callback('❌ Bekor qilish', 'drv_cancel'),
        ],
      ])
    );
  }
}

async function replyDriverCabinet(ctx, { edit = false } = {}) {
  const { text, hasProfile, profile } = await buildStatusMessage(ctx.from.id);
  const opts = { parse_mode: 'HTML', ...(hasProfile ? cabinetInlineKeyboard(profile) : {}) };
  if (edit && ctx.callbackQuery?.message) {
    await ctx.editMessageText(text, opts);
    return;
  }
  await ctx.reply(text, opts);
}

async function showLoads(ctx) {
  const profile = await getDriverProfile(ctx.from.id);
  if (!hasRouteProfile(profile)) {
    await ctx.reply("Avval qisqa ro'yxatdan o'tamiz — keyin mos yuklar shu yerda chiqadi.");
    await beginDriverProfileFlow(ctx);
    return;
  }
  const orders = await listMatchingLiveOrders(profile, 8);
  if (!orders.length) {
    await ctx.reply(
      "🔍 <b>Yuklar</b>\n\nHozircha yo'nalishingizda faol yuk yo'q. Bo'sh holatda yangi yuk kelishi bilan shu yerga tushadi.",
      { parse_mode: 'HTML', ...(await menuFor(ctx)) }
    );
    return;
  }
  await ctx.reply(`🔍 <b>Sizga mos yuklar</b> — ${orders.length} ta`, { parse_mode: 'HTML' });
  for (const order of orders) {
    await ctx.reply(formatOrderMessage(order, profile), {
      parse_mode: 'HTML',
      ...orderActionKeyboard(order),
    });
  }
}

async function beginDriverProfileFlow(ctx) {
  const userId = ctx.from.id;
  const user = await getUserById(userId);
  if (!user?.phone) {
    wizardState.patchFlags(userId, { pendingDriver: true });
    await askSharePhone(ctx, "🚚 Haydovchi bo'lish uchun avval telefon raqamingizni ulashing.\n\n" + require('./ui').PHONE_HINT);
    return;
  }
  const profile = await getDriverProfile(userId);
  if (hasRouteProfile(profile)) {
    await showLoads(ctx);
    return;
  }
  await ensureDriverRole(userId);
  const tgName = telegramDisplayName(ctx.from);
  const sent = await ctx.reply(
    '🪪 <b>Haydovchi guvohnomasi</b>\n\n👤 Ismingizni yozing yoki Telegram ismini tanlang.',
    { parse_mode: 'HTML', ...driverNameKeyboard(tgName) }
  );
  setProfile(userId, {
    step: 'full_name',
    mode: 'onboarding',
    chatId: sent.chat.id,
    messageId: sent.message_id,
  });
}

async function finishDriverWizard(ctx, session, extra = {}) {
  const userId = ctx.from.id;
  const driver = await persistSessionRoute(userId, session, extra);
  clearProfile(userId);
  const user = await getUserById(userId);
  const text = formatDriverCard(driver, user);
  try {
    if (ctx.callbackQuery?.message) {
      await ctx.editMessageText(text, { parse_mode: 'HTML', ...cabinetInlineKeyboard(driver) });
    } else {
      await ctx.reply(text, { parse_mode: 'HTML', ...cabinetInlineKeyboard(driver) });
    }
  } catch (err) {
    console.error('[wizard] card:', err.message);
    await ctx.reply(text, { parse_mode: 'HTML', ...cabinetInlineKeyboard(driver) });
  }
  await sendMainMenu(ctx, "✅ Tayyor! Mos yuklar shu yerga keladi.");
  try {
    await pushRecentMatchingOrders(ctx.telegram, driver);
  } catch (err) {
    console.error('[wizard] recent push:', err.message);
  }
  const pendingOrderId = wizardState.getFlags(userId).pendingOrderId;
  if (pendingOrderId) {
    wizardState.patchFlags(userId, { pendingOrderId: null, pendingDriver: false });
    try {
      const { deliverOrderToDriver } = require('./deliver');
      await ctx.reply("✅ Guvohnoma tayyor. Guruhdagi yuk ochildi:");
      await deliverOrderToDriver(ctx, pendingOrderId, { fromGroup: true });
    } catch (err) {
      console.error('[wizard] pending order:', err.message);
    }
  }
  return driver;
}

async function setDriverActive(ctx, { viaCabinet = false } = {}) {
  const profile = await getDriverProfile(ctx.from.id);
  if (!hasRouteProfile(profile)) {
    await ctx.reply("Avval «🔍 Yuklar» orqali ro'yxatdan o'ting.", await menuFor(ctx));
    return;
  }
  await setDriverStatus(ctx.from.id, DRIVER_STATUS.ACTIVE);
  const live = { ...profile, status: DRIVER_STATUS.ACTIVE };
  if (viaCabinet) {
    await replyDriverCabinet(ctx, { edit: true });
  } else {
    await sendMainMenu(ctx, `🟢 <b>Bo'shman</b>\nYo'nalish: <b>${formatRouteLabel(profile)}</b>`);
  }
  try {
    const sent = await pushRecentMatchingOrders(ctx.telegram, live);
    if (sent > 0) await ctx.reply(`✅ <b>${sent}</b> ta mos yuk yuborildi.`, { parse_mode: 'HTML' });
  } catch (err) {
    console.error('[setDriverActive]', err.message);
  }
}

async function setDriverBusy(ctx, { viaCabinet = false } = {}) {
  const profile = await getDriverProfile(ctx.from.id);
  if (!hasRouteProfile(profile)) {
    await ctx.reply("Avval «🔍 Yuklar» orqali ro'yxatdan o'ting.", await menuFor(ctx));
    return;
  }
  await setDriverStatus(ctx.from.id, DRIVER_STATUS.BUSY);
  if (viaCabinet) {
    await replyDriverCabinet(ctx, { edit: true });
    return;
  }
  await sendMainMenu(ctx, "🔴 <b>Bandman</b>\nYangi yuk bildirishnomalari to'xtatildi.");
}

async function handleDriverText(ctx) {
  const userId = ctx.from.id;
  const text = ctx.message.text?.trim() || '';
  const prof = getProfile(userId);
  if (!prof) return false;

  if (prof.step === 'full_name') {
    if (text.length < 2) {
      await ctx.reply('Ism juda qisqa. Ism-familiyani yozing.');
      return true;
    }
    await renderDriverStep(ctx, { ...prof, full_name: text, step: 'car_type' });
    return true;
  }

  if (prof.step === 'truck_number') {
    if (text.length < 4) {
      await ctx.reply('Raqam juda qisqa. Misol: <i>01 A 777 AA</i>', { parse_mode: 'HTML' });
      return true;
    }
    const plate = text.toUpperCase();
    if (prof.mode === 'edit_truck' || prof.mode === 'edit_plate') {
      const existing = await getDriverProfile(userId);
      const driver = await upsertDriverProfile(userId, {
        truck_type: prof.car_type || existing?.truck_type,
        body_type: prof.body_type || existing?.body_type,
        truck_number: plate,
        full_name: prof.full_name || existing?.full_name,
        is_verified: existing?.is_verified ?? false,
      });
      clearProfile(userId);
      const user = await getUserById(userId);
      await ctx.reply(formatDriverCard(driver, user), {
        parse_mode: 'HTML',
        ...cabinetInlineKeyboard(driver),
      });
      return true;
    }
    await finishDriverWizard(ctx, { ...prof, truck_number: plate }, { truck_number: plate });
    return true;
  }
  return false;
}

function registerDriver(bot) {
  bot.command('profile', async (ctx) => {
    try {
      await beginDriverProfileFlow(ctx);
    } catch (err) {
      console.error('[profile]', err.message);
      await ctx.reply('Xatolik yuz berdi.');
    }
  });

  bot.action('drv_name_tg', async (ctx) => {
    try {
      const session = getProfile(ctx.from.id) || { mode: 'onboarding' };
      await ctx.answerCbQuery();
      await renderDriverStep(ctx, {
        ...session,
        full_name: telegramDisplayName(ctx.from),
        step: 'car_type',
      });
    } catch (err) {
      console.error('[drv_name_tg]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^drv_car_(.+)$/, async (ctx) => {
    const carType = CAR_SLUG[ctx.match[1]];
    if (!carType) return ctx.answerCbQuery("Noto'g'ri tanlov");
    try {
      const session = getProfile(ctx.from.id) || { mode: 'onboarding', full_name: telegramDisplayName(ctx.from) };
      await ctx.answerCbQuery();
      await renderDriverStep(ctx, { ...session, car_type: carType, step: 'body_type' });
    } catch (err) {
      console.error('[drv_car]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^drv_body_(.+)$/, async (ctx) => {
    const bodyType = BODY_SLUG[ctx.match[1]];
    if (!bodyType) return ctx.answerCbQuery("Noto'g'ri kuzov");
    try {
      const session = getProfile(ctx.from.id);
      if (!session?.car_type) return ctx.answerCbQuery('Avval mashina turini tanlang');
      await ctx.answerCbQuery();
      const next = { ...session, body_type: bodyType };
      if (session.mode === 'edit_truck') {
        await renderDriverStep(ctx, { ...next, step: 'truck_number' });
        return;
      }
      await renderDriverStep(ctx, { ...next, step: 'location' });
    } catch (err) {
      console.error('[drv_body]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('drv_plate_skip', async (ctx) => {
    try {
      const session = getProfile(ctx.from.id);
      if (!session) return ctx.answerCbQuery('Sessiya topilmadi');
      await ctx.answerCbQuery();
      if (session.mode === 'edit_truck' || session.mode === 'edit_plate') {
        clearProfile(ctx.from.id);
        await replyDriverCabinet(ctx, { edit: true });
        return;
      }
      await renderDriverStep(ctx, { ...session, truck_number: null, step: 'location' });
    } catch (err) {
      console.error('[drv_plate_skip]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^drv_loc_(.+)$/, async (ctx) => {
    const region = regionBySlug(ctx.match[1]);
    if (!region) return ctx.answerCbQuery("Noto'g'ri viloyat");
    try {
      const session = getProfile(ctx.from.id) || { mode: 'onboarding' };
      if (!session.car_type && session.mode !== 'change_location') {
        return ctx.answerCbQuery('Avval mashina turini tanlang');
      }
      await ctx.answerCbQuery();
      if (session.mode === 'change_location') {
        const existing = await getDriverProfile(ctx.from.id);
        await upsertDriverProfile(ctx.from.id, {
          current_location: region.label,
          from_region: region.label,
          truck_type: existing?.truck_type || existing?.car_type,
        });
        clearProfile(ctx.from.id);
        await replyDriverCabinet(ctx, { edit: true });
        return;
      }
      await renderDriverStep(ctx, {
        ...session,
        current_location: region.label,
        from_region: region.label,
        step: 'route_preset',
      });
    } catch (err) {
      console.error('[drv_loc]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^drv_rt_(all|vodiy|sam|south|custom)$/, async (ctx) => {
    const presetId = ctx.match[1];
    const session = getProfile(ctx.from.id);
    if (!session?.car_type) return ctx.answerCbQuery('Avval mashina turini tanlang');
    try {
      await ctx.answerCbQuery();
      if (presetId === 'custom') {
        await renderDriverStep(ctx, { ...session, presetId: 'custom', step: 'to_region' });
        return;
      }
      await finishDriverWizard(ctx, { ...session, presetId, accepts_return: false });
    } catch (err) {
      console.error('[drv_rt]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('drv_dest_any', async (ctx) => {
    try {
      const session = getProfile(ctx.from.id);
      if (!session) return ctx.answerCbQuery('Sessiya topilmadi');
      await ctx.answerCbQuery();
      await finishDriverWizard(ctx, { ...session, to_region: ANY_DEST, presetId: 'custom', accepts_return: false });
    } catch (err) {
      console.error('[drv_dest_any]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^drv_dest_(.+)$/, async (ctx) => {
    if (ctx.match[1] === 'any') return;
    const region = regionBySlug(ctx.match[1]);
    if (!region) return ctx.answerCbQuery("Noto'g'ri viloyat");
    try {
      const session = getProfile(ctx.from.id);
      if (!session) return ctx.answerCbQuery('Sessiya topilmadi');
      await ctx.answerCbQuery();
      await renderDriverStep(ctx, { ...session, to_region: region.label, presetId: 'custom', step: 'return_opt' });
    } catch (err) {
      console.error('[drv_dest]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('drv_return_yes', async (ctx) => finishReturn(ctx, true));
  bot.action('drv_return_no', async (ctx) => finishReturn(ctx, false));

  async function finishReturn(ctx, accepts) {
    try {
      const session = getProfile(ctx.from.id);
      if (!session) return ctx.answerCbQuery('Sessiya topilmadi');
      await ctx.answerCbQuery();
      await finishDriverWizard(ctx, { ...session, accepts_return: accepts, presetId: 'custom' });
    } catch (err) {
      console.error('[drv_return]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  }

  bot.action('drv_back', async (ctx) => {
    const session = getProfile(ctx.from.id);
    if (!session) return ctx.answerCbQuery('Sessiya topilmadi. Qaytadan boshlang.');
    const prev = previousDriverStep(session.step);
    try {
      await ctx.answerCbQuery();
      if (session.mode === 'change_location' || session.mode === 'edit_truck' || session.mode === 'edit_plate') {
        if (session.mode !== 'edit_truck' || !prev || session.step === 'car_type') {
          clearProfile(ctx.from.id);
          await replyDriverCabinet(ctx, { edit: false });
          return;
        }
      }
      if (!prev) {
        clearProfile(ctx.from.id);
        await sendMainMenu(ctx, '🏠 Asosiy menyu');
        return;
      }
      await renderDriverStep(ctx, { ...session, step: prev });
    } catch (err) {
      console.error('[drv_back]', err.message);
    }
  });

  bot.action('drv_cancel', async (ctx) => {
    clearProfile(ctx.from.id);
    await ctx.answerCbQuery('Bekor qilindi');
    try {
      await ctx.editMessageText("❌ Ro'yxatdan o'tish bekor qilindi.");
    } catch {
      /* ignore */
    }
    await sendMainMenu(ctx, '🏠 Asosiy menyu');
  });

  bot.action('change_location', async (ctx) => {
    try {
      const profile = await getDriverProfile(ctx.from.id);
      if (!profile) return ctx.answerCbQuery('Avval profilni oching', { show_alert: true });
      await ctx.answerCbQuery();
      await renderDriverStep(ctx, { mode: 'change_location', step: 'location', car_type: profile.truck_type });
    } catch (err) {
      console.error('[change_location]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^cloc_(.+)$/, async (ctx) => {
    const region = regionBySlug(ctx.match[1]);
    if (!region) return ctx.answerCbQuery("Noto'g'ri viloyat");
    try {
      const existing = await getDriverProfile(ctx.from.id);
      await upsertDriverProfile(ctx.from.id, {
        current_location: region.label,
        from_region: region.label,
        truck_type: existing?.truck_type || existing?.car_type,
      });
      clearProfile(ctx.from.id);
      await ctx.answerCbQuery(STATUS_TOAST, { show_alert: true });
      await replyDriverCabinet(ctx, { edit: true });
    } catch (err) {
      console.error('[cloc]', err.message);
      await ctx.answerCbQuery('Saqlashda xatolik');
    }
  });

  bot.action('edit_truck', async (ctx) => {
    try {
      const profile = await getDriverProfile(ctx.from.id);
      if (!profile) return ctx.answerCbQuery('Avval profilni oching', { show_alert: true });
      await ctx.answerCbQuery();
      await renderDriverStep(ctx, {
        mode: 'edit_truck',
        step: 'car_type',
        full_name: profile.full_name,
      });
    } catch (err) {
      console.error('[edit_truck]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('change_route', async (ctx) => {
    try {
      const profile = await getDriverProfile(ctx.from.id);
      if (!profile) return ctx.answerCbQuery('Avval profilni oching', { show_alert: true });
      await ctx.answerCbQuery();
      await renderDriverStep(ctx, {
        step: 'ch_loc',
        mode: 'change',
        car_type: profile.truck_type || profile.car_type,
        truck_number: profile.truck_number,
        body_type: profile.body_type,
        full_name: profile.full_name,
      });
    } catch (err) {
      console.error('[change_route]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('ch_rt_all', async (ctx) => {
    try {
      const existing = await getDriverProfile(ctx.from.id);
      await persistSessionRoute(
        ctx.from.id,
        { presetId: 'all', current_location: existing?.current_location, accepts_return: false },
        {}
      );
      clearProfile(ctx.from.id);
      await ctx.answerCbQuery(STATUS_TOAST, { show_alert: true });
      await replyDriverCabinet(ctx, { edit: true });
    } catch (err) {
      console.error('[ch_rt_all]', err.message);
      await ctx.answerCbQuery('Saqlashda xatolik');
    }
  });

  bot.action(/^ch_loc_(.+)$/, async (ctx) => {
    const region = regionBySlug(ctx.match[1]);
    if (!region) return ctx.answerCbQuery("Noto'g'ri viloyat");
    try {
      const session = getProfile(ctx.from.id) || { mode: 'change' };
      await ctx.answerCbQuery();
      await renderDriverStep(ctx, {
        ...session,
        mode: 'change',
        presetId: 'custom',
        current_location: region.label,
        from_region: region.label,
        step: 'ch_dest',
      });
    } catch (err) {
      console.error('[ch_loc]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('ch_dest_any', async (ctx) => {
    try {
      const session = getProfile(ctx.from.id);
      if (!session?.current_location) return ctx.answerCbQuery('Avval joylashuvni tanlang');
      await persistSessionRoute(ctx.from.id, { ...session, to_region: ANY_DEST, presetId: 'custom', accepts_return: false });
      clearProfile(ctx.from.id);
      await ctx.answerCbQuery(STATUS_TOAST, { show_alert: true });
      await replyDriverCabinet(ctx, { edit: true });
    } catch (err) {
      console.error('[ch_dest_any]', err.message);
      await ctx.answerCbQuery('Saqlashda xatolik');
    }
  });

  bot.action(/^ch_dest_(.+)$/, async (ctx) => {
    if (ctx.match[1] === 'any') return;
    const region = regionBySlug(ctx.match[1]);
    if (!region) return ctx.answerCbQuery("Noto'g'ri viloyat");
    try {
      const session = getProfile(ctx.from.id) || { mode: 'change' };
      await ctx.answerCbQuery();
      await renderDriverStep(ctx, { ...session, to_region: region.label, presetId: 'custom', step: 'ch_return' });
    } catch (err) {
      console.error('[ch_dest]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('ch_return_yes', async (ctx) => finishChangeReturn(ctx, true));
  bot.action('ch_return_no', async (ctx) => finishChangeReturn(ctx, false));

  async function finishChangeReturn(ctx, accepts) {
    try {
      const session = getProfile(ctx.from.id);
      if (!session?.current_location) return ctx.answerCbQuery('Avval joylashuvni tanlang');
      await persistSessionRoute(ctx.from.id, { ...session, accepts_return: accepts, presetId: 'custom' });
      clearProfile(ctx.from.id);
      await ctx.answerCbQuery(STATUS_TOAST, { show_alert: true });
      await replyDriverCabinet(ctx, { edit: true });
    } catch (err) {
      console.error('[ch_return]', err.message);
      await ctx.answerCbQuery('Saqlashda xatolik');
    }
  }

  bot.action('driver_toggle_status', async (ctx) => {
    try {
      const driver = await getDriverProfile(ctx.from.id);
      if (!hasRouteProfile(driver)) return ctx.answerCbQuery('Avval profilni oching', { show_alert: true });
      await ctx.answerCbQuery(STATUS_TOAST, { show_alert: true });
      if (driver.status === DRIVER_STATUS.BUSY) await setDriverActive(ctx, { viaCabinet: true });
      else await setDriverBusy(ctx, { viaCabinet: true });
    } catch (err) {
      console.error('[driver_toggle_status]', err.message);
      await ctx.answerCbQuery('Xatolik').catch(() => {});
    }
  });

  bot.action('vit_mine', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await showLoads(ctx);
    } catch (err) {
      console.error('[vit_mine]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('order_taken', async (ctx) => {
    await ctx.answerCbQuery('Bu yuk allaqachon olingan');
  });

  bot.action(/^wiz_/, async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply("E'lon berish yangilandi. Menyudan «📦 E'lon berish» ni bosing.");
  });
}

module.exports = {
  registerDriver,
  beginDriverProfileFlow,
  handleDriverText,
  showLoads,
  replyDriverCabinet,
  setDriverActive,
  setDriverBusy,
  previousDriverStep,
  isOrderActive,
  EXPIRED_USER_MSG,
  isAdmin,
};

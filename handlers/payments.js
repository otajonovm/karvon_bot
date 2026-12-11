const { Markup } = require('telegraf');
const { isAdmin } = require('../config/constants');
const {
  PAYMENT_PLANS,
  REJECT_REASONS,
  ADMIN_CHAT_ID,
  ADMIN_USERNAME,
  ADMIN_HOURS,
  getPaymentCard,
  getPaymentCardHolder,
  createAwaitingPayment,
  getAwaitingPayment,
  cancelAwaitingPayment,
  attachReceipt,
  getPayment,
  listUserPayments,
  listPendingPayments,
  storeAdminMessageRef,
  approvePayment,
  rejectPayment,
  reopenForReceipt,
  paymentPlanLabel,
  formatMoney,
  subscriptionStatusText,
  getSubscriptionUser,
  isPaymentConfigured,
} = require('../lib/subscriptions');
const { sendMainMenu } = require('./ui');

function paymentInstructions(payment) {
  const plan = PAYMENT_PLANS[payment.plan];
  const card = getPaymentCard();
  const holder = getPaymentCardHolder();
  return (
    `💳 <b>To'lov: ${plan.label}</b>\n` +
    `Summa: <b>${formatMoney(plan.amount)} so'm</b>\n` +
    `Karta: <code>${card}</code> (bosib nusxalang)\n` +
    `Karta egasi: <b>${holder}</b>\n` +
    `To'lov kodi: <code>${payment.payment_code}</code>\n\n` +
    "Iloji bo'lsa, o'tkazma izohiga shu kodni yozing.\n" +
    "To'lagach, chek rasmini yoki faylini shu yerga yuboring.\n" +
    `Ish vaqti: ${ADMIN_HOURS}`
  );
}

function paymentActionKeyboard(paymentId) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('❌ Bekor qilish', `pay_cancel_${paymentId}`)],
    [Markup.button.callback('⬅️ Tariflar', 'pay_open_tariffs')],
  ]);
}

function subscriptionKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("📅 Haftalik PRO — 19 000 so'm / 7 kun", 'pay_plan_pro_weekly')],
    [Markup.button.callback("📆 Oylik PRO — 49 000 so'm / 30 kun ⭐", 'pay_plan_pro_monthly')],
    [Markup.button.callback("1️⃣ Bittalik e'lon — 5 000 so'm", 'pay_plan_single_order')],
    [Markup.button.callback("🧾 To'lovlarim tarixi", 'pay_history')],
    [Markup.button.callback('⬅️ Orqaga', 'pay_close')],
  ]);
}

async function replyTariffsMenu(ctx, { edit = false } = {}) {
  if (!isPaymentConfigured()) {
    const msg =
      "⚠️ To'lov tizimi hozircha sozlanmagan. Iltimos, admin bilan bog'laning: @" +
      String(ADMIN_USERNAME || 'admin').replace(/^@/, '');
    if (edit) {
      try {
        await ctx.editMessageText(msg);
        return;
      } catch {
        /* reply */
      }
    }
    return ctx.reply(msg);
  }
  const user = await getSubscriptionUser(ctx.from.id);
  const text = '💳 <b>Tariflar</b>\n\n' + subscriptionStatusText(user) + '\n\nKerakli tarifni tanlang:';
  if (edit) {
    try {
      await ctx.editMessageText(text, { parse_mode: 'HTML', ...subscriptionKeyboard() });
      return;
    } catch {
      /* reply */
    }
  }
  await ctx.reply(text, { parse_mode: 'HTML', ...subscriptionKeyboard() });
}

function adminPaymentCaption(payment, from, warnings = []) {
  const username = from?.username
    ? `@${from.username}`
    : payment.payer_username
      ? `@${payment.payer_username}`
      : "username yo'q";
  const warn = warnings.length ? '\n' + warnings.map((w) => `⚠️ ${w}`).join('\n') : '';
  return (
    "🔔 <b>Yangi to'lov cheki!</b>\n" +
    `👤 Foydalanuvchi: ${from?.first_name || payment.payer_first_name || '—'} ` +
    `(${username} / ID: ${payment.user_id})\n` +
    `📦 Tarif: ${paymentPlanLabel(payment.plan)}\n` +
    `💰 Kutilgan summa: <b>${formatMoney(payment.amount_uzs)} so'm</b>\n` +
    `🆔 Kod: <code>${payment.payment_code || payment.id}</code>` +
    warn
  );
}

async function notifyAdminsReceipt(ctx, payment, fileId, kind, warnings) {
  if (!ADMIN_CHAT_ID) {
    console.error('[payment] ADMIN_CHAT_ID/ADMIN_IDS sozlanmagan');
    return;
  }
  const caption = adminPaymentCaption(payment, ctx.from, warnings);
  const kb = Markup.inlineKeyboard([
    [
      Markup.button.callback('✅ Tasdiqlash', `approve_pay_${payment.id}`),
      Markup.button.callback('❌ Rad etish', `reject_pay_${payment.id}`),
    ],
  ]);
  const sent =
    kind === 'document'
      ? await ctx.telegram.sendDocument(ADMIN_CHAT_ID, fileId, { parse_mode: 'HTML', caption, ...kb })
      : await ctx.telegram.sendPhoto(ADMIN_CHAT_ID, fileId, { parse_mode: 'HTML', caption, ...kb });
  await storeAdminMessageRef(payment.id, sent.chat.id, sent.message_id).catch(() => {});
}

async function handleReceiptUpload(ctx, { fileId, fileUniqueId, kind }) {
  const awaiting = await getAwaitingPayment(ctx.from.id);
  if (!awaiting) {
    await ctx.reply('Avval tarifni tanlang.', Markup.inlineKeyboard([[Markup.button.callback('💳 Tariflar', 'pay_open_tariffs')]]));
    return;
  }
  const { payment, warnings } = await attachReceipt({
    paymentId: awaiting.id,
    fileId,
    fileUniqueId,
    kind,
    firstName: ctx.from.first_name,
    username: ctx.from.username,
  });
  await ctx.reply(
    `✅ Chekingiz qabul qilindi. To'lov kodi: <code>${payment.payment_code}</code>.\n` +
      'Admin tekshirmoqda, odatda 15 daqiqagacha. Tasdiqlangach shu yerda xabar beramiz.',
    { parse_mode: 'HTML' }
  );
  await notifyAdminsReceipt(ctx, payment, fileId, kind, warnings);
}

async function editPaymentAdminMessage(ctx, text) {
  try {
    if (ctx.callbackQuery?.message?.photo) {
      await ctx.editMessageCaption(`${ctx.callbackQuery.message.caption || ''}\n\n${text}`, {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [] },
      });
    } else {
      await ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } });
    }
  } catch (err) {
    console.warn('[payment.admin.edit]', err.message);
  }
}

function registerPayments(bot) {
  bot.action('pay_open_tariffs', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await replyTariffsMenu(ctx, { edit: true });
    } catch (err) {
      console.error('[pay_open_tariffs]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('pay_close', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await ctx.editMessageText('Yopildi.').catch(() => {});
      await sendMainMenu(ctx, '🏠 Asosiy menyu');
    } catch {
      await ctx.answerCbQuery();
    }
  });

  bot.action('pay_history', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      const rows = await listUserPayments(ctx.from.id, 10);
      if (!rows.length) return ctx.reply("🧾 To'lovlar tarixi bo'sh.");
      let text = "🧾 <b>To'lovlarim tarixi</b>\n\n";
      for (const p of rows) {
        const d = new Date(p.created_at).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' });
        text +=
          `• ${d}\n  ${paymentPlanLabel(p.plan)} — ${formatMoney(p.amount_uzs)} so'm\n` +
          `  Kod: <code>${p.payment_code || p.id}</code> · ${p.status}\n`;
      }
      await ctx.reply(text, { parse_mode: 'HTML' });
    } catch (err) {
      console.error('[pay_history]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^pay_cancel_(\d+)$/, async (ctx) => {
    try {
      await cancelAwaitingPayment(ctx.from.id);
      await ctx.answerCbQuery('Bekor qilindi');
      await replyTariffsMenu(ctx, { edit: true });
    } catch (err) {
      console.error('[pay_cancel]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^pay_plan_(pro_weekly|pro_monthly|single_order)$/, async (ctx) => {
    const planId = ctx.match[1];
    try {
      if (!PAYMENT_PLANS[planId]) return ctx.answerCbQuery('Tarif topilmadi');
      if (!isPaymentConfigured()) return ctx.answerCbQuery("To'lov sozlanmagan", { show_alert: true });
      const payment = await createAwaitingPayment({
        userId: ctx.from.id,
        plan: planId,
        firstName: ctx.from.first_name,
        username: ctx.from.username,
      });
      await ctx.answerCbQuery();
      await ctx.editMessageText(paymentInstructions(payment), {
        parse_mode: 'HTML',
        ...paymentActionKeyboard(payment.id),
      });
    } catch (err) {
      console.error('[payment.plan]', err.message);
      await ctx.answerCbQuery(err.message === 'PAYMENT_NOT_CONFIGURED' ? "To'lov sozlanmagan" : 'Xatolik yuz berdi');
    }
  });

  bot.action(/^pay_retry_(\d+)$/, async (ctx) => {
    const paymentId = Number(ctx.match[1]);
    try {
      const payment = await reopenForReceipt(paymentId);
      if (!payment || Number(payment.user_id) !== Number(ctx.from.id)) {
        return ctx.answerCbQuery("To'lov topilmadi", { show_alert: true });
      }
      await ctx.answerCbQuery();
      await ctx.reply(paymentInstructions(payment), { parse_mode: 'HTML', ...paymentActionKeyboard(payment.id) });
    } catch (err) {
      console.error('[pay_retry]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.on('photo', async (ctx, next) => {
    try {
      const awaiting = await getAwaitingPayment(ctx.from.id);
      if (!awaiting) return next();
      const photo = ctx.message.photo?.[ctx.message.photo.length - 1];
      if (!photo?.file_id) return ctx.reply('Chek rasmini qayta yuboring.');
      await handleReceiptUpload(ctx, { fileId: photo.file_id, fileUniqueId: photo.file_unique_id, kind: 'photo' });
    } catch (err) {
      console.error('[payment.receipt.photo]', err.message);
      await ctx.reply('Chekni saqlashda xatolik. Iltimos, qayta yuboring.');
    }
  });

  bot.on('document', async (ctx, next) => {
    try {
      const awaiting = await getAwaitingPayment(ctx.from.id);
      if (!awaiting) return next();
      const doc = ctx.message.document;
      if (!doc?.file_id) return ctx.reply('Chek faylini qayta yuboring.');
      const mime = String(doc.mime_type || '');
      if (mime && !/^image\//i.test(mime) && mime !== 'application/pdf') {
        return ctx.reply('Chek sifatida rasm yoki PDF yuboring.');
      }
      await handleReceiptUpload(ctx, { fileId: doc.file_id, fileUniqueId: doc.file_unique_id, kind: 'document' });
    } catch (err) {
      console.error('[payment.receipt.doc]', err.message);
      await ctx.reply('Chekni saqlashda xatolik. Iltimos, qayta yuboring.');
    }
  });

  bot.action('admin_check_payments', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('Faqat admin uchun', { show_alert: true });
    try {
      await ctx.answerCbQuery();
      const pendingPayments = await listPendingPayments(10);
      if (!pendingPayments.length) return ctx.reply("✅ Kutilayotgan to'lovlar yo'q.");
      await ctx.reply("💳 <b>Kutilayotgan to'lovlar</b>", { parse_mode: 'HTML' });
      for (const p of pendingPayments) {
        const text =
          `• Kod: <code>${p.payment_code || p.id}</code>\n` +
          `  User: ${p.user_id}\n` +
          `  ${paymentPlanLabel(p.plan)} — <b>${formatMoney(p.amount_uzs)} so'm</b>\n` +
          `  ${new Date(p.created_at).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })}`;
        const rows = [[Markup.button.callback('✅', `approve_pay_${p.id}`), Markup.button.callback('❌', `reject_pay_${p.id}`)]];
        if (p.receipt_photo_id) rows.push([Markup.button.callback("🖼 Chekni ko'rish", `admin_view_pay_${p.id}`)]);
        await ctx.reply(text, { parse_mode: 'HTML', ...Markup.inlineKeyboard(rows) });
      }
    } catch (err) {
      console.error('[admin.payments]', err.message);
      await ctx.answerCbQuery("Ma'lumotlar yuklab bo'lmadi", { show_alert: true });
    }
  });

  bot.action(/^admin_view_pay_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('Faqat admin uchun', { show_alert: true });
    const paymentId = Number(ctx.match[1]);
    try {
      const payment = await getPayment(paymentId);
      if (!payment?.receipt_photo_id) return ctx.answerCbQuery('Chek topilmadi', { show_alert: true });
      await ctx.answerCbQuery();
      const caption = adminPaymentCaption(payment, null);
      if (payment.receipt_kind === 'document') {
        await ctx.replyWithDocument(payment.receipt_photo_id, { caption, parse_mode: 'HTML' });
      } else {
        await ctx.replyWithPhoto(payment.receipt_photo_id, { caption, parse_mode: 'HTML' });
      }
    } catch (err) {
      console.error('[admin_view_pay]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^approve_pay_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('Faqat admin uchun', { show_alert: true });
    const paymentId = Number(ctx.match[1]);
    try {
      const result = await approvePayment(paymentId, ctx.from.id);
      if (!result.ok) return ctx.answerCbQuery("Allaqachon ko'rib chiqilgan", { show_alert: true });
      await ctx.answerCbQuery('Tasdiqlandi');
      const adminName = ctx.from.first_name || ctx.from.username || ctx.from.id;
      await editPaymentAdminMessage(
        ctx,
        `✅ <b>Tasdiqlandi</b> — ${adminName}, ${new Date().toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })}`
      );
      const user = await getSubscriptionUser(result.payment.user_id).catch(() => null);
      let until = '';
      if (user?.subscription_expires_at && result.payment.plan !== 'single_order') {
        until =
          ' ' +
          new Date(user.subscription_expires_at).toLocaleDateString('uz-UZ', { timeZone: 'Asia/Tashkent' }) +
          ' gacha faol.';
      } else if (result.payment.plan === 'single_order') {
        until = " 1 ta bittalik kredit qo'shildi.";
      }
      try {
        await ctx.telegram.sendMessage(
          result.payment.user_id,
          `🎉 <b>To'lovingiz tasdiqlandi!</b>\n${paymentPlanLabel(result.payment.plan)}${until}\nBoshlash uchun menyudan e'lon bering!`,
          {
            parse_mode: 'HTML',
            ...Markup.inlineKeyboard([[Markup.button.callback("📦 E'lon berish", 'broker_start_wizard')]]),
          }
        );
      } catch (notifyErr) {
        console.error('[payment.approve.notify]', notifyErr.message);
      }
    } catch (err) {
      console.error('[payment.approve]', err.message);
      await ctx.answerCbQuery('Tasdiqlashda xatolik');
    }
  });

  bot.action(/^reject_pay_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('Faqat admin uchun', { show_alert: true });
    const paymentId = Number(ctx.match[1]);
    try {
      await ctx.answerCbQuery();
      await ctx.reply(
        `❌ Rad sababini tanlang (to'lov #${paymentId}):`,
        Markup.inlineKeyboard([
          [Markup.button.callback('Summa kam', `reject_reason_${paymentId}_sum_low`)],
          [Markup.button.callback("Chek o'qilmadi", `reject_reason_${paymentId}_unreadable`)],
          [Markup.button.callback("To'lov topilmadi", `reject_reason_${paymentId}_not_found`)],
          [Markup.button.callback('Boshqa', `reject_reason_${paymentId}_other`)],
        ])
      );
    } catch (err) {
      console.error('[payment.reject]', err.message);
      await ctx.answerCbQuery('Rad etishda xatolik');
    }
  });

  bot.action(/^reject_reason_(\d+)_(sum_low|unreadable|not_found|other)$/, async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('Faqat admin uchun', { show_alert: true });
    const paymentId = Number(ctx.match[1]);
    const reasonKey = ctx.match[2];
    const reasonLabel = REJECT_REASONS[reasonKey] || reasonKey;
    try {
      const result = await rejectPayment(paymentId, reasonLabel, ctx.from.id);
      if (!result.ok) return ctx.answerCbQuery("Allaqachon ko'rib chiqilgan", { show_alert: true });
      await ctx.answerCbQuery('Rad etildi');
      await ctx.editMessageText(`❌ Rad: ${reasonLabel}`).catch(() => {});
      await editPaymentAdminMessage(
        ctx,
        `❌ <b>Rad etilgan</b> — ${reasonLabel} · ${new Date().toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent' })}`
      );
      try {
        await ctx.telegram.sendMessage(
          result.payment.user_id,
          `❌ Chek tasdiqlanmadi.\nSabab: <b>${reasonLabel}</b>\nAdmin: @${String(ADMIN_USERNAME).replace(/^@/, '')}`,
          {
            parse_mode: 'HTML',
            ...Markup.inlineKeyboard([
              [Markup.button.callback('🔁 Qayta chek yuborish', `pay_retry_${paymentId}`)],
              [Markup.button.url('💬 Adminga yozish', `https://t.me/${String(ADMIN_USERNAME).replace(/^@/, '')}`)],
            ]),
          }
        );
      } catch (notifyErr) {
        console.error('[payment.reject.notify]', notifyErr.message);
      }
    } catch (err) {
      console.error('[payment.reject.reason]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });
}

module.exports = { registerPayments, replyTariffsMenu };

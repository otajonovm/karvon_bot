const { Markup } = require('telegraf');
const { getSupabase } = require('../lib/supabase');
const { getDriverProfile } = require('../lib/drivers');
const { getUserById } = require('../lib/users');
const { hasRouteProfile, ensureDriverRole } = require('../lib/statusPanel');
const { isOrderActive, EXPIRED_USER_MSG } = require('../lib/orders');
const { normalizePhone } = require('../lib/normalize');
const { recordPhoneReveal } = require('../lib/phoneReveals');
const {
  matchAndNotifyDrivers,
  markOrderTakenForOthers,
  acceptOrder,
} = require('../lib/notifications');
const { sendDriverAcceptedReport } = require('../lib/dispatchReport');
const { scheduleFeedback, confirmDeal, rejectDeal } = require('../lib/dealFeedback');
const { wizardState } = require('./sessionApi');
const { deliverOrderToDriver } = require('./deliver');
const { beginDriverProfileFlow } = require('./driver');

function registerDeals(bot) {
  bot.action(/^accept_(group_)?order_(.+)$/, async (ctx) => {
    const fromGroup = Boolean(ctx.match[1]);
    const orderId = ctx.match[2];
    const driverId = ctx.from.id;
    try {
      const profile = await getDriverProfile(driverId);
      if (!profile || !hasRouteProfile(profile)) {
        await ctx.answerCbQuery("Avval haydovchi sifatida ro'yxatdan o'ting", { show_alert: true });
        wizardState.patchFlags(driverId, { pendingDriver: true });
        await beginDriverProfileFlow(ctx);
        return;
      }
      const roleResult = await ensureDriverRole(driverId);
      if (!roleResult.ok) {
        await ctx.answerCbQuery('Avval telefon raqamingizni ulang', { show_alert: true });
        return;
      }
      const { active, reason } = await isOrderActive(orderId);
      if (!active) {
        const msg = reason === 'taken' ? 'Bu yuk allaqachon olingan!' : EXPIRED_USER_MSG;
        await ctx.answerCbQuery(msg, { show_alert: true });
        await ctx
          .editMessageReplyMarkup(
            Markup.inlineKeyboard([
              Markup.button.callback("🔴 Yuk olindi / Muddati o'tgan", 'order_taken'),
            ]).reply_markup
          )
          .catch(() => {});
        return;
      }
      const result = await acceptOrder(orderId, driverId);
      if (!result.success) {
        if (result.reason === 'already_taken') {
          await ctx.answerCbQuery('Bu yuk allaqachon olingan!', { show_alert: true });
          await ctx
            .editMessageReplyMarkup(
              Markup.inlineKeyboard([[Markup.button.callback('🔴 Yuk olindi', 'order_taken')]]).reply_markup
            )
            .catch(() => {});
        } else {
          await ctx.answerCbQuery('Buyurtma topilmadi');
        }
        return;
      }
      const order = result.order;
      await ctx.answerCbQuery('Yuk sizga biriktirildi!');
      await ctx.editMessageText(
        `${ctx.callbackQuery.message.text}\n\n✅ <b>Siz oldingiz!</b>\n📞 Mijoz: ${order.phone_number}`,
        { parse_mode: 'HTML' }
      );
      await markOrderTakenForOthers(ctx.telegram, order, driverId);
      try {
        const driver = await getDriverProfile(driverId);
        const driverUser = await getUserById(driverId);
        await sendDriverAcceptedReport(ctx.telegram, order, driver, driverUser);
      } catch (reportErr) {
        console.error('[accept_order] broker report:', reportErr.message);
      }
      if (fromGroup) scheduleFeedback(orderId, driverId).catch(() => {});
    } catch (err) {
      console.error('[accept_order]', err.message);
      await ctx.answerCbQuery('Xatolik yuz berdi');
    }
  });

  bot.action(/^call_order_(.+)$/, async (ctx) => {
    const orderId = ctx.match[1];
    try {
      const profile = await getDriverProfile(ctx.from.id);
      if (!hasRouteProfile(profile)) {
        await ctx.answerCbQuery("Raqam faqat to'liq profili bor haydovchilarga ochiladi", { show_alert: true });
        wizardState.patchFlags(ctx.from.id, { pendingOrderId: orderId, pendingDriver: true });
        await beginDriverProfileFlow(ctx);
        return;
      }
      const { active, reason, order } = await isOrderActive(orderId);
      if (!active) {
        const msg = reason === 'taken' ? 'Bu yuk allaqachon olingan!' : EXPIRED_USER_MSG;
        return ctx.answerCbQuery(msg, { show_alert: true });
      }
      const reveal = await recordPhoneReveal(orderId, ctx.from.id);
      if (!reveal.ok) {
        return ctx.answerCbQuery(reveal.message || 'Raqam ochish tugadi', { show_alert: true });
      }
      const phone = normalizePhone(order.phone_number) || order.phone_number;
      await ctx.answerCbQuery();
      let text = `📞 Mijoz raqami: <b>${phone}</b>\nQo'ng'iroq qiling.`;
      if (reveal.warnNearLimit || reveal.count >= reveal.limit) {
        text += `\n\n⚠️ Bu yuk bo'yicha raqam ochish limiti (${reveal.limit}) tugadi — yuk band bo'lishi mumkin.`;
      } else if (reveal.count >= Math.max(1, reveal.limit - 1)) {
        text += `\n\n⚠️ Diqqat: yuk band bo'lishi mumkin (raqam ochish ${reveal.count}/${reveal.limit}).`;
      }
      await ctx.reply(text, { parse_mode: 'HTML' });
    } catch (err) {
      console.error('[call_order]', err.message);
      await ctx.answerCbQuery('Xatolik').catch(() => {});
    }
  });

  bot.action(/^deal_taken_(.+)$/, async (ctx) => {
    try {
      await ctx.answerCbQuery('Tabriklaymiz! Yuk qabul qilindi.');
      await confirmDeal(ctx.match[1], ctx.from.id);
      await ctx.editMessageText(
        `${ctx.callbackQuery.message.text}\n\n🤝 <b>Muvaffaqiyatli reys. Status: yo'lda.</b>`,
        { parse_mode: 'HTML' }
      );
    } catch (err) {
      console.error('[deal_taken]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^deal_success_(.+)$/, async (ctx) => {
    try {
      await ctx.answerCbQuery('Tabriklaymiz! Yuk qabul qilindi.');
      await confirmDeal(ctx.match[1], ctx.from.id);
      await ctx.editMessageText(
        `${ctx.callbackQuery.message.text}\n\n🤝 <b>Muvaffaqiyatli reys qayd etildi. Yo'lda omon bo'ling!</b>`,
        { parse_mode: 'HTML' }
      );
    } catch (err) {
      console.error('[deal_success]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action(/^deal_failed_(.+)$/, async (ctx) => {
    const orderId = ctx.match[1];
    try {
      await ctx.answerCbQuery('Tushunarli. Keyingi safar omad!');
      await rejectDeal(orderId, ctx.from.id);
      await ctx.editMessageText(
        `${ctx.callbackQuery.message.text}\n\n❌ Kelishilmadi. Yuk qayta ochildi.`,
        { parse_mode: 'HTML' }
      );
      try {
        const { data: order } = await getSupabase().from('orders').select('*').eq('id', orderId).maybeSingle();
        if (order?.status === 'active') await matchAndNotifyDrivers(ctx.telegram, order);
      } catch (pushErr) {
        console.error('[deal_failed] re-push:', pushErr.message);
      }
    } catch (err) {
      console.error('[deal_failed]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });
}

module.exports = { registerDeals, deliverOrderToDriver };

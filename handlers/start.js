const { Markup } = require('telegraf');
const { ROLES, isAdmin } = require('../config/constants');
const { getUserById, upsertUserPhone, setUserRole } = require('../lib/users');
const { hasRouteProfile } = require('../lib/statusPanel');
const { getDriverProfile } = require('../lib/drivers');
const { isDbUnreachable, logDbError } = require('../lib/dbError');
const { resolveAccount } = require('../lib/accountRole');
const { wizardState } = require('./sessionApi');
const { askRole, askSharePhone, sendMainMenu, replyDbUnavailable, PHONE_HINT, ROLE_PROMPT } = require('./ui');
const { beginDriverProfileFlow } = require('./driver');
const { rolePickKeyboard } = require('../lib/menus');
const { deliverOrderToDriver } = require('./deliver');

async function claimGroupOrder(ctx, orderId) {
  const user = await getUserById(ctx.from.id);
  if (!user?.phone) {
    wizardState.patchFlags(ctx.from.id, { pendingOrderId: orderId, pendingDriver: true, pendingRole: 'driver' });
    await askSharePhone(
      ctx,
      "🚚 Guruhdagi yukni olish uchun avval telefon raqamingizni ulashing.\n\n" + PHONE_HINT
    );
    return;
  }
  const profile = await getDriverProfile(ctx.from.id);
  if (!hasRouteProfile(profile)) {
    wizardState.patchFlags(ctx.from.id, { pendingOrderId: orderId, pendingDriver: true });
    await ctx.reply(
      "🚚 <b>Yukni olish uchun haydovchi profili kerak</b>\n\nHozir qisqa guvohnomani to'ldiring — tugagach shu yuk ochiladi.",
      { parse_mode: 'HTML' }
    );
    await beginDriverProfileFlow(ctx);
    return;
  }
  wizardState.patchFlags(ctx.from.id, { pendingOrderId: null });
  await deliverOrderToDriver(ctx, orderId, { fromGroup: true });
  await sendMainMenu(ctx, 'Asosiy menyu:');
}

async function continueAfterRole(ctx, role) {
  const userId = ctx.from.id;
  const user = await getUserById(userId);
  if (!user?.phone) {
    wizardState.patchFlags(userId, { pendingRole: role });
    await askSharePhone(ctx, PHONE_HINT);
    return;
  }
  await setUserRole(userId, role === 'driver' ? ROLES.DRIVER : ROLES.CLIENT);
  wizardState.patchFlags(userId, { pendingRole: null });
  if (role === 'driver') {
    const profile = await getDriverProfile(userId);
    if (!hasRouteProfile(profile)) {
      await beginDriverProfileFlow(ctx);
      return;
    }
    await sendMainMenu(ctx, "🚚 Haydovchi menyusi. Mos yuklar «🔍 Yuklar» da.");
    return;
  }
  await sendMainMenu(ctx, "📦 E'lon berish menyusi tayyor.");
}

function registerStart(bot) {
  bot.start(async (ctx) => {
    try {
      const payload = String(ctx.startPayload || '').trim();
      const orderId = payload.startsWith('order_') ? payload.slice('order_'.length) : '';
      let user;
      try {
        user = await getUserById(ctx.from.id);
      } catch (err) {
        logDbError('start', err);
        if (isDbUnreachable(err)) return replyDbUnavailable(ctx);
        throw err;
      }
      if (orderId) {
        await claimGroupOrder(ctx, orderId);
        return;
      }
      if (payload === 'driver') {
        wizardState.patchFlags(ctx.from.id, { pendingRole: 'driver', pendingDriver: true });
        if (!user?.phone) {
          await askSharePhone(ctx, PHONE_HINT);
          return;
        }
        await continueAfterRole(ctx, 'driver');
        return;
      }
      if (!user?.phone) {
        await askRole(ctx, ROLE_PROMPT);
        return;
      }
      const account = await resolveAccount(ctx.from.id);
      if (!account.role) {
        await askRole(ctx, "👋 Qaytganingizdan xursandmiz.\n\nKim sifatida kirasiz?");
        return;
      }
      await sendMainMenu(
        ctx,
        '👋 <b>KARVONga xush kelibsiz!</b>\n\nPastdagi menyudan davom eting.'
      );
    } catch (err) {
      logDbError('start', err);
      if (isDbUnreachable(err)) return replyDbUnavailable(ctx);
      await ctx.reply("Xatolik yuz berdi. Qayta urinib ko'ring.");
    }
  });

  bot.action('pick_role_driver', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await continueAfterRole(ctx, 'driver');
    } catch (err) {
      console.error('[pick_role_driver]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('pick_role_broker', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await continueAfterRole(ctx, 'broker');
    } catch (err) {
      console.error('[pick_role_broker]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.action('role_switch', async (ctx) => {
    try {
      await ctx.answerCbQuery();
      await ctx.reply('Kim sifatida davom etasiz?', rolePickKeyboard());
    } catch (err) {
      console.error('[role_switch]', err.message);
    }
  });

  bot.action(/^role_(client|driver)$/, async (ctx) => {
    const role = ctx.match[1] === 'client' ? 'broker' : 'driver';
    try {
      await ctx.answerCbQuery();
      await continueAfterRole(ctx, role);
    } catch (err) {
      console.error('[role]', err.message);
      await ctx.answerCbQuery('Xatolik yuz berdi');
    }
  });

  bot.on('contact', async (ctx) => {
    const contact = ctx.message.contact;
    if (!contact || contact.user_id !== ctx.from.id) {
      return ctx.reply("Iltimos, o'z telefon raqamingizni yuboring.");
    }
    const userId = ctx.from.id;
    try {
      await upsertUserPhone(userId, contact.phone_number);
      await ctx.reply('✅ Raqamingiz saqlandi!', Markup.removeKeyboard());
      const flags = wizardState.getFlags(userId);
      const pendingRole = flags.pendingRole;
      if (flags.pendingOrderId) {
        await claimGroupOrder(ctx, flags.pendingOrderId);
        return;
      }
      if (pendingRole === 'driver' || flags.pendingDriver) {
        wizardState.patchFlags(userId, { pendingDriver: false });
        await continueAfterRole(ctx, 'driver');
        return;
      }
      if (pendingRole === 'broker' || flags.pendingBroker) {
        wizardState.patchFlags(userId, { pendingBroker: false });
        await continueAfterRole(ctx, 'broker');
        return;
      }
      const account = await resolveAccount(userId);
      if (!account.role) {
        await askRole(ctx, "Raqam saqlandi. Kim sifatida kirasiz?");
        return;
      }
      await sendMainMenu(ctx, "🎉 <b>Ro'yxatdan o'tdingiz!</b>\n\nKerakli bo'limni tanlang:");
    } catch (err) {
      console.error('[contact]', err.message);
      const rls = /row-level security/i.test(err.message);
      await ctx.reply(
        rls
          ? "⚠️ Bazada ruxsat yo'q (RLS). Admin policies ni yangilashi kerak."
          : "Ro'yxatdan o'tishda xatolik. Qayta /start bosing."
      );
    }
  });

  bot.command('neworder', async (ctx) => {
    try {
      await ctx.reply("📦 E'lon berish endi menyu orqali: «📦 E'lon berish». Kunlik limit shu oqimda tekshiriladi.");
      const { startBrokerFlow } = require('./broker');
      await startBrokerFlow(ctx);
    } catch (err) {
      console.error('[neworder]', err.message);
      await ctx.reply('Xatolik yuz berdi.');
    }
  });
}

module.exports = { registerStart, claimGroupOrder, isAdmin };

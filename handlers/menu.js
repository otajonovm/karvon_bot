const {
  BTN_POST_CARGO,
  BTN_FIND_CARGO,
  BTN_FIND_CARGO_LEGACY,
  BTN_MY_STATUS,
  BTN_MY_STATUS_LEGACY,
  BTN_SHOWCASE,
  BTN_ADMIN,
  BTN_SEEKING,
  BTN_BUSY,
  BTN_BACK_MAIN,
  BTN_LOADS,
  BTN_STATUS_FREE,
  BTN_STATUS_BUSY,
  BTN_CABINET,
  BTN_DRIVER_SUB,
  BTN_POST,
  BTN_MY_ADS,
  BTN_TARIFFS,
  BTN_HELP,
} = require('../lib/menus');
const { isDbUnreachable } = require('../lib/dbError');
const { resolveAccount } = require('../lib/accountRole');
const { hasRouteProfile } = require('../lib/statusPanel');
const { replyDbUnavailable, sendMainMenu, menuFor } = require('./ui');
const { showLoads, setDriverActive, setDriverBusy, replyDriverCabinet } = require('./driver');
const { startBrokerFlow, showMyAds, replyBrokerCabinet } = require('./broker');
const { replyTariffsMenu } = require('./payments');
const { showAdmin } = require('./admin');

const HELP = {
  driver:
    "❓ <b>Yordam</b>\n\n" +
    "🔍 Yuklar — sizga mos faol yuklar.\n" +
    "🟢 Bo'shman / 🔴 Bandman — bildirishnomalarni yoqish yoki to'xtatish.\n" +
    "🪪 Kabinetim — guvohnoma, yo'nalish, mashina.\n" +
    "💳 Obuna — haydovchilar uchun bepul.\n\n" +
    "Rolni kabinetdan almashtirish mumkin.",
  broker:
    "❓ <b>Yordam</b>\n\n" +
    "📦 E'lon berish — yuk joylash.\n" +
    "📋 Mening e'lonlarim — yopish, qayta joylash, tahrirlash.\n" +
    "🪪 Kabinetim — obuna va faol e'lonlar.\n" +
    "💳 Tariflar — PRO va bittalik e'lon.",
};

const MENU_BUTTONS = new Set([
  BTN_POST_CARGO,
  BTN_FIND_CARGO,
  BTN_FIND_CARGO_LEGACY,
  BTN_MY_STATUS,
  BTN_MY_STATUS_LEGACY,
  BTN_SHOWCASE,
  BTN_ADMIN,
  BTN_SEEKING,
  BTN_BUSY,
  BTN_BACK_MAIN,
  BTN_LOADS,
  BTN_STATUS_FREE,
  BTN_STATUS_BUSY,
  BTN_CABINET,
  BTN_DRIVER_SUB,
  BTN_POST,
  BTN_MY_ADS,
  BTN_TARIFFS,
  BTN_HELP,
]);

async function openCabinet(ctx) {
  const account = await resolveAccount(ctx.from.id);
  if (account.role === 'broker') return replyBrokerCabinet(ctx);
  return replyDriverCabinet(ctx);
}

function registerMenu(bot) {
  bot.hears([BTN_LOADS, BTN_FIND_CARGO, BTN_FIND_CARGO_LEGACY, BTN_SHOWCASE], async (ctx) => {
    try {
      const account = await resolveAccount(ctx.from.id);
      if (account.role === 'broker' && !hasRouteProfile(account.profile)) {
        await ctx.reply("🔍 Yuklar haydovchilar uchun. E'lon uchun «📦 E'lon berish» ni bosing. Rolni kabinetdan almashtirish mumkin.");
        return;
      }
      await showLoads(ctx);
    } catch (err) {
      console.error('[loads]', err.message);
      if (isDbUnreachable(err)) return replyDbUnavailable(ctx);
      await ctx.reply('Xatolik yuz berdi. Qayta urinib ko\'ring.', await menuFor(ctx));
    }
  });

  bot.hears([BTN_POST, BTN_POST_CARGO], async (ctx) => {
    try {
      await startBrokerFlow(ctx);
    } catch (err) {
      console.error('[post]', err.message);
      if (isDbUnreachable(err)) return replyDbUnavailable(ctx);
      await ctx.reply("Xatolik yuz berdi. Qayta urinib ko'ring.", await menuFor(ctx));
    }
  });

  bot.hears(BTN_MY_ADS, async (ctx) => {
    try {
      await showMyAds(ctx);
    } catch (err) {
      console.error('[my_ads]', err.message);
      await ctx.reply("E'lonlarni ochib bo'lmadi.", await menuFor(ctx));
    }
  });

  bot.hears([BTN_CABINET, BTN_MY_STATUS, BTN_MY_STATUS_LEGACY], async (ctx) => {
    try {
      await openCabinet(ctx);
    } catch (err) {
      console.error('[cabinet]', err.message);
      await ctx.reply("Kabinetni yuklab bo'lmadi.", await menuFor(ctx));
    }
  });

  bot.hears([BTN_TARIFFS, BTN_DRIVER_SUB], async (ctx) => {
    try {
      const account = await resolveAccount(ctx.from.id);
      if (account.role === 'driver') {
        await ctx.reply(
          "💳 <b>Obuna</b>\n\nHaydovchilar uchun yuk qidirish bepul. Tariflar e'lon beruvchilar uchun.",
          { parse_mode: 'HTML' }
        );
      }
      await replyTariffsMenu(ctx);
    } catch (err) {
      console.error('[tariffs]', err.message);
      await ctx.reply("Tariflarni ochib bo'lmadi.");
    }
  });

  bot.hears(BTN_HELP, async (ctx) => {
    const account = await resolveAccount(ctx.from.id).catch(() => null);
    const text = account?.role === 'broker' ? HELP.broker : HELP.driver;
    await ctx.reply(text, { parse_mode: 'HTML' });
  });

  bot.hears([BTN_STATUS_FREE, BTN_SEEKING], async (ctx) => {
    try {
      await setDriverActive(ctx);
    } catch (err) {
      console.error('[status_free]', err.message);
      await ctx.reply("Holatni saqlashda xatolik. Qayta urinib ko'ring.");
    }
  });

  bot.hears([BTN_STATUS_BUSY, BTN_BUSY], async (ctx) => {
    try {
      await setDriverBusy(ctx);
    } catch (err) {
      console.error('[status_busy]', err.message);
      await ctx.reply("Holatni saqlashda xatolik. Qayta urinib ko'ring.");
    }
  });

  bot.hears(BTN_ADMIN, async (ctx) => {
    try {
      await showAdmin(ctx);
    } catch (err) {
      console.error('[admin]', err.message);
      if (isDbUnreachable(err)) return replyDbUnavailable(ctx);
      await ctx.reply('Statistikani yuklab bo‘lmadi.', await menuFor(ctx));
    }
  });

  bot.hears(BTN_BACK_MAIN, async (ctx) => {
    await sendMainMenu(ctx, '🏠 Asosiy menyu');
  });
}

module.exports = { registerMenu, MENU_BUTTONS, openCabinet };

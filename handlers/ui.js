const { Markup } = require('telegraf');
const { isAdmin } = require('../config/constants');
const { mainMenuKeyboard, rolePickKeyboard } = require('../lib/menus');
const { isDbUnreachable } = require('../lib/dbError');
const { resolveAccount, rememberInferredRole } = require('../lib/accountRole');
const { getDriverProfile } = require('../lib/drivers');
const { DRIVER_STATUS } = require('../config/constants');

const ROLE_PROMPT =
  "👋 <b>KARVONga xush kelibsiz!</b>\n" +
  "Bu yerda yuk va mashina tez topiladi.\n\n" +
  'Kim sifatida kirasiz?';

const PHONE_HINT =
  '📱 Siz bilan bog\'lanish uchun telefon raqamingiz kerak. Raqamingiz begonalarga ko\'rsatilmaydi.';

async function askRole(ctx, text = ROLE_PROMPT) {
  await ctx.reply(text, { parse_mode: 'HTML', ...rolePickKeyboard() });
}

async function askSharePhone(ctx, hint) {
  return ctx.reply(hint || PHONE_HINT, {
    parse_mode: 'HTML',
    ...Markup.keyboard([Markup.button.contactRequest('📱 Raqamni yuborish')])
      .oneTime()
      .resize(),
  });
}

async function sendMainMenu(ctx, text) {
  const userId = ctx.from?.id;
  let account = null;
  try {
    account = await resolveAccount(userId);
    account = await rememberInferredRole(userId, account);
  } catch (err) {
    if (isDbUnreachable(err)) return replyDbUnavailable(ctx);
    throw err;
  }
  if (!account?.role) return askRole(ctx);
  const profile = account.role === 'driver' ? account.profile : null;
  const busy = profile?.status === DRIVER_STATUS.BUSY;
  await ctx.reply(text, {
    parse_mode: 'HTML',
    ...mainMenuKeyboard({ isAdmin: isAdmin(userId), role: account.role, busy }),
  });
}

async function replyDbUnavailable(ctx) {
  return ctx.reply(
    "⚠️ <b>Vaqtincha ulanish yo'q</b>\n\n" +
      "Baza (Supabase) ga ulanib bo'lmadi. Keyin qayta /start bosing.",
    { parse_mode: 'HTML', ...mainMenuKeyboard({ isAdmin: isAdmin(ctx.from?.id), role: 'driver' }) }
  );
}

async function editWizard(ctx, session, text, extra = {}) {
  const opts = { parse_mode: 'HTML', ...extra };
  try {
    if (ctx.callbackQuery?.message) {
      await ctx.editMessageText(text, opts);
      session.chatId = ctx.chat.id;
      session.messageId = ctx.callbackQuery.message.message_id;
      return;
    }
    if (session.chatId && session.messageId) {
      await ctx.telegram.editMessageText(session.chatId, session.messageId, undefined, text, opts);
      return;
    }
  } catch (err) {
    console.warn('[wizard] edit:', err.message);
  }
  const sent = await ctx.reply(text, opts);
  session.chatId = sent.chat.id;
  session.messageId = sent.message_id;
}

async function menuFor(ctx) {
  const userId = ctx.from?.id;
  let role = 'driver';
  let busy = false;
  try {
    const account = await resolveAccount(userId);
    if (account.role) role = account.role;
    busy = account.profile?.status === DRIVER_STATUS.BUSY;
  } catch {
    /* menyu baribir chiqadi */
  }
  return mainMenuKeyboard({ isAdmin: isAdmin(userId), role, busy });
}

module.exports = {
  ROLE_PROMPT,
  PHONE_HINT,
  askRole,
  askSharePhone,
  sendMainMenu,
  replyDbUnavailable,
  editWizard,
  menuFor,
  getDriverProfile,
};

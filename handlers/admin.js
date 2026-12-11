const { Markup } = require('telegraf');
const { isAdmin } = require('../config/constants');
const { getSupabase } = require('../lib/supabase');
const { collectAdminStats, formatAdminPanel, getAdminPanelMarkup } = require('../lib/admin');
const { deliverBroadcast } = require('../lib/broadcast');
const { wizardState, FLOWS } = require('./sessionApi');
const { isDbUnreachable } = require('../lib/dbError');
const { replyDbUnavailable, menuFor } = require('./ui');

const BROADCAST_DELAY_MS = 50;

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function showAdmin(ctx) {
  if (!isAdmin(ctx.from.id)) {
    return ctx.reply("Bu bo'lim faqat admin uchun.", await menuFor(ctx));
  }
  await ctx.reply('📊 Statistika yuklanmoqda...');
  const stats = await collectAdminStats();
  await ctx.reply(formatAdminPanel(stats), { parse_mode: 'HTML', ...getAdminPanelMarkup() });
}

async function listUserIds() {
  const ids = [];
  const page = 1000;
  for (let from = 0; ; from += page) {
    const { data, error } = await getSupabase().from('users').select('id').range(from, from + page - 1);
    if (error) throw error;
    if (!data?.length) break;
    ids.push(...data.map((row) => row.id));
    if (data.length < page) break;
  }
  return ids;
}

async function previewBroadcast(ctx, text) {
  wizardState.set(ctx.from.id, FLOWS.BROADCAST, { step: 'confirm', text });
  await ctx.reply(
    `📢 <b>Xabarni yuborish</b>\n\n${escapeHtml(text)}\n\nTasdiqlasangiz, barcha foydalanuvchilarga sekin-asta yuboriladi.`,
    {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([
        [
          Markup.button.callback('✅ Ha, yubor', 'broadcast_confirm'),
          Markup.button.callback('❌ Bekor', 'broadcast_abort'),
        ],
      ]),
    }
  );
}

async function handleBroadcastText(ctx) {
  if (!isAdmin(ctx.from.id)) return false;
  const draft = wizardState.get(ctx.from.id, FLOWS.BROADCAST);
  if (draft?.step !== 'compose') return false;
  const text = ctx.message.text?.trim() || '';
  if (text.length < 2) {
    await ctx.reply('Xabar juda qisqa. Matnni yozing yoki bekor qiling.');
    return true;
  }
  await previewBroadcast(ctx, text);
  return true;
}

function registerAdmin(bot) {
  bot.action('admin_refresh_stats', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('Faqat admin uchun', { show_alert: true });
    try {
      await ctx.answerCbQuery('🔄 Yangilash jarayonda...');
      const stats = await collectAdminStats();
      await ctx.editMessageText(formatAdminPanel(stats), {
        parse_mode: 'HTML',
        reply_markup: getAdminPanelMarkup().reply_markup,
      });
    } catch (err) {
      console.error('[admin.refresh]', err.message);
      await ctx.answerCbQuery('Yangilashda xatolik', { show_alert: true });
    }
  });

  bot.action('admin_broadcast', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('Faqat admin uchun', { show_alert: true });
    try {
      await ctx.answerCbQuery();
      wizardState.set(ctx.from.id, FLOWS.BROADCAST, { step: 'compose' });
      await ctx.reply(
        '📢 <b>Broadcast</b>\n\nXabarni shu yerga yozing. Yuborishdan oldin tasdiqlaysiz.\n\nYoki: /broadcast_send matn',
        {
          parse_mode: 'HTML',
          ...Markup.inlineKeyboard([[Markup.button.callback('❌ Bekor qilish', 'broadcast_abort')]]),
        }
      );
    } catch (err) {
      console.error('[admin.broadcast]', err.message);
      await ctx.answerCbQuery('Xatolik');
    }
  });

  bot.command('broadcast_send', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const text = ctx.message.text.replace(/^\/broadcast_send(@\w+)?\s*/i, '').trim();
    if (!text) return ctx.reply('Foydalanish: /broadcast_send &lt;matn&gt;', { parse_mode: 'HTML' });
    await previewBroadcast(ctx, text);
  });

  bot.action('broadcast_abort', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery();
    wizardState.clear(ctx.from.id, FLOWS.BROADCAST);
    await ctx.answerCbQuery('Bekor');
    await ctx.editMessageText('Broadcast bekor qilindi.').catch(() => {});
  });

  bot.action('broadcast_confirm', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery();
    const draft = wizardState.get(ctx.from.id, FLOWS.BROADCAST);
    const text = draft?.text;
    if (!text) return ctx.answerCbQuery('Matn topilmadi', { show_alert: true });
    wizardState.clear(ctx.from.id, FLOWS.BROADCAST);
    await ctx.answerCbQuery('Yuborilmoqda...');
    await ctx.editMessageText('📢 Yuborilmoqda...').catch(() => {});
    try {
      const ids = await listUserIds();
      const result = await deliverBroadcast(
        ids,
        (id) => ctx.telegram.sendMessage(id, text),
        { delayMs: BROADCAST_DELAY_MS }
      );
      await ctx.reply(
        `✅ Broadcast tugadi.\nYuborildi: <b>${result.delivered}</b>\nYetmadi: <b>${result.failed}</b>\nJami: ${result.total}`,
        { parse_mode: 'HTML' }
      );
    } catch (err) {
      console.error('[broadcast]', err.message);
      if (isDbUnreachable(err)) return replyDbUnavailable(ctx);
      await ctx.reply('Broadcast yuborishda xatolik.');
    }
  });
}

module.exports = { registerAdmin, showAdmin, handleBroadcastText };

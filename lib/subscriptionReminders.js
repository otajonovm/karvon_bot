const { getSupabase } = require('./supabase');
const { Markup } = require('telegraf');
const { paymentPlanLabel, ADMIN_CHAT_ID, ADMIN_HOURS, formatMoney } = require('./subscriptions');
const { getAdminIds } = require('../config/constants');

const DAY_MS = 24 * 60 * 60 * 1000;

async function sendSafe(telegram, chatId, text, extra = {}) {
  try {
    await telegram.sendMessage(chatId, text, { parse_mode: 'HTML', ...extra });
    return true;
  } catch (err) {
    console.warn('[reminders] send', chatId, err.message);
    return false;
  }
}

async function processSubscriptionReminders(telegram) {
  const supabase = getSupabase();
  const now = Date.now();

  const { data: users, error } = await supabase
    .from('users')
    .select(
      'id, subscription_plan, subscription_expires_at, reminder_3d_sent, reminder_1d_sent, reminder_expired_sent'
    )
    .neq('subscription_plan', 'free')
    .not('subscription_expires_at', 'is', null)
    .limit(500);

  if (error) {
    if (/reminder_|column/i.test(error.message)) return;
    console.warn('[reminders] users:', error.message);
    return;
  }

  for (const u of users || []) {
    const exp = new Date(u.subscription_expires_at).getTime();
    const left = exp - now;
    const plan = paymentPlanLabel(u.subscription_plan);
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('🔄 Uzaytirish', 'pay_open_tariffs')],
    ]);

    try {
      if (left > 2 * DAY_MS && left <= 3 * DAY_MS && !u.reminder_3d_sent) {
        const ok = await sendSafe(
          telegram,
          u.id,
          `⏰ <b>${plan}</b> muddati 3 kundan keyin tugaydi.\nDavom etish uchun uzaytiring.`,
          kb
        );
        if (ok) {
          await supabase.from('users').update({ reminder_3d_sent: true }).eq('id', u.id);
        }
      } else if (left > 0 && left <= DAY_MS && !u.reminder_1d_sent) {
        const ok = await sendSafe(
          telegram,
          u.id,
          `⏰ <b>${plan}</b> muddati 1 kundan keyin tugaydi.\nUzaytirishni unutmang!`,
          kb
        );
        if (ok) {
          await supabase.from('users').update({ reminder_1d_sent: true }).eq('id', u.id);
        }
      } else if (left <= 0 && !u.reminder_expired_sent) {
        const ok = await sendSafe(
          telegram,
          u.id,
          `❌ <b>${plan}</b> muddati tugadi.\nYana e'lon berish uchun tarifni yangilang.`,
          kb
        );
        if (ok) {
          await supabase
            .from('users')
            .update({
              reminder_expired_sent: true,
              subscription_plan: 'free',
            })
            .eq('id', u.id);
        }
      }
    } catch (err) {
      console.warn('[reminders] user', u.id, err.message);
    }
  }
}

async function processPaymentOps(telegram) {
  const supabase = getSupabase();
  const now = Date.now();

  // Expire awaiting > 24h
  try {
    await supabase
      .from('payments')
      .update({ status: 'expired' })
      .eq('status', 'awaiting_receipt')
      .lt('expires_at', new Date().toISOString());
  } catch (err) {
    console.warn('[paymentOps] expire:', err.message);
  }

  const { data: pending, error } = await supabase
    .from('payments')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(50);

  if (error) {
    console.warn('[paymentOps] pending:', error.message);
    return;
  }

  const adminIds = getAdminIds();
  for (const p of pending || []) {
    const ageMin = (now - new Date(p.created_at).getTime()) / 60000;
    try {
      if (ageMin >= 15 && !p.admin_reminded_at) {
        const text =
          `⚠️ <b>Pending to'lov 15+ daqiqa</b>\n` +
          `Kod: <code>${p.payment_code || p.id}</code>\n` +
          `Summa: ${formatMoney(p.amount_uzs)} so'm\n` +
          `User: ${p.user_id}\n` +
          `Ish vaqti: ${ADMIN_HOURS}`;
        for (const aid of adminIds) {
          await sendSafe(telegram, aid, text, {
            ...Markup.inlineKeyboard([
              [
                Markup.button.callback('✅', `approve_pay_${p.id}`),
                Markup.button.callback('❌', `reject_pay_${p.id}`),
              ],
            ]),
          });
        }
        await supabase
          .from('payments')
          .update({ admin_reminded_at: new Date().toISOString() })
          .eq('id', p.id);
      }

      if (ageMin >= 60 && !p.user_delay_notified_at) {
        const { ADMIN_USERNAME: adminUser } = require('./subscriptions');
        await sendSafe(
          telegram,
          p.user_id,
          `⏳ Kechikish uchun uzr — to'lovingiz navbatda.\n` +
            `Kod: <code>${p.payment_code || p.id}</code>\n` +
            `Admin: @${String(adminUser || 'admin').replace(/^@/, '')}\n` +
            `Ish vaqti: ${ADMIN_HOURS}`
        );
        await supabase
          .from('payments')
          .update({ user_delay_notified_at: new Date().toISOString() })
          .eq('id', p.id);
      }
    } catch (err) {
      console.warn('[paymentOps] item', p.id, err.message);
    }
  }
}

let reminderTimer = null;

function startSubscriptionLoops(telegram) {
  if (reminderTimer) return;
  if (!telegram) return;

  const tick = async () => {
    await processSubscriptionReminders(telegram);
    await processPaymentOps(telegram);
  };

  tick().catch((e) => console.error('[reminders] first:', e.message));
  reminderTimer = setInterval(() => {
    tick().catch((e) => console.error('[reminders] tick:', e.message));
  }, 5 * 60 * 1000);
  reminderTimer.unref?.();
  console.log('[reminders] subscription + payment ops loop (5 min)');
}

module.exports = {
  processSubscriptionReminders,
  processPaymentOps,
  startSubscriptionLoops,
};

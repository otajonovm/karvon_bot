const { getSupabase } = require('./supabase');
const { isPaymentConfigured, normalizeCard } = require('./validateEnv');
const { BROKER_TRIAL_DAYS } = require('../config/constants');

const PAYMENT_PLANS = {
  pro_weekly: {
    label: 'Haftalik PRO',
    amount: 19000,
    durationDays: 7,
  },
  pro_monthly: {
    label: 'Oylik PRO',
    amount: 49000,
    durationDays: 30,
  },
  single_order: {
    label: "Bittalik e'lon",
    amount: 5000,
    durationDays: 0,
  },
};

const REJECT_REASONS = {
  sum_low: 'Summa kam',
  unreadable: "Chek o'qilmadi",
  not_found: "To'lov topilmadi",
  other: 'Boshqa',
};

function getPaymentCard() {
  if (!isPaymentConfigured()) return null;
  return normalizeCard(process.env.PAYMENT_CARD);
}

function getPaymentCardHolder() {
  if (!isPaymentConfigured()) return null;
  return process.env.PAYMENT_CARD_HOLDER.trim();
}

const ADMIN_CHAT_ID =
  process.env.ADMIN_CHAT_ID || (process.env.ADMIN_IDS || '').split(',')[0].trim();
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_HOURS = process.env.ADMIN_HOURS || '09:00-23:00';

/** B14: Toshkent (Asia/Tashkent) kuni */
function todayTashkent(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** @deprecated alias — use todayTashkent */
function todayUtc() {
  return todayTashkent();
}

function isProActive(user) {
  return (
    user?.subscription_plan &&
    user.subscription_plan !== 'free' &&
    user.subscription_expires_at &&
    new Date(user.subscription_expires_at).getTime() > Date.now()
  );
}

function isTrialActive(user) {
  return user?.trial_expires_at && new Date(user.trial_expires_at).getTime() > Date.now();
}

function normalizeSubscriptionUser(user) {
  const today = todayTashkent();
  const count = user?.last_order_date === today ? Number(user.daily_orders_count) || 0 : 0;
  return {
    ...user,
    subscription_plan: user?.subscription_plan || 'free',
    daily_orders_count: count,
    last_order_date: today,
    single_order_credits: Number(user?.single_order_credits) || 0,
    is_pro: isProActive(user),
    is_trial: isTrialActive(user),
  };
}

async function getSubscriptionUser(userId) {
  const supabase = getSupabase();
  let { data, error } = await supabase
    .from('users')
    .select(
      'id, phone, role, subscription_plan, subscription_expires_at, daily_orders_count, last_order_date, single_order_credits, trial_expires_at, reminder_3d_sent, reminder_1d_sent, reminder_expired_sent'
    )
    .eq('id', userId)
    .maybeSingle();
  if (
    error &&
    /subscription_plan|subscription_expires_at|daily_orders_count|last_order_date|single_order_credits|trial_expires_at|reminder_|column/i.test(
      error.message
    )
  ) {
    const fallback = await supabase
      .from('users')
      .select('id, phone, role, subscription_plan, subscription_expires_at, daily_orders_count, last_order_date, single_order_credits')
      .eq('id', userId)
      .maybeSingle();
    data = fallback.data;
    error = fallback.error;
  }
  if (error) throw error;
  return normalizeSubscriptionUser(data);
}

function eligibility(user) {
  const normalized = normalizeSubscriptionUser(user);
  if (normalized.is_pro || normalized.single_order_credits > 0) {
    return { allowed: true, user: normalized, reason: 'paid' };
  }
  if (normalized.is_trial) {
    return { allowed: true, user: normalized, reason: 'trial' };
  }
  if (normalized.daily_orders_count < 1) {
    return { allowed: true, user: normalized, reason: 'free' };
  }
  return { allowed: false, user: normalized, reason: 'daily_limit' };
}

async function canPublishOrder(userId) {
  return eligibility(await getSubscriptionUser(userId));
}

/** Yangi broker uchun 3 kunlik sinov (bir marta) */
async function ensureBrokerTrial(userId) {
  if (BROKER_TRIAL_DAYS <= 0) return null;
  const supabase = getSupabase();
  const { data: user, error } = await supabase
    .from('users')
    .select('id, trial_expires_at, created_at')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!user) return null;
  if (user.trial_expires_at) return user.trial_expires_at;

  const expires = new Date(Date.now() + BROKER_TRIAL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { error: updErr } = await supabase
    .from('users')
    .update({ trial_expires_at: expires, updated_at: new Date().toISOString() })
    .eq('id', userId)
    .is('trial_expires_at', null);
  if (updErr && !/trial_expires_at|column/i.test(updErr.message)) throw updErr;
  return expires;
}

async function reserveOrderSlot(userId) {
  const supabase = getSupabase();
  try {
    const { data, error } = await supabase.rpc('consume_order_slot', {
      p_user_id: userId,
    });
    if (!error && data) {
      const row = Array.isArray(data) ? data[0] : data;
      return {
        allowed: Boolean(row?.allowed),
        reason: row?.reason || (row?.allowed ? 'free' : 'daily_limit'),
        reserved: Boolean(row?.allowed),
      };
    }
    if (error && !/consume_order_slot|function|does not exist/i.test(error.message)) {
      throw error;
    }
  } catch (err) {
    console.warn('[subscriptions] RPC fallback:', err.message);
  }

  const current = await getSubscriptionUser(userId);
  const result = eligibility(current);
  if (!result.allowed) return { ...result, reserved: false };

  const payload = {
    last_order_date: todayTashkent(),
    updated_at: new Date().toISOString(),
  };
  if (result.user.is_pro || result.reason === 'trial') {
    // unlimited during pro/trial
  } else if (result.user.single_order_credits > 0) {
    payload.single_order_credits = result.user.single_order_credits - 1;
  } else {
    payload.daily_orders_count = result.user.daily_orders_count + 1;
  }
  const { error } = await supabase.from('users').update(payload).eq('id', userId);
  if (error) throw error;
  return { allowed: true, reason: result.reason, reserved: true };
}

async function releaseOrderSlot(userId, reason) {
  if (!reason || reason === 'paid' || reason === 'trial') return;
  try {
    const user = await getSubscriptionUser(userId);
    const payload = { updated_at: new Date().toISOString() };
    if (reason === 'free') {
      payload.daily_orders_count = Math.max(0, user.daily_orders_count - 1);
    } else if (reason === 'single_order') {
      payload.single_order_credits = user.single_order_credits + 1;
    } else {
      return;
    }
    await getSupabase().from('users').update(payload).eq('id', userId);
  } catch (err) {
    console.error('[subscriptions] release slot:', err.message);
  }
}

function generatePaymentCode() {
  const n = Math.floor(10000 + Math.random() * 90000);
  return `KRV-${n}`;
}

async function createAwaitingPayment({ userId, plan, firstName, username }) {
  const config = PAYMENT_PLANS[plan];
  if (!config) throw new Error('Invalid payment plan');
  if (!isPaymentConfigured()) throw new Error('PAYMENT_NOT_CONFIGURED');

  const supabase = getSupabase();
  // Eski awaiting ni yopish
  await supabase
    .from('payments')
    .update({ status: 'cancelled', reviewed_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('status', 'awaiting_receipt');

  let code = generatePaymentCode();
  for (let i = 0; i < 5; i++) {
    const { data, error } = await supabase
      .from('payments')
      .insert({
        user_id: userId,
        plan,
        amount_uzs: config.amount,
        receipt_photo_id: null,
        payer_first_name: firstName || null,
        payer_username: username || null,
        status: 'awaiting_receipt',
        payment_code: code,
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      })
      .select()
      .single();
    if (!error) return data;
    if (/payment_code|duplicate|unique/i.test(error.message)) {
      code = generatePaymentCode();
      continue;
    }
    throw error;
  }
  throw new Error('payment_code_collision');
}

async function getAwaitingPayment(userId) {
  const { data, error } = await getSupabase()
    .from('payments')
    .select('*')
    .eq('user_id', userId)
    .eq('status', 'awaiting_receipt')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function cancelAwaitingPayment(userId) {
  const { data, error } = await getSupabase()
    .from('payments')
    .update({ status: 'cancelled', reviewed_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('status', 'awaiting_receipt')
    .select();
  if (error) throw error;
  return data || [];
}

async function attachReceipt({
  paymentId,
  fileId,
  fileUniqueId,
  kind,
  firstName,
  username,
}) {
  const supabase = getSupabase();
  const warnings = [];

  if (fileUniqueId) {
    const { data: dup } = await supabase
      .from('payments')
      .select('id, user_id, payment_code, status')
      .eq('receipt_file_unique_id', fileUniqueId)
      .neq('id', paymentId)
      .limit(5);
    if (dup?.length) {
      warnings.push('Bu rasm avval yuborilgan');
    }
  }

  const { data: existing } = await supabase
    .from('payments')
    .select('id, receipt_photo_id')
    .eq('id', paymentId)
    .maybeSingle();
  if (existing?.receipt_photo_id) {
    warnings.push('Bu kod uchun chek qayta yuborildi');
  }

  const { data, error } = await supabase
    .from('payments')
    .update({
      receipt_photo_id: fileId,
      receipt_file_unique_id: fileUniqueId || null,
      receipt_kind: kind || 'photo',
      payer_first_name: firstName || null,
      payer_username: username || null,
      status: 'pending',
    })
    .eq('id', paymentId)
    .in('status', ['awaiting_receipt', 'pending', 'rejected'])
    .select()
    .single();
  if (error) throw error;
  return { payment: data, warnings };
}

/** Legacy: to'g'ridan-to'g'ri pending yaratish */
async function createPayment({ userId, plan, receiptPhotoId, firstName, username }) {
  const awaiting = await createAwaitingPayment({ userId, plan, firstName, username });
  const { payment } = await attachReceipt({
    paymentId: awaiting.id,
    fileId: receiptPhotoId,
    kind: 'photo',
    firstName,
    username,
  });
  return payment;
}

async function getPayment(paymentId) {
  const { data, error } = await getSupabase()
    .from('payments')
    .select('*')
    .eq('id', paymentId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function listUserPayments(userId, limit = 10) {
  const { data, error } = await getSupabase()
    .from('payments')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

async function listPendingPayments(limit = 20) {
  const { data, error } = await getSupabase()
    .from('payments')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

async function storeAdminMessageRef(paymentId, chatId, messageId) {
  await getSupabase()
    .from('payments')
    .update({
      admin_message_chat_id: chatId,
      admin_message_id: messageId,
    })
    .eq('id', paymentId);
}

async function approvePayment(paymentId, adminId = null) {
  const supabase = getSupabase();
  try {
    const { data, error } = await supabase.rpc('approve_payment', {
      p_payment_id: paymentId,
      p_admin_id: adminId,
    });
    if (!error) {
      const payment = Array.isArray(data) ? data[0] : data;
      return payment
        ? { ok: true, payment }
        : { ok: false, reason: 'already_processed' };
    }
    if (!/approve_payment|function|does not exist|p_admin_id/i.test(error.message)) {
      throw error;
    }
    // Eski 1-arg RPC
    const retry = await supabase.rpc('approve_payment', { p_payment_id: paymentId });
    if (!retry.error) {
      const payment = Array.isArray(retry.data) ? retry.data[0] : retry.data;
      return payment
        ? { ok: true, payment }
        : { ok: false, reason: 'already_processed' };
    }
  } catch (err) {
    console.warn('[subscriptions] approve RPC fallback:', err.message);
  }

  const { data: payment, error: paymentError } = await supabase
    .from('payments')
    .update({
      status: 'approved',
      reviewed_by: adminId,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', paymentId)
    .eq('status', 'pending')
    .select()
    .maybeSingle();
  if (paymentError) throw paymentError;
  if (!payment) return { ok: false, reason: 'already_processed' };

  const now = new Date();
  const plan = PAYMENT_PLANS[payment.plan];
  const userPayload = {
    updated_at: now.toISOString(),
    reminder_3d_sent: false,
    reminder_1d_sent: false,
    reminder_expired_sent: false,
  };
  if (payment.plan === 'single_order') {
    const user = await getSubscriptionUser(payment.user_id);
    userPayload.single_order_credits = user.single_order_credits + 1;
  } else {
    const user = await getSubscriptionUser(payment.user_id);
    let base = now.getTime();
    if (user.subscription_expires_at) {
      const prev = new Date(user.subscription_expires_at).getTime();
      if (prev > base) base = prev;
    }
    userPayload.subscription_plan = payment.plan;
    userPayload.subscription_expires_at = new Date(
      base + plan.durationDays * 24 * 60 * 60 * 1000
    ).toISOString();
  }
  const { error: userError } = await supabase
    .from('users')
    .update(userPayload)
    .eq('id', payment.user_id);
  if (userError) throw userError;
  return { ok: true, payment };
}

async function rejectPayment(paymentId, reason = null, adminId = null) {
  const { data, error } = await getSupabase()
    .from('payments')
    .update({
      status: 'rejected',
      reject_reason: reason,
      reviewed_by: adminId,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', paymentId)
    .eq('status', 'pending')
    .select()
    .maybeSingle();
  if (error) throw error;
  return data ? { ok: true, payment: data } : { ok: false, reason: 'already_processed' };
}

async function reopenForReceipt(paymentId) {
  const { data, error } = await getSupabase()
    .from('payments')
    .update({
      status: 'awaiting_receipt',
      reject_reason: null,
      reviewed_by: null,
      reviewed_at: null,
    })
    .eq('id', paymentId)
    .eq('status', 'rejected')
    .select()
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function expireStalePayments() {
  const { data, error } = await getSupabase()
    .from('payments')
    .update({ status: 'expired' })
    .eq('status', 'awaiting_receipt')
    .lt('expires_at', new Date().toISOString())
    .select('id');
  if (error && !/expires_at|column/i.test(error.message)) {
    console.warn('[subscriptions] expire:', error.message);
  }
  return data?.length || 0;
}

async function getRevenueStats() {
  const supabase = getSupabase();
  const sinceWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const sinceMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [weekRes, monthRes, rejectedRes] = await Promise.all([
    supabase
      .from('payments')
      .select('amount_uzs, plan')
      .eq('status', 'approved')
      .gte('created_at', sinceWeek),
    supabase
      .from('payments')
      .select('amount_uzs, plan')
      .eq('status', 'approved')
      .gte('created_at', sinceMonth),
    supabase
      .from('payments')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'rejected')
      .gte('created_at', sinceMonth),
  ]);

  const week = weekRes.data;
  const month = monthRes.data;
  const sum = (rows) => (rows || []).reduce((a, r) => a + Number(r.amount_uzs || 0), 0);
  const byPlan = (rows) => {
    const m = {};
    for (const r of rows || []) {
      m[r.plan] = (m[r.plan] || 0) + 1;
    }
    return m;
  };

  return {
    weekTotal: sum(week),
    monthTotal: sum(month),
    weekByPlan: byPlan(week),
    monthByPlan: byPlan(month),
    rejectedMonth: rejectedRes.count || 0,
  };
}

function paymentPlanLabel(plan) {
  return PAYMENT_PLANS[plan]?.label || plan || '—';
}

function formatMoney(amount) {
  return Number(amount || 0).toLocaleString('uz-UZ');
}

function subscriptionStatusText(user) {
  const u = normalizeSubscriptionUser(user);
  if (u.is_pro) {
    const until = new Date(u.subscription_expires_at).toLocaleDateString('uz-UZ', {
      timeZone: 'Asia/Tashkent',
    });
    return `Holatingiz: <b>${paymentPlanLabel(u.subscription_plan)}</b> (${until} gacha)`;
  }
  if (u.is_trial) {
    const until = new Date(u.trial_expires_at).toLocaleDateString('uz-UZ', {
      timeZone: 'Asia/Tashkent',
    });
    return `Holatingiz: <b>Sinov</b> (${until} gacha, cheksiz e'lon)`;
  }
  return `Holatingiz: <b>Bepul</b> (bugun ${u.daily_orders_count}/1 e'lon ishlatilgan)`;
}

// Orqaga moslik eksportlari
const PAYMENT_CARD = getPaymentCard();
const PAYMENT_CARD_HOLDER = getPaymentCardHolder();

module.exports = {
  PAYMENT_PLANS,
  REJECT_REASONS,
  PAYMENT_CARD,
  PAYMENT_CARD_HOLDER,
  ADMIN_CHAT_ID,
  ADMIN_USERNAME,
  ADMIN_HOURS,
  getPaymentCard,
  getPaymentCardHolder,
  todayUtc,
  todayTashkent,
  getSubscriptionUser,
  canPublishOrder,
  ensureBrokerTrial,
  reserveOrderSlot,
  releaseOrderSlot,
  createAwaitingPayment,
  getAwaitingPayment,
  cancelAwaitingPayment,
  attachReceipt,
  createPayment,
  getPayment,
  listUserPayments,
  listPendingPayments,
  storeAdminMessageRef,
  approvePayment,
  rejectPayment,
  reopenForReceipt,
  expireStalePayments,
  getRevenueStats,
  paymentPlanLabel,
  formatMoney,
  subscriptionStatusText,
  isPaymentConfigured,
};

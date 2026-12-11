const { getSupabase } = require('./supabase');
const { PHONE_REVEAL_LIMIT } = require('../config/constants');

async function countReveals(orderId) {
  const { count, error } = await getSupabase()
    .from('phone_reveals')
    .select('id', { count: 'exact', head: true })
    .eq('order_id', orderId);
  if (error) {
    if (/phone_reveals|relation|does not exist/i.test(error.message)) return 0;
    throw error;
  }
  return count || 0;
}

async function hasDriverRevealed(orderId, driverId) {
  const { data, error } = await getSupabase()
    .from('phone_reveals')
    .select('id')
    .eq('order_id', orderId)
    .eq('driver_id', driverId)
    .maybeSingle();
  if (error) {
    if (/phone_reveals|relation|does not exist/i.test(error.message)) return false;
    throw error;
  }
  return Boolean(data);
}

/**
 * @returns {{ ok: boolean, count: number, limit: number, already: boolean, warnNearLimit?: boolean, message?: string }}
 */
async function recordPhoneReveal(orderId, driverId) {
  const limit = PHONE_REVEAL_LIMIT;
  const already = await hasDriverRevealed(orderId, driverId);
  if (already) {
    const count = await countReveals(orderId);
    return { ok: true, count, limit, already: true };
  }

  const count = await countReveals(orderId);
  if (count >= limit) {
    return {
      ok: false,
      count,
      limit,
      already: false,
      message: "Bu yuk bo'yicha raqam ochish tugadi. Yuk band bo'lishi mumkin.",
    };
  }

  const { error } = await getSupabase().from('phone_reveals').insert({
    order_id: orderId,
    driver_id: driverId,
  });
  if (error) {
    if (/duplicate|unique/i.test(error.message)) {
      return { ok: true, count: count + 1, limit, already: true };
    }
    if (/phone_reveals|relation|does not exist/i.test(error.message)) {
      console.warn('[phoneReveals] jadval yo\'q — limit o\'chirilgan');
      return { ok: true, count: 0, limit, already: false };
    }
    throw error;
  }

  const newCount = count + 1;
  return {
    ok: true,
    count: newCount,
    limit,
    already: false,
    warnNearLimit: newCount >= limit,
  };
}

module.exports = {
  countReveals,
  hasDriverRevealed,
  recordPhoneReveal,
  PHONE_REVEAL_LIMIT,
};

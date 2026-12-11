const { getSupabase } = require('./supabase');
const { ROLES } = require('../config/constants');
const { upsertUserPhone, setUserRole } = require('./users');

async function getBrokerByUserId(userId) {
  const supabase = getSupabase();
  let result = await supabase
    .from('brokers')
    .select('user_id, phone, intro_seen')
    .eq('user_id', userId)
    .maybeSingle();

  if (result.error && /intro_seen|column/i.test(result.error.message)) {
    result = await supabase.from('brokers').select('user_id, phone').eq('user_id', userId).maybeSingle();
  }

  if (result.error && !/brokers|relation|schema/i.test(result.error.message)) throw result.error;
  return result.data;
}

async function markBrokerIntroSeen(userId) {
  const { error } = await getSupabase()
    .from('brokers')
    .update({ intro_seen: true, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  if (error && !/intro_seen|column/i.test(error.message)) {
    console.warn('[brokers] intro_seen:', error.message);
  }
}

async function shouldShowBrokerIntro(userId) {
  const broker = await getBrokerByUserId(userId);
  if (broker?.intro_seen) return false;
  const { count, error } = await getSupabase()
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('broker_user_id', userId);
  if (!error && count > 0) return false;
  return true;
}

async function ensureBroker(userId, phone) {
  await upsertUserPhone(userId, phone);
  await setUserRole(userId, ROLES.CLIENT);

  const supabase = getSupabase();
  const { error } = await supabase.from('brokers').upsert(
    {
      user_id: userId,
      phone,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );

  if (error && !/brokers|relation|schema/i.test(error.message)) throw error;

  try {
    const { ensureBrokerTrial } = require('./subscriptions');
    await ensureBrokerTrial(userId);
  } catch (err) {
    console.warn('[brokers] trial:', err.message);
  }
}

module.exports = { getBrokerByUserId, ensureBroker, markBrokerIntroSeen, shouldShowBrokerIntro };

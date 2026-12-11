const { getSupabase } = require('./supabase');
const { isLiveOrder } = require('./orderExpiry');
const { resolveOrderPrice } = require('./price');

async function listOwnActiveOrders(userId, limit = 10) {
  const { data, error } = await getSupabase()
    .from('orders')
    .select('*')
    .eq('broker_user_id', userId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(40);
  if (error) throw error;
  return (data || []).filter(isLiveOrder).slice(0, limit);
}

async function closeOwnOrder(userId, orderId) {
  const now = new Date().toISOString();
  let result = await getSupabase()
    .from('orders')
    .update({ status: 'expired', updated_at: now })
    .eq('id', orderId)
    .eq('broker_user_id', userId)
    .eq('status', 'active')
    .select('id')
    .maybeSingle();
  if (result.error && /updated_at|column/i.test(result.error.message)) {
    result = await getSupabase()
      .from('orders')
      .update({ status: 'expired' })
      .eq('id', orderId)
      .eq('broker_user_id', userId)
      .eq('status', 'active')
      .select('id')
      .maybeSingle();
  }
  if (result.error) throw result.error;
  return result.data;
}

async function updateOwnOrder(userId, orderId, fields) {
  const price = resolveOrderPrice({
    cargo_details: fields.cargo_details,
    price: fields.price,
    price_uzs: fields.price_uzs,
    price_text: fields.price_text,
  });
  const payload = {
    car_type: fields.truck_type,
    from_region: fields.from_region,
    to_region: fields.to_region,
    cargo_details: fields.cargo_details,
    price_text: price.price_text,
    updated_at: new Date().toISOString(),
  };
  if (price.price_uzs != null) payload.price_uzs = price.price_uzs;

  let result = await getSupabase()
    .from('orders')
    .update(payload)
    .eq('id', orderId)
    .eq('broker_user_id', userId)
    .select('*')
    .maybeSingle();

  if (result.error && /price_|updated_at|column/i.test(result.error.message)) {
    const slim = { ...payload };
    delete slim.price_uzs;
    delete slim.price_text;
    delete slim.updated_at;
    result = await getSupabase()
      .from('orders')
      .update(slim)
      .eq('id', orderId)
      .eq('broker_user_id', userId)
      .select('*')
      .maybeSingle();
  }
  if (result.error) throw result.error;
  return result.data;
}

module.exports = { listOwnActiveOrders, closeOwnOrder, updateOwnOrder };

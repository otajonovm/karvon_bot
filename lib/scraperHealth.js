const { getSupabase } = require('./supabase');

const STALE_MS = 3 * 60 * 1000;

function formatScraperStatus(seenAt, now = Date.now(), staleMs = STALE_MS) {
  if (!seenAt) return "⚪️ Ma'lumot yo'q";
  const age = now - new Date(seenAt).getTime();
  if (!Number.isFinite(age)) return "⚪️ Ma'lumot yo'q";
  if (age >= 0 && age <= staleMs) return '🟢 Ishlamoqda';
  const min = Math.max(1, Math.round(Math.abs(age) / 60000));
  return `🔴 Signal yo'q (${min} daqiqa)`;
}

async function touchScraperHeartbeat(detail) {
  try {
    const { error } = await getSupabase().from('service_heartbeats').upsert(
      {
        service: 'scraper',
        seen_at: new Date().toISOString(),
        detail: detail || null,
      },
      { onConflict: 'service' }
    );
    if (error && !/service_heartbeats|relation|schema/i.test(error.message)) {
      console.error('[scraper] heartbeat:', error.message);
    }
  } catch (err) {
    console.error('[scraper] heartbeat:', err.message);
  }
}

async function readScraperStatusLabel(now = Date.now()) {
  try {
    const { data, error } = await getSupabase()
      .from('service_heartbeats')
      .select('seen_at')
      .eq('service', 'scraper')
      .maybeSingle();
    if (error) {
      if (/service_heartbeats|relation|schema/i.test(error.message)) return "⚪️ Ma'lumot yo'q";
      return '🔴 Offline';
    }
    if (data?.seen_at) return formatScraperStatus(data.seen_at, now);
  } catch {
    return '🔴 Offline';
  }

  try {
    const { checkUserbot } = require('./healthCheck');
    if (checkUserbot().connected) return '🟢 Ishlamoqda';
  } catch {
    /* scraper alohida jarayon */
  }
  return "⚪️ Ma'lumot yo'q";
}

module.exports = {
  STALE_MS,
  formatScraperStatus,
  touchScraperHeartbeat,
  readScraperStatusLabel,
};

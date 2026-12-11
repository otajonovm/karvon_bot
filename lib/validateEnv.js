const REQUIRED = [
  'BOT_TOKEN',
  'API_ID',
  'API_HASH',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_KEY',
  'CARGO_GROUPS',
];

const PLACEHOLDER_CARDS = new Set([
  '8600000000000000',
  '8600 0000 0000 0000',
  '0000000000000000',
]);

const PLACEHOLDER_HOLDERS = new Set([
  'ism familiya',
  'ismfamiliya',
  'your name',
  'admin',
]);

function hasSessionEnv() {
  const { loadSession } = require('./session');
  return Boolean(loadSession());
}

function normalizeCard(value) {
  return String(value || '').replace(/\s+/g, '');
}

function isPaymentConfigured() {
  const card = process.env.PAYMENT_CARD?.trim();
  const holder = process.env.PAYMENT_CARD_HOLDER?.trim();
  if (!card || !holder) return false;
  const digits = normalizeCard(card);
  if (!/^\d{16}$/.test(digits)) return false;
  if (PLACEHOLDER_CARDS.has(digits) || PLACEHOLDER_CARDS.has(card)) return false;
  if (PLACEHOLDER_HOLDERS.has(holder.toLowerCase())) return false;
  return true;
}

function validatePaymentEnv() {
  const errors = [];
  const card = process.env.PAYMENT_CARD?.trim();
  const holder = process.env.PAYMENT_CARD_HOLDER?.trim();

  if (!card) errors.push('PAYMENT_CARD');
  else if (!/^\d{16}$/.test(normalizeCard(card)) || PLACEHOLDER_CARDS.has(normalizeCard(card))) {
    errors.push('PAYMENT_CARD (haqiqiy 16 raqam, placeholder emas)');
  }

  if (!holder) errors.push('PAYMENT_CARD_HOLDER');
  else if (PLACEHOLDER_HOLDERS.has(holder.toLowerCase())) {
    errors.push('PAYMENT_CARD_HOLDER (placeholder emas)');
  }

  return errors;
}

function validateEnv({ requireSession = false, requirePayment = false } = {}) {
  const missing = REQUIRED.filter((key) => !process.env[key]?.trim());

  // Orqaga moslik: faqat SUPABASE_KEY bo'lsa — SERVICE_KEY sifatida qabul (lekin ogohlantirish)
  if (!process.env.SUPABASE_SERVICE_KEY?.trim() && process.env.SUPABASE_KEY?.trim()) {
    console.warn(
      '[karvon] ⚠️ SUPABASE_SERVICE_KEY yo\'q — vaqtincha SUPABASE_KEY ishlatiladi. A2 uchun service_role qo\'ying.'
    );
    process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_KEY.trim();
  }

  if (!process.env.GEMINI_API_KEY?.trim() && !process.env.DEEPSEEK_API_KEY?.trim()) {
    missing.push('DEEPSEEK_API_KEY (yoki GEMINI_API_KEY)');
  }

  if (requireSession && !hasSessionEnv()) {
    missing.push('TELEGRAM_SESSION yoki TELEGRAM_SESSION_B64');
  }

  if (requirePayment) {
    missing.push(...validatePaymentEnv());
  } else if (!isPaymentConfigured()) {
    console.warn(
      '[karvon] ⚠️ PAYMENT_CARD / PAYMENT_CARD_HOLDER sozlanmagan — to\'lov bo\'limi yopiq (A8).'
    );
  }

  return missing;
}

function printEnvHelp(missing) {
  console.error('\n[karvon] ❌ Environment variables topilmadi yoki noto\'g\'ri:');
  for (const key of missing) {
    console.error(`       • ${key}`);
  }
  console.error('\n[karvon] DigitalOcean da to\'ldirish:');
  console.error('       Apps → karvon-bot → Settings → App-Level Environment Variables');
  console.error('       Session (tavsiya): TELEGRAM_SESSION_B64');
  console.error('       Majburiy: SUPABASE_SERVICE_KEY, PAYMENT_CARD, PAYMENT_CARD_HOLDER');
  console.error('       Lokal: node scripts/print-session-for-do.js');
  console.error('       Tekshiruv: node scripts/do-env-check.js\n');
}

module.exports = {
  validateEnv,
  printEnvHelp,
  hasSessionEnv,
  isPaymentConfigured,
  validatePaymentEnv,
  normalizeCard,
};

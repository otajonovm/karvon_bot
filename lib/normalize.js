const { CAR_TYPES, CANONICAL_CITIES, UNKNOWN_CAR_TYPE, isStrictFilters } = require('../config/constants');

/** Barcha shahar/qishloq/tuman → 14 ta hudud */
const REGION_ALIASES = {
  // ── Toshkent ──────────────────────────────────────────────
  toshkent: 'Toshkent',
  tashkent: 'Toshkent',
  ташкент: 'Toshkent',
  qibray: 'Toshkent',
  gazalkent: 'Toshkent',
  xonobod: 'Toshkent',
  chirchiq: 'Toshkent',
  angren: 'Toshkent',
  olmaliq: 'Toshkent',
  bekobod: 'Toshkent',
  zangiota: 'Toshkent',
  yangiyol: 'Toshkent',
  qibray: 'Toshkent',

  // ── Farg'ona ──────────────────────────────────────────────
  fargona: "Farg'ona",
  "farg'ona": "Farg'ona",
  фергана: "Farg'ona",
  vodiy: "Farg'ona",
  qoqon: "Farg'ona",
  "qo'qon": "Farg'ona",
  kokand: "Farg'ona",
  margilon: "Farg'ona",
  margilan: "Farg'ona",
  "marg'ilon": "Farg'ona",
  rishton: "Farg'ona",
  quva: "Farg'ona",
  quvasoy: "Farg'ona",
  gurlan: "Farg'ona",
  oltiariq: "Farg'ona",
  "o'ltiariq": "Farg'ona",
  oltiariq: "Farg'ona",
  bogdod: "Farg'ona",
  "bog'dod": "Farg'ona",
  uchkoprik: "Farg'ona",
  "uchko'prik": "Farg'ona",
  beshariq: "Farg'ona",
  dangara: "Farg'ona",
  sox: "Farg'ona",
  yaypan: "Farg'ona",

  // ── Andijon ───────────────────────────────────────────────
  andijon: 'Andijon',
  andijan: 'Andijon',
  андижан: 'Andijon',
  asaka: 'Andijon',
  shahrixon: 'Andijon',
  kurgantepa: 'Andijon',
  xojaobot: 'Andijon',
  "xo'jaobod": 'Andijon',
  xojaobod: 'Andijon',
  boz: 'Andijon',
  "bo'z": 'Andijon',
  marhamat: 'Andijon',
  qorasuv: 'Andijon',
  paxtaobod: 'Andijon',
  ulugnar: 'Andijon',
  izboskan: 'Andijon',
  xonobodandijon: 'Andijon',
  mingbuloq: 'Andijon',
  torakorgon: 'Andijon',
  "to'raqorg'on": 'Andijon',
  jalaquduq: 'Andijon',

  // ── Namangan ──────────────────────────────────────────────
  namangan: 'Namangan',
  namagan: 'Namangan',
  chust: 'Namangan',
  pop: 'Namangan',
  toshloq: 'Namangan',
  uchkurgan: 'Namangan',
  kosonsoy: 'Namangan',
  turakurgon: 'Namangan',
  "to'raqo'rg'on": 'Namangan',
  uychi: 'Namangan',
  chartak: 'Namangan',
  mingbuloq_nam: 'Namangan',
  norin: 'Namangan',

  // ── Samarqand ─────────────────────────────────────────────
  samarqand: 'Samarqand',
  samarkand: 'Samarqand',
  самарканд: 'Samarqand',
  kattaqorgon: 'Samarqand',
  "kattaqo'rg'on": 'Samarqand',
  urgut: 'Samarqand',
  tayloq: 'Samarqand',
  oqdaryo: 'Samarqand',
  pastdargom: 'Samarqand',
  "pastdarg'om": 'Samarqand',
  nurobod: 'Samarqand',
  koshrabot: 'Samarqand',
  ishtixon: 'Samarqand',
  bulungur: 'Samarqand',

  // ── Buxoro ────────────────────────────────────────────────
  buxoro: 'Buxoro',
  bukhara: 'Buxoro',
  buhoro: 'Buxoro',
  kogon: 'Buxoro',
  konimex: 'Buxoro',
  gazli: 'Buxoro',
  qorovulbozor: 'Buxoro',
  shofirkon: 'Buxoro',
  vobkent: 'Buxoro',
  romitan: 'Buxoro',
  jondor: 'Buxoro',

  // ── Qashqadaryo ───────────────────────────────────────────
  qashqadaryo: 'Qashqadaryo',
  kashkadarya: 'Qashqadaryo',
  qarshi: 'Qashqadaryo',
  shahrisabz: 'Qashqadaryo',
  shahrisabz: 'Qashqadaryo',
  kitob: 'Qashqadaryo',
  guzor: 'Qashqadaryo',
  "g'uzor": 'Qashqadaryo',
  koson: 'Qashqadaryo',
  nishon: 'Qashqadaryo',
  muborak: 'Qashqadaryo',
  chiroqchi: 'Qashqadaryo',
  yakkabog: 'Qashqadaryo',
  "yakkabog'": 'Qashqadaryo',
  kamashi: 'Qashqadaryo',
  voha: 'Qashqadaryo',
  guzar: 'Qashqadaryo',

  // ── Navoiy ────────────────────────────────────────────────
  navoi: 'Navoiy',
  navoiy: 'Navoiy',
  zarafshon: 'Navoiy',
  uchquduq: 'Navoiy',
  gazgan: 'Navoiy',
  qiziltepa: 'Navoiy',
  karmana: 'Navoiy',
  nurata: 'Navoiy',

  // ── Jizzax ────────────────────────────────────────────────
  jizzax: 'Jizzax',
  jizax: 'Jizzax',
  dustlik: 'Jizzax',
  zomin: 'Jizzax',
  gallaorol: 'Jizzax',
  paxtakor: 'Jizzax',

  // ── Sirdaryo ──────────────────────────────────────────────
  sirdaryo: 'Sirdaryo',
  guliston: 'Sirdaryo',
  yangiyer: 'Sirdaryo',
  baxt: 'Sirdaryo',
  sirdaryo_sh: 'Sirdaryo',

  // ── Xorazm ────────────────────────────────────────────────
  xorazm: 'Xorazm',
  xorezm: 'Xorazm',
  urgench: 'Xorazm',
  urganch: 'Xorazm',
  xiva: 'Xorazm',
  hazorasp: 'Xorazm',
  shovot: 'Xorazm',
  gurlan_xor: 'Xorazm',

  // ── Qoraqalpog'iston ──────────────────────────────────────
  nukus: "Qoraqalpog'iston",
  qoraqalpogiston: "Qoraqalpog'iston",
  "qoraqalpog'iston": "Qoraqalpog'iston",
  qoraqalpoq: "Qoraqalpog'iston",
  "qo'ng'irot": "Qoraqalpog'iston",
  qongirot: "Qoraqalpog'iston",
  moynoq: "Qoraqalpog'iston",
  chimboy: "Qoraqalpog'iston",

  // ── Surxondaryo ───────────────────────────────────────────
  surxondaryo: 'Surxondaryo',
  surxandar: 'Surxondaryo',
  termiz: 'Surxondaryo',
  denov: 'Surxondaryo',
  denau: 'Surxondaryo',
  sherobod: 'Surxondaryo',
  shorchi: 'Surxondaryo',
  "sho'rchi": 'Surxondaryo',
  boysun: 'Surxondaryo',
  sariosiyo: 'Surxondaryo',
  uzun: 'Surxondaryo',
  qumqo: 'Surxondaryo',
  angor: 'Surxondaryo',
  jarqo: 'Surxondaryo',
  muzrabot: 'Surxondaryo',
};

const CAR_ALIASES = {
  'labo/damas': 'Labo/Damas',
  labo: 'Labo/Damas',
  damas: 'Labo/Damas',
  лабо: 'Labo/Damas',
  gazel: 'Gazel',
  gazelle: 'Gazel',
  газель: 'Gazel',
  isuzu: 'Isuzu',
  исузу: 'Isuzu',
  fura: 'Fura',
  фура: 'Fura',
  tir: 'Fura',
  korsatilmagan: UNKNOWN_CAR_TYPE,
  "ko'rsatilmagan": UNKNOWN_CAR_TYPE,
};

function normKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[''`ʻʼ\u02BC\u2018\u2019]/g, '')
    .replace(/\s+/g, '');
}

function normalizeRegion(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (CANONICAL_CITIES.includes(raw)) return raw;

  const key = normKey(raw);
  if (REGION_ALIASES[key]) return REGION_ALIASES[key];

  const found = CANONICAL_CITIES.find((c) => normKey(c) === key);
  if (found) return found;

  // Qisman moslik: faqat key ichida alias (alias.includes(key) chalkashlik beradi)
  let best = null;
  for (const [alias, city] of Object.entries(REGION_ALIASES)) {
    if (alias.length >= 4 && key.includes(alias)) {
      if (!best || alias.length > best.alias.length) {
        best = { alias, city };
      }
    }
  }
  if (best) return best.city;

  return null;
}

/** Matndan telefon raqamini topish (normalize qattiq rejimda yordamchi) */
function extractPhoneFromText(text) {
  if (!text) return null;
  const patterns = [
    /\+998[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/g,
    /\b998[\s-]?\d{9}\b/g,
    /\b9\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/g,
    /\b9\d{8}\b/g,
  ];
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m?.[0]) {
      const phone = normalizePhone(m[0]);
      if (phone) return phone;
    }
  }
  return null;
}

function normalizeRegionLenient(value) {
  const canonical = normalizeRegion(value);
  if (canonical) return canonical;
  const raw = String(value || '').trim();
  if (raw.length >= 2) return raw.slice(0, 40);
  return null;
}

function normalizeCarType(value) {
  if (!value) return null;
  const raw = String(value).trim();
  if (CAR_TYPES.includes(raw)) return raw;

  const key = normKey(raw);
  if (CAR_ALIASES[key]) return CAR_ALIASES[key];

  if (/labo|damas|лабо/i.test(raw)) return 'Labo/Damas';
  if (/gazel|газел/i.test(raw)) return 'Gazel';
  if (/isuzu|исузу/i.test(raw)) return 'Isuzu';
  if (/fura|фура|tir|tent|тент|kamaz|камаз|chakman|чакман|ref|реф/i.test(raw)) return 'Fura';
  if (/korsatilmagan|noma.?lum|unknown|any/i.test(raw)) return UNKNOWN_CAR_TYPE;

  return null;
}

function normalizePhone(value) {
  if (!value) return null;
  let phone = String(value).replace(/[^\d+]/g, '');
  if (phone.startsWith('998') && !phone.startsWith('+')) phone = `+${phone}`;
  if (phone.startsWith('8') && phone.length === 10) phone = `+998${phone.slice(1)}`;
  if (/^\d{9}$/.test(phone)) phone = `+998${phone}`;
  if (/^[7-9]\d{8}$/.test(phone.replace(/^\+998/, ''))) {
    phone = phone.startsWith('+') ? phone : `+998${phone.replace(/^\+/, '')}`;
  }
  if (!phone.startsWith('+') && phone.length >= 9) phone = `+${phone}`;
  return phone.length >= 10 ? phone : null;
}

function phoneToTel(value) {
  const phone = normalizePhone(value);
  if (!phone) return null;
  // Telegram Bot API tel:+998... ni noto'g'ri parse qiladi (+998 = port)
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 9 ? `tel:${digits}` : null;
}

function extractPrice(cargoDetails) {
  if (!cargoDetails) return 'Kelishiladi';
  const patterns = [
    /(\d+[\d.,]*\s*(?:mln|млн|million))/i,
    /(\d+[\d.,]*\s*(?:so'?m|сум|sum|сўм))/i,
    /(?:💰|narx)[:\s]*([^\n,]+)/i,
  ];
  for (const pattern of patterns) {
    const match = cargoDetails.match(pattern);
    if (match) return match[1].trim();
  }
  return 'Kelishiladi';
}

function buildRoute(from, to) {
  return `${from}-${to}`;
}

function reverseRoute(route) {
  const [from, to] = route.split('-');
  if (!from || !to) return null;
  return `${to}-${from}`;
}

function normalizeParsedOrder(parsed) {
  if (!parsed) return null;

  const strict = isStrictFilters();
  const cargo_details = String(parsed.cargo_details || parsed.raw_text || '').trim() || "Yuk tavsifi ko'rsatilmagan";
  const regionFn = strict ? normalizeRegion : normalizeRegionLenient;

  let from_region = regionFn(parsed.from_region);
  let to_region = regionFn(parsed.to_region);
  let car_type = normalizeCarType(parsed.car_type);
  let phone_number = normalizePhone(parsed.phone_number) || extractPhoneFromText(cargo_details);

  if (!strict) {
    if (!car_type) car_type = UNKNOWN_CAR_TYPE;
    if (!to_region && from_region) to_region = 'Belgilanmagan';
    if (!from_region && to_region) from_region = 'Belgilanmagan';
    if (!phone_number) phone_number = extractPhoneFromText(String(parsed.from_region || '') + String(parsed.to_region || ''));
  } else if (!car_type) {
    car_type = UNKNOWN_CAR_TYPE;
  }

  if (!from_region || !to_region || !car_type || !phone_number) {
    console.error('[normalize] Invalid fields:', {
      raw_from: parsed.from_region,
      raw_to: parsed.to_region,
      from_region,
      to_region,
      car_type,
      phone_number,
      strict,
    });
    return null;
  }

  if (strict && from_region === to_region) return null;

  return { from_region, to_region, car_type, cargo_details, phone_number };
}

module.exports = {
  normalizeRegion,
  normalizeCarType,
  normalizePhone,
  phoneToTel,
  extractPrice,
  buildRoute,
  reverseRoute,
  normalizeParsedOrder,
  extractPhoneFromText,
};

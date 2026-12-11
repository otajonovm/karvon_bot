const { normalizeRegion, normalizePhone, normalizeParsedOrder } = require('./normalize');
const { UNKNOWN_CAR_TYPE } = require('../config/constants');

const PLACE_CHARS = "A-Za-zА-Яа-яЁёӢӣҒғҚқЎўҲҳO'o''ʻ`";

/** Shahar/qishloq/tuman → 14 ta hudud */
const PLACE_TO_CITY = {
  // ── Toshkent ──────────────────────────────────────────────
  toshkent: 'Toshkent',
  tashkent: 'Toshkent',
  ташкент: 'Toshkent',
  angren: 'Toshkent',
  qibray: 'Toshkent',
  chirchiq: 'Toshkent',
  olmaliq: 'Toshkent',
  gazalkent: 'Toshkent',
  yangiyo: 'Toshkent',
  bekobod: 'Toshkent',
  zangiota: 'Toshkent',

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
  gurlan: "Farg'ona",
  quva: "Farg'ona",
  oltiariq: "Farg'ona",
  "o'ltiariq": "Farg'ona",
  bogdod: "Farg'ona",
  "bog'dod": "Farg'ona",
  uchkoprik: "Farg'ona",
  "uchko'prik": "Farg'ona",
  beshariq: "Farg'ona",

  // ── Andijon ───────────────────────────────────────────────
  andijon: 'Andijon',
  andijan: 'Andijon',
  андижан: 'Andijon',
  asaka: 'Andijon',
  shahrixon: 'Andijon',
  kurgantepa: 'Andijon',
  "xo'jaobod": 'Andijon',
  xojaobod: 'Andijon',
  "bo'z": 'Andijon',
  marhamat: 'Andijon',
  qorasuv: 'Andijon',
  paxtaobod: 'Andijon',
  jalaquduq: 'Andijon',

  // ── Namangan ──────────────────────────────────────────────
  namangan: 'Namangan',
  namagan: 'Namangan',
  chust: 'Namangan',
  pop: 'Namangan',
  uchkurgan: 'Namangan',
  kosonsoy: 'Namangan',
  "to'raqo'rg'on": 'Namangan',
  uychi: 'Namangan',
  chartak: 'Namangan',
  norin: 'Namangan',

  // ── Samarqand ─────────────────────────────────────────────
  samarqand: 'Samarqand',
  samarkand: 'Samarqand',
  самарканд: 'Samarqand',
  kattaqorgon: 'Samarqand',
  "kattaqo'rg'on": 'Samarqand',
  urgut: 'Samarqand',
  tayloq: 'Samarqand',
  toyloq: 'Samarqand',
  oqdaryo: 'Samarqand',
  pastdargom: 'Samarqand',
  "pastdarg'om": 'Samarqand',
  ishtixon: 'Samarqand',
  bulungur: 'Samarqand',
  nurobod: 'Samarqand',

  // ── Buxoro ────────────────────────────────────────────────
  buxoro: 'Buxoro',
  bukhara: 'Buxoro',
  buhoro: 'Buxoro',
  kogon: 'Buxoro',
  konimex: 'Buxoro',
  shofirkon: 'Buxoro',
  romitan: 'Buxoro',
  vobkent: 'Buxoro',

  // ── Qashqadaryo ───────────────────────────────────────────
  qashqadaryo: 'Qashqadaryo',
  qarshi: 'Qashqadaryo',
  shahrisabz: 'Qashqadaryo',
  kitob: 'Qashqadaryo',
  guzor: 'Qashqadaryo',
  "g'uzor": 'Qashqadaryo',
  koson: 'Qashqadaryo',
  nishon: 'Qashqadaryo',
  muborak: 'Qashqadaryo',
  chiroqchi: 'Qashqadaryo',

  // ── Navoiy ────────────────────────────────────────────────
  navoi: 'Navoiy',
  navoiy: 'Navoiy',
  zarafshon: 'Navoiy',
  uchquduq: 'Navoiy',
  qiziltepa: 'Navoiy',
  karmana: 'Navoiy',

  // ── Jizzax ────────────────────────────────────────────────
  jizzax: 'Jizzax',
  jizax: 'Jizzax',
  zomin: 'Jizzax',
  gallaorol: 'Jizzax',
  dustlik: 'Jizzax',

  // ── Sirdaryo ──────────────────────────────────────────────
  sirdaryo: 'Sirdaryo',
  guliston: 'Sirdaryo',
  yangiyer: 'Sirdaryo',
  baxt: 'Sirdaryo',

  // ── Xorazm ────────────────────────────────────────────────
  xorazm: 'Xorazm',
  xorezm: 'Xorazm',
  urganch: 'Xorazm',
  urgench: 'Xorazm',
  xiva: 'Xorazm',
  hazorasp: 'Xorazm',

  // ── Qoraqalpog'iston ──────────────────────────────────────
  nukus: "Qoraqalpog'iston",
  qoraqalpogiston: "Qoraqalpog'iston",
  "qoraqalpog'iston": "Qoraqalpog'iston",
  qoraqalpoq: "Qoraqalpog'iston",
  qongirot: "Qoraqalpog'iston",
  "qo'ng'irot": "Qoraqalpog'iston",
  moynoq: "Qoraqalpog'iston",

  // ── Surxondaryo ───────────────────────────────────────────
  surxondaryo: 'Surxondaryo',
  surxandar: 'Surxondaryo',
  termiz: 'Surxondaryo',
  denov: 'Surxondaryo',
  denau: 'Surxondaryo',
  sherobod: 'Surxondaryo',
  "sho'rchi": 'Surxondaryo',
  shorchi: 'Surxondaryo',
  boysun: 'Surxondaryo',
  sariosiyo: 'Surxondaryo',
  uzun: 'Surxondaryo',
  angor: 'Surxondaryo',
  muzrabot: 'Surxondaryo',
};

function normPlaceKey(word) {
  return String(word || '')
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BC\u0060ʻ]/g, "'")
    .replace(/[ьъ]/g, '')
    .replace(/\s+/g, '');
}

function mapPlace(word) {
  if (!word) return null;
  const key = normPlaceKey(word);
  if (PLACE_TO_CITY[key]) return PLACE_TO_CITY[key];
  return normalizeRegion(word);
}

function preprocessText(text) {
  return text
    .replace(/[\u2018\u2019\u02BC\u0060ʻ]/g, "'")
    .replace(/Ташкент/gi, 'Toshkent')
    .replace(/ТОШКЕНТ/gi, 'Toshkent')
    .replace(/Андижон/gi, 'Andijon')
    .replace(/Андижан/gi, 'Andijon')
    .replace(/Наманган/gi, 'Namangan')
    .replace(/Самарканд/gi, 'Samarqand')
    .replace(/САМАРКАНД/gi, 'Samarqand')
    .replace(/Бухоро/gi, 'Buxoro')
    .replace(/БУХОРО/gi, 'Buxoro')
    .replace(/Фергана/gi, "Farg'ona")
    .replace(/ФАРГОНА/gi, "Farg'ona")
    .replace(/Фаргона/gi, "Farg'ona")
    .replace(/КАШКАДАРЁ/gi, 'Qashqadaryo')
    .replace(/Кашкадар/gi, 'Qashqadaryo')
    .replace(/КАШКАДАР/gi, 'Qashqadaryo')
    .replace(/Сурхондар/gi, 'Surxondaryo')
    .replace(/СИРДАРЁ/gi, 'Sirdaryo')
    .replace(/Сирдар/gi, 'Sirdaryo')
    .replace(/Навоий/gi, 'Navoiy')
    .replace(/НАВОИ/gi, 'Navoiy')
    .replace(/Жиззах/gi, 'Jizzax')
    .replace(/Гулистон/gi, 'Guliston');
}

function extractPhone(text) {
  const m =
    text.match(/\+998[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/) ||
    text.match(/\b998[\s-]?\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/) ||
    text.match(/(?:tel|тел|📱|☎️)\s*:?\s*(\+?998?\d{9,12})/i) ||
    text.match(/\b([7-9]\d{8})\b/);

  if (!m) return null;
  return normalizePhone(m[1] || m[0]);
}

function extractCarType(text) {
  const t = text.toLowerCase();
  if (/labo|damas|лабо/i.test(t)) return 'Labo/Damas';
  if (/gazel|газел/i.test(t)) return 'Gazel';
  if (/isuzu|исузу/i.test(t)) return 'Isuzu';
  if (/fura|фура|tent|тент|ref\b|tir\b|chakman|чакман/i.test(t)) return 'Fura';
  return null;
}

function findPlacesInText(text) {
  const lower = preprocessText(text).toLowerCase();
  const found = [];

  for (const [place, city] of Object.entries(PLACE_TO_CITY)) {
    if (place.length < 3) continue;
    let idx = 0;
    while ((idx = lower.indexOf(place, idx)) >= 0) {
      found.push({ place, city, index: idx });
      idx += place.length;
    }
  }

  found.sort((a, b) => a.index - b.index);

  const unique = [];
  for (const f of found) {
    if (unique.length === 0 || unique[unique.length - 1].city !== f.city) {
      unique.push(f);
    }
    if (unique.length >= 2) break;
  }
  return unique;
}

function extractRouteEmoji(text) {
  const t = preprocessText(text);
  const fromM = t.match(/📍\s*:?\s*([^\n🏁🚚]+)/i);
  const toM = t.match(/🏁\s*:?\s*([^\n🚚📦]+)/i);
  if (!fromM || !toM) return null;
  const fromRaw = fromM[1].trim().split(/\s+/)[0];
  const toRaw = toM[1].trim().split(/\s+/)[0];
  const from = mapPlace(fromRaw) || mapPlace(fromM[1].trim());
  const to = mapPlace(toRaw) || mapPlace(toM[1].trim());
  if (from && to) return { from_region: from, to_region: to };
  return null;
}

function extractRoute(text) {
  const t = preprocessText(text);
  // Greedy + so'z chegarasi — lazy {1,24}? "Buxoro"ni "Bu" gacha qisqartirmasligi uchun
  const place = `[${PLACE_CHARS}][${PLACE_CHARS}\\s'-]{0,40}`;

  const emojiRoute = extractRouteEmoji(t);
  if (emojiRoute) return emojiRoute;

  // LORRY: KATTAQO'RG'ON -> FARG'ONA
  const arrow = t.match(
    new RegExp(`(?:^|[^${PLACE_CHARS}])(${place})\\s*(?:->|→|➡|➔)\\s*(${place})(?=$|[^${PLACE_CHARS}])`, 'i')
  );
  if (arrow) {
    const from = mapPlace(arrow[1].trim());
    const to = mapPlace(arrow[2].trim());
    if (from && to) return { from_region: from, to_region: to };
  }

  const danGa = t.match(
    new RegExp(`(${place})dan\\s+(${place})(?:ga|га)?(?=$|\\s|[,.!?]|[^${PLACE_CHARS}])`, 'i')
  );
  if (danGa) {
    const from = mapPlace(danGa[1].trim());
    const toWord = danGa[2].replace(/(ga|га)$/i, '').trim();
    const to = mapPlace(toWord);
    if (from && to) return { from_region: from, to_region: to };
  }

  // TOSHKENT - NAVOIY
  const dash = t.match(
    new RegExp(
      `(?:^|[^${PLACE_CHARS}])(${place})\\s*[-–—_]{1,3}\\s*(${place})(?=$|[^${PLACE_CHARS}])`,
      'i'
    )
  );
  if (dash) {
    const from = mapPlace(dash[1].trim());
    const to = mapPlace(dash[2].trim());
    if (from && to) return { from_region: from, to_region: to };
  }

  const places = findPlacesInText(t);
  if (places.length >= 2) {
    const from = places[0].city;
    const to = places[1].city;
    if (from !== to) return { from_region: from, to_region: to };
  }

  return null;
}

function parseWithRegex(text) {
  const { extractPhoneFromText } = require('./normalize');
  const phone_number = extractPhone(text) || extractPhoneFromText(text);
  const route = extractRoute(text);

  if (!phone_number || !route) return null;

  const car_type = extractCarType(text) || UNKNOWN_CAR_TYPE;

  return normalizeParsedOrder({
    from_region: route.from_region,
    to_region: route.to_region,
    car_type,
    cargo_details: text.replace(/\s+/g, ' ').trim().slice(0, 300),
    phone_number,
  });
}

module.exports = { parseWithRegex, extractPhone, extractCarType, extractRoute, preprocessText };

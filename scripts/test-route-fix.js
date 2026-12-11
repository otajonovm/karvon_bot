/** A3/A4 quick regression for extractRoute + normalizeRegion */
const { extractRoute } = require('../lib/regexParser');
const { normalizeRegion } = require('../lib/normalize');

const cases = [
  ['Toshkent - Buxoro', 'Toshkent', 'Buxoro'],
  ['Toshkent - Andijon', 'Toshkent', 'Andijon'],
  ['Toshkent → Qarshi', 'Toshkent', 'Qashqadaryo'],
  ['Toshkent - Termiz', 'Toshkent', 'Surxondaryo'],
  ['Toshkent - Navoiy', 'Toshkent', 'Navoiy'],
  ['Toshkent - Jizzax', 'Toshkent', 'Jizzax'],
  ['Toshkent - Xorazm', 'Toshkent', 'Xorazm'],
  ['Urganch - Nukus', 'Xorazm', "Qoraqalpog'iston"],
];

let fail = 0;
for (const [text, from, to] of cases) {
  const route = extractRoute(text);
  const ok = route && route.from_region === from && route.to_region === to;
  console.log(`${ok ? '✓' : '✗'} "${text}" → ${route ? `${route.from_region}→${route.to_region}` : 'null'} (expected ${from}→${to})`);
  if (!ok) fail++;
}

const aliasCases = [
  ['Navoiy', 'Navoiy'],
  ['Jizzax', 'Jizzax'],
  ['Sirdaryo', 'Sirdaryo'],
  ['Xorazm', 'Xorazm'],
  ["Qoraqalpog'iston", "Qoraqalpog'iston"],
  ['Nukus', "Qoraqalpog'iston"],
];
for (const [raw, want] of aliasCases) {
  const got = normalizeRegion(raw);
  const ok = got === want;
  console.log(`${ok ? '✓' : '✗'} normalizeRegion(${raw}) = ${got} (expected ${want})`);
  if (!ok) fail++;
}

process.exit(fail ? 1 : 0);

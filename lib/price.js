const { extractPrice } = require('./normalize');

function formatUzs(amount) {
  const n = Math.round(Number(amount));
  if (!Number.isFinite(n)) return null;
  const grouped = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${grouped} so'm`;
}

function parseAmountToken(raw) {
  const n = Number(String(raw || '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/**
 * Matn yoki AI maydonidan narx. Raqam bo'lmasa matn "Kelishiladi".
 * @returns {{ price_text: string, price_uzs: number|null }}
 */
function resolveOrderPrice({ price, price_uzs, price_text, cargo_details } = {}) {
  if (price_uzs != null && price_uzs !== '' && Number(price_uzs) > 0) {
    const n = Math.round(Number(price_uzs));
    return { price_text: price_text || formatUzs(n), price_uzs: n };
  }

  const source = [price, price_text, cargo_details].filter(Boolean).join('\n');
  const parsed = parsePriceText(source);
  if (parsed) return parsed;

  const snippet = extractPrice(cargo_details || price || '');
  if (snippet && snippet !== 'Kelishiladi') {
    const fromSnippet = parsePriceText(snippet);
    if (fromSnippet) return fromSnippet;
    return { price_text: snippet, price_uzs: null };
  }

  return { price_text: 'Kelishiladi', price_uzs: null };
}

function parsePriceText(text) {
  const raw = String(text || '');
  if (!raw.trim()) return null;

  let match = raw.match(/(\d+(?:[.,]\d+)?)\s*(?:mln|млн|million)/i);
  if (match) {
    const n = Math.round(parseAmountToken(match[1]) * 1_000_000);
    if (n > 0) return { price_text: formatUzs(n), price_uzs: n };
  }

  match = raw.match(/(\d+(?:[.,]\d+)?)\s*(?:ming|минг)/i);
  if (match) {
    const n = Math.round(parseAmountToken(match[1]) * 1_000);
    if (n > 0) return { price_text: formatUzs(n), price_uzs: n };
  }

  match = raw.match(/(\d{1,3}(?:[ \u00a0]\d{3})+|\d{4,})\s*(?:so'?m|сум|sum|сўм)/i);
  if (match) {
    const n = Math.round(parseAmountToken(match[1]));
    if (n >= 1000 && n < 1_000_000_000) return { price_text: formatUzs(n), price_uzs: n };
  }

  return null;
}

function displayPrice(order) {
  if (!order) return 'Kelishiladi';
  if (order.price_text) return order.price_text;
  if (order.price_uzs != null && Number(order.price_uzs) > 0) return formatUzs(order.price_uzs);
  return resolveOrderPrice({ cargo_details: order.cargo_details }).price_text;
}

module.exports = {
  formatUzs,
  parsePriceText,
  resolveOrderPrice,
  displayPrice,
};

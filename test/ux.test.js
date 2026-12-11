const test = require('node:test');
const assert = require('node:assert/strict');
const { driverMatchesOrder, ALL_ROUTES, ANY_DEST, RETURN_TRIP, buildSaveFields } = require('../lib/driverRoutes');
const { resolveOrderPrice, displayPrice } = require('../lib/price');
const { todayTashkent } = require('../lib/subscriptions');
const { inferRole } = require('../lib/roles');
const { previousDriverStep } = require('../handlers/driver');
const { deliverBroadcast } = require('../lib/broadcast');
const { formatScraperStatus } = require('../lib/scraperHealth');
const { formatDriverCard } = require('../lib/driverCard');
const { mainMenuKeyboard } = require('../lib/menus');
const { ROLES } = require('../config/constants');

function driver(extra = {}) {
  return {
    car_type: 'Gazel',
    truck_type: 'Gazel',
    body_type: 'Tent',
    current_location: 'Toshkent',
    from_region: 'Toshkent',
    to_region: 'Samarqand',
    preferred_routes: ['Toshkent', 'Samarqand'],
    ...extra,
  };
}

function order(extra = {}) {
  return {
    car_type: 'Gazel',
    from_region: 'Toshkent',
    to_region: 'Samarqand',
    cargo_details: 'mebel',
    ...extra,
  };
}

test('A→B does not match B→A unless return trips are on', () => {
  const d = driver();
  assert.equal(driverMatchesOrder(d, order()), true);
  assert.equal(
    driverMatchesOrder(d, order({ from_region: 'Samarqand', to_region: 'Toshkent' })),
    false
  );
  const back = driver({ accepts_return: true, preferred_routes: ['Toshkent', 'Samarqand', RETURN_TRIP] });
  assert.equal(
    driverMatchesOrder(back, order({ from_region: 'Samarqand', to_region: 'Toshkent' })),
    true
  );
});

test('any destination matches outbound only', () => {
  const d = driver({ to_region: ANY_DEST, preferred_routes: ['Toshkent', ANY_DEST] });
  assert.equal(driverMatchesOrder(d, order({ to_region: 'Buxoro' })), true);
  assert.equal(
    driverMatchesOrder(d, order({ from_region: 'Buxoro', to_region: 'Toshkent' })),
    false
  );
});

test('all routes and corridor presets', () => {
  const all = driver({
    preferred_routes: [ALL_ROUTES],
    from_region: ALL_ROUTES,
    to_region: ALL_ROUTES,
  });
  assert.equal(driverMatchesOrder(all, order({ from_region: 'Xorazm', to_region: 'Navoiy' })), true);

  const vodiy = buildSaveFields({
    presetId: 'vodiy',
    current_location: 'Toshkent',
    truck_type: 'Gazel',
    status: 'active',
  });
  const corridorDriver = driver(vodiy);
  assert.equal(driverMatchesOrder(corridorDriver, order({ to_region: 'Andijon' })), true);
  assert.equal(
    driverMatchesOrder(corridorDriver, order({ from_region: 'Andijon', to_region: 'Toshkent' })),
    true
  );
  assert.equal(driverMatchesOrder(corridorDriver, order({ to_region: 'Samarqand' })), false);
});

test("unspecified car matches any truck; Fura does not match Gazel", () => {
  const d = driver();
  assert.equal(driverMatchesOrder(d, order({ car_type: "Ko'rsatilmagan" })), true);
  assert.equal(driverMatchesOrder(d, order({ car_type: 'Fura' })), false);
});

test('price extraction from text and AI field', () => {
  assert.equal(resolveOrderPrice({ cargo_details: "Mebel, 20tn, 6 mln so'm" }).price_uzs, 6000000);
  assert.equal(resolveOrderPrice({ cargo_details: '500 ming' }).price_uzs, 500000);
  assert.equal(resolveOrderPrice({ cargo_details: "150 000 so'm" }).price_uzs, 150000);
  assert.equal(resolveOrderPrice({ price: '4.5 mln', cargo_details: 'yuk' }).price_uzs, 4500000);
  const agreed = resolveOrderPrice({ cargo_details: 'mebel, kelishiladi' });
  assert.equal(agreed.price_uzs, null);
  assert.equal(agreed.price_text, 'Kelishiladi');
  assert.equal(displayPrice({ price_uzs: 2000000, cargo_details: 'x' }), "2 000 000 so'm");
});

test('daily limit date follows Asia/Tashkent midnight', () => {
  assert.equal(todayTashkent(new Date('2026-03-20T19:30:00Z')), '2026-03-21');
  assert.equal(todayTashkent(new Date('2026-03-20T18:30:00Z')), '2026-03-20');
});

test('infer role for existing users', () => {
  assert.equal(inferRole({ userRole: ROLES.DRIVER }), 'driver');
  assert.equal(inferRole({ userRole: ROLES.CLIENT, hasDriverProfile: true }), 'broker');
  assert.equal(inferRole({ hasDriverProfile: true }), 'driver');
  assert.equal(inferRole({ hasBroker: true }), 'broker');
  assert.equal(inferRole({}), null);
});

test('driver wizard back steps', () => {
  assert.equal(previousDriverStep('car_type'), 'full_name');
  assert.equal(previousDriverStep('location'), 'body_type');
  assert.equal(previousDriverStep('full_name'), null);
  assert.equal(previousDriverStep('return_opt'), 'to_region');
});

test('broadcast counts delivered and failed', async () => {
  const result = await deliverBroadcast([1, 2, 3], async (id) => {
    if (id === 2) throw new Error('blocked');
  }, { delayMs: 0 });
  assert.deepEqual(result, { delivered: 2, failed: 1, total: 3 });
});

test('scraper status from heartbeat age', () => {
  const now = Date.parse('2026-06-01T12:00:00Z');
  assert.equal(formatScraperStatus('2026-06-01T11:59:00Z', now), '🟢 Ishlamoqda');
  assert.match(formatScraperStatus('2026-06-01T11:00:00Z', now), /Signal yo'q/);
  assert.match(formatScraperStatus(null, now), /Ma'lumot yo'q/);
});

test('driver card hides fake verification and default rating', () => {
  const text = formatDriverCard(
    { user_id: 1234567, full_name: 'Ali', truck_type: 'Gazel', is_verified: true, rating: 5, status: 'active' },
    { id: 1234567, phone: '+998901112233' }
  );
  assert.equal(text.includes('Tasdiqlangan'), false);
  assert.equal(text.includes('Reyting'), false);
  assert.equal(text.includes('Ali'), true);
});

test('role menus use the new labels', () => {
  const driverKb = mainMenuKeyboard({ role: 'driver', busy: false }).reply_markup.keyboard.flat();
  assert.ok(driverKb.includes('🔍 Yuklar'));
  assert.ok(driverKb.includes('🔴 Bandman'));
  assert.ok(driverKb.includes('🪪 Kabinetim'));
  assert.ok(driverKb.includes('❓ Yordam'));
  const brokerKb = mainMenuKeyboard({ role: 'broker', isAdmin: true }).reply_markup.keyboard.flat();
  assert.ok(brokerKb.includes("📦 E'lon berish"));
  assert.ok(brokerKb.includes("📋 Mening e'lonlarim"));
  assert.ok(brokerKb.includes('💳 Tariflar'));
  assert.ok(brokerKb.includes('📊 Admin'));
});

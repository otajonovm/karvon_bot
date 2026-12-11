/**
 * A4: faqat status=active yuklar uchun regionlarni qayta hisoblash.
 * Eskilarini o'zgartirmaydi. Avval CSV backup yozadi.
 *
 * Usage: node scripts/backfill-active-regions.js
 * Dry-run: DRY_RUN=1 node scripts/backfill-active-regions.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
require('dotenv').config({ path: require('path').join(__dirname, '..', 'karvon.env') });

const fs = require('fs');
const path = require('path');
const { getSupabase } = require('../lib/supabase');
const { normalizeRegion } = require('../lib/normalize');

async function main() {
  const dry = process.env.DRY_RUN === '1';
  const supabase = getSupabase();
  const { data: orders, error } = await supabase
    .from('orders')
    .select('id, from_region, to_region, cargo_details, status, created_at')
    .eq('status', 'active');

  if (error) throw error;

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(__dirname, `../tmp-active-orders-backup-${stamp}.json`);
  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  fs.writeFileSync(backupPath, JSON.stringify(orders || [], null, 2));
  console.log(`[backfill] backup: ${backupPath} (${orders?.length || 0} rows)`);

  let updated = 0;
  for (const row of orders || []) {
    const from = normalizeRegion(row.from_region) || row.from_region;
    const to = normalizeRegion(row.to_region) || row.to_region;
    if (from === row.from_region && to === row.to_region) continue;

    console.log(`#${row.id}: ${row.from_region}→${row.to_region}  =>  ${from}→${to}`);
    if (dry) {
      updated++;
      continue;
    }
    const { error: updErr } = await supabase
      .from('orders')
      .update({ from_region: from, to_region: to })
      .eq('id', row.id)
      .eq('status', 'active');
    if (updErr) {
      console.error('update fail', row.id, updErr.message);
      continue;
    }
    updated++;
  }
  console.log(`[backfill] ${dry ? 'would update' : 'updated'}: ${updated}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

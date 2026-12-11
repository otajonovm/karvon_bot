# A+C acceptance checklist

## Deploy oldin

1. Repo GitHub da **Private** qiling.
2. Telegram sessiyalarini yoping (leak bo‘lgan session).
3. `supabase/migration_ac_payment_ready.sql` ni Supabase SQL Editor da ishga tushiring.
4. ENV:
   - `SUPABASE_SERVICE_KEY` (service_role) — anon emas
   - `PAYMENT_CARD` = 16 raqam (placeholder emas, bo‘shliqsiz tavsiya)
   - `PAYMENT_CARD_HOLDER` = haqiqiy ism
   - `ADMIN_IDS`, `ADMIN_CHAT_ID`, `ADMIN_USERNAME`
5. Ixtiyoriy: `DRY_RUN=1 node scripts/backfill-active-regions.js` keyin backup bilan haqiqiy run.

## Tekshiruv

- [ ] Bot placeholder karta bilan ishga tushmaydi
- [ ] Anon kalit bilan users/payments o‘qilmaydi (RLS)
- [ ] `node scripts/test-route-fix.js` — barcha ✓
- [ ] Broker: 1 bepul / kun (Toshkent 00:00), yangi broker 3 kun sinov
- [ ] Tarif → KRV-kod → chek (rasm/PDF) → admin ✅/❌ sabab
- [ ] PRO uzaytirishda kunlar stack bo‘ladi
- [ ] Raqam ochish: 5 ta limit, keyin ogohlantirish
- [ ] Kelishilmadi → yuk `active` + qayta push
- [ ] `/neworder` limitni chetlab o‘tmaydi (broker oqimi)
- [ ] Wizardda Orqaga / Bekor ishlaydi

## Rollback

- Migration SQL ni qo‘lda reverse qilish kerak (ustunlar/qatorlar). Backup: `tmp-active-orders-backup-*.json`.
- Kod: oldingi git commitga qaytish.
# A1: sessiya zaxiralarini tozalash (foydalanuvchi)

Ishchi papkadan `session.txt.backup*` o‘chirildi va `.gitignore` ga qo‘shildi.
Git indeksidan ham olib tashlandi (joriy commit uchun).

## Siz qilishingiz shart

1. GitHub: repo → Settings → Change visibility → **Private**.
2. Telegram: Sozlamalar → Qurilmalar → boshqa sessiyalarni yopish (leak bo‘lgan session bekor bo‘lsin).
3. Tarixdan tozalash (ixtiyoriy lekin tavsiya):

```bash
# git-filter-repo o‘rnatilgan bo‘lsin
git filter-repo --path-glob 'session.txt.backup*' --invert-paths --force
git push --force origin main   # faqat private qilgandan KEYIN
```

Eslatma: force-push faqat private qilingandan keyin va jamoa ogohlantirilgandan keyin.
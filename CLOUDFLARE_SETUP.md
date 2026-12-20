# SHIPVERSE — Cloudflare D1 & Continuous Deployment Guide

هذا الدليل مخصص لتشغيل SHIPVERSE على Cloudflare Workers وقاعدة بيانات Cloudflare D1 الحقيقية بأمان تام.
**لم يتم تنفيذ أي اتصال أو ترحيل أو نشر على قاعدة الإنتاج في هذه المهمة.**

## 0. النشر الفعلي: Cloudflare Pages (Advanced Mode)

الموقع منشور كمشروع **Cloudflare Pages** باسم `shipverse` متصل بـ GitHub، وليس كـ Worker مستقل.

- أمر البناء `npm run build` ينفّذ `vite build` ثم `node scripts/build-pages-worker.mjs`، فيُنتج `dist/_worker.js` (واجهة الـ API من `src/worker.ts`).
- الملف `public/_routes.json` يوجّه `/api/*` فقط إلى الـ Worker؛ بقية الطلبات تُخدَم من الملفات الثابتة في `dist`.
- الإعدادات (ربط D1 باسم `DB`، والسر `SHIPVERSE_OWNER_PASSCODE`، وتاريخ التوافق) تُدار من لوحة تحكم Pages، لأن Pages لا يقرأ `wrangler.toml` الحالي.
- الأسرار في Pages منفصلة بين **Production** و**Preview**؛ اضبطها لكل بيئة تحتاجها، ولا تربط Preview بقاعدة الإنتاج.
- تحقق سريع بعد أي نشر: `GET /api/health` يجب أن يرجع JSON، و`GET /api/auth/bootstrap-status` يجب أن يرجع `passcodeRequired: true` عند ضبط السر بطول 16 حرفًا أو أكثر.
- أقسام `wrangler deploy` الواردة أدناه خاصة بنمط Worker المستقل ولا تُستخدم في النشر الحالي.

## 1. بيانات قاعدة البيانات المعتمدة (Production)

- **Database Name:** `shipverse-db`
- **Database ID:** `7db0f24d-a692-4cc8-900e-b90198f0c094`
- **Binding Name:** `DB`
- **Config File:** `wrangler.toml` (`[env.production]`)

## 2. فصل بيئة Preview عن Production

ملف `wrangler.toml` يفصل تمامًا بين:
- `[env.preview]`: بدون معرّف قاعدة الإنتاج لمنع أي تعديل عرضي على بيانات الشركات الحقيقية.
- `[env.production]`: مربوط بقاعدة `shipverse-db`.

عند الموافقة على إنشاء بيئة Preview مستقلة:
```bash
npx wrangler d1 create shipverse-db-preview
```
ثم ضع الـ ID الناتج داخل القسم المعلّق `[env.preview.d1_databases]` في `wrangler.toml`.

## 3. تطبيق المهاجرات (Migrations) — يدويًا وبموافقة صريحة فقط

المهاجرات **لا تُنفَّذ تلقائيًا عند Deploy**.

### أ) معاينة المهاجرات على نسخة D1 محلية (آمن 100%)
```bash
npx wrangler d1 migrations list shipverse-db --local --env production
npx wrangler d1 migrations apply shipverse-db --local --env production
```

### ب) بعد الموافقة الصريحة فقط — التطبيق على الإنتاج
```bash
# 1. خذ نسخة احتياطية / تحقق من المهاجرات المعلقة أولًا
npx wrangler d1 migrations list shipverse-db --remote --env production

# 2. تطبيق المهاجرات المرتبة (لا تحتوي على DROP TABLE أو بيانات وهمية)
npx wrangler d1 migrations apply shipverse-db --remote --env production
```

### ج) التحقق من الجداول بعد التطبيق
```bash
npx wrangler d1 execute shipverse-db --remote --env production \
  --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

## 4. ضبط سر مالك المنصة (Platform Owner Secret)

لا تضع `SHIPVERSE_OWNER_PASSCODE` أبدًا في Git أو `wrangler.toml` أو الواجهة الأمامية.

```bash
npx wrangler secret put SHIPVERSE_OWNER_PASSCODE --env production
```

عند أول دخول، استخدم شاشة تهيئة مالك المنصة مع الرمز المضبوط لإنشاء حساب المالك الأول (مشفّر بـ `scrypt`). بعد الإنشاء، تُقفل شاشة التهيئة نهائيًا ولا يُكشف الرمز مرة أخرى.

## 5. خطوات النشر (عند الموافقة الصريحة فقط)

```bash
# 1. فحص الجودة والاختبارات المحلية
npm run typecheck
npm run test
npm run format:check

# 2. بناء الواجهة الأمامية
npm run build

# 3. التحقق من الحزمة بدون نشر
npx wrangler deploy --dry-run --env production

# 4. النشر الفعلي (بعد الموافقة الصريحة فقط)
npx wrangler deploy --env production
```

## 6. فحص السلامة بعد النشر

```bash
curl https://<YOUR-DOMAIN>/api/health
```
الاستجابة المتوقعة (لا تكشف أي أسرار أو معرّفات قواعد بيانات):
```json
{"status":"ok","service":"shipverse"}
```

## 7. الحفاظ على البيانات عند التطوير المستمر

- جميع المهاجرات المستقبلية يجب أن تكون إضافية (Additive) وبأرقام متسلسلة (`0004_...sql`).
- يُمنع استخدام `DROP TABLE` أو إعادة بناء الجداول على الإنتاج.
- تحديث التطبيق (`wrangler deploy`) لا يحذف ولا يعيد تهيئة قاعدة D1.
- في حال الحاجة للرجوع السريع لنسخة كود سابقة: استخدم Cloudflare Workers Rollbacks دون المساس بقاعدة البيانات.

# SHIPVERSE — Final Micro Patch Report

تاريخ التحديث: 2026-12-20

## 1. الملفات المعدّلة في هذه الدفعة فقط

1. `src/server/services/subscription.ts`
   - إضافة رمز الخطأ الجديد `SUBSCRIPTION_INVALID_DATES` إلى `SubscriptionEvaluation['code']`.
   - فحص صلاحية `nowIso` و`starts_at` و`ends_at` باستخدام `Date.parse` + `Number.isFinite(...)` قبل فحص حالة الاشتراك.
   - أي قيمة غير `null`/`undefined` وغير قابلة للتحليل (بما يشمل السلاسل الفارغة `""` أو المسافات `"   "` أو التواريخ المشوّهة مثل `"99/99/2026"`) تمنع الوصول فورًا (`allowed: false`, `code: 'SUBSCRIPTION_INVALID_DATES'`, HTTP `403`).
   - لا تسمح الدالة إطلاقًا بتحويل أي تاريخ غير صالح إلى اشتراك مسموح.
   - القيم `null` أو `undefined` تبقى مسموحة (مثل الاشتراك المفتوح بدون `ends_at`).

2. `tests/subscription-enforcement.test.ts`
   - إضافة 5 اختبارات جديدة تغطي:
     - `invalid starts_at` (وحدة + تكامل مع تسجيل الدخول والتحقق من الجلسة القائمة).
     - `invalid ends_at` (وحدة + تكامل مع تسجيل الدخول والتحقق من الجلسة القائمة).
     - `valid future starts_at` → `SUBSCRIPTION_NOT_STARTED`.
     - `expired ends_at` → `SUBSCRIPTION_EXPIRED`.
     - `valid active subscription` (محدود بتاريخ انتهاء ومفتوح بدون `ends_at`) → `OK`.

3. `FINAL_MICRO_PATCH_REPORT.md` (هذا التقرير).

## 2. توضيح سلوك التجار العامين (`branch_id IS NULL`) لمديري الفروع

**الحكم: سلوك مقصود ومتناسق عبر النظام الحالي، مع إمكانية تشديده لاحقًا إذا تغيّرت سياسة الخصوصية التجارية.**

الأدلة المباشرة من الكود:
- `src/server/services/crm.ts` (`listMerchants`, السطر 38): يضيف `(m.branch_id = ? OR m.branch_id IS NULL)` لعرض التجار التابعين للفرع إضافةً للتجار العامين على مستوى الشركة، بينما يقيّد عدّاد الشحنات `shipment_count` بفرع المدير فقط (`AND s.branch_id = ?` في السطر 54).
- `src/server/services/crm.ts` (`updateMerchant` السطر 207 و`archiveMerchant` السطر 316): يمنعان مدير الفرع من تعديل أو أرشفة أي تاجر لا يطابق فرعه (`existing.branch_id !== scopedBranchId`)، بما في ذلك التجار العامون `branch_id IS NULL`.
- `src/server/services/tenant.ts` (السطر 249): إحصائية لوحة التحكم تعدّ `(branch_id = ? OR branch_id IS NULL)`.
- `src/server/services/shipments.ts` (السطر 413) و`src/server/services/returns-complaints.ts` (السطر 469): يسمحان لمدير الفرع بإنشاء شحنات وشكاوى مرتبطة بتاجر عام على مستوى الشركة (`merchant.branch_id !== null && merchant.branch_id !== scopedBranchId`).

الخلاصة: النموذج المصمّم هو **تاجر عام مشترك للقراءة والربط التشغيلي داخل نفس الشركة**، مع **حصر التعديل والأرشفة وعدّاد الشحنات بفرع المدير فقط**. إذا كان المطلوب مستقبلاً إخفاء بيانات التواصل (`phone`/`email`/`address`) للتجار العامين عن مديري الفروع، فذلك تغيير سياسة أعمال مستقل يحتاج تحديث الدوال الأربعة المذكورة أعلاه معًا.

## 3. نتائج التحقق المحلي الفعلية

- `npm run typecheck`: نجح (`tsc --noEmit` بدون أخطاء).
- `npx vitest run`: نجح **16 / 16** ملف اختبار، بإجمالي **71 / 71** اختبارًا (`17.58s`).
  - `tests/subscription-enforcement.test.ts`: **6 / 6** اختبارات ناجحة (`799ms`).
- `npm run build`: نجح وطبع `built dist/_worker.js (999.1 kB), externals: node:crypto`.

## 4. التحقق من عدم تعديل المهاجرات (`0001–0004`)

لم يتم تعديل أو إعادة ترتيب أو حذف أي ملف داخل `migrations/`:

```text
0e97990f867548170291a1d23c1f5be5da6a60c16eeac6ad9307f0cfa896c7e8  migrations/0001_phase_a_core.sql
6df11017236c14f9bf1bc0d4bbdbb31bff6626064180dc118c10f99e8008edf1  migrations/0002_phase_b_platform_rbac.sql
924b05a513e17a7d2a292cdb9dc65d45f5507630141b81655a2b4f8d6268fbd6  migrations/0003_phase_b_indexes_and_constraints.sql
bc1615bfcc0aade310d97b7ab16014ce9532a58ebdf0533dc0ea48af076c5c21  migrations/0004_operations_core.sql
```

## 5. القيود الملتزم بها

- لم يتم الاتصال بقاعدة Production D1.
- لم يتم تنفيذ أي Deploy أو Publish.
- لم يتم تنفيذ أي Git Push أو Merge.
- لم يتم تعديل migrations `0001–0003` أو `0004`.

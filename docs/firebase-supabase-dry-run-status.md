# جرد Firebase وتجهيز Dry Run لنقل البيانات إلى Supabase

**الحالة الآن: المحاكاة محجوبة لغياب بيانات المصدر.** أُضيف فاحص محلي بلا اتصال شبكي أو مسار كتابة، لكن أداة Firebase غير متاحة في هذه الجلسة ولم يصل تصدير. لذلك لا توجد أعداد حية لـFirebase، ولا يمكن تأكيد الحسابات أو كلمات المرور أو المالك أو الصلاحيات أو إجراء محاكاة سجلية فعلية. نتائج الهدف الفارغة أدناه لا تعني أن مصدر Firebase فارغ.

## نتيجة الجولة الحالية

- فُحصت مساحة العمل: لا يوجد تصدير Firebase/Auth/Firestore/Storage. جرى تشغيل الأمر بلا manifest؛ النتيجة `blocked` بالرمز `SOURCE_MANIFEST_MISSING`، وأعداد المصدر `null` لأنها **مجهولة** لا صفر.
- لم يحدث اتصال بـFirebase أو Supabase من فاحص Dry Run، ولم تتغير بياناتهما أو إعداداتهما. لم تُستورد أو تُعدّل بيانات إنتاج، ولم يُحذف Firebase، ولم يُنشر التطبيق أو أي وظيفة.
- الفحص الحي السابق للهدف كان للقراءة فقط على Supabase Anmessa (`fxnrqewjyaxjdhusekjf`): `auth.users`، جداول التطبيق الـ21، و`storage.objects` كانت صفرًا جميعًا (23 علاقة). هذا خط أساس **للوجهة فقط**.
- الصحة العامة لـAuth/DB/Storage كانت `ACTIVE_HEALTHY`، لكن تفاصيل Realtime أظهرت `db_connected=false` و`replication_connected=false`. لا توجد Edge Functions منشورة؛ `app-api` محلية فقط.
- وجود جدول فارغ أو وظيفة محلية لا يثبت نقل المصدر أو جاهزية الدخول الحي. كما أن Production ما زال على النسخة القديمة؛ لا نستنتج من تغييرات هذا الفرع أن Firebase متوقفة.

## خدمات Firebase: ما عُثر عليه وما لا يزال مجهولًا

جرد الشيفرة التاريخية في `HEAD` وجد هذه الاستخدامات. الشيفرة التنفيذية الحالية في الفرع لا تحتوي مراجع Firebase تشغيلية، لكن الملفات حُذفت محليًا ولم يُنشر هذا الفرع بدل Production القديم؛ لذا لا يثبت ذلك انتهاء الاستخدام الحي.

| خدمة المصدر التاريخية | الدليل في المصدر القديم | وجهة/قرار النقل المقترح | الحالة الحية الآن |
|---|---|---|---|
| Firebase Authentication | تسجيل Google، مزوّدو الهوية، `disabled`، custom claims | Supabase Auth؛ إبقاء Firebase UID في `profiles.id` وربط UUID الخاص بـSupabase عبر `profiles.auth_user_id`. لا يُعتمد البريد وحده للدمج. | غير معلوم بلا جرد Auth؛ لا حسابات في الهدف بحسب آخر قراءة فقط. |
| Cloud Firestore | الملفات الشخصية، الأدوار والإعدادات والكتالوج والمجتمع والمحافظ وغيرها | جداول PostgreSQL/RLS في Anmessa مع مطابقة الحقول والعلاقات والعدادات. | غير معلوم؛ لا يوجد تصدير أو وصول قراءة حي. |
| Firebase Storage | صور الكتالوج والملفات الشخصية والمنشورات والوسائط | bucket الخاص `anmessa-files` مع `media_objects` ومسارات/معرّفات جديدة وروابط موقعة. يلزم نقل البايتات ومقارنة SHA-256 وإعادة كتابة المراجع. | غير معلوم؛ bucket الهدف كان فارغًا في آخر فحص. |
| Cloud Functions | 26 callable قديمة في `functions/index.js` | إجراءات محلية مقابلة في Supabase Edge Function `app-api`. هذا نقل شيفرة لا بيانات. | الوظيفة غير منشورة على Anmessa؛ العمليات الحية غير مثبتة. |
| Firebase Cloud Messaging (FCM) | worker ورموز أجهزة وتسجيل/إلغاء رموز وإرسال Push | لا تنقل FCM tokens إلى `push_subscriptions`: آلية الاعتماد مختلفة. يلزم اشتراك جديد من الأجهزة بعد اكتمال التحويل. | الاعتماد الحي وعدد الأجهزة مجهولان. Web Push البديل غير مختبر حيًا. |
| Firebase Analytics | تهيئة اختيارية؛ لم يُعثر على `logEvent` أو سجل أحداث في الشيفرة القديمة | لا توجد صفوف بيانات مستهدفة معروفة. أي سجل Analytics خارجي يحتاج تصديرًا ومواصفة مستقلة. | وجود تقارير/أحداث خارج المستودع غير معلوم. |

قواعد Firestore/Storage والفهارس وإعدادات CLI/workflows **ليست صفوف بيانات** ولا تُنسخ نصيًا. يجب اختبار بدائل RLS وسياسات Storage والفهارس وعمليات Edge Function سلوكيًا. كما أن بيانات `localStorage` على أجهزة المستخدمين ليست ضمن تصدير Firebase؛ لم تُضمّن في هذا الفاحص ولا ينبغي مسحها.

## تصنيف النقل قبل استلام المصدر

**مرشح للنقل بعد المطابقة، وليس أمر تنفيذ:**

- Auth users وملفات `users/{uid}` و`roles/{uid}` وإعدادات `system_settings`.
- مجموعات الكتالوج الخمس عشرة: `anime`, `manga`, `seasons`, `news`, `events`, `characters`, `companies`, `people`, `quotes`, `promotions`, `home_banners`, `stories`, `staff`, `support_faqs`, `store_items`.
- `groups` وعضوياتها، المنشورات والتعليقات والإعجابات والمتابعة والبلاغات.
- المحافظ ودفتر المعاملات والمشتريات والسجل الإداري.
- إشعارات Firestore إن ظهرت، ورسائل المجموعات إن أثبتها التصدير.
- ملفات Storage الفعلية ومراجعها، وتفضيلات Firestore الموجودة فعلًا.

**لا يُنقل تلقائيًا أو يحتاج قرارًا/مسارًا منفصلًا:**

- كلمة مرور نصية أو hash/salt. لا يخرج الفاحص قيمة hash ولا يختبر كلمة مرور. إذا وجدت حسابات بكلمة مرور فالتوافق **غير مثبت** وتظهر كـblocker؛ يجب اعتماد آلية رسمية متوافقة أو إعادة تحقق/تعيين آمنة.
- custom claims الخام. يسمح manifest بملخص دور/مالك فقط؛ صلاحية `owner` لا تُمنح من metadata غير موثوقة. يلزم تطابق `system_settings/project_owner` مع حساب Auth موثق بالبريد ومزوّد Google ودور واحد فقط.
- FCM tokens: تُعدّ فقط ثم تُستثنى من `push_subscriptions`؛ لا تُطبع في التقرير ولا تُحفظ في manifest.
- قواعد Firestore وStorage والفهارس وFirebase Functions وتهيئة Analytics: إعدادات/شيفرة وليست بيانات تطبيق تُدرج كصفوف.
- `localStorage`: خارج الجرد، ولا يجوز مسحه أو اعتباره منتقلًا نتيجة هذا العمل.

## أداة Dry Run المحلية

أُضيف `scripts/migration/firebase-supabase-dry-run.mjs` مع `npm run migration:dry-run`. تقرأ الأداة manifest وملفات NDJSON محلية فقط. لا تستورد أي شيء ولا تحتوي عميل Firebase/Supabase أو SQL أو endpoint. ملفات الإدخال يجب أن تكون داخل مجلد التصدير، ولا يقبل الفاحص مسارات تتجاوز المجلد أو روابط رمزية خارجة عنه.

### manifest المطلوب

يُنشأ محليًا داخل مجلد خاص مستبعد من Git، مثل `.migration-data/firebase/manifest.json`. المسارات أدناه نسبية إلى manifest، وكل ملف NDJSON سطر JSON واحد لكل سجل. مثال توضيحي، بقيم اصطناعية فقط:

```json
{
  "format": "anmessa-firebase-export-v1",
  "source": {
    "projectId": "animesta-60ab4",
    "snapshotAt": "2026-12-15T10:00:00.000Z"
  },
  "coverage": {
    "auth": true,
    "firestore": true,
    "storage": true,
    "mediaReferences": true
  },
  "files": {
    "auth_users": "source/auth-users.ndjson",
    "storage_objects": "source/storage-objects.ndjson",
    "media_references": "source/media-references.ndjson",
    "firestore": {
      "users": "source/firestore-users.ndjson",
      "roles": "source/firestore-roles.ndjson",
      "system_settings": "source/firestore-system_settings.ndjson",
      "groups": "source/firestore-groups.ndjson",
      "group_members": "source/firestore-group_members.ndjson",
      "group_messages": "source/firestore-group_messages.ndjson",
      "posts": "source/firestore-posts.ndjson",
      "comments": "source/firestore-comments.ndjson",
      "likes": "source/firestore-likes.ndjson",
      "follows": "source/firestore-follows.ndjson",
      "reports": "source/firestore-reports.ndjson",
      "wallets": "source/firestore-wallets.ndjson",
      "wallet_transactions": "source/firestore-wallet_transactions.ndjson",
      "store_purchases": "source/firestore-store_purchases.ndjson",
      "admin_logs": "source/firestore-admin_logs.ndjson",
      "notifications": "source/firestore-notifications.ndjson",
      "devices": "source/firestore-devices.ndjson",
      "catalog": {
        "anime": "source/catalog-anime.ndjson",
        "manga": "source/catalog-manga.ndjson",
        "seasons": "source/catalog-seasons.ndjson",
        "news": "source/catalog-news.ndjson",
        "events": "source/catalog-events.ndjson",
        "characters": "source/catalog-characters.ndjson",
        "companies": "source/catalog-companies.ndjson",
        "people": "source/catalog-people.ndjson",
        "quotes": "source/catalog-quotes.ndjson",
        "promotions": "source/catalog-promotions.ndjson",
        "home_banners": "source/catalog-home_banners.ndjson",
        "stories": "source/catalog-stories.ndjson",
        "staff": "source/catalog-staff.ndjson",
        "support_faqs": "source/catalog-support_faqs.ndjson",
        "store_items": "source/catalog-store_items.ndjson"
      }
    }
  },
  "expectedCounts": {
    "authUsers": 1,
    "firestore": {
      "users": 1, "roles": 1, "system_settings": 1, "groups": 0,
      "group_members": 0, "group_messages": 0, "posts": 0, "comments": 0,
      "likes": 0, "follows": 0, "reports": 0, "wallets": 0,
      "wallet_transactions": 0, "store_purchases": 0, "admin_logs": 0,
      "notifications": 0, "devices": 0,
      "catalogItems": {
        "anime": 0, "manga": 0, "seasons": 0, "news": 0, "events": 0,
        "characters": 0, "companies": 0, "people": 0, "quotes": 0,
        "promotions": 0, "home_banners": 0, "stories": 0, "staff": 0,
        "support_faqs": 0, "store_items": 0
      }
    },
    "storageObjects": 0,
    "storageBytes": 0,
    "mediaReferences": 0
  }
}
```

كل الملفات المحددة مطلوبة حتى لو كانت فارغة. يجب أن تطابق `expectedCounts` عدادات المصدر المأخوذة من التصدير/الجرد المصرح به، لا أرقامًا مفترضة. يوقف الفاحص العمل إذا غاب ملف أو عداد أو اختلاف بين العدد المعلن وعدد السطور. `projectId` متوقع أن يطابق `animesta-60ab4` الموجود في إعداد Firebase التاريخي؛ أي اختلاف يوقف المحاكاة للمراجعة بدل استخدام مشروع آخر.

### شكل السجلات المطبّعة

- Auth: `{ "uid": "uid_fixture", "email": "user@example.invalid", "emailVerified": true, "disabled": false, "providerIds": ["google.com"], "passwordHashPresent": false, "passwordSaltPresent": false, "customClaimsRole": "member", "projectOwnerClaim": false, "extraCustomClaimsPresent": false }`. احذف بيانات الاعتماد الخام محليًا قبل تمرير الملف: لا `passwordHash` أو `passwordSalt` أو `password` أو كامل `customClaims`.
- مستند Firestore عادي: `{ "id": "document-id", "data": { "createdAt": "2026-12-15T10:00:00.000Z", "updatedAt": "2026-12-15T10:00:00.000Z" } }`.
- المجموعات/المحادثات الفرعية تضيف معرّف الأب: `group_members` و`group_messages` يضيفان `groupId`؛ `wallet_transactions` و`store_purchases` يضيفان `walletUid`؛ `notifications` و`devices` يضيفان `userUid`. يجب أن يكون `id` معرّف الوثيقة الأصلي، و`data` محتوى الوثيقة دون أسرار أو رموز FCM الخام.
- سجل Storage: `sourcePath`, `targetPath`, `mediaId` (UUID مرشح)، `ownerUid`, `purpose`, `contentType`, `sizeBytes`, `sha256`, `createdAt`, و`localFile`. يجب أن تكون بايتات الملف في مسار نسبي آمن. يحسب الفاحص SHA-256 والحجم مجددًا محليًا؛ لا يرفع الملف.
- مرجع الوسيط: `sourceObjectPath`, `mediaId`, `targetTable`, `targetId`, `targetField`، ومع `targetCollection` لصفوف `catalog_items`. هذا crosswalk مؤقت للمحاكاة؛ ليس إنشاءً لسجلات `media_objects`.
- لا تضع Firebase download URL يحتوي `token=` في الملفات. احتفظ بمسار object الخام محليًا واربطه في `media_references`، ثم أعد كتابة الرابط عند بناء أي خطة نقل.

### تشغيل وفهم النتيجة

```sh
mkdir -p .migration-data/firebase
npm run migration:dry-run -- --manifest .migration-data/firebase/manifest.json \
  > .migration-data/firebase/dry-run-report.json
```

الأمر محلي/غير متصل. رمز الخروج `2` يعني أن التقرير يتضمن blocker أو أن manifest غير صالح. التقرير مجمّع فقط ولا يعرض البريد أو UID أو مسار الملف أو قيمة إعداد. `blocked` يعني وجود مانع سلامة؛ `review_required` يعني عدم وجود blocker آلي، **ولا يعني الموافقة على الاستيراد**. يظل `importAllowed:false` دائمًا ولا تملك الأداة مسار استيراد.

تتضمن الاختبارات 10 حالات ببيانات اصطناعية فقط (تكرار UID، ربط البريد/UID، كلمات المرور، المالك والعضويات، FCM، Hash الوسائط، دفتر المحفظة، ورفض المسارات الخارجة). نجح `npm test` بنتيجة 46/46 و`npm run build`؛ هذه نتائج للشيفرة والـfixtures، وليست نتائج على بيانات Firebase الحية.

افحَص التقرير مع خطة الربط قبل أي قرار. أبرز الرموز: تكرار UIDs/البريد، عدم تطابق UID أو البريد أو حالة التعطيل، بريد غير موثّق، مزوّد غير مدعوم، custom-claim/role drift، مالك غير مطابق، صلاحية/مرجع يتيم، وقت مطلوب مفقود، عدم اتساق المحفظة أو الشراء، فرق العدادات، ملف/Hash/MIME/مسار غير صالح، مرجع وسيط مكسور، ملف Storage بلا مرجع، ووجود FCM token خام. لا يطبع التقرير الصف أو القيمة المسببة.

## حدود التحقق والبوابات قبل أي نقل

هذه الأداة تحاكي فحوص المصدر والعلاقات والأعداد والبايتات؛ **لا تتصل بقاعدة Anmessa**، ولذلك لا تقارن الهدف الحي ولا تثبت RLS/صلاحية جلسة مستخدم أو OAuth أو كلمة مرور أو إرسال Push/Realtime. ولا تُنشئ خريطة UID→Supabase Auth UUID؛ يجب أن يتم ذلك عبر مسار Auth معتمد عند اعتماد الترحيل. كما يجب تدوير سر Google OAuth الذي ظهر سابقًا غير مقنّع في استجابة قراءة؛ لم تُدرج قيمته هنا. لا تستخدم `supabase db push` قبل مطابقة migrations المحلية مع سجل المشروع الحي.

قبل أي استيراد يلزم: تصدير آمن ومكتمل مصرح به، Dry Run خالٍ من blockers ومراجعته مع المستخدم، حسم تجزئات كلمات المرور/إعادة التحقق، اعتماد المالك والأدوار، مطابقة العدد لكل collection وStorage object، اختبار الهدف والصلاحيات والخدمات بعد إصلاح Realtime ونشر الوظائف بموافقة مستقلة، ثم موافقة المستخدم الصريحة على **الاستيراد**. هذه الموافقة لا تعني نشر Production أو حذف Firebase. لا يُحذف Firebase أو حساب أو سجل ولا تتغير بيانات إنتاج ضمن المرحلة الحالية.

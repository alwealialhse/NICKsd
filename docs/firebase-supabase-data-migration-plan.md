# خطة ربط بيانات Firebase مع Supabase

> **الحالة: خطة مطابقة فقط — لم يُجهّز تصدير ولم يُنفّذ استيراد.** أُعدّت الخطة من بنية المصدر في `HEAD` (`9e6d42b95f341267af26a99caa175859186e02c8`) ومن مخطط Supabase المحلي، مع تحقق قراءة فقط من مشروع Anmessa `fxnrqewjyaxjdhusekjf`. لا يوجد اتصال Firebase متاح في هذه الجلسة ولا يوجد تصدير للبيانات؛ لذلك لا أستطيع تأكيد عدد سجلات المصدر أو شكلها الفعلي.
>
> جرى لاحقًا تجهيز فاحص offline read-only للـDry Run، لكن النتيجة الحالية **محجوبة** لعدم وجود manifest أو export؛ راجع [حالة الجرد ونتيجة Dry Run وطريقة تجهيز manifest](firebase-supabase-dry-run-status.md). لا تُعد نتيجة Supabase الفارغة دليلًا على فراغ المصدر.
>
> أثناء إعداد هذه الخطة لم تتغير بيانات أو إعدادات Supabase، ولم تُنشأ حسابات أو ملفات اختبار، ولم يُنشر التطبيق أو Edge Function. لم يُحذف أي سجل أو ملف من خدمة Firebase البعيدة؛ أما ملفات Firebase المحلية في شجرة العمل فهي تغييرات غير منشورة وسهلة الاستعادة من `HEAD`. لا تستخدم هذه الخطة كأمر تنفيذ تلقائي.

## 1. صورة الوضع قبل إعداد أي تصدير

- قاعدة Anmessa تحتوي 21 جدولًا عامًا، وRLS مفعّل على 21/21. جداول التطبيق و`auth.users` و`storage.objects` التي فُحصت فارغة؛ أي إن النقل إلى هذا الهدف **لم يحدث بعد**. bucket `anmessa-files` خاص وحده 50 MiB ولا توجد فيه ملفات.
- قائمة الوظائف الحية فارغة، بما فيها `app-api`. مصدرها المحلي لا يثبت جاهزية عمليات API للتطبيق.
- إعداد Auth الحي يفعّل البريد مع طلب التأكيد وGoogle OAuth؛ لا يظهر SMTP مخصص. لم يُختبر تسجيل أو دخول حقيقي. حالة Realtime العامة سليمة، لكن تفاصيلها الحية تعرض `db_connected=false` و`replication_connected=false`.
- أرقام بعض migrations المحلية تختلف عن سجل Anmessa، ويوجد migration محلي لا يظهر في السجل الحي. لا تُستخدم `supabase db push` قبل مطابقة المخطط وسجل migrations.
- Production Vercel ما زال على النسخة القديمة المبنية من `main` عند commit الأساس؛ لا تفترض أن Firebase متوقفة أو أن بيانات المصدر ثابتة. يلزم تصدير نهائي/مزامنة فروق أو نافذة إيقاف كتابة مخططة عند القطع.
- لا توجد أداة Firebase متاحة لهذه الجلسة، ولا توجد أعداد/نسخة احتياطية من Auth أو Firestore أو Storage. نتائج Supabase الفارغة لا تثبت أن Firebase فارغة.

## 2. قاعدة الهوية: لا تخلط Firebase UID مع Supabase Auth UUID

```text
Firebase Auth uid (نص قديم ثابت) ───────────────► public.profiles.id
Supabase auth.users.id (UUID جديد) ─────────────► public.profiles.auth_user_id
                                                    │ unique FK
                                                    └─ ربط جلسة الدخول بالملف القديم
```

- يُفضّل إبقاء UID القديم في `profiles.id`؛ العمود نصّي، وجداول التطبيق تشير إليه، كما أن مخزن المتصفح القديم يستخدم المفتاح `animeista-user-data-v1:<uid>`. إبقاء القيمة نفسها يساعد على عدم فصل ذاكرة الجهاز القديمة عن الحساب نفسه.
- `auth.users.id` هو معرّف Supabase مختلف؛ لا يُفترض أن يساوي Firebase UID ولا يُستبدل به في حقول العلاقات. أنشئ **خريطة تقاطع خاصة ومؤقتة** `firebase_uid → supabase_auth_user_id` ضمن سجل الاستيراد الآمن، ثم اربطها بـ`profiles.auth_user_id`.
- البريد وحده ليس مفتاح دمج آمنًا. يمكن استخدام `bootstrap_profile` الحالي للربط فقط عندما يكون بريد Supabase موثّقًا ويوجد ملف واحد بالضبط غير مرتبط وبالبريد نفسه بعد التطبيع. افحص التكرار بعد `lower(trim(email))`؛ البريد المكرر أو غير الموثق أو المفقود يُعزل للمراجعة ولا يُدمج تلقائيًا.
- صدّر حالة `disabled` ومزوّدي الهوية وأوقات الإنشاء/آخر دخول. يجب أن يبقى المستخدم المعطّل ممنوعًا من استخدام التطبيق، وأن تُختبر مطابقة حظر جلسة Supabase؛ لا يكفي تغيير `profiles.disabled` دون اختبار مسارات Auth وRLS.
- لا تُدخل كلمات مرور نصية أو أسرار مزوّد إلى مستودع/تقرير. لا تفترض توافق تجزئات Firebase (مثل SCRYPT) مع Supabase؛ تحقّق من مسار استيراد رسمي متوافق قبل لمس بيانات المصادقة. إن لم يكن مدعومًا، تُعتمد آلية إعادة تحقق/تعيين كلمة مرور للمستخدمين مع إبقاء Firebase فعالة حتى نجاحها.
- دور `owner` استثنائي: لا يُستورد من claim أو metadata يرسلها المتصفح. يجب مطابقة سجل `system_settings/project_owner` مع حساب Auth فعلي وبريد موثّق ومزوّد Google؛ يجب أن يبقى مالك واحد موثوق فقط. أوقف الاستيراد إذا ظهرت عدة سجلات مالك أو تعارضت هوية المالك.

## 3. خريطة المصدر إلى الهدف

تُحوَّل أسماء الحقول الأساسية من camelCase إلى snake_case في الأعمدة. تحفظ الحقول غير الأساسية في عمود JSONB المناظر حيث يتوفر، مع بقاء أسماء الحقول داخل JSONB كما في المصدر لتوافق محولات التطبيق. لا تُسقط الحقول غير المعروفة بصمت.

| مصدر Firebase | هدف Supabase | قواعد التحويل والتحقق |
|---|---|---|
| Auth user (`uid`, `email`, `emailVerified`, `disabled`, `displayName`, `photoURL`, مزوّدو الهوية والأوقات) | `auth.users` عبر مسار Supabase Auth الإداري، ثم `profiles` | سجل Auth لا يُكتب مباشرة إلى جداول `public`. احتفظ بالـUID في `profiles.id`، واربط UUID الجديد في `auth_user_id`. طابق حالة التأكيد والتعطيل ومزوّدي الهوية؛ خزّن خريطة التقاطع خارج المتصفح. افحص الحسابات بلا بريد والتكرارات قبل الإنشاء. |
| `users/{uid}` | `profiles` | `uid→id`, `email→email`, `displayName→display_name`, `photoURL→photo_url`, `bio→bio`, `visibility→visibility`, `createdAt/updatedAt→created_at/updated_at`, `disabled→disabled`. اربط `avatar_media_id` و`cover_media_id` بعد نقل الملف. إذا كان الرابط صورة Google خارج Firebase يمكن الاحتفاظ به بعد التحقق؛ رابط Firebase token لا يُستخدم كمرجع دائم بعد النقل. |
| `users/{uid}.preferences` إذا كان موجودًا فعلًا | `user_preferences` | ضع كائن التفضيلات في `data` مع UID القديم في `user_uid`. لا تخلط هذا مع بيانات `localStorage` التي ليست ضمن تصدير Firestore. عند وجود نسختين محلية وسحابية لا تستبدل إحداهما بالأخرى قبل سياسة دمج وموافقة. |
| `roles/{uid}` | `profiles.role` | تحقّق من الأدوار المسموحة (`guest/member/moderator/admin/owner`). أدوار المستخدمين العادية تُنقل بعد مطابقة الحساب. `owner` لا يُمنح إلا من سجل المالك الموثق. مخطط `profiles` لا يحفظ سجل `createdAt/updatedAt/updatedBy` الخاص بوثيقة الدور؛ يجب حفظه في أرشيف المصدر أو اعتماد حقل/جدول إضافي قبل الاستيراد، لا إسقاطه. |
| `system_settings/{key}` | `system_settings` | `key` يبقى كما هو، و`value` يحفظ JSON، و`updatedBy→updated_by`, `updatedAt→updated_at`. راجع خصوصًا `project_owner` و`app_config`؛ لا تنشئ إعداد مالك من تخمين. |
| مجموعات الكتالوج `anime`, `manga`, `seasons`, `news`, `events`, `characters`, `companies`, `people`, `quotes`, `promotions`, `home_banners`, `stories`, `staff`, `support_faqs`, `store_items` | `catalog_items` | اسم المجموعة يصبح `collection_name`، وDocument ID يبقى `id`، والحقول الأساسية `title/status/position/image_media_id`، وبقية الحقول المعروفة/المعتمدة في `data` كـJSONB. `createdBy/updatedBy→created_by/updated_by`. لا تُحمّل `public_profiles`؛ إنها View مشتقة وليست جدول استيراد. تحقق من حدود الحالة والعدد والأنواع قبل الإدخال. |
| `groups/{groupId}` | `groups` | حافظ على `id`; `title`, `description`, `status`, `privacy`, `staffOnly→staff_only`, `ownerUid→owner_uid`, `createdByUid→created_by_uid`, `creationRequestId→creation_request_id`, `imageMediaId→image_media_id`, الأوقات والحقول المقابلة. ضع بقية الحقول في `group_data`. احسب `member_count` من العضويات وقارنه بالقيمة القديمة قبل اعتمادها. |
| `groups/{groupId}/members/{uid}` | `group_members` | `group_id` من المجموعة و`user_uid` من UID العضو/معرّف الوثيقة، `role`, `joinedAt→joined_at`; الباقي في `member_data`. المفتاح المستهدف مركب `(group_id,user_uid)`. لا تُنشئ عضوًا إذا لم يوجد ملف مطابق؛ اعرض العضوية اليتيمة للمراجعة. |
| `posts/{postId}` | `posts` | حافظ على `id`, `ownerUid→owner_uid`, `text`, `mentions`, `links`, `visibility`, `status`, الأوقات. خزّن الحقول الإضافية في `post_data`. المرفق لا يظل URL Firebase؛ يُنقل إلى `media_objects` ثم يربط عبر `media_id`. قارن `likeCount/commentCount` بالصفوف الفعلية قبل إعادة حسابها. |
| `comments/{commentId}` | `comments` | `postId→post_id`, `ownerUid→owner_uid`, `text/status/visibility` والأوقات؛ الباقي في `comment_data`. يجب أن يوجد المنشور المشار إليه؛ لا تُسقط تعليقًا يتيمًا. |
| `likes/{likeId}` | `likes` | حافظ على معرّف الوثيقة حيث أمكن، و`userUid→user_uid`, `postId→post_id`, `createdAt→created_at`. المفتاح الفريد `(user_uid,post_id)` يمنع تكرار الإعجاب؛ احصر التكرار وتعارض الوثائق قبل الاستيراد. |
| `follows/{followId}` | `follows` | حافظ على ID، و`followerUid→follower_uid`, `followingUid→following_uid`, والأوقات. افحص الطرفين، التكرار، والعلاقة الذاتية؛ المخطط يمنع متابعة المستخدم لنفسه. |
| `reports/{reportId}` | `reports` | اربط `reporterUid`, `targetType`, `targetId`, `reason`, `details`, `status`, `resolution`, `reviewedBy`, `reviewedAt`; الحقول الإضافية في `report_data`. تحقق من قيم الأنواع والحالات ومن بقاء الهدف قابلًا للتفسير. |
| `wallets/{uid}` | `wallets` | `uid→user_uid`, `balance`, `schemaVersion→schema_version`, `initialGrantApplied/At→initial_grant_applied/_at`, والأوقات؛ المتبقي في `wallet_data`. الرصيد عدد صحيح ضمن قيود المخطط. لا تُفعّل المنحة الابتدائية مجددًا لمحفظة سبق أن تلقتها. |
| `wallets/{uid}/transactions/{txId}` | `wallet_transactions` | حافظ على `id`, `wallet_uid`, `type`, `amount`, `balanceBefore/After`, `reason`, `createdBy`, `createdByRole`, `requestId`, `referenceId`, `createdAt`; الباقي في `transaction_data`. إذا كان `createdBy='system'` فلا تكتبه في FK `created_by`؛ اجعله `NULL` مع حفظ القيمة الأصلية في الحقل/JSONB المناسب. افحص UUIDs في `request_id` وحدود الرصيد وتسلسل الدفتر. |
| `wallets/{uid}/purchases/{itemId}` | `store_purchases` | `(wallet_uid,item_id)` مفتاح مركب؛ حافظ على `title`, `cost`, `purchasedAt→purchased_at`; الباقي في `purchase_data`. طابق الشراء مع عنصر المتجر ومعاملة الخصم، ولا تعِد تنفيذ الشراء. |
| `admin_logs/{logId}` | `admin_logs` | حافظ على المعرّف والفاعل/الدور/الإجراء/نوع المورد/معرّفه والتفاصيل و`requestId` والوقت. إذا تعذر ربط فاعل تاريخي بملف، لا تخترع ملفًا؛ عالج FK nullable وسجل الاستثناء مع إبقاء هوية المصدر في `details`/أرشيف الاستيراد. |
| `groups/{groupId}/messages/{messageId}` إن ظهرت في التصدير | `chat_conversations`, `chat_members`, `chat_messages` | أنشئ محادثة مجموعة واحدة لكل مجموعة باستخدام دالة ID الحتمية الموجودة `groupChatConversationId(groupId)`، واربطها بـ`group_id`; انقل العضويات إلى `chat_members`. `text→body`, و`mediaType→message_type`, ومرفق الملف إلى `media_id`, والحقول الأخرى إلى `payload`. قواعد Firestore تسمح بهذا المسار، لكن عميل `HEAD` الذي فُحص لا يحتوي كتابة Firebase لهذه الرسائل؛ ظهرت المحادثات القديمة أيضًا في `localStorage`. لذلك لا تفترض وجود/عدم وجود رسائل سحابية قبل جرد التصدير. لا تنشئ محادثات مباشرة من سجل محلي أو تخمين. |
| `users/{uid}/notifications/{id}` إن وجدت | `notifications` | `recipient_uid` هو UID القديم، والفاعل/النوع/العنوان/النص/البيانات/`readAt/createdAt` إلى الأعمدة المقابلة. قواعد Firebase تسمح بالمسار لكن لا يظهر في `HEAD` كاتب Cloud Function له؛ احصِ التصدير أولًا. |
| `users/{uid}/devices/{deviceId}` ورموز FCM | **لا تُنسخ إلى** `push_subscriptions` | رمز FCM ليس Web Push subscription ولا يحتوي مفاتيح `p256dh/auth` المطلوبة. احتفظ بعدد الرموز وحالتها في محضر المطابقة فقط؛ يعيد المستخدم منح الإذن لتسجيل اشتراك Web Push جديد. لا تحذف الرموز القديمة قبل القطع المعتمد. |
| ملفات Firebase Storage (`profiles/{uid}/…`, `admin-assets/{collection}/{item}/…`, `chat-media/{uid}/{conversation}/…`) | bucket الخاص `anmessa-files` + `media_objects` + مراجع الجدول المناسبة | انسخ البايتات نفسها، وأنشئ UUID جديدًا لـ`media_id` ومسارًا آمنًا، واحفظ جدول crosswalk من Firebase object path إلى media ID. حدّث صورة الملف/الغلاف/المنشور/المجموعة/الكتالوج/الرسالة. خزّن MIME والحجم والاسم والتواريخ وchecksum. لا تستخدم download token القديم؛ لا تترك رابط Firebase نشطًا في سجل مستهدف. اعزل الملفات التي تتجاوز 50 MiB أو نوعها غير مسموح بدل إسقاطها. |
| `localStorage` على أجهزة المستخدمين (`animeista-user-data-v1:<uid>`, known accounts, chat history, تفضيلات وبيانات محلية) | لا يظهر في تصدير Firebase؛ جزء منه يمكن مزامنته لاحقًا إلى `user_preferences` | أبقِ التخزين المحلي القديم دون مسح. الحفاظ على `profiles.id=Firebase uid` يبقي مفتاح الجهاز ثابتًا في المتصفح ذاته. هذا لا ينقل أجهزة أخرى أو بيانات متصفح محذوفة؛ لا تعدّ بيانات localStorage ضمن حصيلة Firestore. افحص روابط الصور القديمة في `profileCover` قبل إيقاف Firebase Storage. |
| Firebase Analytics | لا يوجد سجل تحليلات في مخطط التطبيق الحالي | في `HEAD` وُجدت تهيئة اختيارية لـAnalytics فقط، ولم تُعثر استدعاءات `logEvent` أو شاشة تقارير. لا تُنشئ أحداثًا أو بيانات تحليلات تخمينية؛ إذا كان هناك تقرير Google Analytics خارجي مطلوب، فيحتاج تصديرًا ومواصفة مستقلة. |

### إعدادات Firebase التي ليست سجلات بيانات

- `firestore.indexes.json` لا يُحوّل إلى صفوف؛ يقابله فهرسة PostgreSQL في migrations المحلية. يجب مراجعة استعلامات التطبيق/خطة تنفيذها بعد وصول البيانات، لا الاكتفاء بوجود فهارس بنفس الاسم.
- `firestore.rules` و`storage.rules` لا تُنسخ نصيًا. يقابلهما RLS وقيود/تحقق `app-api` وStorage الخاص وروابط التنزيل الموقعة؛ تُختبر سياسة كل دور والملف الخاص/العام قبل القطع.
- `.firebaserc`, `firebase.json` وworkflow القديم إعدادات CLI/نشر محلية وليست بيانات. حذفها من working tree لا يعطل مشروع Firebase أو Cloud Functions البعيدة؛ لا تُوقف أو تحذف موارد Google Cloud عبر ذلك.

### حقول لا تملك وجهة مباشرة الآن

المخطط يوفّر JSONB للحقل الإضافي في الكتالوج والمجموعات والمنشورات والتعليقات والبلاغات والمحافظ والمعاملات والمشتريات والعضويات والرسائل والتفضيلات، لكنه لا يوفّر JSONB عامًّا في `profiles` أو سجلًّا منفصلًا لتاريخ `roles`. لذلك يُنشأ قبل أي كتابة **تقرير حقول غير مغطاة** لكل وثيقة. أي حقل مهم بلا عمود/JSONB لا يُهمل؛ يُتخذ قرار موثق إما بإضافة امتداد مخطط معتمد أو الاحتفاظ به في أرشيف مصدر آمن مع تحديد أثر عدم ظهوره داخل التطبيق.

## 4. العلاقات وترتيب الإدخال المقترح

```text
auth.users.id (UUID) ──1:0..1── profiles.auth_user_id (unique)
profiles.id (Firebase UID النصي)
  ├── posts.owner_uid ── posts.id ── comments.post_id
  │                                  └── likes.post_id
  ├── follows.follower_uid / following_uid
  ├── groups.owner_uid / created_by_uid ── groups.id ── group_members.group_id
  │                                                       └── chat_conversations.group_id
  ├── wallets.user_uid ── wallet_transactions.wallet_uid
  │                     └── store_purchases.wallet_uid
  ├── notifications.recipient_uid / actor_uid
  └── media_objects.owner_uid
media_objects.media_id ── profiles.avatar/cover_media_id, catalog_items.image_media_id,
                           groups.image_media_id, posts.media_id, chat_messages.media_id
chat_conversations.id ── chat_members.conversation_id / chat_messages.conversation_id
```

ترتيب الاعتماديات، بعد إقرار ملف الحقول ونجاح dry-run فقط:

1. حفظ تصدير غير قابل للتعديل وحساب SHA-256 وعدّادات المصدر، ثم عمل manifest لكل collection/subcollection وStorage object. لا يُحفظ التصدير أو أي credential داخل Git.
2. توحيد شكل Firestore timestamps إلى UTC، وتحقق IDs والقيم والتكرارات والحقول غير المغطاة. لا تُستبدل الأوقات المفقودة بـ`now()`؛ السجل الذي يحتاج قيمة `NOT NULL` مفقودة يُوقف للمراجعة.
3. إنشاء/استيراد Auth عبر مسار مدعوم وآمن، وتسجيل `firebase_uid → auth_user_id`; ثم إدخال `profiles` بمعرّف UID القديم وربط Auth UUID عند توفره. لا تُكتب `auth.users` يدويًا بـSQL.
4. نسخ الملفات إلى bucket خاص وإنشاء سجلات `media_objects` بعد وجود `profiles`; ابدأ ملفات profiles بمراجع media فارغة ثم اربطها بعد نجاح التحقق. أنشئ crosswalk ثابتًا لكل object.
5. إدخال `catalog_items`, `groups`, `posts`, `system_settings` بعد ملفات المالك/المنشئ والوسائط، مع الحفاظ على IDs الأصلية.
6. إدخال `group_members`, `comments`, `likes`, `follows`, `reports`, `admin_logs` بعد وجود الآباء والملفات التي تشير إليها.
7. إدخال `wallets` ثم المعاملات والمشتريات؛ أدخل عنصر المتجر والدفتر المالي ضمن ترتيب يحقق علاقات الأعمال، ولا تستدعِ purchase/grant APIs أثناء الاستيراد.
8. إن وُجدت رسائل سحابية فعلية، أدخل محادثة المجموعة ثم `chat_members` والرسائل بعد ملفاتها/وسائطها. أدخل الإشعارات السحابية فقط إذا أثبت التصدير وجودها. لا تُدخل FCM tokens كاشتراكات Web Push.
9. تعيين `project_owner` والأدوار الإدارية بعد مطابقة حسابات Auth والبريد الموثق وسجل الملكية. لا تمنح رتبة إدارية بناءً على محتوى غير موثوق في وثيقة مستخدم.

يستخدم أي مستورد لاحق IDs ثابتة وعمليات idempotent، وسجل تقدم خارج التطبيق، حتى يمكن إعادة تشغيل دفعة دون مضاعفة المعاملات أو المشتريات. لا توجد حاليًا جداول staging في المخطط؛ لا تُنشئها على الأساسي ولا تستخدم مفتاح `service_role` في العميل دون موافقة ومراجعة أمنية.

## 5. فحوص السلامة ومعايير النجاح

| الفحص | شرط النجاح قبل اعتبار الدفعة سليمة |
|---|---|
| الجرد والعدادات | لكل collection وsubcollection وStorage prefix مقارنة `source_count` بـ`target_count`. الفرق صفر، باستثناء استثناءات موثقة ومعتمدة مثل FCM tokens والبيانات المحلية. لا يُكتفى بعدّ إجمالي واحد. |
| الحسابات والهوية | لكل حساب مصدر مُضمّن صف تقاطع واحد، ولكل ملف Auth مقصود profile واحد؛ لا تكرار في UID أو Auth UUID أو بريد موثّق بعد التطبيع. عدد السجلات المستثناة وسببها واضح. |
| العلاقات | صفر orphan في `profiles`, `posts/comments/likes/follows`, مجموعات/عضويات، wallets/ledger، notifications/chat/media. السجل اليتيم يُعزل ويُراجع، ولا يُعالج بإنشاء مستخدم وهمي أو إسقاط FK بصمت. |
| IDs والمحتوى | IDs الأصلية غير متغيرة حيث يقبلها المخطط. تحقق hash canonical للحقول المعيارية، ومراجعة عينات عربية/روابط/Unicode/JSON وحقول غير معروفة. لكل حقل تم إسقاطه قرار صريح موثق. |
| التواريخ والحالات | كل Firestore Timestamp يتحول إلى UTC دون فقد الدقة المتاحة. القيم خارج قيود `status`, `visibility`, role أو حدود المخطط تُحصر قبل الإدخال، ولا تُبدّل تلقائيًا. |
| المحافظ | كل balance عدد صحيح ضمن 0..1,000,000,000. المعاملات مرتبة ومتسقة (`balance_after` للسابقة يساوي `balance_before` للتالية عند وجود السجل)، والرصيد النهائي يطابق آخر أثر/رصيد المصدر. طابق مشتريات المتجر مع خصوماتها وسجل المنحة الابتدائية كي لا تُكرّر. |
| العدّادات | `groups.member_count` يقارن بعدد `group_members`. `posts.like_count/comment_count` تقارن بعدد الإعجابات والتعليقات؛ أي اختلاف يُسجل ويُعتمد نهج المحافظة/إعادة الحساب قبل الاستيراد. |
| الوسائط | عدد/حجم الملفات المنقولة، MIME، المسار، وSHA-256 للبايتات تتطابق؛ كل `media_id` يشير إلى object في bucket الخاص، وكل مرجع ملف يعود إلى سجل صالح. لا روابط Firebase token باقية في الحقول النشطة. |
| الخصوصية والصلاحيات | اختبارات جلسات guest/member/moderator/admin/owner تؤكد RLS، خصوصية الملفات، تعطيل الحساب، صلاحيات لوحة الإدارة، ومنع المدير من صلاحيات المالك. لا تُضعف أي سياسة للوصول إلى البيانات. |
| الوظائف الحية | نشر `app-api` واختبار التسجيل والتأكيد وGoogle والاستعادة والمجموعة والرسائل والوسائط والمحافظ والإدارة والإشعارات بحسابات اختبار مخولة؛ يلزم نجاح اتصال Realtime الفعلي. حاليًا الوظيفة غير منشورة، SMTP غير مخصص، وRealtime يعرض اتصال قاعدة بيانات غير سليم، لذا هذه الفحوص **غير ممكنة بعد**. |
| التحقق النهائي | تقرير manifest يوضح المصدر والهدف والاستثناءات والـhashes، وتُراجع النتائج مع المستخدم قبل أي إيقاف/حذف. الاحتفاظ بنسخة Firebase وخطة rollback حتى إقرار القطع. |

## 6. خطة التزامن والقطع دون فقد

1. لا تبدأ التصدير النهائي الوحيد ما دام Production القديم قد يقبل كتابات. ابدأ بجرد/نسخة أولية، ثم حدّد طريقة لحصر الفروقات: إعادة تصدير incremental حيث تسمح الأدوات، أو نافذة تجميد كتابة قصيرة مع تصدير نهائي. لا تعتمد على dual-write غير موجود في الكود.
2. أبقِ Firebase Authentication/Firestore/Storage متاحة أثناء استيراد واختبارات Supabase، ولا تغيّر مسارات تسجيل الدخول على Production قبل اجتياز اختبارات الحسابات والبيانات.
3. عند كل مرحلة، احفظ manifest وعدادات قبل/بعد ولقطة target للرجوع. استعمل هدف Anmessa المعتمد فقط؛ لا توجه البيانات إلى مشروع `NICKsd Migration Preview` دون موافقة منفصلة.
4. أنشئ Preview للتطبيق فقط بعد جاهزية `app-api` وAuth/redirects وRealtime؛ لا تنشر Production تلقائيًا. إدخال أي حساب/سجل اختبار دائم إلى Anmessa يحتاج موافقة مسبقة.
5. بعد التحقق، حدّد cutover واضحًا، ثم أبقِ Firebase في وضع احتفاظ/قراءة أو استمرار محسوب لفترة مراجعة. لا تحذف الحسابات أو Firestore أو Storage أو مشروع Firebase إلا بموافقة صريحة منفصلة بعد مطابقة كاملة وفترة rollback متفق عليها.

## 7. بوابات تمنع بدء الاستيراد

لا تبدأ أي كتابة إلى Anmessa قبل استيفاء جميع ما يلي:

- توفير تصدير Auth وFirestore وStorage آمن مع manifest/عدادات، أو مسار Firebase موثوق ومصرح به. لا تُرسل مفاتيح/كلمات مرور في المحادثة.
- تدقيق الحقول الفعلية مقابل هذه الخريطة، وحسم البيانات غير المغطاة وملفات التخزين والبيانات المحلية.
- إقرار طريقة استيراد كلمات المرور/هوية Google، والتعامل مع الحسابات المكررة وغير الموثقة والمعطلة، والتحقق من مالك المشروع.
- مطابقة migrations المحلية بالبعيدة: `create_application_schema` محلي `20261218231900` مقابل البعيد `20261219131046`؛ `bootstrap_verified_email_linking` محلي `20261219030344` مقابل البعيد `20261219131428`؛ `remove_unused_staging_artifacts` المحلي `20261219122336` غير موجود في سجل البعيد. لا تشغّل `db push` قبل المصالحة.
- تدوير سر Google OAuth الذي ظهر غير مقنّع في استجابة أداة Auth، ومراجعة أسرار Edge Function دون نسخ قيمها للمحادثة. إعداد SMTP وRealtime/وظيفة `app-api` تحتاج استكمالًا واختبارًا مستقلًا؛ لا تعِد إنشاء المشروع.
- نجاح dry-run بلا كتابات، وقبول تقرير العدادات/الـhash/FK/المحافظ والوسائط، ثم موافقة المستخدم الصريحة على **الاستيراد**. موافقة الاستيراد لا تعني موافقة حذف Firebase أو نشر Production.

**الخلاصة:** مخطط Supabase يوفر أهدافًا لمعظم بيانات Firestore المعروفة، ويحافظ `profiles.id` النصي على UID القديم بينما يحتفظ `auth_user_id` بهوية Supabase الجديدة. مع ذلك توجد بيانات لا يمكن تحويلها مباشرةً (رموز FCM)، وحقول/تاريخ أدوار تحتاج قرار حفظ، ومحادثات قديمة تظهر محلية في المصدر لا في Firestore. قاعدة Anmessa فارغة ولم تُفحص بيانات Firebase الفعلية؛ لذلك الخطة جاهزة للمراجعة، لكن إعداد المستورد أو التنفيذ يجب أن ينتظر التصدير والمصالحة وموافقة المستخدم. لا يوجد حذف أو نشر ضمن هذه الخطة.

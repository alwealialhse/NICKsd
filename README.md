# NICKsd — Anmessa

واجهة Anmessa عربية من اليمين إلى اليسار، مبنية باستخدام Vite. يستخدم التطبيق Supabase للمصادقة والبيانات الاجتماعية ومحتوى الإدارة والوسائط الخاصة؛ لا توجد حزمة Firebase مطلوبة من الواجهة أو من هذا المستودع.

## إعداد محلي

المشروع يتطلب Node.js `>=24.12.0`.

```sh
npm ci
cp .env.example .env.local
```

ضع مفتاح العميل العام (Publishable Key) لمشروع Supabase في `VITE_SUPABASE_PUBLISHABLE_KEY` داخل `.env.local`. المتغير القديم `VITE_SUPABASE_ANON_KEY` مدعوم للتوافق. ثم شغّل:

```sh
npm run dev
npm run build
```

عنوان المشروع الجديد مضبوط في `.env.example` و`supabase/config.toml`: `euuyqxkzpjiznpmkmecw` (`ap-southeast-1`). مفتاح العميل العام مطلوب للتشغيل، ولم يُضمّن في المستودع. لا تضع `service_role` أو كلمة مرور قاعدة البيانات أو سر Google OAuth في متغيرات `VITE_*` أو في ملفات الواجهة.

## قاعدة بيانات Supabase والمصادقة

تطابق ملفات `supabase/migrations/` سجل المشروع الجديد، وقد طُبقت الهجرات الثلاث عليه (`fresh_schema`, `supabase_runtime`, `supabase_admin_runtime`). للتحقق من السجل عند إعداد CLI:

```sh
npx supabase login
npx supabase link --project-ref euuyqxkzpjiznpmkmecw
npx supabase migration list --linked
```

قبل دفع أي هجرة مستقبلية، راجع قائمة الهجرات المحلية والبعيدة لتجنب إعادة تطبيق تغييرات المخطط.

في إعدادات Supabase الحالية:

1. موفر Google ما زال معطلًا. لإكماله، فعّل **Authentication → Providers → Google** وأدخل Client ID وClient Secret الخاصين بتطبيق OAuth. أضف عنوان رد الاتصال الذي يعرضه Supabase إلى Google Cloud Console؛ للمشروع الحالي هو `https://euuyqxkzpjiznpmkmecw.supabase.co/auth/v1/callback`. لا تحفظ السر في المستودع أو في متغيرات `VITE_*`.
2. ضُبط **Authentication → URL Configuration** على `https://nicksd-anmessa.vercel.app`. قائمة Redirect URLs الحالية تشمل `https://nicksd-anmessa.vercel.app/**` و`https://nicksd-anmessa-ragnarok-8fd3.vercel.app/**` ومعاينات المشروع `https://nicksd-anmessa-git-*-ragnarok-8fd3.vercel.app/**` والتطوير المحلي `http://localhost:3000/**`.
3. أضيف `public.notifications` إلى `supabase_realtime`. رغم أن خدمة Realtime تعرض حالة صحية، لا يزال فحص Supabase يعيد `db_connected=false` و`replication_connected=false`؛ لا تعتمد على البث الفوري قبل تأكيد اتصال الخدمة.
4. أُنشئ مشروع Vercel جديد باسم `nicksd-anmessa` ورُبط بالمستودع، وأُضيفت إليه متغيرات `VITE_SUPABASE_URL` و`VITE_SUPABASE_PUBLISHABLE_KEY` للإنتاج والتطوير والمعاينات. رابطه `https://nicksd-anmessa.vercel.app`؛ لم يُنشر الفرع الحالي عليه بعد.

إنشاء أول ملف مستخدم يتم عند تسجيل الدخول بـGoogle. يمنح RPC المالك الدور الثابت للحساب Google الموثق المحدد في سياسة التطبيق. عمليات الكتابة الحساسة والصلاحيات الإدارية تتحقق من الدور مجددًا داخل Postgres.

## الوسائط والإشعارات

يُنشئ المخطط مخزن Supabase Storage خاصًا باسم `anmessa-files`. تُرفع صور الملف الشخصي والإدارة إلى مسارات مقيدة، وتُعرض بروابط موقعة. الإشعارات الإدارية تُحفظ في قاعدة البيانات وتُبث عبر Supabase Realtime؛ هذا ليس إرسال Web Push إلى جهاز مغلق.

## البيانات والنشر

لم تُنقل بيانات Firebase أو بيانات من مشاريع Supabase السابقة إلى المشروع الجديد، وفق قرار النطاق؛ وحُذفت مشروعات Supabase السابقة بعد إنشاء المشروع الجديد. تبقى تفضيلات التطبيق المحلية في تخزين المتصفح على الجهاز الحالي فقط؛ لا تُرفع تلقائيًا إلى Supabase. تغييرات المستودع لا تنشر الموقع بنفسها. إعداد Netlify موجود في `netlify.toml`، وتُضبط متغيرات البناء والنشر في لوحة الاستضافة.

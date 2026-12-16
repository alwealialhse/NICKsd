# Animeista mobile UI

## تشغيل محلي

يتطلب Node.js 24.12 أو أحدث وnpm.

```sh
npm install
npm run dev
```

لإنشاء نسخة الإنتاج:

```sh
npm run build
```

## Firebase

إعدادات تطبيق Firebase وتهيئة Analytics وAuthentication موجودة في `firebase.js`. إعدادات الويب (بما فيها `apiKey`) تُضمّن في تطبيق المتصفح وليست أسرار خادم؛ احمِ البيانات عبر Firebase Security Rules.

يتطلب دخول التطبيق تسجيل الدخول عبر **Google** فقط. فعّل مزوّد Google في Firebase Authentication، وأضف نطاق التطوير والنطاق `anmenis.netlify.app` (ونطاق المعاينة إن لزم) إلى **Authorized domains**. بيانات Firebase الظاهرة للمتصفح إعدادات عامة؛ احمِ أي بيانات سحابية عبر قواعد Firebase المناسبة.

## النشر على Netlify أو Vercel

إعدادات Netlify موجودة في `netlify.toml`، وإعداد Vercel في `vercel.json`. استخدم أمر البناء `npm run build` ومجلد النشر `dist`؛ تُعاد مسارات دعوات المجموعات إلى التطبيق لفتح الرابط مباشرة. يستخدم البناء Node.js 24.12.0 أو أحدث.

بعد النشر، أضف نطاق الموقع الفعلي إلى Firebase Authentication ضمن **Authorized domains** حتى يعمل تسجيل الدخول عبر Google.

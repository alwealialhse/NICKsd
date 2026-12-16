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

لتفعيل تدفقات صفحة الدخول، فعّل مزوّدي **Email/Password** و**Google** و**Apple** من Firebase Authentication، وأضف نطاق التطوير والنطاق `anmenis.netlify.app` (ونطاق المعاينة إن لزم) إلى **Authorized domains**. تسجيل البريد وكلمة المرور يعمل عبر Firebase Auth؛ حقول الدخول تقبل البريد الإلكتروني، أما تسجيل الدخول باسم المستخدم فيحتاج إعداد ربط أسماء المستخدمين بالبريد في قاعدة بيانات.

## النشر على Netlify

إعدادات البناء موجودة في `netlify.toml`: الأمر `npm run build` ومجلد النشر `dist`، مع إعادة توجيه مسارات التطبيق إلى `index.html`. اربط المستودع بحساب Netlify واختر الفرع المطلوب؛ يستخدم البناء Node.js 24.12.0.

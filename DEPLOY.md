# دليل نشر SmartDocs AI للعامة

المشروع مجهز للعمل في الإنتاج بطريقتين: **نشر موحّد (الأسهل)** حيث يقدّم خادم Express الواجهة الأمامية والـ API معاً، أو **نشر منفصل** (الواجهة على Vercel/Netlify والخادم على Render/Railway).

---

## 1. قبل النشر (خطوة أمان إلزامية)
1. **دوّر المفاتيح السرية** قبل النشر العام (لا تعِد استخدام مفاتيح التطوير التي كانت في الأرشيف):
   - أنشئ `JWT_SECRET` عشوائياً جديداً (32 حرفاً فأكثر):
     ```bash
     node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
     ```
   - في **MongoDB Atlas**: تأكد من السماح بالاتصال من عناوين الاستضافة (أو `0.0.0.0/0` مع كلمة مرور قوية).
   - أنشئ مفتاح API جديداً لـ Gemini أو OpenAI وفعّل حدود الإنفاق (Budget Cap) في حساب المزوّد.
2. **تأكد من عدم رفع `server/.env`** إلى GitHub (ملف `.gitignore` يتجاهله بالفعل).

---

## 2. النشر السريع عبر Render (مرفق ملف `render.yaml`)
1. ارفع المشروع إلى مستودع GitHub خاص أو عام (بعد التأكد من عدم وجود `server/.env`).
2. في لوحة **Render** اختر **New + ← Blueprint** واختر المستودع؛ سيقرأ `render.yaml` تلقائياً.
3. أدخل المتغيرات المطلوبة:
   - `MONGODB_URI`
   - `OPENAI_API_KEY`
   - (سيُولّد Render قيمة `JWT_SECRET` تلقائياً، ويشغّل `SERVE_CLIENT=true` و`TRUST_PROXY=1`).
4. بعد النشر، اختبر الرابط `https://your-app.onrender.com/api/health`.

---

## 3. النشر عبر Docker (VPS / Railway / Fly.io)
```bash
docker build -t smartdocs-ai .
docker run -d \
  --name smartdocs-ai \
  -p 5000:5000 \
  -e MONGODB_URI="mongodb+srv://..." \
  -e JWT_SECRET="your_64_char_random_secret" \
  -e OPENAI_API_KEY="your_api_key" \
  -e OPENAI_BASE_URL="https://generativelanguage.googleapis.com/v1beta/openai/" \
  -e OPENAI_MODEL="gemini-3.5-flash-lite" \
  -e TRUST_PROXY="1" \
  smartdocs-ai
```

---

## 4. النشر المنفصل (Vercel للواجهة + Render/Railway للخادم)
- في **الخادم**: اضبط `SERVE_CLIENT=false` و`CLIENT_ORIGIN=https://your-frontend.vercel.app`.
- في **الواجهة (Vercel)**:
  - Root Directory: `client`
  - Build Command: `npm run build`
  - Output Directory: `dist`
  - Environment Variable: `VITE_API_URL=https://your-backend.onrender.com/api`

---

## 5. صلاحيات الإدارة (Admin) وخطط الاشتراك SaaS
- **تعيين المسؤول الأول (`ADMIN_EMAIL`)**: أضف بريدك في متغير البيئة `ADMIN_EMAIL` (على Render/Docker/server/.env). لا يحصل أي حساب على صلاحية `admin` إلا إذا كان بريده مفعّلاً (`emailVerified: true`) ومطابقاً لـ `ADMIN_EMAIL` (أو تمت ترقيته من لوحة الإدارة).
- **خطط الاشتراك الثلاث (Free / Pro / Business)**: تُحفظ الأسعار والحدود في قاعدة البيانات (`Plan` collection) وتُنشأ تلقائياً عند التشغيل:
  - `free`: `$0` | `pro`: `$9` | `business`: `$29`
  - يمكن تعديل جميع الأسعار والحدود مباشرة من تبويب **الخطط والأسعار** في لوحة الإدارة دون تعديل الكود.
- **مراقبة تكلفة الذكاء الاصطناعي**: اضبط `AI_MONTHLY_BUDGET_USD` (الافتراضي `50`) لعرض تنبيه تلقائي في لوحة الإدارة عند تجاوز 80% من الميزانية الشهرية.

## 6. حدود الاستخدام والحماية المدمجة
- **الحد اليومي والشهري للذكاء الاصطناعي**، **حد المستندات**، **حد التخزين (`MB`)**، و**الحد الأقصى لحجم الملف** (سقف 15 MB متوافق مع حد MongoDB).
- **Rate Limiting & Security**: تنقية حقن NoSQL (`$`, `.`), إبطال الرموز عبر `tokenVersion` عند تغيير كلمة المرور، التحقق من صيغة `.docx` كأرشيف ZIP فعلي، منع تكرار الرفع عبر `SHA-256`، وتوقيعات Webhooks الرسمية (`Blokbay HMAC-SHA256`, `PayPal`, `Stripe`).
- **الخصوصية وإدارة الحساب**: تغيير كلمة المرور، إلغاء التجديد التلقائي، التبديل للخطة المجانية، معاينة الفواتير، وحذف الحساب وجميع مستنداته ومحادثاته نهائياً.

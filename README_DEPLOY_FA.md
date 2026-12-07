# راه‌اندازی نسخه ابری هلو

## معماری
- رابط فعلی هلو در `index.html` حفظ شده است.
- Vite فایل وب را برای انتشار در `dist` می‌سازد.
- Express API احراز هویت، همگام‌سازی داده‌ها، تغییر رمز و رتبه‌بندی را فراهم می‌کند.
- Supabase PostgreSQL فقط از سمت سرور و با Service Role Key استفاده می‌شود.
- Capacitor همان رابط را به پوسته اندروید تبدیل می‌کند.

## ۱) ساخت دیتابیس Supabase
1. در Supabase یک پروژه بسازید.
2. SQL داخل `supabase/schema.sql` را در SQL Editor اجرا کنید.
3. از Project Settings > API، مقدار Project URL و کلید service_role را بردارید.
4. کلید service_role را هرگز در کد مرورگر، GitHub یا پیام عمومی قرار ندهید.

## ۲) انتشار وب روی Render
1. مخزن و شاخه `helo-cloud-platform` را به Render متصل کنید.
2. Blueprint را از فایل `render.yaml` بسازید.
3. برای `SUPABASE_URL` و `SUPABASE_SERVICE_ROLE_KEY` مقادیر پروژه Supabase را در Environment وارد کنید.
4. Render برای `JWT_SECRET` مقدار تصادفی می‌سازد.
5. پس از Deploy، مسیر `/api/health` باید JSON با `ok: true` برگرداند.

## ۳) اندروید
- workflow با نام Build HELO Android APK از GitHub Actions اجرا می‌شود.
- خروجی APK در بخش Actions > Artifacts قرار می‌گیرد.
- پس از اولین Deploy، آدرس واقعی Render را در `public/runtime-config.js` جایگزین `https://helo-platform.onrender.com` کنید و دوباره commit کنید تا APK به API واقعی وصل شود.
- APK فعلی Debug است. برای انتشار عمومی باید کلید امضای Release ایجاد و در GitHub Secrets ذخیره شود و نسخه AAB امضاشده ساخته شود.

## ۴) تست
- ثبت‌نام با نام کاربری ۳ تا ۲۴ کاراکتر انگلیسی/عدد/زیرخط و رمز حداقل ۸ کاراکتر
- ورود در یک دستگاه دوم و بررسی همگام‌سازی
- تغییر رمز و بررسی مجدد ورود
- بررسی جدول رتبه‌بندی

## نکته حریم خصوصی
داده‌های هلو ممکن است شامل اطلاعات مربوط به وزن، تغذیه و وضعیت بدنی باشند. جدول‌ها RLS دارند و هیچ سیاست دسترسی عمومی ندارند؛ تمام دسترسی‌ها فقط از API سرور انجام می‌شود. کلید Service Role فقط باید در متغیر محیطی Render نگهداری شود.

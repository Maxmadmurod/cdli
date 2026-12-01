# KIDCL

Bilet 009 uchun bolalar buyumlari e’lonlari. React manba kodi `src` papkasida.

## Ishga tushirish

Node.js (22 yoki yangiroq), npm va MySQL 8 kerak. MySQL’da `kiyimlar` sxemasi bo‘lishi kerak. `.env.server.example` faylidan `.env.server.local` nusxasini yarating va MySQL ulanish ma’lumotlarini kiriting. Server birinchi ishga tushishda `kidcl_listings` va `kidcl_inquiries` jadvallarini yaratadi va yetishmayotgan boshlang‘ich e’lonlarni qo‘shadi.

PowerShell terminalida loyiha papkasidan quyidagi buyruqlarni bajaring:

```powershell
npm.cmd ci
npm.cmd start
```

Brauzerda [localhost:3000](http://localhost:3000) ni oching.

Telegram tasdiqlashi uchun `.env.server.local` fayliga `TELEGRAM_BOT_TOKEN` va tasodifiy `AUTH_SECRET` ni kiriting. Sir yaratish uchun `node -p "require('node:crypto').randomBytes(32).toString('hex')"` buyrug‘idan foydalaning. Bot server orqali Telegram yangilanishlarini olib turadi. Bitta token uchun bir vaqtning o‘zida bitta serverdan foydalaning.

Katalog hammaga ochiq. Murojaat uchun xaridor yoki sotuvchi akkaunti kerak. Ro‘yxatdan o‘tish va keyingi kirishlarda Telegram’da `@kidsclothes_bot` botiga kiring, «Start»ni bosing va telefon raqamingizni ulashing. Bot bergan bir martalik 6 xonali kodni saytda o‘sha telefon raqami bilan kiriting. Sotuvchi «E’lon joylash» oynasidan rasmli e’lon qo‘shadi. Boshqa bot ishlatilsa, build muhitida `REACT_APP_TELEGRAM_BOT_USERNAME` ni bot nomiga sozlang.

Tayyor buildni mahalliy serverda ochish uchun `npm.cmd run build` va `npm.cmd run serve` buyruqlarini bajaring. Bu rejimda sayt [127.0.0.1:3101](http://127.0.0.1:3101) da ishlaydi.

## Netlify va Cloudflare Tunnel orqali joylash

Bu usulda Netlify sayt fayllarini tarqatadi. API so‘rovlari Cloudflare Tunnel orqali kompyuteringizdagi KIDCL serveriga keladi. Murojaatlar, akkauntlar, e’lonlar va rasmlar kompyuteringizdagi `kiyimlar` sxemasida qoladi.

1. Cloudflare boshqaruvidagi domen uchun **Networking → Tunnels** bo‘limida tunnel yarating. **Published application** marshrutida `api.example.com` kabi subdomen tanlang, xizmat turi **HTTP** va xizmat manzili `127.0.0.1:3101` bo‘lsin. MySQL porti uchun tunnel marshruti ochmang. [Cloudflare Tunnel sozlamalari](https://developers.cloudflare.com/tunnel/get-started/)
2. `.env.server.local` faylidagi mahalliy MySQL sozlamalarini saqlang. `DB_HOST=127.0.0.1`, `DB_NAME=kiyimlar` va `DB_SSL=false` shu rejimga mos. Shu faylga `KIDCL_PUBLIC_URL` sifatida saytning Netlify’dagi HTTPS manzilini, `CLOUDFLARE_TUNNEL_TOKEN` sifatida Cloudflare tunnel tokenini kiriting. `TELEGRAM_BOT_TOKEN` va `AUTH_SECRET` ham shu faylda saqlanadi.
3. API proksisining maxfiy qiymati `.env.server.local` faylida `KIDCL_PROXY_SECRET` nomi bilan saqlanadi. Yangi nusxani sozlayotgan bo‘lsangiz, qiymatni quyidagi buyruq bilan yarating.

   ```powershell
   node -p "require('node:crypto').randomBytes(32).toString('hex')"
   ```

4. Netlify’da Git repozitoriyni import qiling. **Environment variables** bo‘limida `KIDCL_TUNNEL_ORIGIN` qiymatini Cloudflare’dagi HTTPS manzilga (masalan, `https://api.example.com`) sozlang. `KIDCL_PROXY_SECRET` uchun 3-qadamdagi qiymatni aynan takrorlang. Scope tanlash imkoniyati bo‘lsa, **Functions**’ni belgilang. Bu rejimda MySQL paroli va Telegram tokeni kompyuterda saqlanadi. Sozlamalardan keyin Netlify’da yangi deploy boshlang. [Netlify Functions muhit o‘zgaruvchilari](https://docs.netlify.com/build/functions/environment-variables/)
5. Kompyuterda eski KIDCL serveri `3101` portida ishlayotgan bo‘lsa, o‘sha serverni to‘xtating. Keyin loyiha papkasidan buyruqlarni alohida PowerShell oynalarida ishga tushiring. Ikkinchi buyruq `.tools/cloudflared.exe` yoki `PATH` orqali topiladigan `cloudflared` dasturidan foydalanadi.

   ```powershell
   npm.cmd run serve:tunnel
   ```

   ```powershell
   npm.cmd run tunnel:connect
   ```

6. Netlify sayti va tunnel ishlab turganda, Telegram webhookni Netlify saytining haqiqiy manziliga ulang.

   ```powershell
   npm.cmd run telegram:webhook -- https://sizning-saytingiz.netlify.app
   ```

7. Netlify saytida katalogni oching, Telegram orqali ro‘yxatdan o‘ting va sinov e’loni yoki murojaatini saqlang. Yozuvni shu kompyuterdagi MySQL’da tekshiring. Saytning dinamik qismlari uchun kompyuter, MySQL, KIDCL serveri va tunnel ishlashda davom etishi kerak.

## Netlify va tashqi MySQL orqali joylash

1. Tashqi ulanishga ruxsat beradigan MySQL 8 xizmatida `kiyimlar` sxemasini yarating. Mahalliy yozuvlar kerak bo‘lsa, mavjud `kiyimlar` sxemasini eksport qilib, yangi bazaga import qiling. KIDCL uchun shu sxemaga kiradigan alohida MySQL foydalanuvchisini ishlating. Birinchi ishga tushishda server jadvallarni yaratadi va boshlang‘ich e’lonlarni qo‘shadi.
2. Loyihani `.env.server.local` faylisiz Git repozitoriyga yuklang. Netlify’da repozitoriydan loyiha import qiling. `netlify.toml` build buyrug‘i, `build` papkasi, Netlify Function va `/api/*` marshrutini sozlaydi.
3. Netlify’dagi **Environment variables** bo‘limida quyidagilarni kiriting. Agar scope tanlash mumkin bo‘lsa, **Functions** scope’ini belgilang. O‘zgarishlardan so‘ng yangi deploy qiling.

   | O‘zgaruvchi | Qiymat |
   | --- | --- |
   | `DB_HOST`, `DB_PORT` | Tashqi MySQL serverining manzili va porti |
   | `DB_USER`, `DB_PASSWORD`, `DB_NAME` | KIDCL foydalanuvchisi, paroli va `kiyimlar` sxemasi |
   | `DB_SSL` | `true`. Xizmat alohida CA bersa, uning PEM matnini `DB_SSL_CA` ga qo‘ying |
   | `TELEGRAM_BOT_TOKEN` | BotFather’dagi bot tokeni |
   | `AUTH_SECRET` | `node -p "require('node:crypto').randomBytes(32).toString('hex')"` orqali yaratilgan 64 belgili sir |

4. Sayt joylashgach, quyidagi buyruqda haqiqiy Netlify manzilini qo‘ying. Buyruq ishga tushadigan terminalda `TELEGRAM_BOT_TOKEN` va `AUTH_SECRET` Netlify’dagi qiymatlar bilan bir xil bo‘lishi kerak. Skript `.env.server.local` faylidan ham o‘qiydi.

   ```powershell
   npm.cmd run telegram:webhook -- https://sizning-saytingiz.netlify.app
   ```

   Webhookni ulash o‘sha bot tokenining mahalliy polling rejimini to‘xtatadi. Mahalliy va Netlify rejimlarini bir vaqtda ishlatish uchun alohida botlar kerak. Netlify’dagi `AUTH_SECRET` ni almashtirsangiz, webhookni ham qayta ulang.
5. Netlify saytida katalog, «Kod olish», Telegram orqali ro‘yxatdan o‘tish va sotuvchi rasmi yuklanishini tekshiring.

## Namoyish

1. «Oyoq kiyim» menyusida E03 va E04 ko‘rinadi. «Barchasi» olti e’lonni qaytaradi.
2. «Velosiped» tafsilotini oching. Shaklga «Sinovchi 01» va «Buyumni ko‘rish mumkinmi?» kiriting. Tasdiqda buyum, ism va xabar chiqadi.
3. Bo‘sh yoki faqat bo‘shliqlardan iborat maydon bilan yuborishni sinang. Shakl xatoni ko‘rsatadi.
4. Ro‘yxat, tafsilot va shaklni 390 hamda 1366 piksel kenglikda oching.

Murojaat `kidcl_inquiries` jadvaliga yozilgandan keyin sayt tasdiq va murojaat raqamini ko‘rsatadi.

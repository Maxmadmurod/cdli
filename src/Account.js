import { useState } from 'react';

const configuredBot = process.env.REACT_APP_TELEGRAM_BOT_USERNAME;
const botUsername = /^[a-z][a-z0-9_]{4,31}$/i.test(configuredBot || '') ? configuredBot : 'kidsclothes_bot';
const botUrl = `https://t.me/${botUsername}?start=kidcl`;

export async function api(path, body) {
  const options = body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error('KIDCL serveriga ulanib bo‘lmadi. Sahifani yangilab, qayta urinib ko‘ring.');
  }
  if (response.status === 204) return null;
  let result;
  try {
    result = await response.json();
  } catch {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    throw new Error(local
      ? 'Bu manzilda KIDCL API ishlamayapti. http://127.0.0.1:3101 manzilidagi saytni oching.'
      : 'Bu saytda KIDCL API ulanmagan. Akkaunt yaratish uchun Netlify Functions va API ulanishi kerak.');
  }
  if (!response.ok) throw new Error(result.error || 'So‘rov bajarilmadi.');
  return result;
}

export function AccountForm({ onBack, onSignedIn }) {
  const [mode, setMode] = useState('register');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const registration = mode === 'register';

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      const route = registration ? '/api/auth/register' : '/api/auth/login';
      const result = await api(route, fields);
      onSignedIn(result.user);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-panel" aria-labelledby="account-title">
      <button className="back" type="button" onClick={onBack}>Ortga qaytish</button>
      <h1 id="account-title">{registration ? 'Ro‘yxatdan o‘tish' : 'Akkauntga kirish'}</h1>
      <div className="account-tabs" role="group" aria-label="Akkaunt amali">
        <button type="button" aria-pressed={registration} disabled={busy} onClick={() => { setMode('register'); setError(''); }}>Ro‘yxatdan o‘tish</button>
        <button type="button" aria-pressed={!registration} disabled={busy} onClick={() => { setMode('login'); setError(''); }}>Kirish</button>
      </div>
      <form className="account-form" onSubmit={submit} aria-busy={busy}>
        {registration && (
          <>
            <fieldset>
              <legend>Akkaunt turi</legend>
              <div className="account-roles">
                <label><input type="radio" name="role" value="buyer" defaultChecked /> Sotib oluvchi</label>
                <label><input type="radio" name="role" value="seller" /> Sotuvchi</label>
              </div>
            </fieldset>
            <div className="account-row">
              <label>Ism<input name="firstName" autoComplete="given-name" maxLength={60} required /></label>
              <label>Familiya<input name="lastName" autoComplete="family-name" maxLength={60} required /></label>
            </div>
          </>
        )}
        <label>Telefon raqami
          <input type="tel" name="phone" autoComplete="tel" placeholder="+998 90 123 45 67" maxLength={24} required />
        </label>
        <a className="back code-button" href={botUrl} target="_blank" rel="noreferrer">Telegramdan kod olish</a>
        <p className="code-help">Telegram’da «Start»ni bosing, raqamingizni ulashing va kelgan kodni kiriting.</p>
        <label>Telegram kodi
          <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
            placeholder="6 xonali kod" required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" type="submit" disabled={busy}>
          {busy ? 'Kuting…' : registration ? 'Akkaunt yaratish' : 'Kirishni tasdiqlash'}
        </button>
      </form>
    </section>
  );
}

function readPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Rasmni o‘qib bo‘lmadi.'));
    reader.readAsDataURL(file);
  });
}

export function SellerForm({ onBack, onPublished }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const { photo, price, ...fields } = Object.fromEntries(new FormData(event.currentTarget));
    if (!photo?.size || photo.size > 2 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) {
      setError('2 MB gacha JPG, PNG yoki WebP rasm tanlang.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api('/api/seller/listings', { ...fields, price: Number(price), photo: await readPhoto(photo) });
      onPublished();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-panel" aria-labelledby="seller-title">
      <button className="back" type="button" onClick={onBack}>Katalogga qaytish</button>
      <h1 id="seller-title">E’lon joylash</h1>
      <form className="account-form" onSubmit={submit} aria-busy={busy}>
        <label>Buyum nomi<input name="name" maxLength={120} required /></label>
        <div className="account-row">
          <label>Toifa<select name="category"><option>Kiyim</option><option>Oyoq kiyim</option><option>Anjom</option></select></label>
          <label>O‘lcham yoki yosh<input name="size" maxLength={40} required /></label>
        </div>
        <div className="account-row">
          <label>Holati<select name="condition"><option>Yaxshi</option><option>Yangi</option><option>Qoniqarli</option></select></label>
          <label>Narx, so‘m<input type="number" name="price" min="1" max="4294967295" required /></label>
        </div>
        <label>Tavsif<textarea name="description" maxLength={2000} rows={4} required /></label>
        <label>Buyum rasmi<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required /></label>
        <p className="code-help">JPG, PNG yoki WebP, 2 MB gacha.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>{busy ? 'Joylanmoqda…' : 'E’lonni joylash'}</button>
      </form>
    </section>
  );
}

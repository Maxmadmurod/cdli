import { useEffect, useState } from 'react';
import { Bike, CircleCheck, Footprints, LayoutGrid, LogIn, Menu, PackageOpen, Plus, Search, Shirt } from 'lucide-react';
import { AccountForm, SellerForm, api } from './Account';
import './App.css';

const categories = [
  ['Barchasi', LayoutGrid], ['Kiyim', Shirt], ['Oyoq kiyim', Footprints], ['Anjom', Bike],
];

const priceFormatter = new Intl.NumberFormat('en-US');

function normalizeName(name) {
  return name.trim().toLowerCase().replace(/[‘’ʻʼ`]/g, "'");
}

function ItemVisual({ item, onSelect }) {
  return (
    <div className={'item-visual ' + item.color}>
      {item.photoUrl ? <img className="uploaded-photo" src={item.photoUrl} alt={item.name} /> :
        <span className="item-photo" aria-hidden="true" />}
      <span className="item-id">{item.id}</span>
      {onSelect && (
        <button className="item-button" aria-label={item.name + ' tafsilotlari'} onClick={onSelect}>
          <Plus size={20} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function ItemInfo({ item }) {
  return (
    <>
      <p className="item-meta">{item.type} · {item.size}</p>
      <p className="item-condition"><span className={item.condition === 'Yaxshi' ? 'good' : 'fair'} />{item.condition}</p>
      <p className="price">{priceFormatter.format(item.price).replace(/,/g, ' ')} <small>so‘m</small></p>
    </>
  );
}

function ItemDetail({ item, user, onBack, onRequireAccount, resumeInquiry }) {
  const [formOpen, setFormOpen] = useState(resumeInquiry);
  const [errors, setErrors] = useState({});
  const [receipt, setReceipt] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const message = data.get('message').trim();
    setErrors({
      message: message ? '' : 'Qisqa xabar yozing.',
    });
    setSaveError('');
    if (!message) return;

    setSaving(true);
    try {
      setReceipt(await api('/api/inquiries', { listingId: item.id, message }));
    } catch (error) {
      setSaveError(error.message || 'Murojaat saqlanmadi. Qayta urinib ko‘ring.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button className="back" onClick={onBack}>E’lonlarga qaytish</button>
      <section className="detail">
        <ItemVisual item={item} />
        <div className="detail-copy">
          <h2>{item.name}</h2>
          <ItemInfo item={item} />
          {item.description && <p className="item-description">{item.description}</p>}
          {!formOpen && <button className="primary" onClick={() => user ? setFormOpen(true) : onRequireAccount()}>Murojaat yuborish</button>}
        </div>
      </section>
      {formOpen && (receipt ? (
        <section className="receipt" role="status">
          <h2><CircleCheck size={18} aria-hidden="true" /> Murojaat saqlandi</h2>
          <dl>
            <dt>Buyum</dt><dd>{item.name}</dd>
            <dt>Ism</dt><dd>{receipt.name}</dd>
            <dt>Xabar</dt><dd>{receipt.message}</dd>
          </dl>
          <p>Murojaat raqami {receipt.id}</p>
        </section>
      ) : (
        <form className="contact" noValidate aria-busy={saving} onSubmit={submit}>
          <h2>Murojaat yuborish</h2>
          <label htmlFor="buyer-name">Ism</label>
          <input id="buyer-name" value={user ? `${user.firstName} ${user.lastName}` : ''} readOnly />
          <label htmlFor="buyer-message">Qisqa xabar</label>
          <textarea id="buyer-message" name="message" rows={4} maxLength={2000} required
            aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? 'message-error' : undefined} />
          {errors.message && <p className="error" id="message-error" role="alert">{errors.message}</p>}
          {saveError && <p className="error" role="alert">{saveError}</p>}
          <button className="primary" type="submit" disabled={saving}>{saving ? 'Saqlanmoqda…' : 'Yuborish'}</button>
        </form>
      ))}
    </>
  );
}

function App() {
  const [category, setCategory] = useState('Barchasi');
  const [selected, setSelected] = useState(null);
  const [menuOpen, setMenuOpen] = useState(true);
  const [search, setSearch] = useState('');
  const [catalog, setCatalog] = useState({ items: [], status: 'loading' });
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [user, setUser] = useState(null);
  const [panel, setPanel] = useState(null);
  const [resumeInquiry, setResumeInquiry] = useState(false);
  const [notice, setNotice] = useState('');
  const query = normalizeName(search);
  const visibleItems = catalog.items.filter(item => (
    (category === 'Barchasi' || item.type === category) &&
    normalizeName(item.name).includes(query)
  ));

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/listings', { headers: { Accept: 'application/json' }, signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('Catalog unavailable');
        return response.json();
      })
      .then(items => {
        if (!Array.isArray(items)) throw new Error('Invalid catalog');
        if (!controller.signal.aborted) setCatalog({ items, status: 'ready' });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCatalog({ items: [], status: 'error' });
      });
    return () => controller.abort();
  }, [loadAttempt]);

  useEffect(() => {
    let active = true;
    api('/api/auth/session').then(result => {
      if (active) setUser(current => current || result.user);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  function navigate(nextCategory) {
    setCategory(nextCategory);
    setSelected(null);
    setPanel(null);
    setResumeInquiry(false);
    window.scrollTo(0, 0);
  }

  function openAccount(fromInquiry = false) {
    setResumeInquiry(fromInquiry);
    setPanel('account');
    window.scrollTo(0, 0);
  }

  function signedIn(account) {
    setUser(account);
    setPanel(account.role === 'seller' && !resumeInquiry ? 'seller' : null);
  }

  async function signOut() {
    try {
      await api('/api/auth/logout', {});
      setUser(null);
      navigate(category);
    } catch {
      setNotice('Akkauntdan chiqishda xato yuz berdi.');
    }
  }

  return (
    <div className={selected ? 'shell has-selection' : 'shell'}>
      <header className="topbar">
        <div className="topbar-row">
          <button className="brand" aria-label="KIDCL, barcha e’lonlar" onClick={() => { setSearch(''); navigate('Barchasi'); }}>
            <span className="brand-icon"><Shirt size={17} strokeWidth={1.8} aria-hidden="true" /></span>
            <span>KIDCL</span>
          </button>
          <div className="search">
            <Search className="search-icon" size={16} aria-hidden="true" />
            <input type="search" aria-label="Buyum qidirish" placeholder="Buyum nomi bo‘yicha qidiring"
              value={search} onChange={event => { setSearch(event.target.value); setSelected(null); }} />
          </div>
          <div className="header-actions">
            <button className="menu-toggle" type="button"
              aria-label={menuOpen ? 'Menyuni yopish' : 'Menyuni ochish'}
              aria-expanded={menuOpen} aria-controls="catalog-navigation"
              onClick={() => setMenuOpen(open => !open)}>
              <Menu size={16} aria-hidden="true" /><span>Menyu</span>
            </button>
            {!user && <button className="menu-toggle account-toggle" type="button" onClick={() => openAccount()}>
              <LogIn size={16} aria-hidden="true" /> Kirish
            </button>}
            {user?.role === 'seller' && <button className="menu-toggle account-toggle" type="button"
              onClick={() => { setPanel('seller'); window.scrollTo(0, 0); }}>E’lon joylash</button>}
            {user && <button className="menu-toggle" type="button" onClick={signOut}>Chiqish</button>}
          </div>
        </div>
        <nav id="catalog-navigation" className="navigation" hidden={!menuOpen} aria-label="E’lon toifalari">
          {categories.map(([name, Icon]) => (
            <button key={name} aria-pressed={category === name} onClick={() => navigate(name)}>
              <span className="nav-icon"><Icon size={14} aria-hidden="true" /></span>{name}
            </button>
          ))}
        </nav>
      </header>
      {notice && <p className="account-notice" role="status">{notice}</p>}
      {panel === 'account' && <AccountForm onSignedIn={signedIn} onBack={() => { setPanel(null); setResumeInquiry(false); }} />}
      {panel === 'seller' && <SellerForm onBack={() => navigate(category)} onPublished={() => {
        setSearch('');
        navigate('Barchasi');
        setLoadAttempt(attempt => attempt + 1);
        setNotice('E’lon katalogga qo‘shildi.');
      }} />}
      {panel === null && <div className="content">
        <main className="workspace">
          <div className="catalog-heading">
            <h1>{category === 'Barchasi' ? 'Barcha e’lonlar' : category}</h1>
            {catalog.status === 'ready' && <p aria-live="polite">{visibleItems.length} ta e’lon</p>}
          </div>
          <div className="catalog">
            {visibleItems.map(item => (
              <article key={item.id} className={item.id === selected?.id ? 'item item-selected' : 'item'}>
                <ItemVisual item={item} onSelect={() => { setSelected(item); setResumeInquiry(false); window.scrollTo(0, 0); }} />
                <div className="item-copy">
                  <h2>{item.name}</h2>
                  <ItemInfo item={item} />
                </div>
              </article>
            ))}
          </div>
          {catalog.status === 'loading' && <p className="empty-results" aria-live="polite">E’lonlar yuklanmoqda…</p>}
          {catalog.status === 'error' && (
            <div className="empty-results">
              <p role="alert">E’lonlarni yuklab bo‘lmadi.</p>
              <button className="back" type="button" onClick={() => {
                setCatalog({ items: [], status: 'loading' });
                setLoadAttempt(attempt => attempt + 1);
              }}>Qayta yuklash</button>
            </div>
          )}
          {catalog.status === 'ready' && !visibleItems.length && <p className="empty-results">Mos buyum topilmadi.</p>}
        </main>
        <aside className="inspector" aria-label="Buyum tafsiloti">
          <div className="inspector-header">Buyum tafsiloti</div>
          <div className="inspector-body">
            {selected ? (
              <ItemDetail key={selected.id} item={selected} user={user} resumeInquiry={resumeInquiry}
                onBack={() => navigate(category)} onRequireAccount={() => openAccount(true)} />
            ) : (
              <div className="inspector-empty">
                <span><PackageOpen size={19} aria-hidden="true" /></span>
                <p>Tafsilotlarini ko‘rish uchun katalogdan buyum tanlang.</p>
              </div>
            )}
          </div>
        </aside>
      </div>}
    </div>
  );
}

export default App;

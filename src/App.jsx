import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchBeans, fetchCustomers, fetchOrders, fetchResetRequests, fetchStoreCards, setFeatured, toBean } from './lib/db';
import { makeT, optionsFor, yen } from './i18n';
import { ORDER_EMAIL } from './config';
import BeanCard from './components/BeanCard';
import BeanRow, { BeanRowHeader } from './components/BeanRow';
import BeanDetail from './components/BeanDetail';
import BeanVisual from './components/BeanVisual';
import CartDrawer from './components/CartDrawer';
import AdminEditor from './components/AdminEditor';
import AdminPanel from './components/AdminPanel';
import AuthModal from './components/AuthModal';
import AccountPanel from './components/AccountPanel';
import HostMenu from './components/HostMenu';
import SetPasswordModal from './components/SetPasswordModal';
import { useAccount } from './lib/useAccount';
import { safeSetItem } from './lib/storageGuard';
import { LabelBadges, RANK_ORDER } from './components/Badges';

const BASE = import.meta.env.BASE_URL;
const NEW_BEAN = '__new';

function usePersisted(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const v = localStorage.getItem(key);
      return v == null ? initial : JSON.parse(v);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    // 容量いっぱいのときは、消してもよいデータを消してから保存し直す
    safeSetItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue];
}

function recommendScore(bean, media) {
  const rank = RANK_ORDER.indexOf(bean.rank);
  return (media?.featured ? -100 : 0) + (rank < 0 ? 50 : rank * 5) - (bean.labels.includes('newArrival') ? 3 : 0);
}

export default function App() {
  useEffect(() => {
    if ('caches' in window) {
      caches.keys().then(names => Promise.all(names.map(n => caches.delete(n))));
    }
  }, []);

  const [lang, setLang] = usePersisted('ws-lang', 'ja');
  const [cart, setCart] = usePersisted('ws-cart', []);
  const [view, setView] = usePersisted('ws-view', 'list');
  const [rows, setRows] = useState(null);
  const [storeCards, setStoreCards] = useState([]);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('');
  const [rank, setRank] = useState('');
  const [inStock, setInStock] = useState(false);
  const [sampleOnly, setSampleOnly] = useState(false);
  const [sort, setSort] = useState('origin');
  const [openKey, setOpenKey] = useState(null);
  const [editKey, setEditKey] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [adminBadge, setAdminBadge] = useState(0);
  const [authOpen, setAuthOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminTab, setAdminTab] = useState('orders');
  const account = useAccount();
  // 管理者は Supabase のログイン（ws_customers.role = 'admin'）で判定する
  const admin = { ok: account.isAdmin };
  const wantsAdmin = new URLSearchParams(window.location.search).has('admin');
  const t = makeT(lang);

  useEffect(() => {
    fetchBeans().then(setRows).catch((e) => setError(e.message));
    fetchStoreCards().then(setStoreCards);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // media は写真・紹介文などを含むDBの行そのもの（豆IDで引く）
  // 表示する画像 = 卸で登録した写真 + 紐付けた店頭の豆カード
  const media = useMemo(() => {
    const cards = Object.fromEntries(storeCards.map((c) => [c.id, c.urls]));
    return Object.fromEntries((rows ?? []).map((r) => {
      const linked = (r.store_bean_id && cards[r.store_bean_id]) || [];
      return [r.id, { ...r, display_images: [...new Set([...(r.image_urls ?? []), ...linked])] }];
    }));
  }, [rows, storeCards]);
  // 価格は承認済みの取引先・管理者にだけサーバーから届く（特別価格は反映済み）。それ以外は locked
  const priceLocked = !account.isApproved;
  const pending = Boolean(account.user && account.profile && !account.isApproved);
  const beans = useMemo(
    () => (rows ?? []).filter((r) => admin.ok || !r.hidden).map((r) => {
      const b = toBean(r);
      const p = account.prices[r.id];
      return {
        ...b,
        wholesale: p?.price_1kg ?? null,
        sh400: p?.price_sh400 ?? null,
        special: p && p.base_1kg != null && p.price_1kg !== p.base_1kg ? p.base_1kg : null,
        locked: priceLocked,
        pending,
        // サンプル請求は承認済みの取引先だけ（未ログイン・承認待ちには案内だけ出す）
        sample: account.isApproved ? b.online : null,
      };
    }),
    [rows, admin.ok, account.prices, priceLocked, pending]
  );

  // 価格欄の「ログイン / 新規登録」ボタンからログイン画面を開く
  useEffect(() => {
    const open = () => setAuthOpen(true);
    window.addEventListener('ws:open-auth', open);
    return () => window.removeEventListener('ws:open-auth', open);
  }, []);

  // 管理者には新着注文・承認待ちの件数を「管理」ボタンに表示する
  useEffect(() => {
    if (!account.isAdmin) return;
    Promise.all([fetchOrders(), fetchCustomers(), fetchResetRequests()])
      .then(([o, c, r]) => setAdminBadge(o.filter((x) => x.status === 'received').length + c.filter((x) => x.status === 'pending').length + r.length))
      .catch(() => {});
  }, [account.isAdmin]);

  // ?admin 付きで開いたときに未ログインならログイン画面を出す
  useEffect(() => {
    if (wantsAdmin && !account.loading && !account.user) setAuthOpen(true);
  }, [wantsAdmin, account.loading, account.user]);
  const ready = rows != null && (rows.length > 0 || admin.ok);

  // シート更新で価格が変わった場合に備え、カートの価格は常に最新シートから引き直す
  const cartItems = useMemo(() => {
    const byKey = Object.fromEntries(beans.map((b) => [b.key, b]));
    return cart
      .map((c) => {
        const bean = byKey[c.key];
        if (!bean || bean.stock.soldOut) return null;
        if (c.option === 'sample') {
          // サンプル：オンライン最小サイズの30%OFF（税込）を税抜に直した単価。1袋固定
          return bean.sample ? { ...c, qty: 1, title: bean.title, price: bean.sample.exTax, sample: bean.sample, hasInfoCard: false } : null;
        }
        const opt = optionsFor(bean).find((o) => o.id === c.option);
        return opt ? { ...c, title: bean.title, price: opt.price, hasInfoCard: bean.infoCard } : null;
      })
      .filter(Boolean);
  }, [cart, beans]);

  const countries = useMemo(() => {
    const seen = new Map();
    for (const b of beans) if (!b.isBlend && !seen.has(b.country)) seen.set(b.country, b.countryJa);
    return [...seen.entries()];
  }, [beans]);

  const ranks = useMemo(() => RANK_ORDER.filter((r) => beans.some((b) => b.rank === r)), [beans]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = beans.filter((b) => {
      if (country === '__blend') { if (!b.isBlend) return false; } else if (country && b.country !== country) return false;
      if (rank && b.rank !== rank) return false;
      if (inStock && b.stock.soldOut) return false;
      if (sampleOnly && !b.online) return false;
      if (q) {
        const m = media[b.key];
        const hay = [b.name, b.country, b.countryJa, b.process, b.flavor, b.variety, b.region, b.producer, m?.catch_ja, m?.catch_en].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const price = (b) => b.wholesale ?? Infinity;
    if (sort === 'recommend') list = [...list].sort((a, b) => recommendScore(a, media[a.key]) - recommendScore(b, media[b.key]));
    if (sort === 'priceAsc') list = [...list].sort((a, b) => price(a) - price(b));
    if (sort === 'priceDesc' || sort === 'rankPriceDesc') list = [...list].sort((a, b) => (b.wholesale ?? 0) - (a.wholesale ?? 0));
    if (sort === 'rankPriceAsc') list = [...list].sort((a, b) => price(a) - price(b));
    // 売り切れは常に後ろへ
    return [...list].sort((a, b) => Number(a.stock.soldOut) - Number(b.stock.soldOut));
  }, [beans, media, query, country, rank, inStock, sampleOnly, sort]);

  const groups = useMemo(() => {
    // ランク別：ランクの高い順にまとめ、各ランクの中は価格順（ランクなし＝オリジナルブレンド等は最後）
    if (sort === 'rankPriceDesc' || sort === 'rankPriceAsc') {
      const order = [...RANK_ORDER, ''];
      return order
        .map((r) => ({
          id: r || 'Original Blend',
          ja: r ? '' : 'オリジナルブレンド',
          items: filtered.filter((b) => (RANK_ORDER.includes(b.rank) ? b.rank : '') === r),
        }))
        .filter((g) => g.items.length);
    }
    if (sort !== 'origin') return [{ id: 'all', items: filtered }];
    const map = new Map();
    for (const b of filtered) {
      const id = b.isBlend ? 'Original Blend' : b.country;
      if (!map.has(id)) map.set(id, { id, ja: b.isBlend ? 'オリジナルブレンド' : b.countryJa, items: [] });
      map.get(id).items.push(b);
    }
    return [...map.values()];
  }, [filtered, sort]);

  // Pick Up はお店が選んだ豆だけ（自動では選ばない）。SOLD OUT になったものは外す
  const pickups = useMemo(
    () => beans.filter((b) => media[b.key]?.featured && !b.stock.soldOut),
    [beans, media],
  );

  const togglePickup = async (key) => {
    try {
      const saved = await setFeatured(key, !media[key]?.featured);
      setRows((prev) => prev.map((r) => (r.id === saved.id ? { ...r, ...saved } : r)));
    } catch (e) {
      setToast(e.message);
      setTimeout(() => setToast(''), 3000);
    }
  };

  // infoCard: インフォメーションカードの要否（true / false）。未選択は undefined のまま、カートで選んでもらう
  const addToCart = useCallback((bean, option, qty = 1, infoCard) => {
    setCart((c) => {
      const id = `${bean.key}::${option}`;
      const found = c.find((i) => i.id === id);
      if (found && option === 'sample') return c; // サンプルは1つの豆につき1袋まで
      if (found) return c.map((i) => (i.id === id ? { ...i, qty: i.qty + qty, ...(infoCard != null ? { infoCard } : {}) } : i));
      return [...c, { id, key: bean.key, option, qty, ...(infoCard != null ? { infoCard } : {}) }];
    });
    setToast(`${bean.title} — ${t.added}`);
    setTimeout(() => setToast(''), 1800);
  }, [setCart, t.added]);

  const quickAdd = (bean, optionId) => {
    const opt = optionsFor(bean).find((o) => !optionId || o.id === optionId);
    if (opt) addToCart(bean, opt.id, 1);
  };

  const setQty = (id, qty) => setCart((c) => (qty <= 0 ? c.filter((i) => i.id !== id) : c.map((i) => (i.id === id ? { ...i, qty } : i))));
  const removeItem = (id) => setCart((c) => c.filter((i) => i.id !== id));

  const openBean = beans.find((b) => b.key === openKey);
  const cartCount = cartItems.reduce((s, i) => s + i.qty, 0);
  const directCount = beans.filter((b) => b.labels.includes('directTrade')).length;
  const inquiryHref = `mailto:${ORDER_EMAIL}?subject=${encodeURIComponent(t.inquirySubject)}`;

  return (
    <div className="min-h-screen overflow-x-clip">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-cream-line/70 bg-cream/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-6">
          <a href="#top" className="flex items-center gap-2.5">
            <img src={`${BASE}icon-192.png`} alt="" className="h-9 w-9 rounded-full" />
            <div className="hidden whitespace-nowrap leading-none min-[480px]:block">
              <div className="font-serif text-lg font-semibold tracking-[0.12em]">ABOUT US COFFEE</div>
              <div className="mt-0.5 text-[10px] tracking-[0.3em] text-ink-mute">WHOLESALE</div>
            </div>
          </a>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <Segmented value={lang} onChange={setLang} options={[['ja', 'JA'], ['en', 'EN']]} />
            {admin.ok && (
              <button type="button" onClick={() => setAdminOpen(true)} className="relative rounded-full bg-rust px-3 py-2 text-xs font-medium text-white sm:px-4 sm:text-sm">
                管理
                {adminBadge > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1 text-[11px]">{adminBadge}</span>}
              </button>
            )}
            <button
              type="button"
              onClick={() => (account.user ? setAccountOpen(true) : setAuthOpen(true))}
              className="flex max-w-[9rem] items-center gap-1.5 rounded-full bg-white px-3 py-2 text-xs ring-1 ring-cream-line hover:ring-ink sm:max-w-[14rem] sm:text-sm"
            >
              <UserIcon />
              <span className="hidden truncate sm:inline">{account.user ? (admin.ok ? '管理メニュー' : account.profile?.shop_name || t.account.title) : t.auth.login}</span>
            </button>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="relative flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-white hover:bg-sea-deep"
            >
              <CartIcon />
              <span className="hidden sm:inline">{t.cart}</span>
              {cartCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1 text-[11px]">{cartCount}</span>
              )}
            </button>
          </div>
        </div>
        {account.user && account.profile && !account.isApproved && (
          <button type="button" onClick={() => setAccountOpen(true)} className="block w-full bg-gold/20 px-4 py-1 text-center text-xs text-ink">
            {account.profile.status === 'suspended' ? t.account.suspended : t.account.pending}
          </button>
        )}
        {admin.ok && (
          <div className="bg-rust px-4 py-1 text-center text-xs text-white">
            管理者モード<span className="hidden sm:inline"> — 各豆の「編集」から内容を変更、「＋ 豆を追加」で新規登録できます</span>
          </div>
        )}
      </header>

      {/* Hero */}
      <section id="top" className="relative overflow-hidden bg-ink">
        <img src={`${BASE}hero-roast.jpg`} alt="" className="absolute inset-0 h-full w-full object-cover object-[65%_center]" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink/80 via-ink/50 to-ink/10" />
        <div className="relative mx-auto max-w-7xl px-4 py-16 text-white sm:px-6 sm:py-24">
          <p className="text-xs tracking-[0.35em] opacity-80">{t.tagline.toUpperCase()}</p>
          <h1 className="mt-4 max-w-2xl font-serif text-4xl font-semibold leading-[1.15] sm:text-6xl">
            Wish your happiness bloom,<br />with a cup of bliss.
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed opacity-90 sm:text-lg">{t.heroLead}</p>
          <p className="mt-2 max-w-xl text-sm opacity-75">{t.heroSub}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#lineup" className="rounded-full bg-white px-6 py-3 text-sm font-medium text-ink hover:bg-cream">{t.browse}</a>
            <a href={inquiryHref} className="rounded-full px-6 py-3 text-sm font-medium text-white ring-1 ring-white/70 hover:bg-white/10">{t.inquiry}</a>
          </div>
          {ready && (
            <dl className="mt-12 flex gap-10">
              <Stat n={beans.length} label={t.statLots} />
              <Stat n={countries.length} label={t.statOrigins} />
              <Stat n={directCount} label={t.statDirect} />
            </dl>
          )}
        </div>
      </section>

      {rows == null && !error && <p className="py-24 text-center text-sm text-ink-mute">{t.loading}</p>}
      {((rows != null && !ready) || error) && <p className="py-24 text-center text-sm text-ink-mute">{t.preparing}</p>}

      {ready && (
        <>
          {/* Pick Up */}
          {admin.ok && pickups.length === 0 && (
            <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6">
              <SectionTitle title={t.pickup} />
              <p className="rounded-2xl border border-dashed border-rust/50 px-4 py-6 text-center text-sm text-rust">
                Pick Up に表示する豆がまだありません。下の一覧の「☆ Pick Up」を押すと、ここに並びます（取引先には、選ぶまでこの欄は表示されません）。
              </p>
            </section>
          )}
          {pickups.length > 0 && (
            <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6">
              <SectionTitle title={t.pickup} />
              <div className="no-scrollbar -mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
                {pickups.map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => setOpenKey(b.key)}
                    className="group relative w-64 shrink-0 snap-start overflow-hidden rounded-3xl text-left sm:w-72"
                  >
                    <BeanVisual bean={b} media={media[b.key]} className="aspect-[5/7] w-full transition duration-500 group-hover:scale-[1.03]" rounded="rounded-3xl" plain />
                    <div className="absolute inset-0 rounded-3xl bg-gradient-to-t from-ink/85 via-ink/20 to-transparent" />
                    {b.labels.length > 0 && (
                      <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                        <LabelBadges bean={b} t={t} compact />
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                      <div className="text-[11px] tracking-[0.2em] opacity-80">{b.rank || 'BLEND'} · {b.country.toUpperCase()}</div>
                      <div className="mt-1 font-serif text-xl font-semibold leading-snug">{b.title}</div>
                      <div className="mt-1 line-clamp-1 text-xs opacity-80">{b.flavorNotes.slice(0, 3).join(' · ')}</div>
                      {!b.locked && <div className="mt-3 font-serif text-lg">{yen(b.wholesale)}<span className="ml-1 text-xs opacity-70">{t.perKg}</span></div>}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Line Up */}
          <section id="lineup" className="mx-auto max-w-7xl scroll-mt-20 px-4 pt-14 sm:px-6">
            <SectionTitle title={t.lineup} sub={t.updated} />

            <div className="z-30 -mx-4 sm:sticky sm:top-[61px] space-y-3 border-b border-cream-line/60 bg-cream/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t.search}
                    className="w-full rounded-full border border-cream-line bg-white py-2.5 pl-10 pr-4 text-sm placeholder:text-ink-mute"
                  />
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-mute">⌕</span>
                </div>
                <select value={rank} onChange={(e) => setRank(e.target.value)} className="rounded-full border border-cream-line bg-white px-4 py-2.5 text-sm">
                  <option value="">Rank: {t.all}</option>
                  {ranks.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-full border border-cream-line bg-white px-4 py-2.5 text-sm">
                  <option value="origin">{t.sortOrigin}</option>
                  <option value="rankPriceDesc">{priceLocked ? t.sortRank : t.sortRankPriceDesc}</option>
                  {!priceLocked && <option value="rankPriceAsc">{t.sortRankPriceAsc}</option>}
                  <option value="recommend">{t.sortRecommend}</option>
                  {!priceLocked && <option value="priceAsc">{t.sortPriceAsc}</option>}
                  {!priceLocked && <option value="priceDesc">{t.sortPriceDesc}</option>}
                </select>
                <label className="flex cursor-pointer items-center gap-2 rounded-full border border-cream-line bg-white px-4 py-2.5 text-sm">
                  <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} className="accent-ink" />
                  {t.inStock}
                </label>
                {beans.some((b) => b.online) && (
                  <label className="flex cursor-pointer items-center gap-2 rounded-full border border-cream-line bg-white px-4 py-2.5 text-sm">
                    <input type="checkbox" checked={sampleOnly} onChange={(e) => setSampleOnly(e.target.checked)} className="accent-ink" />
                    {t.sampleReq.filter}
                  </label>
                )}
              </div>
              <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
                <Chip active={!country} onClick={() => setCountry('')}>{t.all}</Chip>
                {countries.map(([en, ja]) => (
                  <Chip key={en} active={country === en} onClick={() => setCountry(en)}>
                    {lang === 'en' ? en : ja}
                  </Chip>
                ))}
                {beans.some((b) => b.isBlend) && (
                  <Chip active={country === '__blend'} onClick={() => setCountry('__blend')}>{lang === 'en' ? 'Blend' : 'ブレンド'}</Chip>
                )}
              </div>
            </div>

            {priceLocked && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sea-pale px-4 py-3 text-sm text-sea-deep">
                <span>{pending ? t.locked.pendingBody : t.locked.banner}</span>
                {!pending && (
                  <button type="button" onClick={() => setAuthOpen(true)} className="rounded-full bg-sea-deep px-4 py-2 text-xs font-medium text-white">
                    {t.auth.loginOrRegister}
                  </button>
                )}
              </div>
            )}
            <div className="mt-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <p className="text-xs text-ink-mute">{filtered.length} {t.results}</p>
                {admin.ok && (
                  <button type="button" onClick={() => setEditKey(NEW_BEAN)} className="rounded-full bg-rust px-3 py-1 text-xs text-white">
                    + 豆を追加
                  </button>
                )}
              </div>
              <Segmented value={view} onChange={setView} options={[['list', `☰ ${t.viewList}`], ['card', `▦ ${t.viewCard}`]]} />
            </div>

            {filtered.length === 0 && <p className="py-20 text-center text-sm text-ink-mute">{t.noResults}</p>}

            {groups.map((g) => (
              <div key={g.id} className="mt-8 first:mt-4">
                {g.id !== 'all' && (
                  <h3 className="mb-3 flex items-baseline gap-3 border-b border-cream-line pb-2">
                    <span className="font-serif text-2xl font-semibold">{g.id}</span>
                    <span className="text-sm text-ink-mute">{g.ja}</span>
                    <span className="ml-auto text-xs text-ink-mute">{g.items.length}</span>
                  </h3>
                )}
                {view === 'list' ? (
                  <div className="space-y-2">
                    <BeanRowHeader t={t} />
                    {g.items.map((b) => (
                      <BeanRow
                        key={b.key}
                        bean={b}
                        media={media[b.key]}
                        t={t}
                        admin={admin.ok}
                        onOpen={() => setOpenKey(b.key)}
                        onQuickAdd={() => quickAdd(b, 'wholesale')}
                        onAddSh400={() => quickAdd(b, 'sh400')}
                        onEdit={() => setEditKey(b.key)}
                        onTogglePickup={() => togglePickup(b.key)}
                      />
                    ))}
                  </div>
                ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {g.items.map((b) => (
                    <BeanCard
                      key={b.key}
                      bean={b}
                      media={media[b.key]}
                      t={t}
                      lang={lang}
                      admin={admin.ok}
                      onOpen={() => setOpenKey(b.key)}
                      onQuickAdd={() => quickAdd(b, 'wholesale')}
                        onAddSh400={() => quickAdd(b, 'sh400')}
                      onEdit={() => setEditKey(b.key)}
                        onTogglePickup={() => togglePickup(b.key)}
                    />
                  ))}
                </div>
                )}
              </div>
            ))}
          </section>

          {/* Contact */}
          <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
            <div className="relative overflow-hidden rounded-[2rem] bg-ink px-6 py-12 text-white sm:px-12">
              <div className="absolute inset-0 opacity-15" style={{ backgroundImage: `url(${BASE}hero-pattern.png)`, backgroundSize: 'cover' }} />
              <div className="relative max-w-xl">
                <h2 className="font-serif text-3xl font-semibold">{t.contactTitle}</h2>
                <p className="mt-3 text-sm leading-relaxed opacity-80">{t.contactBody}</p>
                <p className="mt-3 text-xs leading-relaxed opacity-60">{t.shippingNote}</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <a href={inquiryHref} className="rounded-full bg-white px-6 py-3 text-sm font-medium text-ink hover:bg-cream">{t.inquiry}</a>
                  <span className="self-center text-sm opacity-70">{ORDER_EMAIL}</span>
                </div>
              </div>
            </div>
          </section>
        </>
      )}

      <footer className="border-t border-cream-line py-8 text-center text-xs text-ink-mute">© ABOUT US COFFEE</footer>

      {/* Floating cart (mobile) */}
      {cartCount > 0 && !cartOpen && (
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full bg-ink px-6 py-3.5 text-sm font-medium text-white shadow-xl sm:hidden"
        >
          <CartIcon /> {t.cart} · {cartCount}
        </button>
      )}

      {toast && (
        <div className="fixed inset-x-4 top-20 z-[70] mx-auto w-fit max-w-md rounded-full bg-ink px-5 py-2.5 text-center text-sm text-white shadow-lg">{toast}</div>
      )}

      {openBean && (
        <BeanDetail
          key={openBean.key}
          bean={openBean}
          media={media[openBean.key]}
          t={t}
          lang={lang}
          onClose={() => setOpenKey(null)}
          onAdd={addToCart}
          sampleInCart={cart.some((c) => c.key === openBean.key && c.option === 'sample')}
        />
      )}

      {editKey && (
        <AdminEditor
          row={editKey === NEW_BEAN ? null : media[editKey]}
          rows={rows ?? []}
          prices={account.prices}
          storeCards={storeCards}
          onClose={() => setEditKey(null)}
          onSaved={(saved) => {
            setRows((prev) => {
              const exists = prev.some((r) => r.id === saved.id);
              const next = exists ? prev.map((r) => (r.id === saved.id ? saved : r)) : [...prev, saved];
              return next.sort((a, b) => a.sort_order - b.sort_order);
            });
            account.refresh(); // 価格は別経路なので取り直す
          }}
          onDeleted={(id) => setRows((prev) => prev.filter((r) => r.id !== id))}
        />
      )}

      {account.recovery && <SetPasswordModal t={t} onDone={account.endRecovery} />}
      {authOpen && <AuthModal t={t} onClose={() => setAuthOpen(false)} onLoggedIn={() => account.refresh()} />}
      {accountOpen && account.profile && (admin.ok
        ? <HostMenu profile={account.profile} badge={adminBadge} onOpen={(tab) => { setAccountOpen(false); setAdminTab(tab); setAdminOpen(true); }} onClose={() => setAccountOpen(false)} />
        : <AccountPanel t={t} account={account} onClose={() => setAccountOpen(false)} />)}
      {adminOpen && admin.ok && <AdminPanel t={t} beans={beans} initialTab={adminTab} onClose={() => { setAdminOpen(false); setAdminTab('orders'); }} onPendingCount={setAdminBadge} />}

      <CartDrawer
        account={account}
        onAuth={() => { setCartOpen(false); setAuthOpen(true); }}
        onOrdered={() => setCart([])}
        onInfoCard={(id, value) => setCart((c) => c.map((i) => (i.id === id ? { ...i, infoCard: value } : i)))}
        open={cartOpen}
        items={cartItems}
        t={t}
        onClose={() => setCartOpen(false)}
        onQty={setQty}
        onRemove={removeItem}
      />
    </div>
  );
}

function Segmented({ value, onChange, options }) {
  return (
    <div className="flex rounded-full bg-cream-deep p-0.5 text-xs">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`rounded-full px-2.5 py-1.5 transition sm:px-3 ${value === v ? 'bg-white text-ink shadow-sm' : 'text-ink-mute hover:text-ink'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full px-4 py-1.5 text-sm transition ${active ? 'bg-ink text-white' : 'bg-white text-ink-soft ring-1 ring-cream-line hover:ring-ink'}`}
    >
      {children}
    </button>
  );
}

function Stat({ n, label }) {
  return (
    <div>
      <dt className="sr-only">{label}</dt>
      <dd className="font-serif text-4xl font-semibold">{n}</dd>
      <div className="text-xs tracking-wider opacity-75">{label}</div>
    </div>
  );
}

function SectionTitle({ title, sub }) {
  return (
    <div className="mb-6">
      <h2 className="font-serif text-4xl font-semibold tracking-wide">{title}</h2>
      {sub && <p className="mt-1 text-sm text-ink-mute">{sub}</p>}
    </div>
  );
}

function CartIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 7h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 7Z" />
      <path d="M9 7V6a3 3 0 0 1 6 0v1" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </svg>
  );
}

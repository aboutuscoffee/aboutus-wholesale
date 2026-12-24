import { useEffect, useState } from 'react';
import { deleteBean, fetchBeanAccess, fetchCustomers, fetchTierPrices, fetchTiers, saveBean, saveTierPrices, setBeanAccess, uploadImage } from '../lib/db';
import { RANK_ORDER } from './Badges';
import { notifyNewBean } from '../lib/push';
import { makeT, yen } from '../i18n';
import { samplePrice } from '../lib/sample';

const MAX_IMAGES = 4;
const LABEL_IDS = ['champion', 'lastChance', 'directTrade', 'yearRound', 'newArrival', 'newCrop'];
const labelName = makeT('ja').labels;

const EMPTY = {
  country: '', country_ja: '', is_blend: false, rank: '', labels: [], name: '', subtitle: '',
  process: '', producer: '', region: '', altitude: '', variety: '', components: [], crop: '',
  roast: '', flavor: '', story: '', stock: '', sold_out: false, info_card: false,
  price_1kg: null, price_sh400: null, image_urls: [], catch_ja: '', catch_en: '',
  description_ja: '', description_en: '', sample_available: false, featured: false, hidden: false,
  store_bean_id: null, limited: false, online_variants: [], online_url: '',
};

const slug = (s) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function Field({ label, children, wide }) {
  return (
    <label className={`block text-xs text-ink-soft ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

// オンラインストアのバリエーション（税込）。登録すると、取引先は一番小さいサイズを30%OFFでサンプル請求できる
function OnlineVariants({ draft, set, input }) {
  const list = draft.online_variants ?? [];
  const on = list.length > 0;
  const sample = samplePrice(list);
  const update = (idx, k, v) => set('online_variants', list.map((x, i) => (i === idx ? { ...x, [k]: v } : x)));
  const small = 'rounded-xl border border-cream-line bg-white px-3 py-2 text-sm text-ink';
  const num = (v) => (v === '' ? null : Number(String(v).replace(/[^0-9]/g, '')) || null);
  return (
    <div className="mt-5 rounded-2xl bg-sea-pale/50 p-4 ring-1 ring-sea/30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">オンラインストア商品（サンプル請求）</h3>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={on} onChange={(e) => set('online_variants', e.target.checked ? [{ label: '100g', grams: 100, price: null }, { label: '200g', grams: 200, price: null }] : [])} />
          オンラインで販売中
        </label>
      </div>
      <p className="mt-1 text-xs text-ink-mute">オンラインストアと同じサイズ・価格（税込）を入れてください。取引先は一番小さいサイズを、オンライン価格の30%OFFでサンプル請求できます。</p>
      {on && (
        <>
          <div className="mt-3 space-y-2">
            {list.map((v, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input className={`${small} w-24`} placeholder="表示名" value={v.label ?? ''} onChange={(e) => update(idx, 'label', e.target.value)} />
                <div className="flex items-center gap-1"><input inputMode="numeric" className={`${small} w-20 text-right`} value={v.grams ?? ''} onChange={(e) => update(idx, 'grams', num(e.target.value))} /><span className="text-xs text-ink-mute">g</span></div>
                <div className="flex items-center gap-1"><span className="text-xs text-ink-mute">¥</span><input inputMode="numeric" className={`${small} w-24 text-right`} placeholder="税込" value={v.price ?? ''} onChange={(e) => update(idx, 'price', num(e.target.value))} /></div>
                <button type="button" onClick={() => set('online_variants', list.filter((_, i) => i !== idx))} className="text-xs text-ink-mute underline hover:text-rust">削除</button>
              </div>
            ))}
            <button type="button" onClick={() => set('online_variants', [...list, { label: '', grams: null, price: null }])} className="rounded-full px-3 py-1 text-xs ring-1 ring-cream-line">+ サイズを追加</button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-ink-soft"><span className="mb-1 block">オンラインストアの商品URL（任意）</span><input className={input} value={draft.online_url ?? ''} onChange={(e) => set('online_url', e.target.value)} placeholder="https://" /></label>
            <div className="rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-cream-line">
              <div className="text-ink-mute">取引先に表示されるサンプル</div>
              {sample ? (
                <div className="mt-0.5 text-sm">{sample.label}：<span className="line-through text-ink-mute">{yen(sample.online)}</span> → <b>{yen(sample.inclTax)}</b><span className="text-ink-mute">（税込／税抜 {yen(sample.exTax)}）</span></div>
              ) : <div className="mt-0.5 text-rust">グラム数と価格を入れてください</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function AdminEditor({ row, rows, prices = {}, storeCards = [], onClose, onSaved, onDeleted }) {
  const isNew = !row;
  const [draft, setDraft] = useState(() => ({
    ...EMPTY,
    sort_order: (rows.reduce((m, r) => Math.max(m, r.sort_order), 0) || 0) + 10,
    ...row,
    // 価格は非公開の列なので、管理者用の価格取得（ws_get_prices）から入れる
    price_1kg: row ? prices[row.id]?.base_1kg ?? null : null,
    price_sh400: row ? prices[row.id]?.base_sh400 ?? null : null,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notifyMsg, setNotifyMsg] = useState('');
  // ランク別価格・公開範囲（別テーブルなので保存時にまとめて書き込む）
  const [tiers, setTiers] = useState([]);
  const [tierPrices, setTierPrices] = useState({});
  const [customers, setCustomers] = useState([]);
  const [access, setAccess] = useState({}); // 取引先ID → 'allow' | 'deny'（今の保存内容）
  const [picked, setPicked] = useState(new Set()); // 画面で選んでいる取引先

  useEffect(() => {
    fetchTiers().then(setTiers).catch(() => {});
    fetchCustomers().then((list) => setCustomers(list.filter((c) => c.role === 'customer' && c.status === 'approved'))).catch(() => {});
    if (row) {
      fetchTierPrices(row.id).then((list) => setTierPrices(Object.fromEntries(list.map((r) => [r.level, r])))).catch(() => {});
      fetchBeanAccess({ beanId: row.id }).then((list) => {
        setAccess(Object.fromEntries(list.map((a) => [a.customer_id, a.mode])));
        setPicked(new Set(list.filter((a) => a.mode === (row.limited ? 'allow' : 'deny')).map((a) => a.customer_id)));
      }).catch(() => {});
    }
  }, [row]);

  const setTierPrice = (level, k, v) => setTierPrices((tp) => ({
    ...tp, [level]: { ...tp[level], level, [k]: v === '' ? null : Number(v.replace(/[^\d]/g, '')) },
  }));
  const togglePicked = (id) => setPicked((set) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const text = (k) => ({ value: draft[k] ?? '', onChange: (e) => set(k, e.target.value) });
  const price = (k) => ({
    value: draft[k] ?? '',
    onChange: (e) => set(k, e.target.value === '' ? null : Number(e.target.value.replace(/[^\d]/g, ''))),
  });

  // 既存の産地から選べるようにする
  const countries = [...new Map(rows.map((r) => [r.country, r.country_ja])).entries()];

  const onFiles = async (files) => {
    setBusy(true);
    setError('');
    try {
      const id = draft.id || slug(draft.name) || 'bean';
      const urls = [];
      for (const f of [...files].slice(0, MAX_IMAGES - draft.image_urls.length)) urls.push(await uploadImage(id, f));
      set('image_urls', [...draft.image_urls, ...urls]);
    } catch (e) {
      setError(`アップロード失敗: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  const move = (i, dir) => {
    const arr = [...draft.image_urls];
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    set('image_urls', arr);
  };

  const save = async () => {
    if (!draft.name.trim()) return setError('商品名を入力してください');
    setBusy(true);
    setError('');
    try {
      let id = draft.id;
      if (!id) {
        const base = slug(draft.name) || `bean-${Date.now()}`;
        id = base;
        for (let n = 2; rows.some((r) => r.id === id); n++) id = `${base}-${n}`;
      }
      const saved = await saveBean({ ...draft, id });
      await saveTierPrices(id, tiers.map((tr) => ({ level: tr.level, price_1kg: tierPrices[tr.level]?.price_1kg ?? null, price_sh400: tierPrices[tr.level]?.price_sh400 ?? null })));
      // 公開範囲：限定なら「見せる取引先」、通常なら「見せない取引先」として保存
      const mode = draft.limited ? 'allow' : 'deny';
      for (const c of customers) {
        const want = picked.has(c.id) ? mode : null;
        if ((access[c.id] ?? null) !== want) await setBeanAccess(id, c.id, want);
      }
      onSaved(saved);
      onClose();
    } catch (e) {
      setError(`保存失敗: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await deleteBean(draft.id);
      onDeleted(draft.id);
      onClose();
    } catch (e) {
      setError(`削除失敗: ${e.message}`);
      setBusy(false);
    }
  };

  const input = 'w-full rounded-xl border border-cream-line bg-white px-3 py-2 text-sm text-ink';
  const check = (k, label) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={Boolean(draft[k])} onChange={(e) => set(k, e.target.checked)} />
      {label}
    </label>
  );

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/50 p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-cream p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-xs text-rust">管理者編集</div>
            <h2 className="font-serif text-2xl font-semibold">{isNew ? '新しい豆を追加' : draft.name}</h2>
          </div>
          <button type="button" onClick={onClose} className="text-2xl">×</button>
        </div>

        <h3 className="mb-2 mt-5 text-sm font-medium">基本情報</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="商品名 *" wide><input className={input} {...text('name')} /></Field>
          <Field label="サブタイトル（受賞歴など）" wide><input className={input} {...text('subtitle')} /></Field>
          <Field label="産地（英語）">
            <input className={input} list="ws-countries" {...text('country')} onChange={(e) => {
              const ja = countries.find(([en]) => en === e.target.value)?.[1];
              setDraft((d) => ({ ...d, country: e.target.value, country_ja: ja ?? d.country_ja }));
            }} />
            <datalist id="ws-countries">{countries.map(([en]) => <option key={en} value={en} />)}</datalist>
          </Field>
          <Field label="産地（日本語）"><input className={input} {...text('country_ja')} /></Field>
          <Field label="ランク">
            <select className={input} {...text('rank')}>
              <option value="">（なし）</option>
              {RANK_ORDER.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <Field label="表示順（小さいほど上）"><input type="number" className={input} value={draft.sort_order} onChange={(e) => set('sort_order', Number(e.target.value) || 0)} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
          {LABEL_IDS.map((id) => (
            <label key={id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.labels.includes(id)}
                onChange={(e) => set('labels', e.target.checked ? [...draft.labels, id] : draft.labels.filter((l) => l !== id))}
              />
              {labelName[id]}
            </label>
          ))}
          {check('is_blend', 'オリジナルブレンド')}
        </div>

        <h3 className="mb-2 mt-6 text-sm font-medium">価格・在庫</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="1kg 卸価格（税抜・円）"><input inputMode="numeric" className={input} {...price('price_1kg')} /></Field>
          <Field label="Strong Hold 400g（税抜・円）"><input inputMode="numeric" className={input} {...price('price_sh400')} placeholder="トップロットのみ" /></Field>
          <Field label="在庫（月初時点）"><input className={input} {...text('stock')} placeholder="例: 30kg" /></Field>
        </div>
        <div className="mt-3 flex flex-wrap gap-5">
          {check('sold_out', 'SOLD OUT')}
          {check('info_card', 'インフォカードあり')}
          {check('sample_available', 'サンプルあり')}
        </div>

        <OnlineVariants draft={draft} set={set} input={input} />

        <h3 className="mb-1 mt-6 text-sm font-medium">ランク別価格（税抜・円）</h3>
        <p className="mb-2 text-xs text-ink-mute">前月の発注量で決まるランクごとの価格です。空欄のランクは通常の卸価格になります（取引先ごとの特別価格がある場合はそちらが優先）。</p>
        <div className="overflow-hidden rounded-xl bg-white ring-1 ring-cream-line">
          <table className="w-full text-sm">
            <thead className="bg-cream text-[11px] text-ink-mute">
              <tr><th className="px-3 py-2 text-left font-normal">ランク</th><th className="px-2 py-2 font-normal">1kg</th><th className="px-2 py-2 font-normal">Strong Hold 400g</th></tr>
            </thead>
            <tbody>
              {tiers.map((tr) => (
                <tr key={tr.level} className="border-t border-cream-line/60">
                  <td className="px-3 py-1.5">{tr.name}<span className="ml-1 text-[11px] text-ink-mute">前月 {tr.min_kg}kg〜</span></td>
                  <td className="px-2 py-1.5"><input inputMode="numeric" className="w-full rounded-lg border border-cream-line px-2 py-1 text-right text-sm" placeholder={draft.price_1kg ?? '—'} value={tierPrices[tr.level]?.price_1kg ?? ''} onChange={(e) => setTierPrice(tr.level, 'price_1kg', e.target.value)} /></td>
                  <td className="px-2 py-1.5"><input inputMode="numeric" className="w-full rounded-lg border border-cream-line px-2 py-1 text-right text-sm" placeholder={draft.price_sh400 ?? '—'} value={tierPrices[tr.level]?.price_sh400 ?? ''} onChange={(e) => setTierPrice(tr.level, 'price_sh400', e.target.value)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="mb-1 mt-6 text-sm font-medium">公開範囲</h3>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={!draft.limited} onChange={() => { set('limited', false); setPicked(new Set()); }} />通常（全員に公開）</label>
          <label className="flex items-center gap-2"><input type="radio" checked={Boolean(draft.limited)} onChange={() => { set('limited', true); setPicked(new Set()); }} />限定公開（選んだ取引先だけ）</label>
        </div>
        <p className="mb-2 mt-1 text-xs text-ink-mute">{draft.limited ? 'チェックした取引先にだけ表示されます。ログインしていない人や他の取引先には、この豆は表示されません。' : 'チェックした取引先には、この豆を表示しません（それ以外の人には通常どおり表示）。'}</p>
        {customers.length === 0 ? <p className="text-xs text-ink-mute">承認済みの取引先がまだいません</p> : (
          <div className="flex flex-wrap gap-2">
            {customers.map((c) => (
              <label key={c.id} className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs ring-1 ${picked.has(c.id) ? (draft.limited ? 'bg-sea-deep text-white ring-sea-deep' : 'bg-rust text-white ring-rust') : 'bg-white ring-cream-line'}`}>
                <input type="checkbox" className="hidden" checked={picked.has(c.id)} onChange={() => togglePicked(c.id)} />
                {draft.limited ? '✓ ' : picked.has(c.id) ? '✕ ' : ''}{c.shop_name || c.email}
              </label>
            ))}
          </div>
        )}

        <h3 className="mb-2 mt-6 text-sm font-medium">豆の情報</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="精製方法"><input className={input} {...text('process')} /></Field>
          <Field label="焙煎度"><input className={input} {...text('roast')} /></Field>
          <Field label="生産者"><input className={input} {...text('producer')} /></Field>
          <Field label="地域"><input className={input} {...text('region')} /></Field>
          <Field label="標高"><input className={input} {...text('altitude')} /></Field>
          <Field label="品種"><input className={input} {...text('variety')} /></Field>
          <Field label="クロップ"><input className={input} {...text('crop')} /></Field>
          <Field label="フレーバー（カンマ区切り）" wide><input className={input} {...text('flavor')} /></Field>
          {draft.is_blend && (
            <Field label="ブレンド構成（1行に「産地, 精製方法」）" wide>
              <textarea
                rows={4}
                className={input}
                value={draft.components.map((c) => [c.origin, c.process].filter(Boolean).join(', ')).join('\n')}
                onChange={(e) => set('components', e.target.value.split('\n').map((l) => {
                  const [origin, ...rest] = l.split(',');
                  return { origin: origin.trim(), process: rest.join(',').trim() };
                }).filter((c) => c.origin))}
              />
            </Field>
          )}
        </div>

        <h3 className="mb-2 mt-6 text-sm font-medium">店頭の豆カード（インフォカード）</h3>
        <Field label="店頭（Beans Profile）の豆と紐付けると、その豆カードの画像が自動で表示されます">
          <select className={input} value={draft.store_bean_id ?? ''} onChange={(e) => set('store_bean_id', e.target.value || null)}>
            <option value="">（紐付けない）</option>
            {storeCards.map((c) => <option key={c.id} value={c.id}>{c.name}{c.status ? `（${c.status}）` : ''}</option>)}
          </select>
        </Field>
        {draft.store_bean_id && (
          <div className="mt-2 flex gap-3">
            {(storeCards.find((c) => c.id === draft.store_bean_id)?.urls ?? []).map((u) => (
              <div key={u} className="h-28 w-28 overflow-hidden rounded-xl bg-cream-deep">
                <img src={u} alt="" className="h-full w-full object-contain" />
              </div>
            ))}
          </div>
        )}

        <h3 className="mb-2 mt-6 text-sm font-medium">卸用の写真（最大{MAX_IMAGES}枚・豆カードより先に表示）</h3>
        <div className="flex flex-wrap gap-3">
          {draft.image_urls.map((u, i) => (
            <div key={u} className="relative h-28 w-28 overflow-hidden rounded-xl bg-cream-deep">
              <img src={u} alt="" className="h-full w-full object-contain" />
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-ink/60 px-1 text-xs text-white">
                <button type="button" onClick={() => move(i, -1)} className="px-1">←</button>
                <button type="button" onClick={() => set('image_urls', draft.image_urls.filter((x) => x !== u))} className="px-1">削除</button>
                <button type="button" onClick={() => move(i, 1)} className="px-1">→</button>
              </div>
            </div>
          ))}
          {draft.image_urls.length < MAX_IMAGES && (
            <label className="flex h-28 w-28 cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-cream-line text-sm text-ink-mute hover:border-ink">
              {busy ? '…' : '+ 追加'}
              <input type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
            </label>
          )}
        </div>

        <h3 className="mb-2 mt-6 text-sm font-medium">紹介文</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="ひとこと紹介（日本語）"><input className={input} {...text('catch_ja')} /></Field>
          <Field label="Catch copy (English)"><input className={input} {...text('catch_en')} /></Field>
          <Field label="詳しい説明（日本語）"><textarea rows={5} className={input} {...text('description_ja')} /></Field>
          <Field label="Description (English)"><textarea rows={5} className={input} {...text('description_en')} /></Field>
          {draft.is_blend && <Field label="ブレンドの紹介（シートの説明文）" wide><textarea rows={3} className={input} {...text('story')} /></Field>}
        </div>

        <div className="mt-5 flex flex-wrap gap-5">
          {check('featured', 'Pick Up に表示')}
          {check('hidden', 'カタログで非表示')}
        </div>

        {!isNew && (
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-white px-3 py-2.5 ring-1 ring-cream-line">
            <button
              type="button"
              onClick={async () => {
                setNotifyMsg('');
                try {
                  await notifyNewBean(draft.id);
                  setNotifyMsg('入荷のお知らせを予約しました（10分以内に、この豆を見られる取引先へプッシュ通知が届きます）');
                } catch (e) {
                  setNotifyMsg(e.message);
                }
              }}
              className="rounded-full bg-gold px-4 py-2 text-xs font-medium text-white"
            >
              🔔 入荷をお知らせ
            </button>
            <span className="text-xs text-ink-mute">{notifyMsg || '保存してから押してください。限定の豆は、見せる取引先にだけ届きます。'}</span>
          </div>
        )}

        {error && <p className="mt-4 text-sm text-rust">{error}</p>}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          {!isNew ? (
            confirmDelete ? (
              <div className="flex items-center gap-2 text-sm">
                <span className="text-rust">本当に削除しますか？</span>
                <button type="button" onClick={remove} disabled={busy} className="rounded-full bg-rust px-4 py-2 text-white">削除する</button>
                <button type="button" onClick={() => setConfirmDelete(false)} className="px-2 text-ink-mute">やめる</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmDelete(true)} className="text-sm text-rust underline">この豆を削除</button>
            )
          ) : <span />}
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className="rounded-full px-5 py-2.5 text-sm ring-1 ring-cream-line">キャンセル</button>
            <button type="button" onClick={save} disabled={busy} className="rounded-full bg-ink px-6 py-2.5 text-sm text-white disabled:opacity-50">保存</button>
          </div>
        </div>
      </div>
    </div>
  );
}

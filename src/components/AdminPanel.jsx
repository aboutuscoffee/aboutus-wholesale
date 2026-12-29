import { useEffect, useMemo, useState } from 'react';
import { fetchDocSettings, saveDocSettings, fetchAdminCustomerTiers, fetchBeanAccess, fetchCustomerPrices, fetchCustomers, fetchOrders, fetchResetRequests, fetchTiers, markResetHandled, saveCustomerPrices, saveTiers, sendPasswordResetEmail, setBeanAccess, updateCustomer, updateOrder } from '../lib/db';
import { yen } from '../i18n';
import { OrderItems, STATUS_STYLE } from './AccountPanel';
import WeeklySummary from './WeeklySummary';
import ShippingImport from './ShippingImport';
import { StatusDialog, TrackingLinks, statusFields } from './OrderStatus';
import { NOTIFY_STATUSES, ORDER_FLOW, nextStatus, prevStatus } from '../lib/shipping';
import InvoicesTab from './InvoicesTab';
import { deliveryNoteHtml, openDocument, PAYMENT_TERMS } from '../lib/documents';

const input = 'w-full rounded-xl border border-cream-line bg-white px-3 py-2 text-sm text-ink';
const ORDER_STATUSES = ['received', 'confirmed', 'preparing', 'shipped', 'cancelled'];
const CUSTOMER_STATUS = { pending: '承認待ち', approved: '承認済み', suspended: '停止中' };
const CUSTOMER_STYLE = { pending: 'bg-gold/15 text-gold', approved: 'bg-[#e8f0e3] text-[#4c6b44]', suspended: 'bg-cream-deep text-ink-mute' };

function OrderCard({ order, customer, seller, t, checked, onCheck, onChange }) {
  const [open, setOpen] = useState(order.status === 'received');
  const [note, setNote] = useState(order.admin_note);
  const [dialog, setDialog] = useState(null); // { to, back }
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const s = order.shipping ?? {};
  const next = nextStatus(order.status);
  const prev = prevStatus(order.status);
  const canBulk = ['received', 'confirmed'].includes(order.status);

  const set = async (fields) => {
    try {
      onChange(await updateOrder(order.id, fields));
    } catch (e) {
      alert(e.message);
    }
  };

  // 発送準備中は社内だけの状態なので確認画面なしで進める。通知が届く変更・戻す・キャンセルは確認画面をはさむ
  const goNext = async () => {
    if (next === 'preparing') {
      setBusy(true);
      await set(statusFields(order, 'preparing', seller));
      setBusy(false);
    } else setDialog({ to: next });
  };

  return (
    <li className={`rounded-2xl bg-white ring-1 ${checked ? 'ring-ink' : 'ring-cream-line'}`}>
      <div className="flex items-center">
        {onCheck && (
          <label className={`flex self-stretch items-center pl-3 ${canBulk ? 'cursor-pointer' : 'invisible'}`} title="まとめて操作">
            <input type="checkbox" checked={Boolean(checked)} disabled={!canBulk} onChange={() => onCheck(order.id)} />
          </label>
        )}
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left">
          <span className="font-medium">#{order.order_no}</span>
          <span className="min-w-0 flex-1 truncate text-sm">{s.shop_name || customer?.shop_name}</span>
          <span className="text-xs text-ink-mute">{new Date(order.created_at).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })}</span>
          <span className="font-semibold">{yen(order.total)}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs ${STATUS_STYLE[order.status]}`}>{t.orderStatus[order.status]}</span>
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-cream-line px-4 py-3 text-sm">
          <StatusSteps status={order.status} t={t} />
          <OrderItems order={order} t={t} />
          <div className="flex justify-between text-xs text-ink-mute"><span>{t.subtotal} {yen(order.subtotal)} / {t.tax} {yen(order.tax)}</span><span className="font-semibold text-ink">{t.total} {yen(order.total)}</span></div>
          <div className="rounded-xl bg-cream p-3 text-xs leading-relaxed">
            <div className="font-medium">配送先</div>
            <div>{s.shipping_name}（{s.contact_name}）</div>
            <div>〒{s.postal_code} {s.address}</div>
            <div>{s.phone} / {s.email}</div>
            {(s.billing_name || s.billing_address) && <div className="mt-1">請求先: {s.billing_name} {s.billing_address}</div>}
            {order.desired_date && <div className="mt-1">ご希望納期: {order.desired_date}</div>}
            {order.note && <div className="mt-1 whitespace-pre-line">備考: {order.note}</div>}
            {order.tracking_no && <div className="mt-1">伝票番号: <TrackingLinks value={order.tracking_no} /></div>}
            {order.cancel_reason && <div className="mt-1 text-rust">キャンセル理由: {order.cancel_reason}</div>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {next && (
              <button type="button" onClick={goNext} disabled={busy} className="rounded-full bg-ink px-4 py-2 text-xs font-medium text-white hover:bg-sea-deep disabled:opacity-50">
                {busy ? '…' : `次へ：${t.orderStatus[next]}にする`}{NOTIFY_STATUSES.includes(next) && <span className="ml-1 opacity-70">（取引先に通知）</span>}
              </button>
            )}
            {order.status === 'cancelled' && <button type="button" onClick={() => setDialog({ to: 'received', back: true })} className="rounded-full px-3 py-2 text-xs ring-1 ring-cream-line">受付に戻す</button>}
            <button type="button" onClick={() => openDocument(order.delivery_note_html || deliveryNoteHtml(order, seller))} className="rounded-full px-3 py-2 text-xs ring-1 ring-sea/60 text-sea-deep">納品書を表示・印刷</button>
            {(prev || !['shipped', 'cancelled'].includes(order.status)) && (
              <div className="relative ml-auto">
                <button type="button" onClick={() => setMore((v) => !v)} className="rounded-full px-3 py-2 text-xs text-ink-mute ring-1 ring-cream-line">その他の操作 ▾</button>
                {more && (
                  <div className="absolute right-0 z-10 mt-1 w-52 overflow-hidden rounded-xl bg-white text-xs shadow-lg ring-1 ring-cream-line">
                    {prev && <button type="button" onClick={() => { setMore(false); setDialog({ to: prev, back: true }); }} className="block w-full px-3 py-2.5 text-left hover:bg-cream">「{t.orderStatus[prev]}」に戻す</button>}
                    {!['shipped', 'cancelled'].includes(order.status) && <button type="button" onClick={() => { setMore(false); setDialog({ to: 'cancelled' }); }} className="block w-full px-3 py-2.5 text-left text-rust hover:bg-cream">キャンセルにする…</button>}
                  </div>
                )}
              </div>
            )}
          </div>
          {order.status_log?.length > 0 && (
            <div className="text-[11px] text-ink-mute">
              履歴：{order.status_log.map((l) => `${new Date(l.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ${t.orderStatus[l.to]}`).join(' → ')}
            </div>
          )}
          <div className="flex gap-2">
            <input className={input} placeholder="お店用メモ（取引先には見えません）" value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="button" onClick={() => set({ admin_note: note })} className="shrink-0 rounded-full px-4 text-xs ring-1 ring-cream-line">保存</button>
          </div>
        </div>
      )}
      {dialog && (
        <StatusDialog order={order} to={dialog.to} back={dialog.back} seller={seller} t={t} onClose={() => setDialog(null)} onDone={(u) => { setDialog(null); onChange(u); }} />
      )}
    </li>
  );
}

// 受付 → 確認済み → 発送準備中 → 発送済み のどこにいるか
function StatusSteps({ status, t }) {
  if (status === 'cancelled') return <div className="text-xs font-medium text-rust">この注文はキャンセルされています</div>;
  const at = ORDER_FLOW.indexOf(status);
  return (
    <ol className="flex items-center gap-1 text-[11px]">
      {ORDER_FLOW.map((st, i) => (
        <li key={st} className="flex items-center gap-1">
          {i > 0 && <span className={`h-px w-4 ${i <= at ? 'bg-ink' : 'bg-cream-line'}`} />}
          <span className={`rounded-full px-2 py-0.5 ${i < at ? 'bg-cream-deep text-ink-soft' : i === at ? 'bg-ink text-white' : 'text-ink-mute ring-1 ring-cream-line'}`}>{t.orderStatus[st]}</span>
        </li>
      ))}
    </ol>
  );
}

// まとめて操作：受付 → 確認済み、確認済み → 発送準備中
function BulkBar({ orders, seller, t, onChange, onClear }) {
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const groups = [['received', 'confirmed'], ['confirmed', 'preparing']]
    .map(([from, to]) => ({ from, to, list: orders.filter((o) => o.status === from) }))
    .filter((g) => g.list.length);
  const run = async (g) => {
    setBusy(true);
    const done = [];
    try {
      for (const o of g.list) done.push(await updateOrder(o.id, statusFields(o, g.to, seller)));
    } catch (e) {
      alert(e.message);
    }
    onChange(done);
    setBusy(false);
    setConfirm(null);
    onClear();
  };
  return (
    <div className="sticky top-0 z-10 mb-3 rounded-2xl bg-ink px-4 py-3 text-sm text-white shadow-lg">
      {confirm ? (
        <div className="space-y-2">
          <div>
            <b>{confirm.list.length}件</b>を「{t.orderStatus[confirm.to]}」にします。
            {NOTIFY_STATUSES.includes(confirm.to) ? <span className="text-gold">取引先 {new Set(confirm.list.map((o) => o.customer_id)).size}店に、すぐメールとプッシュ通知が届きます。</span> : '取引先への通知はありません。'}
          </div>
          <div className="text-xs opacity-70">{confirm.list.map((o) => `#${o.order_no} ${o.shipping?.shop_name ?? ''}`).join('、')}</div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="rounded-full px-4 py-1.5 text-xs ring-1 ring-white/40">やめる</button>
            <button type="button" onClick={() => run(confirm)} disabled={busy} className="rounded-full bg-white px-4 py-1.5 text-xs font-medium text-ink disabled:opacity-50">{busy ? '…' : NOTIFY_STATUSES.includes(confirm.to) ? '確定して通知を送る' : '確定する'}</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span>{orders.length}件を選択中</span>
          {groups.map((g) => (
            <button key={g.to} type="button" onClick={() => setConfirm(g)} className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-ink">
              {t.orderStatus[g.from]} {g.list.length}件 → {t.orderStatus[g.to]}にする
            </button>
          ))}
          <button type="button" onClick={onClear} className="ml-auto text-xs underline opacity-70">選択を解除</button>
        </div>
      )}
    </div>
  );
}

function CustomerDetail({ customer, beans, orders, tiers, tierInfo, t, onChange, onBack }) {
  const [draft, setDraft] = useState(customer);
  const [prices, setPrices] = useState(null);
  const [msg, setMsg] = useState('');
  const [access, setAccess] = useState(null); // 豆ID → 'allow' | 'deny'

  useEffect(() => {
    fetchBeanAccess({ customerId: customer.id })
      .then((list) => setAccess(Object.fromEntries(list.map((a) => [a.bean_id, a.mode]))))
      .catch(() => setAccess({}));
  }, [customer.id]);

  // この取引先にこの豆が見えるか（通常の豆＝見せない指定がなければ見える／限定の豆＝見せる指定があれば見える）
  const visible = (b) => (b.limited ? access?.[b.key] === 'allow' : access?.[b.key] !== 'deny');
  const toggleVisible = async (b) => {
    const show = !visible(b);
    const mode = b.limited ? (show ? 'allow' : null) : (show ? null : 'deny');
    try {
      await setBeanAccess(b.key, customer.id, mode);
      setAccess((a) => ({ ...a, [b.key]: mode ?? undefined }));
    } catch (e) {
      setMsg(e.message);
    }
  };

  useEffect(() => {
    fetchCustomerPrices(customer.id)
      .then((rows) => setPrices(Object.fromEntries(rows.map((r) => [r.bean_id, r]))))
      .catch(() => setPrices({}));
  }, [customer.id]);

  const field = (k) => ({ value: draft[k] ?? '', onChange: (e) => setDraft((d) => ({ ...d, [k]: e.target.value })) });
  const setPrice = (beanId, k, v) => setPrices((p) => ({ ...p, [beanId]: { ...p[beanId], bean_id: beanId, [k]: v === '' ? null : Number(v.replace(/[^\d]/g, '')) } }));

  const save = async (extra = {}) => {
    setMsg('');
    try {
      const { shop_name, contact_name, phone, postal_code, address, shipping_name, billing_name, billing_address, admin_note } = draft;
      const updated = await updateCustomer(customer.id, { shop_name, contact_name, phone, postal_code, address, shipping_name, billing_name, billing_address, admin_note, ...extra });
      setDraft(updated);
      onChange(updated);
      setMsg('保存しました');
    } catch (e) {
      setMsg(e.message);
    }
  };

  const savePrices = async () => {
    setMsg('');
    try {
      const rows = Object.values(prices).filter((r) => r.price_1kg != null || r.price_sh400 != null)
        .map(({ bean_id, price_1kg, price_sh400 }) => ({ bean_id, price_1kg: price_1kg ?? null, price_sh400: price_sh400 ?? null }));
      await saveCustomerPrices(customer.id, rows);
      setMsg(`特別価格を保存しました（${rows.length}件）`);
    } catch (e) {
      setMsg(e.message);
    }
  };

  const mine = orders.filter((o) => o.customer_id === customer.id);

  return (
    <div className="space-y-5">
      <button type="button" onClick={onBack} className="text-sm text-ink-mute">← 取引先一覧</button>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-serif text-2xl font-semibold">{draft.shop_name || draft.email}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-xs ${CUSTOMER_STYLE[draft.status]}`}>{CUSTOMER_STATUS[draft.status]}</span>
        {draft.role === 'admin' && <span className="rounded-full bg-rust px-2.5 py-0.5 text-xs text-white">管理者</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {draft.status !== 'approved' && <button type="button" onClick={() => save({ status: 'approved' })} className="rounded-full bg-ink px-4 py-2 text-sm text-white">承認する</button>}
        {draft.status === 'approved' && draft.role !== 'admin' && <button type="button" onClick={() => save({ status: 'suspended' })} className="rounded-full px-4 py-2 text-sm ring-1 ring-cream-line">取引を停止</button>}
        <button
          type="button"
          onClick={async () => {
            setMsg('');
            try {
              await sendPasswordResetEmail(draft.email);
              setMsg(`${draft.email} にパスワード再設定メールを送りました`);
            } catch (e) {
              setMsg(e.message);
            }
          }}
          className="rounded-full px-4 py-2 text-sm ring-1 ring-cream-line"
        >
          パスワード再設定メールを送る
        </button>
      </div>

      <label className="flex items-center gap-2 rounded-xl bg-white px-3 py-2.5 text-sm ring-1 ring-cream-line">
        <input type="checkbox" checked={draft.reminder !== false} onChange={(e) => save({ reminder: e.target.checked })} />
        週次の発注リマインドを送る
        <span className="text-xs text-ink-mute">（日曜10時、その週まだ注文がないときだけ届きます）</span>
      </label>

      <label className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2.5 text-sm ring-1 ring-cream-line">
        支払条件
        <select className="rounded-lg border border-cream-line px-2 py-1 text-sm" value={draft.payment_terms?.type ?? 'next_month_end'} onChange={(e) => save({ payment_terms: { ...draft.payment_terms, type: e.target.value } })}>
          {PAYMENT_TERMS.map((p) => <option key={p.type} value={p.type}>{p.label}</option>)}
        </select>
        {draft.payment_terms?.type === 'next_month_day' && (
          <span className="flex items-center gap-1">翌月
            <input type="number" min="1" max="28" className="w-16 rounded-lg border border-cream-line px-2 py-1 text-sm" value={draft.payment_terms?.day ?? 15} onChange={(e) => save({ payment_terms: { type: 'next_month_day', day: Number(e.target.value) || 15 } })} />日
          </span>
        )}
      </label>

      <section className="grid gap-2.5 sm:grid-cols-2">
        <div className="text-xs text-ink-mute sm:col-span-2">メール: {draft.email}　登録日: {new Date(draft.created_at).toLocaleDateString('ja-JP')}</div>
        <input className={input} placeholder="店舗名・会社名" {...field('shop_name')} />
        <input className={input} placeholder="ご担当者名" {...field('contact_name')} />
        <input className={input} placeholder="電話番号" {...field('phone')} />
        <input className={input} placeholder="配送先の宛名" {...field('shipping_name')} />
        <input className={input} placeholder="郵便番号" {...field('postal_code')} />
        <input className={input} placeholder="配送先住所" {...field('address')} />
        <input className={input} placeholder="請求先の宛名" {...field('billing_name')} />
        <input className={input} placeholder="請求先住所" {...field('billing_address')} />
        <textarea rows={2} className={`${input} sm:col-span-2`} placeholder="お店用メモ（取引先には見えません）" {...field('admin_note')} />
        <button type="button" onClick={() => save()} className="rounded-full bg-ink py-2.5 text-sm text-white sm:col-span-2">登録情報を保存</button>
      </section>
      {msg && <p className="text-sm text-sea-deep">{msg}</p>}

      <section className="rounded-xl bg-white p-3 ring-1 ring-cream-line">
        <h4 className="mb-1 text-sm font-medium">ランク</h4>
        <p className="text-sm">
          今月：<span className="font-medium">{tiers.find((tr) => tr.level === tierInfo?.level)?.name ?? '—'}</span>
          <span className="ml-2 text-xs text-ink-mute">（前月の発注量 {Math.round((tierInfo?.last_month_kg ?? 0) * 10) / 10}kg{draft.tier_override ? '・手動で固定中' : ''}）</span>
        </p>
        <label className="mt-2 flex items-center gap-2 text-xs">
          ランクを手動で固定
          <select className="rounded-lg border border-cream-line px-2 py-1 text-sm" value={draft.tier_override ?? ''} onChange={(e) => save({ tier_override: e.target.value ? Number(e.target.value) : null })}>
            <option value="">固定しない（前月の発注量で自動）</option>
            {tiers.map((tr) => <option key={tr.level} value={tr.level}>{tr.name}</option>)}
          </select>
        </label>
      </section>

      <section>
        <h4 className="mb-1 text-sm font-medium">この取引先に表示する豆</h4>
        <p className="mb-2 text-xs text-ink-mute">押すと切り替わります。「限定」の豆は、ここでチェックした取引先にだけ表示されます。</p>
        {access == null ? <p className="text-sm text-ink-mute">読み込み中…</p> : (
          <div className="flex flex-wrap gap-1.5">
            {beans.map((b) => (
              <button key={b.key} type="button" onClick={() => toggleVisible(b)} className={`rounded-full px-2.5 py-1 text-xs ring-1 ${visible(b) ? 'bg-white ring-[#4c6b44]/50' : 'bg-cream-deep text-ink-mute line-through ring-cream-line'}`}>
                {b.limited && <span className="mr-1 rounded bg-sea-deep px-1 text-[10px] text-white no-underline">限定</span>}
                {b.title}
              </button>
            ))}
          </div>
        )}
      </section>

      <section>
        <h4 className="mb-1 text-sm font-medium">取引先別の特別価格（税抜）</h4>
        <p className="mb-2 text-xs text-ink-mute">ランク価格より優先されます。空欄の豆はランク価格（なければ通常の卸価格）になります。</p>
        {prices == null ? <p className="text-sm text-ink-mute">読み込み中…</p> : (
          <div className="max-h-80 overflow-y-auto rounded-xl bg-white ring-1 ring-cream-line">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-cream text-[11px] text-ink-mute">
                <tr><th className="px-3 py-2 text-left font-normal">豆</th><th className="px-2 py-2 font-normal">1kg（通常）</th><th className="px-2 py-2 font-normal">SH 400g（通常）</th></tr>
              </thead>
              <tbody>
                {beans.map((b) => (
                  <tr key={b.key} className="border-t border-cream-line/60">
                    <td className="px-3 py-1.5">{b.title}</td>
                    <td className="px-2 py-1.5">
                      <input inputMode="numeric" className="w-full rounded-lg border border-cream-line px-2 py-1 text-right text-sm" placeholder={b.wholesale ?? '—'} value={prices[b.key]?.price_1kg ?? ''} onChange={(e) => setPrice(b.key, 'price_1kg', e.target.value)} />
                    </td>
                    <td className="px-2 py-1.5">
                      {b.sh400 ? <input inputMode="numeric" className="w-full rounded-lg border border-cream-line px-2 py-1 text-right text-sm" placeholder={b.sh400} value={prices[b.key]?.price_sh400 ?? ''} onChange={(e) => setPrice(b.key, 'price_sh400', e.target.value)} /> : <span className="block text-center text-ink-mute">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <button type="button" onClick={savePrices} className="mt-2 w-full rounded-full py-2.5 text-sm ring-1 ring-ink">特別価格を保存</button>
      </section>

      <section>
        <h4 className="mb-2 text-sm font-medium">注文履歴（{mine.length}件・合計 {yen(mine.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total, 0))}）</h4>
        <ul className="space-y-2">
          {mine.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white px-3 py-2 text-sm ring-1 ring-cream-line">
              <span className="font-medium">#{o.order_no}</span>
              <span className="text-xs text-ink-mute">{new Date(o.created_at).toLocaleDateString('ja-JP')}</span>
              <span className="ml-auto">{yen(o.total)}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[o.status]}`}>{t.orderStatus[o.status]}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

// 納品書・請求書に載せる店の情報・インボイス登録番号・振込先
function DocSettings({ seller, onSaved }) {
  const [draft, setDraft] = useState(seller);
  const [msg, setMsg] = useState('');
  useEffect(() => setDraft(seller), [seller]);
  const field = (k) => ({ value: draft[k] ?? '', onChange: (e) => setDraft((d) => ({ ...d, [k]: e.target.value })) });
  const save = async () => {
    setMsg('');
    try {
      await saveDocSettings(draft);
      onSaved(draft);
      setMsg('保存しました');
    } catch (e) {
      setMsg(e.message);
    }
  };
  const input = 'mt-1 w-full rounded-lg border border-cream-line bg-white px-3 py-2 text-sm';
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-soft">納品書・請求書に載る情報です。ここは管理者だけが見られます（公開ページには出ません）。</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-ink-soft">店名<input className={input} {...field('name')} /></label>
        <label className="text-xs text-ink-soft">インボイス登録番号（T＋13桁）<input className={input} placeholder="T1234567890123" {...field('registration_no')} /></label>
        <label className="text-xs text-ink-soft">郵便番号<input className={input} {...field('postal')} /></label>
        <label className="text-xs text-ink-soft">住所<input className={input} {...field('address')} /></label>
        <label className="text-xs text-ink-soft">電話番号<input className={input} {...field('phone')} /></label>
        <label className="text-xs text-ink-soft">メール<input className={input} {...field('email')} /></label>
        <label className="text-xs text-ink-soft sm:col-span-2">お振込先（請求書に載ります）<textarea rows={3} className={input} placeholder="例：〇〇銀行 〇〇支店 普通 1234567 名義 〇〇" {...field('bank')} /></label>
        <label className="text-xs text-ink-soft sm:col-span-2">請求書の備考（毎回載せたい文言があれば）<textarea rows={2} className={input} {...field('invoice_note')} /></label>
      </div>
      {msg && <p className="text-sm text-sea-deep">{msg}</p>}
      <button type="button" onClick={save} className="rounded-full bg-ink px-5 py-2.5 text-sm text-white">保存</button>
    </div>
  );
}

// ランクの名前と、前月の発注量の下限kgを設定する
function TierSettings({ tiers, onSaved }) {
  const [draft, setDraft] = useState(tiers);
  const [msg, setMsg] = useState('');
  useEffect(() => setDraft(tiers), [tiers]);
  const set = (level, k, v) => setDraft((list) => list.map((tr) => (tr.level === level ? { ...tr, [k]: v } : tr)));
  const save = async () => {
    setMsg('');
    try {
      const cleaned = draft.map((tr) => ({ ...tr, min_kg: Number(tr.min_kg) || 0 }));
      await saveTiers(cleaned);
      onSaved(cleaned);
      setMsg('保存しました');
    } catch (e) {
      setMsg(e.message);
    }
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">取引先のランクは、<b>前月（1日〜末日）の発注量</b>で毎月自動で決まります（焙煎豆1kg＝1kg、Strong Hold 400g＝0.4kg、キャンセルを除く）。豆ごとのランク価格は、各豆の「編集」で入力します。</p>
      <div className="overflow-hidden rounded-xl bg-white ring-1 ring-cream-line">
        <table className="w-full text-sm">
          <thead className="bg-cream text-[11px] text-ink-mute"><tr><th className="px-3 py-2 text-left font-normal">ランク</th><th className="px-3 py-2 text-left font-normal">名前</th><th className="px-3 py-2 text-left font-normal">前月の発注量（この量以上）</th></tr></thead>
          <tbody>
            {draft.map((tr) => (
              <tr key={tr.level} className="border-t border-cream-line/60">
                <td className="px-3 py-2">{tr.level}</td>
                <td className="px-3 py-2"><input className="w-full rounded-lg border border-cream-line px-2 py-1 text-sm" value={tr.name} onChange={(e) => set(tr.level, 'name', e.target.value)} /></td>
                <td className="px-3 py-2"><input inputMode="decimal" className="w-24 rounded-lg border border-cream-line px-2 py-1 text-right text-sm" value={tr.min_kg} onChange={(e) => set(tr.level, 'min_kg', e.target.value)} /> kg〜</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {msg && <p className="text-sm text-sea-deep">{msg}</p>}
      <button type="button" onClick={save} className="rounded-full bg-ink px-5 py-2.5 text-sm text-white">保存</button>
    </div>
  );
}

export default function AdminPanel({ t, beans, initialTab = 'orders', onClose, onPendingCount }) {
  const [tab, setTab] = useState(initialTab);
  const [orders, setOrders] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [statusFilter, setStatusFilter] = useState('active');
  const [checked, setChecked] = useState(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [requests, setRequests] = useState([]);
  const [notice, setNotice] = useState('');
  const [tiers, setTiers] = useState([]);
  const [tierInfo, setTierInfo] = useState({});
  const [seller, setSeller] = useState({ name: 'ABOUT US COFFEE' });

  useEffect(() => {
    Promise.all([fetchOrders(), fetchCustomers(), fetchResetRequests()])
      .then(([o, c, r]) => { setOrders(o); setCustomers(c); setRequests(r); })
      .catch((e) => setError(e.message));
    fetchTiers().then(setTiers).catch(() => {});
    fetchAdminCustomerTiers().then(setTierInfo).catch(() => {});
    fetchDocSettings().then(setSeller).catch(() => {});
  }, []);

  // パスワード再設定の依頼：登録済みのメールか・店名が一致するかを見て、本人確認できたら再設定メールを送る
  const handleRequest = async (req, send) => {
    setNotice('');
    try {
      if (send) await sendPasswordResetEmail(req.email);
      await markResetHandled(req.id);
      setRequests((list) => list.filter((x) => x.id !== req.id));
      setNotice(send ? `${req.email} に再設定メールを送りました` : '依頼を対応済みにしました');
    } catch (e) {
      setNotice(e.message);
    }
  };

  const byId = useMemo(() => Object.fromEntries(customers.map((c) => [c.id, c])), [customers]);
  // 更新された注文を一覧に反映。まとめて操作の選択は、もう対象にならない注文から外す
  const mergeOrders = (updated) => {
    setOrders((list) => list.map((x) => updated.find((u) => u.id === x.id) ?? x));
    setChecked((c) => { const n = new Set(c); updated.forEach((u) => { if (!['received', 'confirmed'].includes(u.status)) n.delete(u.id); }); return n; });
  };
  const pending = customers.filter((c) => c.status === 'pending').length + requests.length;
  const newOrders = orders.filter((o) => o.status === 'received').length;
  useEffect(() => onPendingCount?.(pending + newOrders), [pending, newOrders, onPendingCount]);

  const shownOrders = orders.filter((o) => (statusFilter === 'active' ? ['received', 'confirmed', 'preparing'].includes(o.status) : statusFilter === 'all' || o.status === statusFilter));
  const sortedCustomers = [...customers].sort((a, b) => (a.status === 'pending' ? -1 : 0) - (b.status === 'pending' ? -1 : 0));

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-ink/50 sm:p-6" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="flex w-full max-w-4xl flex-col overflow-hidden bg-cream sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-cream-line px-5 py-4">
          <h2 className="font-serif text-2xl font-semibold">管理</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="flex h-9 w-9 items-center justify-center rounded-full text-xl hover:bg-cream-deep">×</button>
        </header>
        <div className="no-scrollbar flex gap-1 overflow-x-auto whitespace-nowrap border-b border-cream-line px-5 pt-3 text-sm">
          {[['orders', `注文${newOrders ? `（新着 ${newOrders}）` : ''}`], ['weekly', '週ごとの集計・発送CSV'], ['invoices', '請求書'], ['tiers', 'ランク設定'], ['docs', '書類の設定'], ['customers', `取引先${pending ? `（対応待ち ${pending}）` : ''}`]].map(([k, label]) => (
            <button key={k} type="button" onClick={() => { setTab(k); setSelected(null); }} className={`-mb-px border-b-2 px-3 py-2 ${tab === k ? 'border-ink font-medium' : 'border-transparent text-ink-mute'}`}>{label}</button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error && <p className="mb-3 text-sm text-rust">{error}</p>}

          {tab === 'tiers' && <TierSettings tiers={tiers} onSaved={setTiers} />}
          {tab === 'docs' && <DocSettings seller={seller} onSaved={setSeller} />}
          {tab === 'invoices' && <InvoicesTab customers={customers} orders={orders} seller={seller} />}

          {tab === 'weekly' && (
            <WeeklySummary
              t={t}
              seller={seller}
              orders={orders}
              customers={customers}
              onOrdersChange={(updated) => setOrders((list) => list.map((x) => updated.find((u) => u.id === x.id) ?? x))}
            />
          )}

          {tab === 'orders' && (
            <>
              <div className="mb-3 flex flex-wrap gap-2 text-xs">
                {[['active', '対応中'], ...ORDER_STATUSES.map((s) => [s, t.orderStatus[s]]), ['all', 'すべて']].map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setStatusFilter(k)} className={`rounded-full px-3 py-1 ring-1 ${statusFilter === k ? 'bg-ink text-white ring-ink' : 'ring-cream-line'}`}>{label}</button>
                ))}
              </div>
              {importOpen ? (
                <ShippingImport orders={orders} seller={seller} demo={Boolean(window.WS_PREVIEW)} onChange={mergeOrders} onClose={() => setImportOpen(false)} />
              ) : (
                <button type="button" onClick={() => setImportOpen(true)} className="mb-3 flex w-full items-center justify-between rounded-2xl bg-sea-pale/70 px-4 py-3 text-left text-sm text-sea-deep ring-1 ring-sea/30 hover:ring-sea">
                  <span><b className="font-medium">配送情報の一括登録</b><span className="ml-2 text-xs">B2クラウドの発行済みCSVで、まとめて発送済みにする</span></span>
                  <span className="text-xs">発送準備中 {orders.filter((o) => o.status === 'preparing').length}件 →</span>
                </button>
              )}
              {checked.size > 0 && (
                <BulkBar orders={orders.filter((o) => checked.has(o.id))} seller={seller} t={t} onChange={mergeOrders} onClear={() => setChecked(new Set())} />
              )}
              {shownOrders.length === 0 ? <p className="py-10 text-center text-sm text-ink-mute">該当する注文はありません</p> : (
                <ul className="space-y-2">
                  {shownOrders.map((o) => (
                    <OrderCard
                      key={o.id}
                      order={o}
                      customer={byId[o.customer_id]}
                      seller={seller}
                      t={t}
                      checked={checked.has(o.id)}
                      onCheck={(id) => setChecked((c) => { const n = new Set(c); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
                      onChange={(u) => mergeOrders([u])}
                    />
                  ))}
                </ul>
              )}
            </>
          )}

          {tab === 'customers' && !selected && requests.length > 0 && (
            <section className="mb-5 rounded-2xl bg-gold/10 p-4">
              <h3 className="mb-1 text-sm font-medium">パスワード再設定の依頼（{requests.length}件）</h3>
              <p className="mb-3 text-xs text-ink-mute">登録済みのメールアドレスか、店名が合っているかを確認してから送ってください。必要なら電話などでご本人確認を。</p>
              <ul className="space-y-2">
                {requests.map((r) => {
                  const match = customers.find((c) => c.email.toLowerCase() === r.email.toLowerCase());
                  return (
                    <li key={r.id} className="rounded-xl bg-white p-3 text-sm ring-1 ring-cream-line">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-medium">{r.shop_name}</span>
                        <span className="text-xs text-ink-mute">{r.email}</span>
                        <span className="text-xs text-ink-mute">{new Date(r.created_at).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })}</span>
                      </div>
                      <div className={`mt-1 text-xs ${match ? 'text-[#4c6b44]' : 'text-rust'}`}>
                        {match ? `登録あり：${match.shop_name}（${match.contact_name} / ${match.phone}）` : 'このメールアドレスの登録はありません'}
                      </div>
                      {r.message && <div className="mt-1 whitespace-pre-line text-xs text-ink-soft">{r.message}</div>}
                      <div className="mt-2 flex flex-wrap gap-2">
                        {match && <button type="button" onClick={() => handleRequest(r, true)} className="rounded-full bg-ink px-3 py-1.5 text-xs text-white">本人確認OK・再設定メールを送る</button>}
                        <button type="button" onClick={() => handleRequest(r, false)} className="rounded-full px-3 py-1.5 text-xs ring-1 ring-cream-line">送らずに対応済みにする</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {notice && <p className="mb-3 text-sm text-sea-deep">{notice}</p>}

          {tab === 'customers' && !selected && (
            customers.length === 0 ? <p className="py-10 text-center text-sm text-ink-mute">まだ登録はありません</p> : (
              <ul className="space-y-2">
                {sortedCustomers.map((c) => {
                  const count = orders.filter((o) => o.customer_id === c.id).length;
                  return (
                    <li key={c.id}>
                      <button type="button" onClick={() => setSelected(c.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-cream-line hover:ring-ink">
                        <span className="min-w-0 flex-1 truncate font-medium">{c.shop_name || '（店名未入力）'}</span>
                        <span className="text-xs text-ink-mute">{c.contact_name} / {c.email}</span>
                        <span className="text-xs text-ink-mute">注文 {count}件</span>
                        {tierInfo[c.id] && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[10px] text-gold">{tiers.find((tr) => tr.level === tierInfo[c.id].level)?.name}</span>}
                        {c.reminder === false && <span className="rounded-full bg-cream-deep px-2 py-0.5 text-[10px] text-ink-mute">リマインドOFF</span>}
                        <span className={`rounded-full px-2.5 py-0.5 text-xs ${CUSTOMER_STYLE[c.status]}`}>{CUSTOMER_STATUS[c.status]}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )
          )}

          {tab === 'customers' && selected && byId[selected] && (
            <CustomerDetail
              customer={byId[selected]}
              beans={beans}
              orders={orders}
              tiers={tiers}
              tierInfo={tierInfo[selected]}
              t={t}
              onBack={() => setSelected(null)}
              onChange={(u) => setCustomers((list) => list.map((x) => (x.id === u.id ? u : x)))}
            />
          )}
        </div>
      </div>
    </div>
  );
}

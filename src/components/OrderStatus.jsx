import { useState } from 'react';
import { updateOrder } from '../lib/db';
import { deliveryNoteHtml, openDocument } from '../lib/documents';
import { NOTIFY_STATUSES, normTracking, trackingText, trackingUrl } from '../lib/shipping';
import { yen } from '../i18n';

const input = 'w-full rounded-xl border border-cream-line bg-white px-3 py-2 text-sm text-ink';

// 状態を変えるときに一緒に保存する項目（発送済みは伝票番号・発送日時・納品書を確定）
export function statusFields(order, to, seller, extra = {}) {
  const log = [...(order.status_log ?? []), { from: order.status, to, at: new Date().toISOString() }];
  const f = { status: to, status_log: log, ...extra };
  if (to === 'shipped') {
    f.shipped_at = new Date().toISOString();
    f.delivery_note_html = deliveryNoteHtml(order, seller);
  }
  return f;
}

// 伝票番号（複数口はカンマ区切りで保存）を、追跡リンク付きで表示
export function TrackingLinks({ value, className = '' }) {
  const list = String(value ?? '').split(',').map(normTracking).filter(Boolean);
  if (!list.length) return null;
  return (
    <span className={className}>
      {list.map((n, i) => (
        <a key={n} href={trackingUrl(n)} target="_blank" rel="noreferrer" className="underline decoration-sea/50 underline-offset-2 hover:text-sea-deep">
          {i > 0 && ', '}{trackingText(n)}
        </a>
      ))}
    </span>
  );
}

const TITLE = {
  confirmed: '確認済みにする',
  preparing: '発送準備中にする',
  shipped: '発送済みにする',
  back: '一つ前の状態に戻す',
  cancelled: 'キャンセルにする',
};

// 状態を変える前の確認画面。取引先に通知が届く変更は、ここで「確定」を押すまで何も変わらない
export function StatusDialog({ order, to, back = false, seller, t, onDone, onClose }) {
  const [tracking, setTracking] = useState(order.tracking_no ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const s = order.shipping ?? {};
  const notify = !back && NOTIFY_STATUSES.includes(to);
  const trackingList = tracking.split(/[,、\s]+/).map(normTracking).filter(Boolean);
  const badTracking = trackingList.some((n) => n.length !== 12);

  const submit = async () => {
    setError('');
    if (to === 'cancelled' && !reason.trim()) { setError('キャンセルの理由を入れてください'); return; }
    setBusy(true);
    try {
      const extra = to === 'shipped' && !back ? { tracking_no: trackingList.join(',') } : to === 'cancelled' ? { cancel_reason: reason.trim() } : {};
      onDone(await updateOrder(order.id, statusFields(order, to, seller, extra)));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/50 sm:items-center sm:p-6" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-3xl bg-cream p-5 shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="text-xs text-ink-mute">#{order.order_no}・{s.shipping_name || s.shop_name}・{yen(order.total)}</div>
        <h3 className="mt-1 font-serif text-2xl font-semibold">{back ? `「${t.orderStatus[to]}」に戻す` : TITLE[to]}</h3>
        <div className="mt-2 flex items-center gap-2 text-sm">
          <span className="rounded-full bg-cream-deep px-2.5 py-0.5 text-xs">{t.orderStatus[order.status]}</span>
          <span className="text-ink-mute">→</span>
          <span className="rounded-full bg-ink px-2.5 py-0.5 text-xs text-white">{t.orderStatus[to]}</span>
        </div>

        {to === 'shipped' && !back && (
          <div className="mt-4 space-y-2">
            <label className="block text-xs text-ink-soft">
              <span className="mb-1 block">伝票番号（ヤマト・12桁。複数口はカンマで区切る）</span>
              <input className={input} inputMode="numeric" value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="例：4012-3456-7890" autoFocus />
            </label>
            {trackingList.length === 0 && <p className="text-xs text-gold">伝票番号なしで発送済みにすると、取引先には追跡リンクが届きません。</p>}
            {badTracking && <p className="text-xs text-rust">12桁ではない番号があります。入力をご確認ください。</p>}
            <button type="button" onClick={() => openDocument(deliveryNoteHtml(order, seller))} className="rounded-full px-3 py-1 text-xs ring-1 ring-sea/60 text-sea-deep">納品書を確認する</button>
          </div>
        )}

        {to === 'cancelled' && (
          <label className="mt-4 block text-xs text-ink-soft">
            <span className="mb-1 block">キャンセルの理由（お店用メモに残ります）</span>
            <textarea rows={2} className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例：取引先からの依頼で取り消し" autoFocus />
          </label>
        )}

        <div className={`mt-4 rounded-xl px-3 py-2.5 text-xs leading-relaxed ${notify ? 'bg-gold/15 text-ink' : 'bg-white text-ink-soft ring-1 ring-cream-line'}`}>
          {notify ? (
            <>
              <b>確定すると、取引先にすぐ通知が届きます。</b><br />
              {to === 'shipped' ? '「発送しました」のメール（納品書PDF・追跡リンク付き）とプッシュ通知' : '「ご注文を確認しました」のメールとプッシュ通知'}を送ります。送ったあとに取り消すことはできません。
            </>
          ) : back ? (
            <>取引先への通知は送られません。{['shipped', 'confirmed'].includes(order.status) && 'すでに届いているお知らせは取り消されないので、必要なら取引先へご連絡ください。'}</>
          ) : to === 'cancelled' ? (
            <>取引先への通知は送られません。必要なら取引先へご連絡ください。</>
          ) : (
            <>社内向けの状態です。取引先への通知は送られません。</>
          )}
        </div>

        {error && <p className="mt-3 text-sm text-rust">{error}</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-full py-2.5 text-sm ring-1 ring-cream-line">やめる</button>
          <button type="button" onClick={submit} disabled={busy} className={`flex-[2] rounded-full py-2.5 text-sm font-medium text-white disabled:opacity-50 ${to === 'cancelled' ? 'bg-rust' : 'bg-ink hover:bg-sea-deep'}`}>
            {busy ? '…' : notify ? `確定して通知を送る` : '確定する'}
          </button>
        </div>
      </div>
    </div>
  );
}

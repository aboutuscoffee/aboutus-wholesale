import { useEffect, useMemo, useState } from 'react';
import { fetchInvoices, issueInvoice, saveInvoiceDraft } from '../lib/db';
import { buildInvoiceDraft, invoiceHtml, openDocument, termsLabel, toInputDate } from '../lib/documents';
import { yen } from '../i18n';

// 月末締めの請求書：取引先ごとに下書き → お店が確認 → 発行（発行するとメールでPDFが届く）
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (p) => { const [y, m] = p.split('-'); return `${y}年${Number(m)}月`; };

function recentMonths() {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
}

function InvoiceEditor({ customer, orders, period, existing, seller, onSaved, onClose }) {
  const [draft, setDraft] = useState(() => (existing?.status === 'draft' || existing?.status === 'issued'
    ? existing
    : buildInvoiceDraft(customer, orders, period)));
  const [msg, setMsg] = useState('');
  const [confirm, setConfirm] = useState(false);
  const issued = draft.status === 'issued';

  // 下書きを開き直したとき、注文が増減していれば明細を作り直す
  const refresh = () => setDraft((d) => ({ ...buildInvoiceDraft(customer, orders, period), id: d.id, invoice_no: d.invoice_no, issue_date: d.issue_date, due_date: d.due_date, note: d.note }));

  // changes：保存するときに上書きする項目（発行時の発行日など）
  const save = async (changes = {}) => {
    setMsg('');
    try {
      const { id, status, html, created_at, issued_at, ...rest } = draft;
      const saved = await saveInvoiceDraft({ ...(id ? { id } : {}), ...rest, ...changes, status: 'draft' });
      setDraft(saved);
      onSaved(saved);
      setMsg('下書きを保存しました');
      return saved;
    } catch (e) {
      setMsg(e.message);
      return null;
    }
  };

  const issue = async () => {
    // 発行日は、下書きを作った日ではなく「発行する」を押した日
    const saved = await save({ issue_date: toInputDate(new Date()) });
    if (!saved) return;
    try {
      const done = await issueInvoice(saved.id, invoiceHtml(saved, customer, seller));
      setDraft(done);
      onSaved(done);
      setConfirm(false);
      setMsg('発行しました（メール送信の設定後は、取引先にPDFが自動で届きます）');
    } catch (e) {
      setMsg(e.message);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-cream-line">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-medium">{customer.shop_name} <span className="text-xs text-ink-mute">{monthLabel(period)}分</span></div>
          <div className="text-xs text-ink-mute">{termsLabel(customer.payment_terms)}　{draft.invoice_no ?? ''}</div>
        </div>
        <button type="button" onClick={onClose} className="text-sm text-ink-mute">閉じる</button>
      </div>

      <div className="text-sm">
        注文 {draft.lines.length}件：{draft.lines.map((l) => `#${l.order_no}`).join(' ')}
        {!issued && <button type="button" onClick={refresh} className="ml-2 text-xs text-sea-deep underline">注文から作り直す</button>}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div><dt className="text-[11px] text-ink-mute">8%対象（税抜）</dt><dd>{yen(draft.subtotal)}</dd></div>
        <div><dt className="text-[11px] text-ink-mute">消費税（8%）</dt><dd>{yen(draft.tax)}</dd></div>
        <div><dt className="text-[11px] text-ink-mute">ご請求金額</dt><dd className="font-semibold">{yen(draft.total)}</dd></div>
      </dl>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="text-xs text-ink-soft">発行日
          <div className="mt-1 py-1.5 text-sm">{issued ? (draft.issue_date ?? '').replace(/-/g, '/') : '「発行する」を押した日が入ります'}</div>
        </div>
        <label className="text-xs text-ink-soft">お支払期限
          <input type="date" disabled={issued} className="mt-1 w-full rounded-lg border border-cream-line px-2 py-1.5 text-sm" value={draft.due_date ?? ''} onChange={(e) => setDraft((d) => ({ ...d, due_date: e.target.value }))} />
        </label>
        <label className="text-xs text-ink-soft sm:col-span-2">備考（請求書に載ります）
          <textarea rows={2} disabled={issued} className="mt-1 w-full rounded-lg border border-cream-line px-2 py-1.5 text-sm" value={draft.note ?? ''} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => openDocument(issued && draft.html ? draft.html : invoiceHtml(issued ? draft : { ...draft, issue_date: toInputDate(new Date()) }, customer, seller))} className="rounded-full px-4 py-2 text-sm ring-1 ring-cream-line">請求書を表示・印刷</button>
        {!issued && <button type="button" onClick={() => save()} className="rounded-full px-4 py-2 text-sm ring-1 ring-ink">下書き保存</button>}
        {!issued && !confirm && <button type="button" onClick={() => setConfirm(true)} disabled={!draft.lines.length} className="rounded-full bg-ink px-4 py-2 text-sm text-white disabled:opacity-40">確認して発行</button>}
        {!issued && confirm && (
          <span className="flex items-center gap-2 text-sm">
            <span className="text-rust">内容を確認しましたか？ 発行すると取引先に送られます</span>
            <button type="button" onClick={issue} className="rounded-full bg-rust px-4 py-2 text-white">発行する</button>
            <button type="button" onClick={() => setConfirm(false)} className="text-ink-mute">やめる</button>
          </span>
        )}
        {issued && <span className="rounded-full bg-[#e8f0e3] px-3 py-1 text-xs text-[#4c6b44]">発行済み</span>}
      </div>
      {msg && <p className="text-sm text-sea-deep">{msg}</p>}
    </div>
  );
}

export default function InvoicesTab({ customers, orders, seller }) {
  const months = recentMonths();
  const [period, setPeriod] = useState(months[1]); // 初期は先月（月末締めの請求）
  const [invoices, setInvoices] = useState([]);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setOpen(null);
    fetchInvoices(period).then(setInvoices).catch((e) => setError(e.message));
  }, [period]);

  const [y, m] = period.split('-').map(Number);
  const start = new Date(y, m - 1, 1);
  const end = new Date(y, m, 1);
  const rows = useMemo(() => customers
    .filter((c) => c.role === 'customer')
    .map((c) => ({
      c,
      list: orders.filter((o) => o.customer_id === c.id && o.status !== 'cancelled' && new Date(o.created_at) >= start && new Date(o.created_at) < end),
      inv: invoices.find((i) => i.customer_id === c.id),
    }))
    .filter((r) => r.list.length || r.inv), [customers, orders, invoices, period]); // eslint-disable-line react-hooks/exhaustive-deps

  const saved = (inv) => setInvoices((list) => (list.some((x) => x.id === inv.id) ? list.map((x) => (x.id === inv.id ? inv : x)) : [...list, inv]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm">対象月
          <select className="ml-2 rounded-lg border border-cream-line px-2 py-1.5 text-sm" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {months.map((p) => <option key={p} value={p}>{monthLabel(p)}</option>)}
          </select>
        </label>
        <span className="text-xs text-ink-mute">月末締め。取引先ごとに下書きを作って内容を確認し、「発行」で確定します。</span>
      </div>
      {!seller.registration_no && <p className="rounded-lg bg-gold/15 px-3 py-2 text-xs">「書類の設定」でインボイスの登録番号と振込先を入れると、請求書に載ります。</p>}
      {error && <p className="text-sm text-rust">{error}</p>}

      {rows.length === 0 ? <p className="py-8 text-center text-sm text-ink-mute">{monthLabel(period)}の注文はありません</p> : (
        <ul className="space-y-2">
          {rows.map(({ c, list, inv }) => (
            <li key={c.id}>
              {open === c.id ? (
                <InvoiceEditor customer={c} orders={list} period={period} existing={inv} seller={seller} onSaved={saved} onClose={() => setOpen(null)} />
              ) : (
                <button type="button" onClick={() => setOpen(c.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-cream-line hover:ring-ink">
                  <span className="min-w-0 flex-1 truncate font-medium">{c.shop_name || c.email}</span>
                  <span className="text-xs text-ink-mute">注文 {list.length}件</span>
                  <span className="text-sm">{yen(Math.floor(list.reduce((s, o) => s + o.subtotal, 0) * 1.08))}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs ${inv?.status === 'issued' ? 'bg-[#e8f0e3] text-[#4c6b44]' : inv ? 'bg-gold/15 text-gold' : 'bg-cream-deep text-ink-mute'}`}>
                    {inv?.status === 'issued' ? '発行済み' : inv ? '下書き' : '未作成'}
                  </span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

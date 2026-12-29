import { useMemo, useState } from 'react';
import { updateOrder } from '../lib/db';
import { demoB2Csv, readB2Csv, trackingText } from '../lib/shipping';
import { statusFields } from './OrderStatus';

// 配送情報の一括登録：B2クラウドの「発行済みデータ」CSV を読み込み、注文番号で照合して、まとめて発送済みにする
// （STORES の「配送情報の一括登録」と同じ考え方。確定するまで何も変わらない）
const RESULT = {
  ok: ['発送済みにする', 'bg-[#e8f0e3] text-[#4c6b44]'],
  early: ['発送準備中ではありません', 'bg-gold/15 text-gold'],
  shipped: ['すでに発送済み', 'bg-cream-deep text-ink-mute'],
  cancelled: ['キャンセル済み', 'bg-cream-deep text-ink-mute'],
  missing: ['注文が見つかりません', 'bg-rust/10 text-rust'],
  noTracking: ['伝票番号がありません', 'bg-rust/10 text-rust'],
};

export default function ShippingImport({ orders, seller, demo, onChange, onClose }) {
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState('');
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const byNo = useMemo(() => Object.fromEntries(orders.map((o) => [o.order_no, o])), [orders]);

  const load = async (file) => {
    setMsg('');
    setFileName(file.name);
    try {
      const lines = await readB2Csv(file);
      // 1つの注文に複数口（伝票が複数）あるときはまとめる
      const map = new Map();
      for (const l of lines) {
        const key = l.orderNo ?? `x${l.line}`;
        const cur = map.get(key) ?? { orderNo: l.orderNo, trackings: [] };
        if (l.tracking && !cur.trackings.includes(l.tracking)) cur.trackings.push(l.tracking);
        map.set(key, cur);
      }
      const list = [...map.values()].map((r) => {
        const o = r.orderNo ? byNo[r.orderNo] : null;
        const result = !o ? 'missing' : !r.trackings.length ? 'noTracking' : o.status === 'shipped' ? 'shipped' : o.status === 'cancelled' ? 'cancelled' : o.status === 'preparing' ? 'ok' : 'early';
        return { ...r, order: o, result };
      });
      setRows(list);
      setPicked(new Set(list.filter((r) => r.result === 'ok').map((r) => r.order.id)));
      if (!list.length) setMsg('読み込めるデータがありませんでした。B2クラウドの「発行済みデータ」のCSVか確認してください。');
    } catch (e) {
      setMsg(`読み込めませんでした：${e.message}`);
    }
  };

  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const targets = (rows ?? []).filter((r) => r.order && picked.has(r.order.id));

  const commit = async () => {
    setBusy(true);
    setMsg('');
    const done = [];
    try {
      for (const r of targets) done.push(await updateOrder(r.order.id, statusFields(r.order, 'shipped', seller, { tracking_no: r.trackings.join(',') })));
      onChange(done);
      setRows(null);
      setPicked(new Set());
      setMsg(`${done.length}件を発送済みにしました。取引先へ発送のお知らせ（メール・プッシュ通知）を送りました。`);
    } catch (e) {
      if (done.length) onChange(done);
      setMsg(`${done.length}件まで処理したところで止まりました：${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-4 rounded-2xl bg-white p-4 ring-1 ring-sea/40">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">配送情報の一括登録（ヤマト B2クラウド）</h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-mute">
            B2クラウドで送り状を発行したあと、「発行済みデータ」をCSVで出力して読み込んでください。お客様管理番号（＝注文番号）で照合し、伝票番号をまとめて登録します。
          </p>
        </div>
        <button type="button" onClick={onClose} className="shrink-0 text-xs text-ink-mute underline">閉じる</button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="cursor-pointer rounded-full bg-sea-deep px-4 py-2 text-xs font-medium text-white hover:bg-ink">
          CSVを選ぶ
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { if (e.target.files?.[0]) load(e.target.files[0]); e.target.value = ''; }} />
        </label>
        {demo && (
          <button type="button" onClick={() => load(demoB2Csv(orders.filter((o) => o.status === 'preparing').concat(orders.filter((o) => o.status === 'confirmed').slice(0, 1))))} className="rounded-full px-3 py-2 text-xs ring-1 ring-cream-line">
            見本のCSVで試す（プレビュー用）
          </button>
        )}
        {fileName && <span className="text-xs text-ink-mute">{fileName}</span>}
      </div>

      {rows && rows.length > 0 && (
        <>
          <div className="mt-3 overflow-x-auto rounded-xl ring-1 ring-cream-line">
            <table className="w-full whitespace-nowrap text-sm">
              <thead className="bg-cream text-[11px] text-ink-mute">
                <tr><th className="w-8 px-2 py-2" /><th className="px-2 py-2 text-left font-normal">注文</th><th className="px-2 py-2 text-left font-normal">取引先</th><th className="px-2 py-2 text-left font-normal">伝票番号</th><th className="px-2 py-2 text-left font-normal">照合結果</th></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const can = r.order && r.trackings.length && ['ok', 'early'].includes(r.result);
                  const [label, cls] = RESULT[r.result];
                  return (
                    <tr key={i} className={`border-t border-cream-line/60 ${can ? '' : 'text-ink-mute'}`}>
                      <td className="px-2 py-2 text-center">{can && <input type="checkbox" checked={picked.has(r.order.id)} onChange={() => toggle(r.order.id)} />}</td>
                      <td className="px-2 py-2">#{r.orderNo ?? '—'}</td>
                      <td className="px-2 py-2">{r.order ? r.order.shipping?.shipping_name || r.order.shipping?.shop_name : '—'}</td>
                      <td className="px-2 py-2 font-mono text-xs">{r.trackings.map(trackingText).join(', ') || '—'}</td>
                      <td className="px-2 py-2"><span className={`rounded-full px-2 py-0.5 text-[11px] ${cls}`}>{label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.some((r) => r.result === 'early') && <p className="mt-2 text-xs text-gold">「発送準備中ではありません」の注文は、チェックを入れたときだけ発送済みにします。</p>}
          <div className="mt-3 rounded-xl bg-gold/15 px-3 py-2.5 text-xs leading-relaxed">
            <b>確定すると、チェックした {targets.length}件を発送済みにして、取引先にすぐ通知します。</b>（「発送しました」のメール：納品書PDF・追跡リンク付き＋プッシュ通知）送ったあとに取り消すことはできません。
          </div>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => { setRows(null); setFileName(''); }} className="flex-1 rounded-full py-2.5 text-sm ring-1 ring-cream-line">やめる</button>
            <button type="button" onClick={commit} disabled={busy || !targets.length} className="flex-[2] rounded-full bg-ink py-2.5 text-sm font-medium text-white hover:bg-sea-deep disabled:opacity-40">
              {busy ? '…' : `${targets.length}件を発送済みにして通知する`}
            </button>
          </div>
        </>
      )}
      {msg && <p className="mt-3 text-sm text-sea-deep">{msg}</p>}
    </section>
  );
}

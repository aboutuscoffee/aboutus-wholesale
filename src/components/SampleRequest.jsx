import { yen } from '../i18n';

// 豆の詳細に出す「サンプル請求」枠
// 取引先：オンライン最小サイズ・オンライン価格・30%OFF後の価格とカートに入れるボタン
// 未ログイン・承認待ち：取引先になるとサンプル請求できることだけ案内
export default function SampleRequest({ bean, t, inCart, soldOut, onAdd }) {
  const s = t.sampleReq;
  if (!bean.online) return null;

  if (!bean.sample) {
    return (
      <div className="mt-3 rounded-2xl border border-dashed border-sea/50 bg-sea-pale/60 px-4 py-3 text-xs leading-relaxed text-sea-deep">
        <span className="mr-2 rounded-full bg-sea-deep px-2 py-0.5 text-[10px] font-medium text-white">{s.badge}</span>
        {s.guest}
      </div>
    );
  }

  const v = bean.sample;
  return (
    <div className="mt-3 overflow-hidden rounded-2xl bg-white ring-1 ring-sea/40">
      <div className="flex items-center justify-between gap-2 border-b border-cream-line bg-sea-pale/70 px-4 py-2.5">
        <span className="text-sm font-medium text-sea-deep">{s.title}</span>
        <span className="rounded-full bg-sea-deep px-2 py-0.5 text-[10px] font-medium text-white">{s.memberOnly}</span>
      </div>
      <div className="px-4 py-3">
        <p className="text-xs leading-relaxed text-ink-soft">{s.lead(v.label)}</p>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[11px] text-ink-mute">{s.online} {v.label}<span className="ml-1 line-through">{yen(v.online)}</span></div>
            <div className="flex items-baseline gap-2">
              <span className="rounded bg-rust px-1.5 py-0.5 text-[11px] font-semibold text-white">{s.off}</span>
              <span className="font-serif text-2xl font-semibold text-ink">{yen(v.inclTax)}</span>
              <span className="text-[11px] text-ink-mute">{s.inclTax}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onAdd}
            disabled={inCart || soldOut}
            className="rounded-full bg-sea-deep px-5 py-2.5 text-sm font-medium text-white transition hover:bg-ink disabled:bg-cream-line disabled:text-ink-mute"
          >
            {soldOut ? t.soldOut : inCart ? `✓ ${s.added}` : s.add}
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-ink-mute">{s.limit}</p>
      </div>
    </div>
  );
}

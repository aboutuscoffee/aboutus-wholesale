import { signOut } from '../lib/db';

// 管理者（お店＝ホスト側）でログインしたときの右上メニュー。取引先向けのマイページとは別の画面
const LINKS = [
  { tab: 'orders', label: '注文', note: '届いた注文の確認・状態の変更・納品書' },
  { tab: 'weekly', label: '週ごとの集計・発送CSV', note: '焙煎表・取引先ごとの注文状況・ヤマトの送り状' },
  { tab: 'invoices', label: '請求書', note: '月末締めの請求書を作って発行' },
  { tab: 'customers', label: '取引先', note: '承認・支払条件・特別価格・表示する豆' },
  { tab: 'tiers', label: 'ランク設定', note: '前月の発注量で決まるランクの名前と kg' },
  { tab: 'docs', label: '書類の設定', note: '納品書・請求書に載せる店の情報・登録番号・振込先' },
];

export default function HostMenu({ profile, badge, onOpen, onClose }) {
  const logout = async () => {
    await signOut();
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-ink/40" onClick={onClose} />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-cream shadow-2xl">
        <header className="flex items-center justify-between border-b border-cream-line bg-ink px-5 py-4 text-white">
          <div className="min-w-0">
            <div className="text-xs tracking-[0.2em] text-gold">HOST</div>
            <h2 className="font-serif text-2xl font-semibold">管理メニュー</h2>
            <div className="truncate text-xs opacity-70">{profile?.email}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="閉じる" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl hover:bg-white/10">×</button>
        </header>

        {badge > 0 && (
          <button type="button" onClick={() => onOpen('orders')} className="block w-full bg-gold/15 px-5 py-3 text-left text-sm">
            対応が必要なものが <b>{badge}件</b> あります（新しい注文・承認待ち・パスワード再設定の依頼）
          </button>
        )}

        <nav className="flex-1 overflow-y-auto px-5 py-4">
          <ul className="space-y-2">
            {LINKS.map((l) => (
              <li key={l.tab}>
                <button type="button" onClick={() => onOpen(l.tab)} className="flex w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 text-left ring-1 ring-cream-line hover:ring-ink">
                  <span>
                    <span className="block font-medium">{l.label}</span>
                    <span className="block text-xs text-ink-mute">{l.note}</span>
                  </span>
                  <span className="text-ink-mute">›</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-xs leading-relaxed text-ink-mute">豆の写真・説明・価格は、一覧の各豆にある「編集」から変更できます。</p>
        </nav>

        <footer className="border-t border-cream-line px-5 py-3">
          <button type="button" onClick={logout} className="text-sm text-ink-mute underline">ログアウト</button>
        </footer>
      </aside>
    </div>
  );
}

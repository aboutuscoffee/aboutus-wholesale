// ブラウザに保存しているデータ（注文リスト・表示設定など）が原因で「見られなくなる」のを防ぐ
// ・保存形式の版が変わったら古いデータを消す
// ・壊れたデータ（読めない JSON）を消す
// ・容量がいっぱいで保存できないときは、消してもよいデータを消してからやり直す
// ログイン状態（aboutus-wholesale-auth / -remember）は消さない
const VERSION_KEY = 'ws-storage-version';
const STORAGE_VERSION = '2';

// 消してもよい（なくなっても困らない）データ
const DISPOSABLE = ['ws-view', 'ws-lang', 'ws-order-form'];
// アプリが使うデータ（JSON として読めるはず）
const JSON_KEYS = ['ws-cart', 'ws-view', 'ws-lang', 'ws-order-form'];

const safe = (fn) => {
  try {
    return fn();
  } catch {
    return undefined;
  }
};

export function cleanStorage() {
  if (safe(() => localStorage.getItem(VERSION_KEY)) !== STORAGE_VERSION) {
    // 版が変わったら、表示設定などを初期化（注文リストは中身を確認して残す）
    DISPOSABLE.forEach((k) => safe(() => localStorage.removeItem(k)));
    safe(() => localStorage.setItem(VERSION_KEY, STORAGE_VERSION));
  }
  for (const k of JSON_KEYS) {
    const raw = safe(() => localStorage.getItem(k));
    if (raw == null) continue;
    const ok = safe(() => { JSON.parse(raw); return true; });
    if (!ok) safe(() => localStorage.removeItem(k));
  }
  // 注文リストは配列でなければ捨てる
  const cart = safe(() => JSON.parse(localStorage.getItem('ws-cart')));
  if (cart != null && !Array.isArray(cart)) safe(() => localStorage.removeItem('ws-cart'));
}

// 容量いっぱいで失敗したら、消してもよいデータを消して1回だけやり直す
export function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    DISPOSABLE.filter((k) => k !== key).forEach((k) => safe(() => localStorage.removeItem(k)));
    safe(() => localStorage.setItem(key, value));
  }
}

// 画面がエラーで止まったとき用：ログイン以外のアプリのデータをすべて消す
export function resetAppStorage() {
  [...DISPOSABLE, 'ws-cart'].forEach((k) => safe(() => localStorage.removeItem(k)));
}

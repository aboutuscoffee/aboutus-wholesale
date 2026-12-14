// アプリを更新したあとも古い版が表示され続けないよう、画面に戻ってきたときに新しい版を確認する
// 新しい版があれば、ユーザーが画面に戻ってきたタイミング（作業の切れ目）で読み込み直す
const currentScript = () => document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute('src');

async function latestScript() {
  const res = await fetch(`${import.meta.env.BASE_URL}?v=${Date.now()}`, { cache: 'no-store' });
  const html = await res.text();
  return html.match(/\/assets\/index-[^"']+\.js/)?.[0] ?? null;
}

export function startVersionCheck() {
  if (import.meta.env.DEV) return; // 開発中は確認しない
  let checking = false;
  const check = async () => {
    if (checking || document.visibilityState !== 'visible') return;
    checking = true;
    try {
      const now = currentScript();
      const latest = await latestScript();
      const name = (src) => src?.split('/assets/')[1];
      if (name(now) && name(latest) && name(now) !== name(latest)) {
        window.location.reload();
      }
    } catch { /* 通信できないときは何もしない */ }
    checking = false;
  };
  document.addEventListener('visibilitychange', check);
  setInterval(check, 30 * 60 * 1000); // 開きっぱなしでも30分ごとに確認
}

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { cleanStorage } from './lib/storageGuard';
import { startVersionCheck } from './lib/versionCheck';
import './index.css';

// 起動前に、壊れた・古い保存データを掃除する
cleanStorage();
// 新しい版が公開されていたら、画面に戻ってきたときに読み込み直す
startVersionCheck();

ReactDOM.createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);

// 正常に表示できたら、エラー時の自動再読み込みの記録を消す
window.setTimeout(() => {
  try { sessionStorage.removeItem('ws-error-retried'); } catch { /* noop */ }
}, 5000);

import React from 'react';
import { resetAppStorage } from '../lib/storageGuard';

// 画面がエラーで止まったとき：保存データ（ログイン以外）をリセットして1回だけ自動で読み込み直す
// それでも直らないときは、手動の「リセットして再読み込み」ボタンを出す
const RETRY_KEY = 'ws-error-retried';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error('画面エラー:', error);
    let retried = false;
    try { retried = sessionStorage.getItem(RETRY_KEY) === '1'; } catch { /* noop */ }
    if (!retried) {
      try { sessionStorage.setItem(RETRY_KEY, '1'); } catch { /* noop */ }
      resetAppStorage();
      window.location.reload();
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: '#f4efe9', fontFamily: 'system-ui, sans-serif', color: '#292524' }}>
        <div style={{ maxWidth: 360, textAlign: 'center' }}>
          <p style={{ fontWeight: 600 }}>表示に問題が起きました / Something went wrong</p>
          <p style={{ fontSize: 13, color: '#8a837c', lineHeight: 1.7 }}>下のボタンを押すと、保存データをリセットして読み込み直します（ログイン状態はそのままです）。</p>
          <button
            type="button"
            onClick={() => { try { sessionStorage.removeItem(RETRY_KEY); } catch { /* noop */ } resetAppStorage(); window.location.reload(); }}
            style={{ marginTop: 12, padding: '10px 24px', borderRadius: 999, border: 0, background: '#292524', color: '#fff', fontSize: 14 }}
          >
            リセットして再読み込み
          </button>
        </div>
      </div>
    );
  }
}

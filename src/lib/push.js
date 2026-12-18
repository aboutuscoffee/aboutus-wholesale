import { supabase } from './supabase';
import { VAPID_PUBLIC_KEY } from '../config';

// プッシュ通知の購読は「取引先」にひも付けて保存する。ログアウトしても、取引先が止めるまで届き続ける
const BASE = import.meta.env.BASE_URL;

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// iPhone・iPad は「ホーム画面に追加」して開いたときだけプッシュ通知が使える
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function registration() {
  return navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE });
}

// この端末で通知を受け取る設定になっているか
export async function pushStatus() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration(BASE);
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

export async function enablePush(customerId) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('通知が許可されませんでした。ブラウザの設定で、このサイトの通知を許可してください。');
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) }));
  const json = sub.toJSON();
  const { error } = await supabase.from('ws_push_subscriptions').upsert({
    endpoint: json.endpoint,
    customer_id: customerId,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
    user_agent: navigator.userAgent.slice(0, 200),
  });
  if (error) throw new Error(error.message);
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration(BASE);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await supabase.from('ws_push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}

// 管理画面の「入荷をお知らせ」：予約表に積むと、10分以内に Apps Script が送る
export async function notifyNewBean(beanId) {
  const { error } = await supabase.rpc('ws_admin_notify_bean', { p_bean_id: beanId });
  if (error) throw new Error(error.message);
}

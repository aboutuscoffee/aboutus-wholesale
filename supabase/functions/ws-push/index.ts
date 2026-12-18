// aboutus-wholesale: 取引先へのプッシュ通知を送る（Supabase Edge Function「ws-push」）
// Apps Script から合言葉付きで呼ばれる。宛先の取引先が登録した端末すべてに送り、無効になった端末は削除する
// Supabase ダッシュボードの Edge Functions → 「Deploy a new function」→ 名前 ws-push で、このファイルの中身を貼り付ける
// 「Verify JWT」はオフにする（合言葉でチェックするため）
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const VAPID_PUBLIC_KEY = Deno.env.get("WS_VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("WS_VAPID_PRIVATE_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

webpush.setVapidDetails("mailto:wholesale.aboutuscoffee@gmail.com", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const { secret, customer_ids, title, body, url } = await req.json();

  // 合言葉の確認（ws_settings.reminder_secret）
  const { data: setting } = await db.from("ws_settings").select("value").eq("key", "reminder_secret").single();
  if (!secret || !setting || secret !== setting.value) return json({ error: "合言葉が違います" }, 401);
  if (!Array.isArray(customer_ids) || customer_ids.length === 0) return json({ sent: 0, removed: 0 });

  const { data: subs, error } = await db.from("ws_push_subscriptions").select("*").in("customer_id", customer_ids);
  if (error) return json({ error: error.message }, 500);

  const payload = JSON.stringify({ title, body, url: url ?? "https://aboutuscoffee.github.io/aboutus-wholesale/" });
  let sent = 0;
  const expired: string[] = [];
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24 * 3 });
      sent++;
    } catch (e) {
      // 端末側で通知をやめた・アプリを消したなど → もう届かないので削除
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) expired.push(s.endpoint);
    }
  }));
  if (expired.length) await db.from("ws_push_subscriptions").delete().in("endpoint", expired);
  return json({ sent, removed: expired.length, devices: subs?.length ?? 0 });
});

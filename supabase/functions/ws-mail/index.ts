// aboutus-wholesale: お知らせメールの中身を作る（Supabase Edge Function「ws-mail」）
// wholesale の Apps Script（送るだけの小さなプログラム）から、合言葉付きで呼ばれる
//   jobs   → 今送るべきメールの一覧を返す（type: notify＝予約表の分 / weekly＝日曜のリマインド / test＝設定の確認）
//   finish → 送り終わった1件を「送信済み」にして、プッシュ通知を送る
// GitHub の main に送ると自動で反映される（scripts/deploy-backend.mjs）
import { notifyJob, testJobs, weeklyJobs } from "./jobs.js";

// プッシュ通知を送る関数の名前（中身は supabase/functions/ws-push）
const PUSH_FUNCTION = "super-worker";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function post(path: string, body: unknown) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function secretOk(secret: unknown) {
  if (typeof secret !== "string" || !secret) return false;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/ws_settings?key=eq.reminder_secret&select=value`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!res.ok) throw new Error("合言葉を確認できませんでした");
  const rows = await res.json();
  return Boolean(rows[0]?.value) && rows[0].value === secret;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const { secret, action, type, to, id, push } = await req.json().catch(() => ({}));
    if (!(await secretOk(secret))) return json({ error: "合言葉が違います" }, 401);
    const pending = () => post("/rest/v1/rpc/ws_notify_pending", { p_secret: secret });
    const targets = () => post("/rest/v1/rpc/ws_reminder_targets", { p_secret: secret });

    if (action === "jobs") {
      if (type === "notify") return json({ jobs: (await pending()).map(notifyJob) });
      if (type === "weekly") return json({ jobs: weeklyJobs(await targets()) });
      if (type === "test") return json({ jobs: testJobs(to, await targets(), await pending()) });
    }
    if (action === "finish") {
      if (id) await post("/rest/v1/rpc/ws_notify_done", { p_secret: secret, p_ids: [id] });
      // プッシュ通知に失敗しても、メールは送れているので「送信済み」のままにする
      if (push) await post(`/functions/v1/${PUSH_FUNCTION}`, { secret, ...push }).catch((e) => console.error("プッシュ通知に失敗:", e.message));
      return json({ ok: true });
    }
    return json({ error: "action が違います" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: (e as Error).message }, 500);
  }
});

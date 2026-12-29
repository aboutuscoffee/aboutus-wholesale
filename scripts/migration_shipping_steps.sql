-- 発送までの段階化・配送情報の一括登録・お知らせの即時送信（2026-12）
-- ・注文の状態に「発送準備中（preparing）」を追加：受付 → 確認済み → 発送準備中 → 発送済み
-- ・注文に 伝票番号（tracking_no）・発送日時（shipped_at）・状態の履歴（status_log）・キャンセル理由（cancel_reason）を追加
-- ・「確認済み」「発送済み」の通知に伝票番号を載せる（メールに追跡リンク）
-- ・お知らせの予約表に入った瞬間に Apps Script を呼び、数秒で送る（10分ごとの自動実行は予備として残す）
-- Supabase の SQL Editor で、このファイルを丸ごと1回実行する（何度実行しても同じ結果になる）

-- ===== 注文の状態と項目 =====
-- 状態のチェック（名前が違っていても、status を見ているチェックはすべて外してから付け直す）
do $$
declare c record;
begin
  for c in select conname from pg_constraint
    where conrelid = 'ws_orders'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%status%'
  loop
    execute format('alter table ws_orders drop constraint %I', c.conname);
  end loop;
end $$;
alter table ws_orders add constraint ws_orders_status_check
  check (status in ('received', 'confirmed', 'preparing', 'shipped', 'cancelled'));
alter table ws_orders add column if not exists tracking_no text not null default '';
alter table ws_orders add column if not exists shipped_at timestamptz;
alter table ws_orders add column if not exists status_log jsonb not null default '[]'::jsonb;
alter table ws_orders add column if not exists cancel_reason text not null default '';

-- 注文の状態が「確認済み」「発送済み」に変わったら予約表へ（伝票番号も一緒に）
create or replace function ws_queue_on_order_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('confirmed', 'shipped') and new.status is distinct from old.status then
    insert into ws_notify_queue (kind, customer_id, payload)
    values ('order_status', new.customer_id, jsonb_build_object(
      'order_id', new.id, 'order_no', new.order_no, 'status', new.status, 'total', new.total,
      'tracking_no', coalesce(new.tracking_no, '')));
  end if;
  return new;
end;
$$;

-- ===== お知らせの即時送信 =====
-- 予約表に入ったら、Apps Script のウェブアプリ（notify_kick_url）を呼ぶ。URL が空のあいだは何もしない（10分ごとの送信だけ）
-- 呼び出しに失敗しても注文や登録は止めない。送れなかった分は10分ごとの自動実行が拾う
create extension if not exists pg_net with schema extensions;
insert into ws_settings (key, value) values ('notify_kick_url', '') on conflict (key) do nothing;

create or replace function ws_kick_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  u text;
  s text;
begin
  select value into u from ws_settings where key = 'notify_kick_url';
  select value into s from ws_settings where key = 'reminder_secret';
  if coalesce(u, '') <> '' then
    perform net.http_post(
      url := u,
      body := jsonb_build_object('secret', s),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  end if;
  return null;
exception when others then
  raise warning 'お知らせの即時送信の呼び出しに失敗: %', sqlerrm;
  return null;
end;
$$;
drop trigger if exists ws_kick_notify on ws_notify_queue;
create trigger ws_kick_notify after insert on ws_notify_queue
  for each statement execute function ws_kick_notify();

-- 確認：notify_kick_url が空なら、Apps Script をウェブアプリとして公開したURLを入れる（手順は依頼文の「GMの作業」）
select key, case when value = '' then '（未設定）' else '設定済み' end as state from ws_settings where key = 'notify_kick_url';

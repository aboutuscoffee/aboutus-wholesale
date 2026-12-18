-- aboutus-wholesale: 取引先へのお知らせ（プッシュ通知＋メール）
--  ・新しい豆のリリース（管理画面のボタン）／週次リマインド／アカウント承認／注文の状態の変化
--  ・プッシュ通知の購読は「取引先」にひも付けて保存。ログアウトしても、取引先が自分で止めるまで届き続ける
--  ・送信は wholesale.aboutuscoffee@gmail.com の Apps Script が10分ごとに「お知らせの予約表」を見て行う
-- Supabase SQL Editor で一度だけ実行してください（何度実行しても壊れません）

-- ===== プッシュ通知の購読（端末ごと） =====
create table if not exists ws_push_subscriptions (
  endpoint text primary key,
  customer_id uuid not null references ws_customers(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now()
);
alter table ws_push_subscriptions enable row level security;
drop policy if exists "ws_push own" on ws_push_subscriptions;
create policy "ws_push own" on ws_push_subscriptions for all to authenticated
  using (customer_id = auth.uid() or ws_is_admin()) with check (customer_id = auth.uid());

-- ===== お知らせの予約表 =====
create table if not exists ws_notify_queue (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('approved', 'order_status', 'new_bean')),
  customer_id uuid references ws_customers(id) on delete cascade, -- 宛先（new_bean は空＝見せてよい取引先全員）
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table ws_notify_queue enable row level security;
drop policy if exists "ws_notify_queue admin" on ws_notify_queue;
create policy "ws_notify_queue admin" on ws_notify_queue for select to authenticated using (ws_is_admin());

-- 承認されたら予約表へ
create or replace function ws_queue_on_approve() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from 'approved' and new.role = 'customer' then
    insert into ws_notify_queue (kind, customer_id) values ('approved', new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists ws_queue_on_approve on ws_customers;
create trigger ws_queue_on_approve after update on ws_customers
  for each row execute function ws_queue_on_approve();

-- 注文が「確認済み」「発送済み」になったら予約表へ
create or replace function ws_queue_on_order_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('confirmed', 'shipped') and new.status is distinct from old.status then
    insert into ws_notify_queue (kind, customer_id, payload)
    values ('order_status', new.customer_id, jsonb_build_object('order_no', new.order_no, 'status', new.status, 'total', new.total));
  end if;
  return new;
end;
$$;
drop trigger if exists ws_queue_on_order_status on ws_orders;
create trigger ws_queue_on_order_status after update on ws_orders
  for each row execute function ws_queue_on_order_status();

-- 管理画面の「入荷をお知らせ」ボタン
create or replace function ws_admin_notify_bean(p_bean_id text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  b ws_beans;
begin
  if not ws_is_admin() then raise exception '管理者だけが使えます'; end if;
  select * into b from ws_beans where id = p_bean_id;
  if b.id is null then raise exception '豆が見つかりません'; end if;
  insert into ws_notify_queue (kind, payload) values ('new_bean', jsonb_build_object('bean_id', b.id, 'name', b.name, 'country', b.country));
end;
$$;
revoke all on function ws_admin_notify_bean(text) from public, anon;
grant execute on function ws_admin_notify_bean(text) to authenticated;

-- ===== Apps Script 用（合言葉が必要） =====
-- 未送信のお知らせを、宛先（メール・店名・取引先ID）付きで返す
create or replace function ws_notify_pending(p_secret text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb := '[]'::jsonb;
  q ws_notify_queue;
  rcpt jsonb;
begin
  if p_secret is null or p_secret <> (select value from ws_settings where key = 'reminder_secret') then
    raise exception '合言葉が違います';
  end if;
  for q in select * from ws_notify_queue where processed_at is null order by created_at limit 50 loop
    if q.kind = 'new_bean' then
      -- 見せてよい（限定なら「見せる」指定のある）承認済み取引先だけ
      select coalesce(jsonb_agg(jsonb_build_object('customer_id', c.id, 'email', c.email, 'shop_name', c.shop_name)), '[]'::jsonb) into rcpt
      from ws_customers c join ws_beans b on b.id = q.payload->>'bean_id'
      where c.status = 'approved' and c.role = 'customer' and not b.hidden
        and case when b.limited
          then exists (select 1 from ws_bean_access a where a.bean_id = b.id and a.customer_id = c.id and a.mode = 'allow')
          else not exists (select 1 from ws_bean_access a where a.bean_id = b.id and a.customer_id = c.id and a.mode = 'deny') end;
    else
      select coalesce(jsonb_agg(jsonb_build_object('customer_id', c.id, 'email', c.email, 'shop_name', c.shop_name)), '[]'::jsonb) into rcpt
      from ws_customers c where c.id = q.customer_id;
    end if;
    result := result || jsonb_build_object('id', q.id, 'kind', q.kind, 'payload', q.payload, 'recipients', rcpt);
  end loop;
  return result;
end;
$$;

create or replace function ws_notify_done(p_secret text, p_ids uuid[])
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_secret is null or p_secret <> (select value from ws_settings where key = 'reminder_secret') then
    raise exception '合言葉が違います';
  end if;
  update ws_notify_queue set processed_at = now() where id = any(p_ids);
end;
$$;

-- 週次リマインドの宛先に取引先IDも返す（プッシュ通知用）
drop function if exists ws_reminder_targets(text);
create or replace function ws_reminder_targets(p_secret text)
returns table (customer_id uuid, email text, shop_name text, contact_name text)
language plpgsql stable security definer set search_path = public as $$
declare
  week_start timestamptz := date_trunc('week', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
begin
  if p_secret is null or p_secret <> (select value from ws_settings where key = 'reminder_secret') then
    raise exception '合言葉が違います';
  end if;
  return query
    select c.id, c.email, c.shop_name, c.contact_name
    from ws_customers c
    where c.status = 'approved' and c.role = 'customer' and c.reminder
      and not exists (
        select 1 from ws_orders o
        where o.customer_id = c.id and o.status <> 'cancelled' and o.created_at >= week_start
      )
    order by c.shop_name;
end;
$$;

revoke all on function ws_notify_pending(text) from public;
revoke all on function ws_notify_done(text, uuid[]) from public;
revoke all on function ws_reminder_targets(text) from public;
grant execute on function ws_notify_pending(text) to anon, authenticated;
grant execute on function ws_notify_done(text, uuid[]) to anon, authenticated;
grant execute on function ws_reminder_targets(text) to anon, authenticated;

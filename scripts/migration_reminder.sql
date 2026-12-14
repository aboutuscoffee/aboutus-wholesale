-- aboutus-wholesale: 週次の発注リマインド（日曜10時、今週まだ注文のない承認済み取引先へ Gmail から送る）
-- Supabase SQL Editor で一度だけ実行してください（何度実行しても壊れません）
-- 実行後、最後に表示される reminder_secret（合言葉）を Apps Script に設定します

-- 取引先ごとのリマインド送信オン／オフ（初期値オン。切り替えは管理画面だけ）
alter table ws_customers add column if not exists reminder boolean not null default true;

-- 取引先が自分でリマインド設定を変えられないようにする（既存のガードに reminder を追加）
create or replace function ws_guard_customer_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- SQL Editor（auth.uid() が無い）や管理者からの更新はそのまま通す
  if auth.uid() is not null and not ws_is_admin() then
    new.status := old.status;
    new.role := old.role;
    new.admin_note := old.admin_note;
    new.email := old.email;
    new.reminder := old.reminder;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- アプリの設定（合言葉など）。外からは読めない（関数の中だけで使う）
create table if not exists ws_settings (
  key text primary key,
  value text not null
);
alter table ws_settings enable row level security;
insert into ws_settings (key, value)
values ('reminder_secret', md5(random()::text || clock_timestamp()::text) || md5(random()::text))
on conflict (key) do nothing;

-- リマインドを送る相手：承認済み・リマインドオン・今週（月曜0:00〜、日本時間）まだ注文していない取引先
create or replace function ws_reminder_targets(p_secret text)
returns table (email text, shop_name text, contact_name text)
language plpgsql stable security definer set search_path = public as $$
declare
  week_start timestamptz := date_trunc('week', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
begin
  if p_secret is null or p_secret <> (select value from ws_settings where key = 'reminder_secret') then
    raise exception '合言葉が違います';
  end if;
  return query
    select c.email, c.shop_name, c.contact_name
    from ws_customers c
    where c.status = 'approved' and c.role = 'customer' and c.reminder
      and not exists (
        select 1 from ws_orders o
        where o.customer_id = c.id and o.status <> 'cancelled' and o.created_at >= week_start
      )
    order by c.shop_name;
end;
$$;
revoke all on function ws_reminder_targets(text) from public;
grant execute on function ws_reminder_targets(text) to anon, authenticated;

-- ↓ この値（合言葉）を Apps Script の「スクリプト プロパティ」REMINDER_SECRET に貼り付けてください
select value as reminder_secret from ws_settings where key = 'reminder_secret';

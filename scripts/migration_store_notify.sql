-- aboutus-wholesale: お店（wholesale）宛ての通知メール
--  ・新しい注文／取引先の新規登録／パスワード再設定の依頼が入ったら、お知らせの予約表へ入れる
--  ・送信は wholesale.aboutuscoffee@gmail.com の Apps Script（scripts/reminder-apps-script.gs）が10分ごとに行う
--  ・テスト用アカウントの分は test_to へ送り、wholesale には届かないようにする
--    （リポジトリは公開なので、テスト用のアドレスはここに書かず ws_settings の 'store_notify' に直接入れる）
-- Supabase SQL Editor で実行（何度実行しても壊れません）

insert into ws_settings (key, value) values ('store_notify', jsonb_build_object(
  'to', 'wholesale.aboutuscoffee@gmail.com', 'test_to', '', 'test_emails', '[]'::jsonb
)::text)
on conflict (key) do nothing;

alter table ws_notify_queue drop constraint if exists ws_notify_queue_kind_check;
alter table ws_notify_queue add constraint ws_notify_queue_kind_check
  check (kind in ('approved', 'order_status', 'new_bean', 'invoice', 'store_order', 'store_signup', 'store_reset'));

-- 通知の宛先。テスト用アドレス（+付きの別名も同じ扱い）なら test_to、それ以外は to
create or replace function ws_store_notify_to(p_email text)
returns text
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(s.v->>'test_to', '') <> '' and exists (
      select 1 from jsonb_array_elements_text(coalesce(s.v->'test_emails', '[]'::jsonb)) t
      where lower(t) = regexp_replace(lower(coalesce(p_email, '')), '\+[^@]*@', '@')
    ) then s.v->>'test_to'
    else s.v->>'to' end
  from (select value::jsonb as v from ws_settings where key = 'store_notify') s;
$$;
revoke all on function ws_store_notify_to(text) from public, anon, authenticated;

-- 通知の予約に失敗しても、注文や登録そのものは止めない（どのトリガーも例外は記録だけ）
create or replace function ws_queue_store_order() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into ws_notify_queue (kind, customer_id, payload)
  select 'store_order', new.customer_id, jsonb_build_object(
    'order_no', new.order_no, 'items', new.items, 'total', new.total,
    'desired_date', new.desired_date, 'note', new.note, 'shop_name', c.shop_name, 'email', c.email)
  from ws_customers c where c.id = new.customer_id;
  return new;
exception when others then
  raise warning 'お店宛て通知の予約に失敗: %', sqlerrm;
  return new;
end;
$$;
drop trigger if exists ws_queue_store_order on ws_orders;
create trigger ws_queue_store_order after insert on ws_orders
  for each row execute function ws_queue_store_order();

create or replace function ws_queue_store_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'customer' and new.status = 'pending' then
    insert into ws_notify_queue (kind, customer_id, payload) values ('store_signup', new.id, jsonb_build_object(
      'shop_name', new.shop_name, 'contact_name', new.contact_name, 'phone', new.phone, 'address', new.address, 'email', new.email));
  end if;
  return new;
exception when others then
  raise warning 'お店宛て通知の予約に失敗: %', sqlerrm;
  return new;
end;
$$;
drop trigger if exists ws_queue_store_signup on ws_customers;
create trigger ws_queue_store_signup after insert on ws_customers
  for each row execute function ws_queue_store_signup();

-- 再設定の依頼は未ログインでも送れるため、まとめて届きすぎないようにする（同じアドレスは1時間に1回、全体で1時間に10回まで）
create or replace function ws_queue_store_reset() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  recent integer;
  same integer;
begin
  select count(*), count(*) filter (where lower(payload->>'email') = lower(new.email)) into recent, same
  from ws_notify_queue where kind = 'store_reset' and created_at > now() - interval '1 hour';
  if same = 0 and recent < 10 then
    insert into ws_notify_queue (kind, payload) values ('store_reset', jsonb_build_object(
      'shop_name', left(new.shop_name, 200), 'email', left(new.email, 200), 'message', left(new.message, 1000)));
  end if;
  return new;
exception when others then
  raise warning 'お店宛て通知の予約に失敗: %', sqlerrm;
  return new;
end;
$$;
drop trigger if exists ws_queue_store_reset on ws_reset_requests;
create trigger ws_queue_store_reset after insert on ws_reset_requests
  for each row execute function ws_queue_store_reset();

-- Apps Script 用：未送信のお知らせ（お店宛て store_* の宛先を追加。ほかは migration_documents.sql と同じ）
create or replace function ws_notify_pending(p_secret text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb := '[]'::jsonb;
  q ws_notify_queue;
  rcpt jsonb;
  doc text;
begin
  if p_secret is null or p_secret <> (select value from ws_settings where key = 'reminder_secret') then
    raise exception '合言葉が違います';
  end if;
  for q in select * from ws_notify_queue where processed_at is null order by created_at limit 50 loop
    doc := null;
    if q.kind like 'store\_%' then
      rcpt := jsonb_build_array(jsonb_build_object('email', ws_store_notify_to(q.payload->>'email')));
    elsif q.kind = 'new_bean' then
      select coalesce(jsonb_agg(jsonb_build_object('customer_id', c.id, 'email', c.email, 'shop_name', c.shop_name)), '[]'::jsonb) into rcpt
      from ws_customers c join ws_beans b on b.id = q.payload->>'bean_id'
      where c.status = 'approved' and c.role = 'customer' and not b.hidden
        and case when b.limited
          then exists (select 1 from ws_bean_access a where a.bean_id = b.id and a.customer_id = c.id and a.mode = 'allow')
          else not exists (select 1 from ws_bean_access a where a.bean_id = b.id and a.customer_id = c.id and a.mode = 'deny') end;
    else
      select coalesce(jsonb_agg(jsonb_build_object('customer_id', c.id, 'email', c.email, 'shop_name', c.shop_name)), '[]'::jsonb) into rcpt
      from ws_customers c where c.id = q.customer_id;
      if q.kind = 'order_status' and q.payload->>'status' = 'shipped' then
        select delivery_note_html into doc from ws_orders where id = (q.payload->>'order_id')::uuid;
      elsif q.kind = 'invoice' then
        select html into doc from ws_invoices where id = (q.payload->>'invoice_id')::uuid;
      end if;
    end if;
    result := result || jsonb_build_object('id', q.id, 'kind', q.kind, 'payload', q.payload, 'recipients', rcpt, 'document_html', doc);
  end loop;
  return result;
end;
$$;
revoke all on function ws_notify_pending(text) from public;
grant execute on function ws_notify_pending(text) to anon, authenticated;

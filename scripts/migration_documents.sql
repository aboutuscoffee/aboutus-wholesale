-- aboutus-wholesale: 納品書・請求書（月末締め・確認してから発行）・取引先ごとの支払条件・書類の設定
-- Supabase SQL Editor で一度だけ実行してください（何度実行しても壊れません）

-- ===== 書類の設定（店名・住所・登録番号・振込先など）。管理者だけが読み書きできる =====
drop policy if exists "ws_settings admin" on ws_settings;
create policy "ws_settings admin" on ws_settings for all to authenticated using (ws_is_admin()) with check (ws_is_admin());
insert into ws_settings (key, value) values ('documents', jsonb_build_object(
  'name', 'ABOUT US COFFEE',
  'postal', '604-8324',
  'address', '京都府京都市中京区姉猪熊町325-2',
  'phone', '075-384-1890',
  'email', 'wholesale.aboutuscoffee@gmail.com',
  'registration_no', '',
  'bank', '',
  'invoice_note', ''
)::text)
on conflict (key) do nothing;

-- ===== 取引先ごとの支払条件 =====
-- type: next_month_end（翌月末）/ next_month_day（翌月◯日）/ month_after_next_end（翌々月末）
alter table ws_customers add column if not exists payment_terms jsonb not null default '{"type": "next_month_end"}'::jsonb;

-- ===== 納品書：発送済みにしたときの内容を保存（メール送信時にPDFにする） =====
alter table ws_orders add column if not exists delivery_note_html text;

-- ===== 請求書 =====
create sequence if not exists ws_invoice_seq start 1;
create table if not exists ws_invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique,
  customer_id uuid not null references ws_customers(id) on delete restrict,
  period text not null,                     -- 対象月 'YYYY-MM'
  issue_date date not null,
  due_date date,
  order_ids uuid[] not null default '{}',
  lines jsonb not null default '[]'::jsonb, -- 明細（注文ごとの品目）
  subtotal integer not null,
  tax integer not null,
  total integer not null,
  note text not null default '',
  status text not null default 'draft' check (status in ('draft', 'issued')),
  html text,                                 -- 発行時の請求書（PDF化・再表示用）
  created_at timestamptz not null default now(),
  issued_at timestamptz,
  unique (customer_id, period)
);
alter table ws_invoices enable row level security;
drop policy if exists "ws_invoices admin" on ws_invoices;
create policy "ws_invoices admin" on ws_invoices for all to authenticated using (ws_is_admin()) with check (ws_is_admin());
drop policy if exists "ws_invoices own" on ws_invoices;
create policy "ws_invoices own" on ws_invoices for select to authenticated using (customer_id = auth.uid() and status = 'issued');

-- 請求書番号（例：AUC-202612-0001）
create or replace function ws_next_invoice_no(p_period text)
returns text
language sql security definer set search_path = public as $$
  select 'AUC-' || replace(p_period, '-', '') || '-' || lpad(nextval('ws_invoice_seq')::text, 4, '0');
$$;
revoke all on function ws_next_invoice_no(text) from public, anon;
grant execute on function ws_next_invoice_no(text) to authenticated;

-- 発行されたらお知らせの予約表へ（Apps Script がPDFにしてメール送信）
alter table ws_notify_queue drop constraint if exists ws_notify_queue_kind_check;
alter table ws_notify_queue add constraint ws_notify_queue_kind_check check (kind in ('approved', 'order_status', 'new_bean', 'invoice'));

create or replace function ws_queue_on_invoice_issue() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'issued' and (tg_op = 'INSERT' or old.status is distinct from 'issued') then
    insert into ws_notify_queue (kind, customer_id, payload)
    values ('invoice', new.customer_id, jsonb_build_object('invoice_id', new.id, 'invoice_no', new.invoice_no, 'period', new.period, 'total', new.total, 'due_date', new.due_date));
  end if;
  return new;
end;
$$;
drop trigger if exists ws_queue_on_invoice_issue on ws_invoices;
create trigger ws_queue_on_invoice_issue after insert or update on ws_invoices
  for each row execute function ws_queue_on_invoice_issue();

-- 注文の状態変化のお知らせに、注文IDも入れる（発送済みのメールに納品書を添付するため）
create or replace function ws_queue_on_order_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('confirmed', 'shipped') and new.status is distinct from old.status then
    insert into ws_notify_queue (kind, customer_id, payload)
    values ('order_status', new.customer_id, jsonb_build_object('order_id', new.id, 'order_no', new.order_no, 'status', new.status, 'total', new.total));
  end if;
  return new;
end;
$$;

-- Apps Script 用：未送信のお知らせ（納品書・請求書の中身も付ける）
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
    if q.kind = 'new_bean' then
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

-- aboutus-wholesale: ①一部公開（取引先ごとに見せる豆を変える）②ランク別価格（前月の発注量で見られる価格が変わる）
-- Supabase SQL Editor で一度だけ実行してください（何度実行しても壊れません）

-- ============================================================
-- ① 一部公開
-- ============================================================
-- limited = true の豆は「見せる」と指定した取引先だけに表示（未ログインの人には出ない）
alter table ws_beans add column if not exists limited boolean not null default false;
grant select (limited) on ws_beans to anon, authenticated;

-- 取引先ごとの表示指定：allow = 限定の豆を見せる / deny = 通常の豆をこの取引先には見せない
create table if not exists ws_bean_access (
  bean_id text not null references ws_beans(id) on delete cascade,
  customer_id uuid not null references ws_customers(id) on delete cascade,
  mode text not null check (mode in ('allow', 'deny')),
  primary key (bean_id, customer_id)
);
alter table ws_bean_access enable row level security;
drop policy if exists "ws_bean_access admin" on ws_bean_access;
create policy "ws_bean_access admin" on ws_bean_access for all to authenticated using (ws_is_admin()) with check (ws_is_admin());

-- この人にこの豆を見せてよいか
create or replace function ws_can_see_bean(p_bean_id text, p_limited boolean)
returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when ws_is_admin() then true
    when p_limited then exists (
      select 1 from ws_bean_access a join ws_customers c on c.id = a.customer_id
      where a.bean_id = p_bean_id and a.customer_id = auth.uid() and a.mode = 'allow' and c.status = 'approved')
    else not exists (
      select 1 from ws_bean_access a where a.bean_id = p_bean_id and a.customer_id = auth.uid() and a.mode = 'deny')
  end;
$$;
grant execute on function ws_can_see_bean(text, boolean) to anon, authenticated;

-- 豆の一覧に出すのは、見せてよい豆だけ
drop policy if exists "ws_beans read" on ws_beans;
create policy "ws_beans read" on ws_beans for select to anon, authenticated using (ws_can_see_bean(id, limited));

-- ============================================================
-- ② ランク別価格
-- ============================================================
-- ランクの設定（名前と、前月の発注量の下限kg）。管理画面から変更できる
create table if not exists ws_tiers (
  level integer primary key,
  name text not null,
  min_kg numeric not null
);
insert into ws_tiers (level, name, min_kg) values
  (1, 'ランク1', 0), (2, 'ランク2', 5), (3, 'ランク3', 10), (4, 'ランク4', 30), (5, 'ランク5', 50)
on conflict (level) do nothing;
alter table ws_tiers enable row level security;
drop policy if exists "ws_tiers read" on ws_tiers;
create policy "ws_tiers read" on ws_tiers for select to anon, authenticated using (true);
drop policy if exists "ws_tiers admin" on ws_tiers;
create policy "ws_tiers admin" on ws_tiers for all to authenticated using (ws_is_admin()) with check (ws_is_admin());

-- 豆ごと・ランクごとの価格（空欄＝通常の卸価格）
create table if not exists ws_tier_prices (
  bean_id text not null references ws_beans(id) on delete cascade,
  level integer not null references ws_tiers(level) on delete cascade,
  price_1kg integer,
  price_sh400 integer,
  primary key (bean_id, level)
);
alter table ws_tier_prices enable row level security;
drop policy if exists "ws_tier_prices admin" on ws_tier_prices;
create policy "ws_tier_prices admin" on ws_tier_prices for all to authenticated using (ws_is_admin()) with check (ws_is_admin());

-- 管理画面でランクを手動で固定したいとき（空なら前月の発注量で自動）
alter table ws_customers add column if not exists tier_override integer references ws_tiers(level);

-- 前月（日本時間の暦月）の発注量 kg（焙煎豆1kg=1kg、Strong Hold 400g=0.4kg、キャンセル除く）
create or replace function ws_last_month_kg(p_customer uuid)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(
    case when i->>'option' = 'sh400' then 0.4 else 1 end * (i->>'qty')::numeric
  ), 0)
  from ws_orders o, jsonb_array_elements(o.items) i
  where o.customer_id = p_customer and o.status <> 'cancelled'
    and o.created_at >= (date_trunc('month', now() at time zone 'Asia/Tokyo') - interval '1 month') at time zone 'Asia/Tokyo'
    and o.created_at < date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
$$;

-- 取引先の今月のランク
create or replace function ws_customer_tier(p_customer uuid)
returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select tier_override from ws_customers where id = p_customer),
    (select max(level) from ws_tiers where min_kg <= ws_last_month_kg(p_customer)),
    1
  );
$$;

-- 取引先に適用する価格：特別価格 → ランク価格 → 通常の卸価格 の順
create or replace function ws_effective_price(p_customer uuid, p_bean ws_beans, p_option text)
returns integer
language plpgsql stable security definer set search_path = public as $$
declare
  cp ws_customer_prices;
  tp ws_tier_prices;
begin
  select * into cp from ws_customer_prices where customer_id = p_customer and bean_id = p_bean.id;
  select * into tp from ws_tier_prices where bean_id = p_bean.id and level = ws_customer_tier(p_customer);
  if p_option = 'sh400' then
    return coalesce(cp.price_sh400, tp.price_sh400, p_bean.price_sh400);
  end if;
  return coalesce(cp.price_1kg, tp.price_1kg, p_bean.price_1kg);
end;
$$;

-- マイページ用：今月のランク・前月の発注量・次のランクまで
create or replace function ws_my_tier()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c ws_customers;
  kg numeric;
  lv integer;
  cur ws_tiers;
  nxt ws_tiers;
begin
  select * into c from ws_customers where id = auth.uid();
  if c.id is null or c.status <> 'approved' then return null; end if;
  kg := ws_last_month_kg(c.id);
  lv := ws_customer_tier(c.id);
  select * into cur from ws_tiers where level = lv;
  select * into nxt from ws_tiers where level > lv order by level limit 1;
  return jsonb_build_object(
    'level', lv, 'name', cur.name, 'last_month_kg', kg, 'fixed', c.tier_override is not null,
    'next_name', nxt.name, 'next_min_kg', nxt.min_kg
  );
end;
$$;
grant execute on function ws_my_tier() to authenticated;

-- 価格の取得（承認済み＝特別価格・ランク価格を反映、管理者＝通常価格）。見せてよい豆だけ
drop function if exists ws_get_prices();
create or replace function ws_get_prices()
returns table (bean_id text, price_1kg integer, price_sh400 integer, base_1kg integer, base_sh400 integer)
language plpgsql stable security definer set search_path = public as $$
declare
  c ws_customers;
begin
  select * into c from ws_customers where id = auth.uid();
  if c.id is null or c.status <> 'approved' then
    return;
  end if;
  if c.role = 'admin' then
    return query select b.id, b.price_1kg, b.price_sh400, b.price_1kg, b.price_sh400 from ws_beans b;
  else
    return query
      select b.id, ws_effective_price(c.id, b, 'wholesale'), ws_effective_price(c.id, b, 'sh400'), b.price_1kg, b.price_sh400
      from ws_beans b
      where not b.hidden and ws_can_see_bean(b.id, b.limited);
  end if;
end;
$$;
grant execute on function ws_get_prices() to anon, authenticated;

-- 注文の確定：見せていない豆は注文不可、価格は特別価格 → ランク価格 → 通常価格
create or replace function ws_place_order(p_items jsonb, p_desired_date text, p_note text)
returns ws_orders
language plpgsql security definer set search_path = public as $$
declare
  c ws_customers;
  it jsonb;
  b ws_beans;
  unit integer;
  qty integer;
  card boolean;
  opt text;
  lines jsonb := '[]'::jsonb;
  sub integer := 0;
  result ws_orders;
begin
  select * into c from ws_customers where id = auth.uid();
  if c.id is null or c.status <> 'approved' then
    raise exception 'アカウントが承認されていないため注文できません';
  end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception '注文する豆がありません';
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    qty := greatest(1, (it->>'qty')::integer);
    opt := coalesce(it->>'option', 'wholesale');
    select * into b from ws_beans where id = it->>'bean_id' and not hidden;
    if b.id is null or not ws_can_see_bean(b.id, b.limited) then raise exception '豆が見つかりません: %', it->>'bean_id'; end if;
    if b.sold_out then raise exception '% は SOLD OUT です', b.name; end if;
    card := null;
    if b.info_card then
      if it->>'info_card' is null then
        raise exception '% のインフォメーションカードの「必要／不要」を選んでください', b.name;
      end if;
      card := (it->>'info_card')::boolean;
    end if;
    unit := ws_effective_price(c.id, b, opt);
    if unit is null then raise exception '% の価格が未設定です', b.name; end if;
    lines := lines || jsonb_build_object(
      'bean_id', b.id, 'name', b.name, 'option', opt,
      'qty', qty, 'unit_price', unit, 'amount', unit * qty, 'info_card', card
    );
    sub := sub + unit * qty;
  end loop;

  insert into ws_orders (customer_id, items, subtotal, tax, total, shipping, desired_date, note)
  values (
    c.id, lines, sub, floor(sub * 0.08)::integer, sub + floor(sub * 0.08)::integer,
    jsonb_build_object(
      'shop_name', c.shop_name, 'shipping_name', coalesce(nullif(c.shipping_name, ''), c.shop_name),
      'contact_name', c.contact_name, 'phone', c.phone, 'postal_code', c.postal_code, 'address', c.address,
      'billing_name', c.billing_name, 'billing_address', c.billing_address, 'email', c.email
    ),
    coalesce(p_desired_date, ''), coalesce(p_note, '')
  )
  returning * into result;
  return result;
end;
$$;
grant execute on function ws_place_order(jsonb, text, text) to authenticated;

-- 管理者の豆の保存に limited を追加
create or replace function ws_admin_save_bean(p jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  cur jsonb;
  r ws_beans;
begin
  if not ws_is_admin() then
    raise exception '管理者だけが保存できます';
  end if;
  if coalesce(p->>'id', '') = '' then
    raise exception '豆のIDがありません';
  end if;

  select to_jsonb(b) into cur from ws_beans b where b.id = p->>'id';
  r := jsonb_populate_record(null::ws_beans, coalesce(cur, '{}'::jsonb) || (p - 'has_sh400' - 'updated_at' - 'display_images'));

  insert into ws_beans (
    id, sort_order, country, country_ja, is_blend, rank, labels, name, subtitle, process, producer, region, altitude,
    variety, components, crop, roast, flavor, story, stock, sold_out, info_card, price_1kg, price_sh400, image_urls,
    catch_ja, catch_en, description_ja, description_en, sample_available, featured, hidden, store_bean_id, limited, updated_at
  ) values (
    r.id, coalesce(r.sort_order, 0), coalesce(r.country, ''), coalesce(r.country_ja, ''), coalesce(r.is_blend, false),
    coalesce(r.rank, ''), coalesce(r.labels, '[]'::jsonb), r.name, coalesce(r.subtitle, ''), coalesce(r.process, ''),
    coalesce(r.producer, ''), coalesce(r.region, ''), coalesce(r.altitude, ''), coalesce(r.variety, ''),
    coalesce(r.components, '[]'::jsonb), coalesce(r.crop, ''), coalesce(r.roast, ''), coalesce(r.flavor, ''),
    coalesce(r.story, ''), coalesce(r.stock, ''), coalesce(r.sold_out, false), coalesce(r.info_card, false),
    r.price_1kg, r.price_sh400, coalesce(r.image_urls, '[]'::jsonb), coalesce(r.catch_ja, ''), coalesce(r.catch_en, ''),
    coalesce(r.description_ja, ''), coalesce(r.description_en, ''), coalesce(r.sample_available, false),
    coalesce(r.featured, false), coalesce(r.hidden, false), r.store_bean_id, coalesce(r.limited, false), now()
  )
  on conflict (id) do update set
    sort_order = excluded.sort_order, country = excluded.country, country_ja = excluded.country_ja,
    is_blend = excluded.is_blend, rank = excluded.rank, labels = excluded.labels, name = excluded.name,
    subtitle = excluded.subtitle, process = excluded.process, producer = excluded.producer, region = excluded.region,
    altitude = excluded.altitude, variety = excluded.variety, components = excluded.components, crop = excluded.crop,
    roast = excluded.roast, flavor = excluded.flavor, story = excluded.story, stock = excluded.stock,
    sold_out = excluded.sold_out, info_card = excluded.info_card, price_1kg = excluded.price_1kg,
    price_sh400 = excluded.price_sh400, image_urls = excluded.image_urls, catch_ja = excluded.catch_ja,
    catch_en = excluded.catch_en, description_ja = excluded.description_ja, description_en = excluded.description_en,
    sample_available = excluded.sample_available, featured = excluded.featured, hidden = excluded.hidden,
    store_bean_id = excluded.store_bean_id, limited = excluded.limited, updated_at = now()
  returning * into r;

  return to_jsonb(r) - 'price_1kg' - 'price_sh400';
end;
$$;
revoke all on function ws_admin_save_bean(jsonb) from public, anon;
grant execute on function ws_admin_save_bean(jsonb) to authenticated;

-- 管理画面用：取引先ごとの前月発注量と今月のランク
create or replace function ws_admin_customer_tiers()
returns table (customer_id uuid, last_month_kg numeric, level integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not ws_is_admin() then raise exception '管理者だけが使えます'; end if;
  return query select c.id, ws_last_month_kg(c.id), ws_customer_tier(c.id) from ws_customers c where c.role = 'customer';
end;
$$;
revoke all on function ws_admin_customer_tiers() from public, anon;
grant execute on function ws_admin_customer_tiers() to authenticated;

-- 確認：ランクの一覧が5行出ればOK
select level, name, min_kg from ws_tiers order by level;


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

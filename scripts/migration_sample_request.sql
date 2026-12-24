-- サンプル請求（2026-12）
-- オンラインストアで販売中の豆だけ、オンラインの一番小さいサイズを「オンライン価格（税込）の30%OFF」で取引先が請求できる
-- ・ws_beans に online_variants（[{label, grams, price}]、price は税込のオンライン価格）と online_url を追加
-- ・ws_place_order：option = 'sample' を受け付ける（承認済みの取引先・オンライン商品のみ、1つの豆につき1袋、価格はサーバーで計算）
-- ・ws_last_month_kg：サンプルはランク計算の発注量に含めない
-- ・ws_admin_save_bean：2列を保存できるように
-- Supabase の SQL Editor で、このファイルを丸ごと1回実行する（何度実行しても同じ結果になる）

alter table ws_beans add column if not exists online_variants jsonb not null default '[]'::jsonb;
alter table ws_beans add column if not exists online_url text not null default '';
grant select (online_variants, online_url) on ws_beans to anon, authenticated;

-- 前月の発注量 kg（焙煎豆1kg=1kg、Strong Hold 400g=0.4kg、サンプルは数えない、キャンセル除く）
create or replace function ws_last_month_kg(p_customer uuid)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(
    case i->>'option' when 'sh400' then 0.4 when 'sample' then 0 else 1 end * (i->>'qty')::numeric
  ), 0)
  from ws_orders o, jsonb_array_elements(o.items) i
  where o.customer_id = p_customer and o.status <> 'cancelled'
    and o.created_at >= (date_trunc('month', now() at time zone 'Asia/Tokyo') - interval '1 month') at time zone 'Asia/Tokyo'
    and o.created_at < date_trunc('month', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
$$;

-- 注文の確定：見せていない豆は注文不可、価格は特別価格 → ランク価格 → 通常価格
-- サンプル：オンラインの最小サイズ（グラム数が一番小さいもの）の税込価格 × 70%（1円未満切り捨て）を、税抜（÷1.08 四捨五入）で明細に入れる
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
  v jsonb;
  incl integer;
  sampled text[] := '{}';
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

    if opt = 'sample' then
      if b.id = any(sampled) then raise exception '% のサンプルは1回のご注文につき1袋までです', b.name; end if;
      select x into v
        from jsonb_array_elements(coalesce(b.online_variants, '[]'::jsonb)) x
        where coalesce((x->>'grams')::numeric, 0) > 0 and coalesce((x->>'price')::numeric, 0) > 0
        order by (x->>'grams')::numeric, (x->>'price')::numeric
        limit 1;
      if v is null then raise exception '% はサンプル請求の対象外です', b.name; end if;
      incl := floor((v->>'price')::integer * 70 / 100.0)::integer;
      unit := round(incl / 1.08)::integer;
      sampled := sampled || b.id;
      lines := lines || jsonb_build_object(
        'bean_id', b.id, 'name', b.name, 'option', 'sample',
        'qty', 1, 'unit_price', unit, 'amount', unit, 'info_card', null,
        'variant', coalesce(nullif(v->>'label', ''), (v->>'grams') || 'g'), 'grams', (v->>'grams')::integer,
        'online_price', (v->>'price')::integer, 'sample_price_incl', incl
      );
      sub := sub + unit;
      continue;
    end if;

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

-- 管理者の豆の保存に online_variants / online_url を追加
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
    catch_ja, catch_en, description_ja, description_en, sample_available, featured, hidden, store_bean_id, limited,
    online_variants, online_url, updated_at
  ) values (
    r.id, coalesce(r.sort_order, 0), coalesce(r.country, ''), coalesce(r.country_ja, ''), coalesce(r.is_blend, false),
    coalesce(r.rank, ''), coalesce(r.labels, '[]'::jsonb), r.name, coalesce(r.subtitle, ''), coalesce(r.process, ''),
    coalesce(r.producer, ''), coalesce(r.region, ''), coalesce(r.altitude, ''), coalesce(r.variety, ''),
    coalesce(r.components, '[]'::jsonb), coalesce(r.crop, ''), coalesce(r.roast, ''), coalesce(r.flavor, ''),
    coalesce(r.story, ''), coalesce(r.stock, ''), coalesce(r.sold_out, false), coalesce(r.info_card, false),
    r.price_1kg, r.price_sh400, coalesce(r.image_urls, '[]'::jsonb), coalesce(r.catch_ja, ''), coalesce(r.catch_en, ''),
    coalesce(r.description_ja, ''), coalesce(r.description_en, ''), coalesce(r.sample_available, false),
    coalesce(r.featured, false), coalesce(r.hidden, false), r.store_bean_id, coalesce(r.limited, false),
    coalesce(r.online_variants, '[]'::jsonb), coalesce(r.online_url, ''), now()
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
    store_bean_id = excluded.store_bean_id, limited = excluded.limited,
    online_variants = excluded.online_variants, online_url = excluded.online_url, updated_at = now()
  returning * into r;

  return to_jsonb(r) - 'price_1kg' - 'price_sh400';
end;
$$;
revoke all on function ws_admin_save_bean(jsonb) from public, anon;
grant execute on function ws_admin_save_bean(jsonb) to authenticated;

-- 現在オンラインストアで販売中の豆（2026-12-24 時点の https://aboutuscoffee.stores.jp/ の価格・税込）
-- 価格が変わったら、管理画面の豆の編集「オンラインストア商品（サンプル請求）」から直せる
update ws_beans b set online_variants = v.variants_text::jsonb, online_url = 'https://aboutuscoffee.stores.jp/items/' || v.item
from (values
  ('flying-pumas-lot-hamming-bird', '6ac7653f5d450b9ddbaf69d7', '[{"label":"70g","grams":70,"price":16000},{"label":"100g","grams":100,"price":22000},{"label":"150g","grams":150,"price":32000},{"label":"200g","grams":200,"price":40000}]'),
  ('flying-pumas-lot-jugger', '6aca7bf11a2734418e4e7cc9', '[{"label":"70g","grams":70,"price":16000},{"label":"100g","grams":100,"price":22000},{"label":"150g","grams":150,"price":32000},{"label":"200g","grams":200,"price":40000}]'),
  ('nigussie-gemeda-morke-2020-coe1st-2021-coe25', '695a94c04e941c3ea93d8435', '[{"label":"150g","grams":150,"price":4000},{"label":"200g","grams":200,"price":5000},{"label":"300g","grams":300,"price":7200},{"label":"400g","grams":400,"price":8700},{"label":"500g","grams":500,"price":10000}]'),
  ('danche', '6aca56b09a4acb464f4e7cc5', '[{"label":"150g","grams":150,"price":2700},{"label":"200g","grams":200,"price":3400},{"label":"300g","grams":300,"price":4800},{"label":"400g","grams":400,"price":5800},{"label":"500g","grams":500,"price":6700},{"label":"1kg","grams":1000,"price":11500}]'),
  ('worka-sakaro-washed-riped-cherry-project', '67b213a22351e42794c77514', '[{"label":"150g","grams":150,"price":1950},{"label":"200g","grams":200,"price":2500},{"label":"300g","grams":300,"price":3500},{"label":"400g","grams":400,"price":4250},{"label":"500g","grams":500,"price":4900},{"label":"1kg","grams":1000,"price":8400}]'),
  ('new-signature-ring-of-the-water', '6a0d05c83cea4a0043437503', '[{"label":"150g","grams":150,"price":2900},{"label":"200g","grams":200,"price":3700},{"label":"300g","grams":300,"price":5200},{"label":"400g","grams":400,"price":6400},{"label":"500g","grams":500,"price":7300},{"label":"1kg","grams":1000,"price":12000}]'),
  ('sigunature-blend-happiness-bloom-ver-25-26-fall-wintter', '683f248ff3d6ddc8f7b0af4b', '[{"label":"150g","grams":150,"price":2350},{"label":"200g","grams":200,"price":3000},{"label":"300g","grams":300,"price":4250},{"label":"400g","grams":400,"price":5150},{"label":"500g","grams":500,"price":6000},{"label":"1kg","grams":1000,"price":10000}]'),
  ('happiness-bloom-dark-edition-special', '670eaf9ef2578117294ee3b5', '[{"label":"150g","grams":150,"price":2500},{"label":"200g","grams":200,"price":3200},{"label":"300g","grams":300,"price":4500},{"label":"400g","grams":400,"price":5500},{"label":"500g","grams":500,"price":6300},{"label":"1kg","grams":1000,"price":11000}]'),
  ('sigunature-blend-daily-little-happiness', '62047bd0e85926672871b41e', '[{"label":"150g","grams":150,"price":1800},{"label":"200g","grams":200,"price":2150},{"label":"300g","grams":300,"price":3000},{"label":"400g","grams":400,"price":3700},{"label":"500g","grams":500,"price":4200},{"label":"1kg","grams":1000,"price":7300}]'),
  ('espresso-blend-traditional', '65f2aa4463cfc302a3c8ee26', '[{"label":"150g","grams":150,"price":1800},{"label":"200g","grams":200,"price":2150},{"label":"300g","grams":300,"price":3000},{"label":"400g","grams":400,"price":3700},{"label":"500g","grams":500,"price":4200},{"label":"1kg","grams":1000,"price":6800}]')
) as v(id, item, variants_text)
where b.id = v.id;

-- 確認：サンプル請求の対象になった豆（10件出れば OK。少ないときは卸の豆IDが違うので、管理画面から入力する）
select id, name, online_variants->0->>'label' as smallest_label from ws_beans where jsonb_array_length(online_variants) > 0 order by sort_order;

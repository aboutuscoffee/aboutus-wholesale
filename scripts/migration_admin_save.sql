-- aboutus-wholesale: 管理画面で豆を保存できない（permission denied for table ws_beans）の修正
-- 価格の列を非公開にした影響で、通常の書き込み（upsert）が通らなくなっていた。
-- 管理者だけが使える保存・削除の処理を用意し、アプリはこれを使う（価格は引き続き非公開）
-- Supabase SQL Editor で一度だけ実行してください（何度実行しても壊れません）

-- 保存（新規・更新）。渡さなかった項目は今の値のまま残る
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
    catch_ja, catch_en, description_ja, description_en, sample_available, featured, hidden, store_bean_id, updated_at
  ) values (
    r.id, coalesce(r.sort_order, 0), coalesce(r.country, ''), coalesce(r.country_ja, ''), coalesce(r.is_blend, false),
    coalesce(r.rank, ''), coalesce(r.labels, '[]'::jsonb), r.name, coalesce(r.subtitle, ''), coalesce(r.process, ''),
    coalesce(r.producer, ''), coalesce(r.region, ''), coalesce(r.altitude, ''), coalesce(r.variety, ''),
    coalesce(r.components, '[]'::jsonb), coalesce(r.crop, ''), coalesce(r.roast, ''), coalesce(r.flavor, ''),
    coalesce(r.story, ''), coalesce(r.stock, ''), coalesce(r.sold_out, false), coalesce(r.info_card, false),
    r.price_1kg, r.price_sh400, coalesce(r.image_urls, '[]'::jsonb), coalesce(r.catch_ja, ''), coalesce(r.catch_en, ''),
    coalesce(r.description_ja, ''), coalesce(r.description_en, ''), coalesce(r.sample_available, false),
    coalesce(r.featured, false), coalesce(r.hidden, false), r.store_bean_id, now()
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
    store_bean_id = excluded.store_bean_id, updated_at = now()
  returning * into r;

  -- 価格の列は返さない（画面には公開している項目だけを返す）
  return to_jsonb(r) - 'price_1kg' - 'price_sh400';
end;
$$;

-- 削除
create or replace function ws_admin_delete_bean(p_id text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not ws_is_admin() then
    raise exception '管理者だけが削除できます';
  end if;
  delete from ws_beans where id = p_id;
end;
$$;

revoke all on function ws_admin_save_bean(jsonb) from public, anon;
revoke all on function ws_admin_delete_bean(text) from public, anon;
grant execute on function ws_admin_save_bean(jsonb) to authenticated;
grant execute on function ws_admin_delete_bean(text) to authenticated;

-- aboutus-wholesale: 管理者が写真をアップロードできない（new row violates row-level security policy）の修正
-- 写真の読み取り許可が「未ログイン（anon）」だけだったため、ログイン中の管理者のアップロードが弾かれていた
-- Supabase SQL Editor で一度だけ実行してください（何度実行しても壊れません）
drop policy if exists "ws-images anon read" on storage.objects;
drop policy if exists "ws-images read" on storage.objects;
create policy "ws-images read" on storage.objects for select to anon, authenticated using (bucket_id = 'ws-images');

# 自動で実行される SQL

ここに `0001_name.sql` のような名前で SQL を置いて main に送ると、サイトの公開前に番号順で1回だけ実行されます（`scripts/deploy-backend.mjs`）。

- 失敗したら、その SQL は取り消され、サイトも公開されません
- 実行済みのファイルは書き換えない。直すときは新しい番号で作る
- データを消す SQL（delete / truncate / drop table・column）は置けません。Supabase の SQL Editor で、人が確認して実行します
- このリポジトリは公開です。合言葉・個人のメールアドレス・口座番号などは書かないでください
- 2026-12-29 までの SQL は `scripts/migration_*.sql` にあり、すべて手作業で実行済みです

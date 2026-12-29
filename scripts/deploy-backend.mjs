// GitHub Actions 用：サイトを公開する前に、データベースの変更（db/auto/*.sql）とメールのプログラム（ws-mail）を反映する
// ・SQL は番号順に1回ずつ実行し、ws_auto_migrations に記録する。失敗したらサイトも公開しない
// ・データを消す SQL は自動では実行しない（Supabase の SQL Editor で、人が確認して実行する）
// ・SUPABASE_ACCESS_TOKEN（GitHub の Secrets）が未設定のあいだは、db/auto に SQL がなければ何もせず通す
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';

const REF = 'wejzwflqswvqepvhruic';
const API = process.env.SUPABASE_API_URL || 'https://api.supabase.com';
const CLI = 'supabase@3.8.0';
const SQL_DIR = 'db/auto';
const FN = 'ws-mail';
const FN_DIR = `supabase/functions/${FN}`;
const token = process.env.SUPABASE_ACCESS_TOKEN;

// 失敗の理由を GitHub の画面の目立つところ（注釈）に出す
process.on('uncaughtException', (e) => {
  const msg = [e.message, e.stdout, e.stderr].filter(Boolean).join('\n').slice(-3000);
  console.log(`::error::${msg.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')}`);
  process.exit(1);
});

const sha = (s) => createHash('sha256').update(s).digest('hex');
const lit = (s) => `'${s.replace(/'/g, "''")}'`;

// ファイル名は 0001_name.sql だけ。複製（"0001_name 2.sql" など）が混ざっていたら止める
const names = readdirSync(SQL_DIR).filter((f) => f.endsWith('.sql')).sort();
const files = names.map((name) => {
  if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(name)) throw new Error(`ファイル名が決まりと違います: ${name}`);
  const sql = readFileSync(`${SQL_DIR}/${name}`, 'utf8');
  const code = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--.*$/gm, ' ');
  const bad = code.match(/\b(delete\s+from|truncate|drop\s+(table|column|schema|database|owned)|drop\s+(?!constraint|default|not|identity|expression|trigger|function|policy|index|view|type|sequence)\w+)/i);
  if (bad) throw new Error(`${name}: データを消す可能性があるため自動では実行しません（${bad[0]}）。SQL Editor で実行してください`);
  if (/(^|;)\s*(begin|commit|rollback)\s*(transaction\s*)?;/i.test(code)) throw new Error(`${name}: begin / commit は書かないでください（自動でまとめて実行します）`);
  return { name, sql, hash: sha(sql) };
});
const numbers = files.map((f) => f.name.slice(0, 4));
if (new Set(numbers).size !== numbers.length) throw new Error('同じ番号の SQL が2つあります');

if (!token) {
  if (files.length) throw new Error('SUPABASE_ACCESS_TOKEN が未設定なので SQL を実行できません。サイトは公開しません');
  console.log('::warning::SUPABASE_ACCESS_TOKEN が未設定のため、メールのプログラムは反映していません');
  process.exit(0);
}

async function query(sql) {
  const res = await fetch(`${API}/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase のエラー（${res.status}）: ${text}`);
  return text ? JSON.parse(text) : [];
}

await query(`create table if not exists ws_auto_migrations (name text primary key, hash text not null, applied_at timestamptz not null default now());
alter table ws_auto_migrations enable row level security;`);
const applied = new Map((await query('select name, hash from ws_auto_migrations')).map((r) => [r.name, r.hash]));
const changed = files.filter((f) => applied.has(f.name) && applied.get(f.name) !== f.hash);
if (changed.length) throw new Error(`実行済みの SQL が書き換えられています: ${changed.map((f) => f.name).join(', ')}。直すときは新しい番号のファイルを作ってください`);

for (const f of files.filter((x) => !applied.has(x.name))) {
  // 1回の呼び出しは1つのまとまりとして実行される（途中で失敗したら、この SQL は全部なかったことになる）
  await query(`${f.sql}\n;insert into ws_auto_migrations (name, hash) values (${lit(f.name)}, ${lit(f.hash)});`);
  console.log(`SQL を実行しました: ${f.name}`);
}

const fnHash = sha(['index.ts', 'jobs.js', 'texts.js'].map((f) => readFileSync(`${FN_DIR}/${f}`, 'utf8')).join('\0'));
const fnKey = `function:${FN}`;
if (applied.get(fnKey) === fnHash) {
  console.log('メールのプログラムは変更なし');
} else {
  if (!process.env.SKIP_FUNCTION_DEPLOY) {
    execFileSync('npx', ['--yes', CLI, 'functions', 'deploy', FN, '--project-ref', REF, '--no-verify-jwt', '--use-api', '--yes'], { encoding: 'utf8', stdio: 'pipe' });
  }
  await query(`insert into ws_auto_migrations (name, hash) values (${lit(fnKey)}, ${lit(fnHash)}) on conflict (name) do update set hash = excluded.hash, applied_at = now()`);
  console.log('メールのプログラムを反映しました');
}

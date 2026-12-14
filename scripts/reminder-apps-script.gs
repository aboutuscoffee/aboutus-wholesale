/**
 * ABOUT US COFFEE 卸：週次の発注リマインド（Google Apps Script）
 *
 * wholesale.aboutuscoffee@gmail.com でログインした状態で https://script.google.com を開き、
 * 新しいプロジェクトにこのファイルの中身を貼り付けて使います。
 *
 * 毎週日曜 10:00（日本時間）に、今週（月曜0:00〜）まだ注文のない承認済み取引先へ
 * この Gmail からリマインドメールを送ります。注文済み・リマインドオフの取引先には送りません。
 *
 * 初回の設定：
 *  1. 左の歯車「プロジェクトの設定」→「スクリプト プロパティ」に
 *     REMINDER_SECRET ＝（Supabase の SQL 実行結果に出た reminder_secret）を追加
 *  2. 上の関数選択で sendTestToMe を選んで「実行」→ 権限を許可 → 自分宛てにテストメールが届くか確認
 *  3. 関数選択で setupWeeklyTrigger を選んで「実行」→ 毎週日曜10時の自動送信が登録される
 */

const SUPABASE_URL = 'https://wejzwflqswvqepvhruic.supabase.co';
// 公開用のキー（アプリにも入っているもの）。送り先の一覧は合言葉がないと取り出せない
const SUPABASE_ANON_KEY = 'sb_publishable_HeLV55gA-UN9cLzAXrUQ1w_RCp-IMF5';
const APP_URL = 'https://aboutuscoffee.github.io/aboutus-wholesale/';
const SENDER_NAME = 'ABOUT US COFFEE';

const SUBJECT = '【ABOUT US COFFEE】今週のご注文締め切りは日曜23:59です';

function buildBody(shopName) {
  return [
    `${shopName || 'お取引先'} 様`,
    '',
    'いつもありがとうございます。ABOUT US COFFEE 卸担当です。',
    '今週のご注文の締め切りは 日曜23:59 です。',
    '今週分のご注文はお済みでしょうか？ 必要な豆があれば、下記からご注文ください。',
    APP_URL,
    '',
    '※今週のご注文が不要な場合は、このメールは読み流していただいて大丈夫です。',
    '※このメールは、今週まだご注文のない取引先さまにお送りしています。',
  ].join('\n');
}

// 今週まだ注文のない取引先を取得
function fetchTargets() {
  const secret = PropertiesService.getScriptProperties().getProperty('REMINDER_SECRET');
  if (!secret) throw new Error('スクリプト プロパティに REMINDER_SECRET がありません');
  const res = UrlFetchApp.fetch(`${SUPABASE_URL}/rest/v1/rpc/ws_reminder_targets`, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    payload: JSON.stringify({ p_secret: secret }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error(`取得に失敗: ${res.getContentText()}`);
  return JSON.parse(res.getContentText());
}

// 毎週日曜10時に自動で実行される本体
function sendWeeklyReminder() {
  const targets = fetchTargets();
  targets.forEach((t) => {
    GmailApp.sendEmail(t.email, SUBJECT, buildBody(t.shop_name), { name: SENDER_NAME });
  });
  console.log(`リマインド送信: ${targets.length}件 ${targets.map((t) => t.shop_name).join(', ')}`);
}

// テスト：取引先には送らず、このGmail自身に「今送るとしたら誰に送るか」と文面見本を送る
function sendTestToMe() {
  const me = Session.getActiveUser().getEmail();
  const targets = fetchTargets();
  const list = targets.length ? targets.map((t) => `・${t.shop_name}（${t.email}）`).join('\n') : '（今週は全員注文済み、または対象なし）';
  GmailApp.sendEmail(
    me,
    `[テスト] ${SUBJECT}`,
    `今送ると、次の${targets.length}件に届きます。\n${list}\n\n―――― 文面の見本 ――――\n\n${buildBody('〇〇（店名）')}`,
    { name: SENDER_NAME },
  );
}

// 毎週日曜10時（日本時間）の自動実行を登録（何度実行しても1つだけになる）
function setupWeeklyTrigger() {
  ScriptApp.getProjectTriggers()
    .filter((tr) => tr.getHandlerFunction() === 'sendWeeklyReminder')
    .forEach((tr) => ScriptApp.deleteTrigger(tr));
  ScriptApp.newTrigger('sendWeeklyReminder')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(10)
    .inTimezone('Asia/Tokyo')
    .create();
}

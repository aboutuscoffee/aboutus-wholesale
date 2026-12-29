/**
 * ABOUT US COFFEE 卸：お知らせメールを送る（Google Apps Script）
 *
 * wholesale.aboutuscoffee@gmail.com のプロジェクトに貼り付けて使います（前の版があれば全部置き換え）。
 * このプログラムは「届いた内容をそのまま送るだけ」です。文面や送る条件は Supabase 側（supabase/functions/ws-mail）に
 * あり、GitHub に送ると自動で変わるので、ふだんはここを貼り替える必要はありません。
 *
 * ・お知らせが入った瞬間：Supabase が doPost を呼び、すぐに送る
 * ・10分ごと（processNotifications）：送れていない分を送る予備
 * ・毎週日曜10時（sendWeeklyReminder）：発注リマインド
 *
 * 設定（初めてのとき）：
 *  1. 「プロジェクトの設定」→「スクリプト プロパティ」に REMINDER_SECRET（合言葉）を入れる
 *  2. sendTestToMe を実行 → 自分宛てにテストメールが届くか確認
 *  3. setupTriggers を実行 → 自動実行を登録
 *  4. 「デプロイ」→「新しいデプロイ」→「ウェブアプリ」（実行：自分／アクセス：全員）→ URL を ws_settings の notify_kick_url へ
 */

const MAIL_API = 'https://wejzwflqswvqepvhruic.supabase.co/functions/v1/ws-mail';
const SENDER_NAME = 'ABOUT US COFFEE';
// 送信元。このアカウント以外では自動実行を登録できない（別のアカウントから取引先へ送られるのを防ぐ）
const SENDER_EMAIL = 'wholesale.aboutuscoffee@gmail.com';

function secret() {
  const s = PropertiesService.getScriptProperties().getProperty('REMINDER_SECRET');
  if (!s) throw new Error('スクリプト プロパティに REMINDER_SECRET がありません');
  return s;
}

function api(body) {
  const res = UrlFetchApp.fetch(MAIL_API, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(Object.assign({ secret: secret() }, body)),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error(`Supabase との通信に失敗: ${res.getContentText()}`);
  return JSON.parse(res.getContentText());
}

// 1通送る。files の html は PDF にして添付する
function sendMail(m) {
  const options = { name: m.name || SENDER_NAME };
  ['htmlBody', 'replyTo', 'cc', 'bcc'].forEach((k) => { if (m[k]) options[k] = m[k]; });
  options.attachments = (m.files || []).map((f) => Utilities.newBlob(f.html, 'text/html', 'document.html').getAs('application/pdf').setName(f.name));
  GmailApp.sendEmail(m.to, m.subject, m.body, options);
}

// 1件ずつ送って「送信済み」にする。1件の失敗で、送れた分がもう一度送られないように
function run(request) {
  const errors = [];
  let sent = 0;
  api(Object.assign({ action: 'jobs' }, request)).jobs.forEach((job) => {
    try {
      job.mails.forEach(sendMail);
      api({ action: 'finish', id: job.id, push: job.push });
      sent += 1;
    } catch (e) {
      errors.push(`${job.kind}: ${e}`);
    }
  });
  if (sent) console.log(`お知らせ処理: ${sent}件`);
  if (errors.length) throw new Error(`送れなかったお知らせ ${errors.length}件\n${errors.join('\n')}`);
}

// お知らせが入った瞬間に Supabase から呼ばれる
function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { /* 読めなければ何もしない */ }
  if (body.secret !== secret()) return ContentService.createTextOutput('ng');
  try {
    processNotifications();
  } catch (err) {
    console.log(`即時送信でエラー（10分ごとの自動実行でもう一度送ります）: ${err}`);
  }
  return ContentService.createTextOutput('ok');
}

// 即時送信と10分ごとが同時に動いても二重に送らないよう、順番に処理する
function processNotifications() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return;
  try {
    run({ type: 'notify' });
  } finally {
    lock.releaseLock();
  }
}

function sendWeeklyReminder() {
  run({ type: 'weekly' });
}

// 設定の確認：取引先には送らず、このGmail自身にだけ送る
function sendTestToMe() {
  run({ type: 'test', to: Session.getEffectiveUser().getEmail() });
}

// 自動実行の登録（何度実行しても重複しない）
function setupTriggers() {
  const me = Session.getEffectiveUser().getEmail().toLowerCase();
  if (me !== SENDER_EMAIL) throw new Error(`${SENDER_EMAIL} でログインして設定してください（今は ${me}）`);
  ScriptApp.getProjectTriggers()
    .filter((tr) => ['sendWeeklyReminder', 'processNotifications'].includes(tr.getHandlerFunction()))
    .forEach((tr) => ScriptApp.deleteTrigger(tr));
  ScriptApp.newTrigger('sendWeeklyReminder').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(10).inTimezone('Asia/Tokyo').create();
  ScriptApp.newTrigger('processNotifications').timeBased().everyMinutes(10).create();
}

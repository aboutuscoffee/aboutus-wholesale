/**
 * ABOUT US COFFEE 卸：取引先へのお知らせ（Google Apps Script）
 *
 * wholesale.aboutuscoffee@gmail.com でログインした状態で https://script.google.com を開き、
 * プロジェクトにこのファイルの中身を貼り付けて使います（前の版があれば全部置き換え）。
 *
 * ・毎週日曜 10:00（日本時間）：今週まだ注文のない取引先へ、発注リマインド（メール＋プッシュ通知）
 * ・お知らせの予約表に入った瞬間：Supabase がこのスクリプトのウェブアプリ（doPost）を呼び、数秒で送る
 * ・10分ごと：お知らせの予約表を見て、まだ送れていない分を送る（即時送信の予備）
 *     承認 → メール＋プッシュ通知／注文が「確認済み」「発送済み」 → メール＋プッシュ通知（発送済みは納品書PDFを添付）
 *     請求書の発行 → 請求書PDFを添付したメール＋プッシュ通知／新しい豆の入荷 → プッシュ通知
 *     新しい注文・取引先の新規登録・パスワード再設定の依頼 → お店（wholesale）宛てのメール
 *
 * 初回の設定：
 *  1. 左の歯車「プロジェクトの設定」→「スクリプト プロパティ」に
 *     REMINDER_SECRET ＝（Supabase の SQL 実行結果に出た reminder_secret）を追加
 *  2. 関数選択で sendTestToMe を選んで「実行」→ 権限を許可 → 自分宛てにテストメールが届くか確認
 *  3. 関数選択で setupTriggers を選んで「実行」→ 毎週日曜10時と10分ごとの自動実行が登録される
 *  4. 即時送信：右上「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」、次のユーザーとして実行「自分」、
 *     アクセスできるユーザー「全員」でデプロイ → 出てきた URL（…/exec）を Supabase の ws_settings の
 *     notify_kick_url に入れる（コードを貼り替えたときは「デプロイを管理」→ 編集 → バージョン「新バージョン」で更新。URLは変わらない）
 */

const SUPABASE_URL = 'https://wejzwflqswvqepvhruic.supabase.co';
// 公開用のキー（アプリにも入っているもの）。宛先の取り出しや送信には合言葉が必要
const SUPABASE_ANON_KEY = 'sb_publishable_HeLV55gA-UN9cLzAXrUQ1w_RCp-IMF5';
const APP_URL = 'https://aboutuscoffee.github.io/aboutus-wholesale/';
const SENDER_NAME = 'ABOUT US COFFEE';
// 送信元。このアカウント以外では自動実行を登録できない（別のアカウントから取引先へ送られるのを防ぐ）
const SENDER_EMAIL = 'wholesale.aboutuscoffee@gmail.com';
// プッシュ通知を送る Edge Function の名前（Supabase が自動で付けた URL。中身は supabase/functions/ws-push/index.ts）
const PUSH_FUNCTION = 'super-worker';

// ===== 文面 =====
const REMINDER_SUBJECT = '【ABOUT US COFFEE】今週のご注文締め切りは日曜23:59です';
function reminderBody(shopName) {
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

const APPROVED_SUBJECT = '【ABOUT US COFFEE】卸のお取引アカウントを承認しました';
function approvedBody(shopName, email) {
  return [
    `${shopName || 'お取引先'} 様`,
    '',
    'このたびは ABOUT US COFFEE の卸売サイトにご登録いただき、ありがとうございます。',
    'お取引アカウントの確認が完了し、ご利用いただけるようになりました。',
    '',
    '下記からログインすると、価格の確認とご注文ができます。',
    APP_URL,
    `ログイン用メールアドレス：${email}`,
    '',
    'ご不明な点は、このメールにご返信ください。',
    '今後ともどうぞよろしくお願いいたします。',
    '',
    'ABOUT US COFFEE',
  ].join('\n');
}

const STATUS_TEXT = {
  confirmed: { subject: 'ご注文を確認しました', line: 'ご注文の内容を確認しました。発送の準備ができ次第、あらためてお知らせします。' },
  shipped: { subject: 'ご注文の商品を発送しました', line: 'ご注文の商品を発送しました。到着まで今しばらくお待ちください。' },
};
function orderSubject(p) {
  return `【ABOUT US COFFEE】${STATUS_TEXT[p.status].subject}（ご注文 #${p.order_no}）`;
}
// 伝票番号（カンマ区切りで複数口）→ 追跡リンク付きの行
function trackingLines(p) {
  const list = String(p.tracking_no || '').split(',').map((n) => n.replace(/[^0-9]/g, '')).filter(Boolean);
  if (p.status !== 'shipped' || !list.length) return [];
  return [
    '',
    'お届け状況は、下記の伝票番号（ヤマト運輸）からご確認いただけます。',
    ...list.map((n) => `伝票番号 ${n.replace(/^(\d{4})(\d{4})(\d{4})$/, '$1-$2-$3')}\n${trackingUrl(n)}`),
  ];
}
function trackingUrl(n) {
  return `https://jizen.kuronekoyamato.co.jp/jizen/servlet/crjz.b.NQ0010?id=${n}`;
}
function orderBody(shopName, p) {
  return [
    `${shopName || 'お取引先'} 様`,
    '',
    'いつもありがとうございます。ABOUT US COFFEE 卸担当です。',
    `ご注文 #${p.order_no}（合計 ¥${Number(p.total).toLocaleString('ja-JP')}・税込）について、`,
    STATUS_TEXT[p.status].line,
    ...trackingLines(p),
    '',
    'ご注文の内容は、マイページの「注文履歴」からご確認いただけます。',
    APP_URL,
    '',
    'ABOUT US COFFEE',
  ].join('\n');
}

// ===== Supabase との通信 =====
function secret() {
  const s = PropertiesService.getScriptProperties().getProperty('REMINDER_SECRET');
  if (!s) throw new Error('スクリプト プロパティに REMINDER_SECRET がありません');
  return s;
}

function rpc(name, body) {
  const res = UrlFetchApp.fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error(`${name} に失敗: ${res.getContentText()}`);
  const text = res.getContentText();
  return text ? JSON.parse(text) : null;
}

// プッシュ通知（Edge Function ws-push）。失敗してもメールは送れるよう、エラーは記録だけ
function push(customerIds, title, body) {
  if (!customerIds.length) return;
  try {
    const res = UrlFetchApp.fetch(`${SUPABASE_URL}/functions/v1/${PUSH_FUNCTION}`, {
      method: 'post',
      contentType: 'application/json',
      headers: { apikey: SUPABASE_ANON_KEY },
      payload: JSON.stringify({ secret: secret(), customer_ids: customerIds, title, body, url: APP_URL }),
      muteHttpExceptions: true,
    });
    console.log(`プッシュ通知: ${res.getContentText()}`);
  } catch (e) {
    console.log(`プッシュ通知の送信に失敗: ${e}`);
  }
}

function mail(to, subject, body, attachments) {
  GmailApp.sendEmail(to, subject, body, { name: SENDER_NAME, attachments: attachments || [] });
}

// アプリで作った書類（HTML）をPDFにする
function toPdf(html, fileName) {
  if (!html) return [];
  return [Utilities.newBlob(html, 'text/html', 'document.html').getAs('application/pdf').setName(fileName)];
}

function invoiceSubject(p) {
  const [y, m] = String(p.period).split('-');
  return `【ABOUT US COFFEE】${y}年${Number(m)}月分 ご請求書（${p.invoice_no}）`;
}
function invoiceBody(shopName, p) {
  const [y, m] = String(p.period).split('-');
  return [
    `${shopName || 'お取引先'} 様`,
    '',
    'いつもありがとうございます。ABOUT US COFFEE 卸担当です。',
    `${y}年${Number(m)}月分のご請求書をお送りします（PDFを添付しています）。`,
    '',
    `ご請求金額：¥${Number(p.total).toLocaleString('ja-JP')}（税込）`,
    p.due_date ? `お支払期限：${String(p.due_date).replace(/-/g, '/')}` : '',
    '',
    'ご不明な点は、このメールにご返信ください。',
    '今後ともどうぞよろしくお願いいたします。',
    '',
    'ABOUT US COFFEE',
  ].join('\n');
}

// ===== お店（wholesale）宛ての通知 =====
const ITEM_LABEL = { wholesale: '1kg', sh400: 'Strong Hold 400g' };
function itemLine(i) {
  const size = i.option === 'sample' ? `サンプル ${i.variant || ''}` : ITEM_LABEL[i.option] || i.option;
  const card = i.info_card == null ? '' : `／カード${i.info_card ? '必要' : '不要'}`;
  return `・${i.name}（${size}）× ${i.qty}${card}`;
}
function storeMessage(kind, p) {
  const shop = p.shop_name || '（店名なし）';
  const admin = ['', '管理画面：', `${APP_URL}?admin`];
  if (kind === 'store_order') {
    return {
      subject: `【卸】新しいご注文 #${p.order_no}（${shop}）`,
      body: [
        `${shop} 様から新しいご注文が入りました。`,
        '',
        `ご注文番号：#${p.order_no}`,
        ...(p.items || []).map(itemLine),
        `合計：¥${Number(p.total).toLocaleString('ja-JP')}（税込）`,
        `希望納期：${p.desired_date || '指定なし'}`,
        `備考：${p.note || 'なし'}`,
        ...admin,
      ].join('\n'),
    };
  }
  if (kind === 'store_signup') {
    return {
      subject: `【卸】取引先の新規登録（${shop}）`,
      body: ['新しい取引先の登録がありました。管理画面で承認してください。', '', `店名：${shop}`, `ご担当者：${p.contact_name || ''}`, `電話番号：${p.phone || ''}`, `住所：${p.address || ''}`, `メール：${p.email || ''}`, ...admin].join('\n'),
    };
  }
  return {
    subject: `【卸】パスワード再設定の依頼（${shop}）`,
    body: ['パスワード再設定の依頼がありました。ご本人か確認してから、管理画面で対応してください。', '', `店名：${shop}`, `メール：${p.email || ''}`, `メッセージ：${p.message || 'なし'}`, ...admin].join('\n'),
  };
}

// ===== 毎週日曜10時：発注リマインド =====
function sendWeeklyReminder() {
  const targets = rpc('ws_reminder_targets', { p_secret: secret() });
  targets.forEach((t) => mail(t.email, REMINDER_SUBJECT, reminderBody(t.shop_name)));
  push(targets.map((t) => t.customer_id), '今週のご注文締め切りは日曜23:59です', '今週分のご注文はお済みですか？');
  console.log(`リマインド送信: ${targets.length}件 ${targets.map((t) => t.shop_name).join(', ')}`);
}

// ===== Supabase からの呼び出し（予約表に入った瞬間）：すぐに予約表を処理する =====
function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { /* 中身が読めなければ何もしない */ }
  if (body.secret !== secret()) return ContentService.createTextOutput('ng');
  try {
    processNotifications();
  } catch (err) {
    console.log(`即時送信でエラー（10分ごとの自動実行でもう一度送ります）: ${err}`);
  }
  return ContentService.createTextOutput('ok');
}

// ===== 10分ごと（と即時送信）：お知らせの予約表を処理 =====
// 即時送信と10分ごとが同時に動いても二重に送らないよう、1つずつ順番に処理する
function processNotifications() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) return;
  try {
    processPending();
  } finally {
    lock.releaseLock();
  }
}

function processPending() {
  const items = rpc('ws_notify_pending', { p_secret: secret() });
  const errors = [];
  let sent = 0;
  items.forEach((it) => {
    // 1件ずつ「送信済み」にする。1件の失敗で、送れた分がもう一度送られないように
    try {
      sendNotification(it);
      rpc('ws_notify_done', { p_secret: secret(), p_ids: [it.id] });
      sent += 1;
    } catch (e) {
      errors.push(`${it.kind}: ${e}`);
    }
  });
  if (sent) console.log(`お知らせ処理: ${sent}件`);
  if (errors.length) throw new Error(`送れなかったお知らせ ${errors.length}件（次回もう一度送ります）\n${errors.join('\n')}`);
}

function sendNotification(it) {
  const rcpt = it.recipients || [];
  const ids = rcpt.map((r) => r.customer_id);
  if (it.kind.startsWith('store_')) {
    const m = storeMessage(it.kind, it.payload);
    rcpt.forEach((r) => mail(r.email, m.subject, m.body));
  } else if (it.kind === 'approved') {
    rcpt.forEach((r) => mail(r.email, APPROVED_SUBJECT, approvedBody(r.shop_name, r.email)));
    push(ids, 'お取引アカウントを承認しました', 'ログインすると、価格の確認とご注文ができます');
  } else if (it.kind === 'order_status' && STATUS_TEXT[it.payload.status]) {
    const files = it.payload.status === 'shipped' ? toPdf(it.document_html, `納品書_${it.payload.order_no}.pdf`) : [];
    rcpt.forEach((r) => mail(r.email, orderSubject(it.payload), orderBody(r.shop_name, it.payload) + (files.length ? '\n\n※納品書を添付しています。' : ''), files));
    const tr = it.payload.status === 'shipped' && it.payload.tracking_no ? `伝票番号 ${String(it.payload.tracking_no).split(',')[0]}・` : '';
    push(ids, `${STATUS_TEXT[it.payload.status].subject}（#${it.payload.order_no}）`, `${tr}マイページの注文履歴からご確認いただけます`);
  } else if (it.kind === 'invoice') {
    const files = toPdf(it.document_html, `請求書_${it.payload.invoice_no}.pdf`);
    rcpt.forEach((r) => mail(r.email, invoiceSubject(it.payload), invoiceBody(r.shop_name, it.payload), files));
    push(ids, 'ご請求書をお送りしました', `${it.payload.invoice_no}（メールをご確認ください）`);
  } else if (it.kind === 'new_bean') {
    push(ids, '新しい豆が入荷しました', `${it.payload.country ? `${it.payload.country}｜` : ''}${it.payload.name}`);
  }
}

// ===== テスト：取引先には送らず、このGmail自身に「今送るとしたら」の内容を送る =====
function sendTestToMe() {
  const me = Session.getActiveUser().getEmail();
  const targets = rpc('ws_reminder_targets', { p_secret: secret() });
  const pending = rpc('ws_notify_pending', { p_secret: secret() });
  const list = targets.length ? targets.map((t) => `・${t.shop_name}（${t.email}）`).join('\n') : '（今週は全員注文済み、または対象なし）';
  mail(
    me,
    `[テスト] ${REMINDER_SUBJECT}`,
    [
      `日曜のリマインドを今送ると、次の${targets.length}件に届きます。`,
      list,
      '',
      `未送信のお知らせ：${pending.length}件`,
      '',
      '―――― リマインドの文面 ――――',
      reminderBody('〇〇（店名）'),
      '',
      '―――― 承認の文面 ――――',
      approvedBody('〇〇（店名）', 'example@example.com'),
    ].join('\n'),
  );
}

// ===== 自動実行の登録（何度実行しても重複しない） =====
function setupTriggers() {
  const me = Session.getEffectiveUser().getEmail().toLowerCase();
  if (me !== SENDER_EMAIL) throw new Error(`${SENDER_EMAIL} でログインして設定してください（今は ${me}）`);
  ScriptApp.getProjectTriggers()
    .filter((tr) => ['sendWeeklyReminder', 'processNotifications'].includes(tr.getHandlerFunction()))
    .forEach((tr) => ScriptApp.deleteTrigger(tr));
  ScriptApp.newTrigger('sendWeeklyReminder').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(10).inTimezone('Asia/Tokyo').create();
  ScriptApp.newTrigger('processNotifications').timeBased().everyMinutes(10).create();
}

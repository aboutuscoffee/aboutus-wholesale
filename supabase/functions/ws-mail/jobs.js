// お知らせの予約（ws_notify_pending の1件）を、送るメールとプッシュ通知に直す
import {
  APP_URL, APPROVED_SUBJECT, REMINDER_SUBJECT, STATUS_TEXT, approvedBody, invoiceBody, invoiceSubject,
  orderBody, orderSubject, reminderBody, storeMessage,
} from './texts.js';

// files の html は、Apps Script が PDF にして添付する
const pdf = (html, name) => (html ? [{ html, name }] : []);

export function notifyJob(it) {
  const p = it.payload ?? {};
  const rcpt = it.recipients ?? [];
  const ids = rcpt.map((r) => r.customer_id).filter(Boolean);
  const job = { id: it.id, kind: it.kind, mails: [], push: null };
  const push = (title, body) => { if (ids.length) job.push = { customer_ids: ids, title, body, url: APP_URL }; };

  if (it.kind.startsWith('store_')) {
    const m = storeMessage(it.kind, p);
    job.mails = rcpt.map((r) => ({ to: r.email, ...m }));
  } else if (it.kind === 'approved') {
    job.mails = rcpt.map((r) => ({ to: r.email, subject: APPROVED_SUBJECT, body: approvedBody(r.shop_name, r.email) }));
    push('お取引アカウントを承認しました', 'ログインすると、価格の確認とご注文ができます');
  } else if (it.kind === 'order_status' && STATUS_TEXT[p.status]) {
    const files = p.status === 'shipped' ? pdf(it.document_html, `納品書_${p.order_no}.pdf`) : [];
    job.mails = rcpt.map((r) => ({
      to: r.email, subject: orderSubject(p), body: orderBody(r.shop_name, p) + (files.length ? '\n\n※納品書を添付しています。' : ''), files,
    }));
    const tr = p.status === 'shipped' && p.tracking_no ? `伝票番号 ${String(p.tracking_no).split(',')[0]}・` : '';
    push(`${STATUS_TEXT[p.status].subject}（#${p.order_no}）`, `${tr}マイページの注文履歴からご確認いただけます`);
  } else if (it.kind === 'invoice') {
    const files = pdf(it.document_html, `請求書_${p.invoice_no}.pdf`);
    job.mails = rcpt.map((r) => ({ to: r.email, subject: invoiceSubject(p), body: invoiceBody(r.shop_name, p), files }));
    push('ご請求書をお送りしました', `${p.invoice_no}（メールをご確認ください）`);
  } else if (it.kind === 'new_bean') {
    push('新しい豆が入荷しました', `${p.country ? `${p.country}｜` : ''}${p.name}`);
  }
  return job;
}

// 毎週日曜：今週まだ注文のない取引先への発注リマインド（取引先ごとに1件）
export function weeklyJobs(targets) {
  return targets.map((t) => ({
    id: null,
    kind: 'weekly',
    mails: [{ to: t.email, subject: REMINDER_SUBJECT, body: reminderBody(t.shop_name) }],
    push: { customer_ids: [t.customer_id], title: '今週のご注文締め切りは日曜23:59です', body: '今週分のご注文はお済みですか？', url: APP_URL },
  }));
}

// 設定の確認用：お店の Gmail 自身にだけ送る
export function testJobs(to, targets, pending) {
  const list = targets.length ? targets.map((t) => `・${t.shop_name}（${t.email}）`).join('\n') : '（今週は全員注文済み、または対象なし）';
  return [{
    id: null,
    kind: 'test',
    push: null,
    mails: [{
      to,
      subject: '[テスト] 卸サイトのお知らせメールの設定ができています',
      body: [
        'このメールが届いていれば、お知らせメールの設定は正しくできています。', '',
        `未送信のお知らせ：${pending.length}件`, '',
        `日曜のリマインドを今送ると、次の${targets.length}件に届きます。`, list,
      ].join('\n'),
    }],
  }];
}

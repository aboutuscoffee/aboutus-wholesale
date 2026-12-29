// お知らせメールの文面（取引先宛て・お店宛て）。ここを直して GitHub に送ると自動で反映される
// どの通知で何を送るかは jobs.js
export const APP_URL = 'https://aboutuscoffee.github.io/aboutus-wholesale/';

// ===== 文面 =====
export const REMINDER_SUBJECT = '【ABOUT US COFFEE】今週のご注文締め切りは日曜23:59です';
export function reminderBody(shopName) {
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

export const APPROVED_SUBJECT = '【ABOUT US COFFEE】卸のお取引アカウントを承認しました';
export function approvedBody(shopName, email) {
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

export const STATUS_TEXT = {
  confirmed: { subject: 'ご注文を確認しました', line: 'ご注文の内容を確認しました。発送の準備ができ次第、あらためてお知らせします。' },
  shipped: { subject: 'ご注文の商品を発送しました', line: 'ご注文の商品を発送しました。到着まで今しばらくお待ちください。' },
};
export function orderSubject(p) {
  return `【ABOUT US COFFEE】${STATUS_TEXT[p.status].subject}（ご注文 #${p.order_no}）`;
}
// 伝票番号（カンマ区切りで複数口）→ 追跡リンク付きの行
export function trackingLines(p) {
  const list = String(p.tracking_no || '').split(',').map((n) => n.replace(/[^0-9]/g, '')).filter(Boolean);
  if (p.status !== 'shipped' || !list.length) return [];
  return [
    '',
    'お届け状況は、下記の伝票番号（ヤマト運輸）からご確認いただけます。',
    ...list.map((n) => `伝票番号 ${n.replace(/^(\d{4})(\d{4})(\d{4})$/, '$1-$2-$3')}\n${trackingUrl(n)}`),
  ];
}
export function trackingUrl(n) {
  return `https://jizen.kuronekoyamato.co.jp/jizen/servlet/crjz.b.NQ0010?id=${n}`;
}
export function orderBody(shopName, p) {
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

export function invoiceSubject(p) {
  const [y, m] = String(p.period).split('-');
  return `【ABOUT US COFFEE】${y}年${Number(m)}月分 ご請求書（${p.invoice_no}）`;
}
export function invoiceBody(shopName, p) {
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
export function itemLine(i) {
  const size = i.option === 'sample' ? `サンプル ${i.variant || ''}` : ITEM_LABEL[i.option] || i.option;
  const card = i.info_card == null ? '' : `／カード${i.info_card ? '必要' : '不要'}`;
  return `・${i.name}（${size}）× ${i.qty}${card}`;
}
export function storeMessage(kind, p) {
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

// 納品書・請求書の書類（HTML）。画面での確認・印刷（PDF保存）と、メール添付用のPDF化の両方にこの内容を使う
// インボイス制度（適格請求書）の記載事項：発行者名・登録番号・取引年月日・内容（軽減税率の対象である旨）・
// 税率ごとの合計額と適用税率・税率ごとの消費税額・交付先の名称

import { LOGO_DATA_URI } from './logo';

export const TAX_RATE = 0.08;
const OPTION_LABEL = { wholesale: '焙煎豆 1kg', sh400: 'Strong Hold焙煎 400g' };
const optionLabel = (i) => (i.option === 'sample' ? `サンプル ${i.variant ?? ''}・オンライン価格30%OFF` : OPTION_LABEL[i.option] ?? i.option);

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const yen = (n) => `¥${Math.round(n ?? 0).toLocaleString('ja-JP')}`;
const ymd = (d) => {
  const x = typeof d === 'string' ? new Date(d) : d;
  return `${x.getFullYear()}年${x.getMonth() + 1}月${x.getDate()}日`;
};
export const toInputDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// 支払期限（対象月 'YYYY-MM' と取引先の支払条件から）
export function dueDateFor(period, terms) {
  const [y, m] = period.split('-').map(Number);
  const t = terms?.type ?? 'next_month_end';
  if (t === 'next_month_day') return new Date(y, m, Math.min(Number(terms.day) || 15, 28)); // 翌月◯日
  if (t === 'month_after_next_end') return new Date(y, m + 2, 0); // 翌々月末
  return new Date(y, m + 1, 0); // 翌月末
}

export const PAYMENT_TERMS = [
  { type: 'next_month_end', label: '月末締め・翌月末払い' },
  { type: 'next_month_day', label: '月末締め・翌月◯日払い' },
  { type: 'month_after_next_end', label: '月末締め・翌々月末払い' },
];
export const termsLabel = (terms) => {
  if (terms?.type === 'next_month_day') return `月末締め・翌月${terms.day || 15}日払い`;
  return PAYMENT_TERMS.find((p) => p.type === (terms?.type ?? 'next_month_end'))?.label ?? '';
};

const STYLE = `
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { font-family: "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif; color: #222; font-size: 11pt; margin: 0; }
  .doc { max-width: 180mm; margin: 0 auto; }
  h1 { font-size: 20pt; letter-spacing: 0.4em; text-align: center; margin: 0 0 8mm; font-weight: 600; }
  .head { display: flex; justify-content: space-between; gap: 10mm; }
  .to { font-size: 13pt; border-bottom: 1px solid #222; padding-bottom: 2mm; min-width: 85mm; }
  .to small { display: block; font-size: 9pt; color: #555; margin-top: 1mm; }
  .meta { font-size: 9.5pt; text-align: right; line-height: 1.7; }
  .seller { margin-top: 5mm; font-size: 9.5pt; text-align: right; line-height: 1.6; }
  .seller b { font-size: 11pt; }
  .seller img { width: 46mm; margin-top: 3mm; }
  .total-box { margin: 7mm 0 5mm; display: flex; align-items: baseline; gap: 6mm; border: 1.5px solid #222; padding: 3mm 5mm; width: 100mm; }
  .total-box span { font-size: 10pt; }
  .total-box b { font-size: 17pt; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  th, td { border: 1px solid #999; padding: 1.6mm 2mm; }
  th { background: #f1ede7; font-weight: 600; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  tr.order td { background: #faf8f5; font-weight: 600; }
  .sum { margin-top: 3mm; margin-left: auto; width: 85mm; }
  .sum td { border: none; border-bottom: 1px solid #ddd; }
  .sum tr.grand td { border-bottom: 2px solid #222; font-weight: 700; font-size: 11pt; }
  .note { margin-top: 6mm; font-size: 9pt; color: #444; line-height: 1.7; white-space: pre-wrap; }
  .box { margin-top: 5mm; border: 1px solid #999; padding: 3mm 4mm; font-size: 9.5pt; line-height: 1.7; white-space: pre-wrap; }
`;

function sellerBlock(seller) {
  return `<div class="seller">
    <b>${esc(seller.name)}</b><br>
    〒${esc(seller.postal)} ${esc(seller.address)}<br>
    TEL ${esc(seller.phone)}${seller.email ? `<br>${esc(seller.email)}` : ''}
    ${seller.registration_no ? `<br>登録番号：${esc(seller.registration_no)}` : ''}
    <br><img src="${LOGO_DATA_URI}" width="174" alt="">
  </div>`;
}

function toName(shipping) {
  return shipping?.billing_name || shipping?.shipping_name || shipping?.shop_name || '';
}

function itemRows(items) {
  return items.map((i) => `<tr>
    <td>${esc(i.name)} <span style="color:#666">（${esc(optionLabel(i))}）</span> ※</td>
    <td class="num">${i.qty}</td>
    <td class="num">${yen(i.unit_price)}</td>
    <td class="num">${yen(i.amount)}</td>
  </tr>`).join('');
}

function sumTable(subtotal, tax) {
  return `<table class="sum">
    <tr><td>8%対象（税抜）</td><td class="num">${yen(subtotal)}</td></tr>
    <tr><td>消費税（8%）</td><td class="num">${yen(tax)}</td></tr>
    <tr class="grand"><td>合計（税込）</td><td class="num">${yen(subtotal + tax)}</td></tr>
  </table>
  <div class="note">※印は軽減税率（8%）対象です。</div>`;
}

const wrap = (title, body) => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}</style></head><body><div class="doc">${body}</div></body></html>`;

// 納品書（注文1件）
export function deliveryNoteHtml(order, seller, shippedDate = new Date()) {
  const s = order.shipping ?? {};
  const body = `
    <h1>納品書</h1>
    <div class="head">
      <div>
        <div class="to">${esc(toName(s))} 御中<small>${esc(s.contact_name ? `ご担当：${s.contact_name} 様` : '')}</small></div>
        <div class="note" style="margin-top:3mm">〒${esc(s.postal_code)} ${esc(s.address)}</div>
      </div>
      <div>
        <div class="meta">納品日：${ymd(shippedDate)}<br>ご注文番号：#${order.order_no}<br>ご注文日：${ymd(order.created_at)}</div>
        ${sellerBlock(seller)}
      </div>
    </div>
    <p style="margin-top:6mm">下記のとおり納品いたしました。</p>
    <table>
      <thead><tr><th>品名</th><th class="num">数量</th><th class="num">単価（税抜）</th><th class="num">金額（税抜）</th></tr></thead>
      <tbody>${itemRows(order.items)}</tbody>
    </table>
    ${sumTable(order.subtotal, order.tax)}
    ${order.note ? `<div class="box">備考：${esc(order.note)}</div>` : ''}`;
  return wrap(`納品書 #${order.order_no}`, body);
}

// 請求書の下書き（対象月の注文から）。消費税は請求書単位で計算（インボイス制度：税率ごとに1回端数処理）
export function buildInvoiceDraft(customer, orders, period) {
  const used = orders.filter((o) => o.status !== 'cancelled').sort((a, b) => a.order_no - b.order_no);
  const lines = used.map((o) => ({ order_id: o.id, order_no: o.order_no, date: o.created_at, items: o.items, subtotal: o.subtotal }));
  const subtotal = used.reduce((sum, o) => sum + o.subtotal, 0);
  const tax = Math.floor(subtotal * TAX_RATE);
  return {
    customer_id: customer.id,
    period,
    order_ids: used.map((o) => o.id),
    lines,
    subtotal,
    tax,
    total: subtotal + tax,
    issue_date: toInputDate(new Date()),
    due_date: toInputDate(dueDateFor(period, customer.payment_terms)),
    note: '',
  };
}

// 請求書
export function invoiceHtml(invoice, customer, seller) {
  const name = customer.billing_name || customer.shop_name;
  const address = customer.billing_address || `〒${customer.postal_code} ${customer.address}`;
  const rows = invoice.lines.map((l) => `
    <tr class="order"><td colspan="4">ご注文日：${ymd(l.date)}　ご注文番号：#${l.order_no}</td></tr>
    ${itemRows(l.items)}`).join('');
  const body = `
    <h1>請求書</h1>
    <div class="head">
      <div>
        <div class="to">${esc(name)} 御中</div>
        <div class="note" style="margin-top:3mm">${esc(address)}</div>
      </div>
      <div>
        <div class="meta">発行日：${ymd(invoice.issue_date)}<br>請求書番号：${esc(invoice.invoice_no ?? '（発行時に採番）')}</div>
        ${sellerBlock(seller)}
      </div>
    </div>
    <p style="margin-top:6mm">下記のとおりご請求申し上げます。</p>
    <div class="total-box"><span>ご請求金額（税込）</span><b>${yen(invoice.total)}</b></div>
    <table>
      <thead><tr><th>品名</th><th class="num">数量</th><th class="num">単価（税抜）</th><th class="num">金額（税抜）</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${sumTable(invoice.subtotal, invoice.tax)}
    ${invoice.due_date ? `<div class="box">お支払期限：${ymd(invoice.due_date)}${seller.bank ? `\nお振込先：${esc(seller.bank)}` : ''}\n※振込手数料はご負担をお願いいたします。</div>` : ''}
    ${invoice.note || seller.invoice_note ? `<div class="note">${esc([invoice.note, seller.invoice_note].filter(Boolean).join('\n'))}</div>` : ''}`;
  return wrap(`請求書 ${invoice.invoice_no ?? ''}`, body);
}

// 画面で確認・印刷（「PDFに保存」もここから）
export function openDocument(html) {
  const w = window.open('', '_blank');
  if (!w) {
    alert('ポップアップがブロックされました。ブラウザの設定で、このサイトのポップアップを許可してください。');
    return;
  }
  w.document.open();
  w.document.write(html.replace('</body>', '<div style="text-align:center;margin:8mm 0" class="no-print"><button onclick="window.print()" style="padding:8px 24px;border-radius:999px;border:0;background:#292524;color:#fff;font-size:14px">印刷・PDFに保存</button></div><style>@media print{.no-print{display:none}}</style></body>'));
  w.document.close();
}

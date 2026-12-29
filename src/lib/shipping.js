import Encoding from 'encoding-japanese';

// 注文の状態の流れ：受付 → 確認済み → 発送準備中 → 発送済み（キャンセルは発送済みより前ならいつでも）
export const ORDER_FLOW = ['received', 'confirmed', 'preparing', 'shipped'];
export const nextStatus = (s) => ORDER_FLOW[ORDER_FLOW.indexOf(s) + 1] ?? null;
export const prevStatus = (s) => (ORDER_FLOW.indexOf(s) > 0 ? ORDER_FLOW[ORDER_FLOW.indexOf(s) - 1] : null);
// この状態にすると、取引先にメール＋プッシュ通知がすぐ届く
export const NOTIFY_STATUSES = ['confirmed', 'shipped'];

// 伝票番号は数字だけにそろえる（B2 では 1234-5678-9012 のように区切られることがある）
export const normTracking = (v) => String(v ?? '').replace(/[^0-9]/g, '');
export const trackingText = (v) => normTracking(v).replace(/^(\d{4})(\d{4})(\d{4})$/, '$1-$2-$3');
export const trackingUrl = (v) => `https://jizen.kuronekoyamato.co.jp/jizen/servlet/crjz.b.NQ0010?id=${normTracking(v)}`;

// CSV の1行を列に分ける（"..." の中のカンマ・改行に対応）
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// B2クラウドの「発行済みデータ」CSV（Shift_JIS）を読み、お客様管理番号（＝注文番号）と伝票番号を取り出す
// 見出し行があれば列名で探し、なければ B2 の標準レイアウト（1列目＝お客様管理番号、4列目＝伝票番号）とみなす
export async function readB2Csv(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = Encoding.convert(bytes, { to: 'UNICODE', from: Encoding.detect(bytes) || 'SJIS', type: 'string' });
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  let noCol = head.indexOf('お客様管理番号');
  let trCol = head.findIndex((h) => h === '伝票番号' || h === '送り状番号');
  let body = rows.slice(1);
  if (noCol < 0 || trCol < 0) { noCol = 0; trCol = 3; body = rows; }
  return body
    .map((r, i) => ({ line: i + 1, orderNo: Number(String(r[noCol] ?? '').trim()) || null, tracking: normTracking(r[trCol]) }))
    .filter((r) => r.orderNo || r.tracking);
}

// 確認用：発送準備中の注文から、B2 の発行済みデータと同じ形の見本CSVを作る（伝票番号は架空）
export function demoB2Csv(orders) {
  const head = ['お客様管理番号', '送り状種類', 'クール区分', '伝票番号', '出荷予定日', 'お届け先名'];
  const lines = orders.map((o, i) => [String(o.order_no), '0', '0', `4${String(10000000000 + o.order_no * 7919 + i).slice(-11)}`, '', o.shipping?.shop_name ?? ''].join(','));
  const text = `${[head.join(','), ...lines].join('\r\n')}\r\n`;
  const sjis = Encoding.convert(Encoding.stringToCode(text), { to: 'SJIS', from: 'UNICODE' });
  return new File([new Uint8Array(sjis)], 'b2_hakkouzumi_mihon.csv', { type: 'text/csv' });
}

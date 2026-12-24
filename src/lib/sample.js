// サンプル請求（卸の取引先限定）
// オンラインストアで販売中の豆だけ、オンラインの一番小さいサイズを「オンライン価格の30%OFF」で請求できる
// オンライン価格は税込。30%OFF も税込で計算し、注文明細（卸は税抜で合計）には税抜に直した単価を入れる
import { TAX_RATE } from '../config';

export const SAMPLE_DISCOUNT = 0.3;
export const SAMPLE_MAX_PER_BEAN = 1; // 1回の注文で1つの豆につき1袋まで

// online_variants: [{ label: '100g', grams: 100, price: 1620 }]（price は税込のオンライン価格）
export function smallestVariant(variants) {
  const list = (variants ?? []).filter((v) => v && v.grams > 0 && v.price > 0);
  if (!list.length) return null;
  return list.reduce((a, b) => (b.grams < a.grams ? b : a));
}

export function samplePrice(variants) {
  const v = smallestVariant(variants);
  if (!v) return null;
  // 小数の誤差（2700 × 0.7 = 1889.999…）を避けるため、整数で計算してから切り捨て
  const inclTax = Math.floor((v.price * Math.round((1 - SAMPLE_DISCOUNT) * 100)) / 100);
  return { label: v.label || `${v.grams}g`, grams: v.grams, online: v.price, inclTax, exTax: Math.round(inclTax / (1 + TAX_RATE)) };
}

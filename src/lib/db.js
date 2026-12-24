import { setRememberLogin, supabase } from './supabase';
import { samplePrice } from './sample';

// 卸カタログの豆データ（ws_beans）。初期データは scripts/seed.sql（スプレッドシートの表示列から作成）
// 価格（price_1kg / price_sh400）はデータベース側で非公開。価格は fetchPrices() で取得する
const BEAN_COLUMNS = [
  'id', 'sort_order', 'country', 'country_ja', 'is_blend', 'rank', 'labels', 'name', 'subtitle', 'process', 'producer',
  'region', 'altitude', 'variety', 'components', 'crop', 'roast', 'flavor', 'story', 'stock', 'sold_out', 'info_card',
  'image_urls', 'catch_ja', 'catch_en', 'description_ja', 'description_en', 'sample_available', 'featured', 'hidden',
  'updated_at', 'store_bean_id', 'has_sh400', 'limited', 'online_variants', 'online_url',
].join(',');

export async function fetchBeans() {
  const { data, error } = await supabase.from('ws_beans').select(BEAN_COLUMNS).order('sort_order');
  if (error) throw new Error(error.message);
  return data ?? [];
}

// 店頭の豆（Beans Profile）のうち、豆カード画像がある豆。卸の豆と紐付けてカードを表示する
export async function fetchStoreCards() {
  const { data, error } = await supabase
    .from('beans')
    .select('id, name, status, card_image_url')
    .not('card_image_url', 'is', null);
  if (error) {
    console.warn('店頭の豆カード読み込み失敗:', error.message);
    return [];
  }
  return (data ?? [])
    // 卸のページで使うのは豆カードの「画像1（1枚目）」だけ
    .map((b) => ({ id: String(b.id), name: b.name.trim(), status: b.status, urls: parseCardUrls(b.card_image_url).slice(0, 1) }))
    .filter((b) => b.urls.length)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// card_image_url は URL 1つ、または JSON 配列（最大2枚）
function parseCardUrls(value) {
  try {
    const arr = JSON.parse(value);
    return (Array.isArray(arr) ? arr : [value]).filter(Boolean);
  } catch {
    return value ? [value] : [];
  }
}

// 豆の保存・削除は管理者専用の処理（ws_admin_save_bean / ws_admin_delete_bean）経由。
// 価格の列を非公開にしているため、通常の書き込みでは権限エラーになる
export async function saveBean(row) {
  // has_sh400 は価格から自動計算される列なので送らない
  const { updated_at, display_images, has_sh400, ...rest } = row;
  const { data, error } = await supabase.rpc('ws_admin_save_bean', { p: rest });
  if (error) throw new Error(error.message);
  return data;
}

// 管理者がワンタッチで Pick Up に入れる／外す
export async function setFeatured(id, featured) {
  const { data, error } = await supabase.rpc('ws_admin_save_bean', { p: { id, featured } });
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteBean(id) {
  const { error } = await supabase.rpc('ws_admin_delete_bean', { p_id: id });
  if (error) throw new Error(error.message);
}

export async function uploadImage(id, file) {
  const ext = file.name.split('.').pop().toLowerCase();
  const path = `${id}-${Date.now()}.${ext}`;
  // ファイル名は毎回ちがうので上書き（upsert）は使わない
  const { error } = await supabase.storage.from('ws-images').upload(path, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return supabase.storage.from('ws-images').getPublicUrl(path).data.publicUrl;
}

// DBの行 → 画面で使う豆オブジェクト
export function toBean(row) {
  const flavor = row.flavor ?? '';
  return {
    key: row.id,
    name: row.name,
    title: row.name,
    subtitle: row.subtitle,
    country: row.country,
    countryJa: row.country_ja,
    isBlend: row.is_blend,
    rank: row.rank,
    infoCard: row.info_card,
    labels: row.labels ?? [],
    process: row.process,
    producer: row.producer,
    components: row.components ?? [],
    region: row.region,
    altitude: row.altitude,
    variety: row.variety,
    crop: row.crop,
    stock: { text: row.stock, soldOut: row.sold_out },
    roast: row.roast,
    flavor,
    flavorNotes: flavor.split(/,\s*/).map((s) => s.trim()).filter(Boolean),
    story: row.story,
    wholesale: row.price_1kg,
    sh400: row.price_sh400,
    hasSh400: Boolean(row.has_sh400), // 価格が非公開でも Strong Hold 対応かは分かる
    limited: Boolean(row.limited), // 限定公開（指定した取引先だけに表示）
    onlineVariants: row.online_variants ?? [], // オンラインストアのバリエーション（税込）
    onlineUrl: row.online_url ?? '',
    online: samplePrice(row.online_variants), // サンプル請求の内容（オンライン商品でなければ null）
  };
}

// ===== 取引先・注文 =====
const APP_URL = 'https://aboutuscoffee.github.io/aboutus-wholesale/';

export async function signUp({ email, password, shop_name, contact_name, phone, postal_code, address }) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: APP_URL,
      data: { app: 'aboutus-wholesale', shop_name, contact_name, phone, postal_code, address },
    },
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function signIn(email, password, remember = true) {
  setRememberLogin(remember);
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'メールアドレスかパスワードが違います' : error.message);
}

export async function signOut() {
  await supabase.auth.signOut();
}

export async function fetchMyProfile(userId) {
  const { data, error } = await supabase.from('ws_customers').select('*').eq('id', userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function updateCustomer(id, fields) {
  const { data, error } = await supabase.from('ws_customers').update(fields).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

// 承認済みの取引先には特別価格を反映した価格、管理者には通常価格。未ログイン・承認前は空
export async function fetchPrices() {
  const { data, error } = await supabase.rpc('ws_get_prices');
  if (error) {
    console.warn('価格の読み込みに失敗:', error.message);
    return {};
  }
  return Object.fromEntries((data ?? []).map((p) => [p.bean_id, p]));
}

// パスワードを忘れた取引先からの依頼（お店が本人確認してから再設定メールを送る）
export async function requestPasswordReset(email, shop_name, message) {
  const { error } = await supabase.from('ws_reset_requests').insert({ email, shop_name, message });
  if (error) throw new Error(error.message);
}

export async function fetchResetRequests() {
  const { data, error } = await supabase.from('ws_reset_requests').select('*').eq('handled', false).order('created_at');
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function markResetHandled(id) {
  const { error } = await supabase.from('ws_reset_requests').update({ handled: true }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function sendPasswordResetEmail(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: APP_URL });
  if (error) throw new Error(error.message);
}

export async function updatePassword(password) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(error.message);
}

export async function fetchCustomerPrices(customerId) {
  const { data, error } = await supabase.from('ws_customer_prices').select('*').eq('customer_id', customerId);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function saveCustomerPrices(customerId, rows) {
  const { error: delErr } = await supabase.from('ws_customer_prices').delete().eq('customer_id', customerId);
  if (delErr) throw new Error(delErr.message);
  if (!rows.length) return;
  const { error } = await supabase.from('ws_customer_prices').insert(rows.map((r) => ({ ...r, customer_id: customerId })));
  if (error) throw new Error(error.message);
}

export async function placeOrder(items, desiredDate, note) {
  const { data, error } = await supabase.rpc('ws_place_order', { p_items: items, p_desired_date: desiredDate, p_note: note });
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchOrders(customerId) {
  let q = supabase.from('ws_orders').select('*').order('created_at', { ascending: false });
  if (customerId) q = q.eq('customer_id', customerId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function updateOrder(id, fields) {
  const { data, error } = await supabase.from('ws_orders').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchCustomers() {
  const { data, error } = await supabase.from('ws_customers').select('*').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

// ===== 一部公開（取引先ごとに見せる豆） =====
// mode: allow = 限定の豆を見せる / deny = 通常の豆を見せない
export async function fetchBeanAccess({ beanId, customerId } = {}) {
  let q = supabase.from('ws_bean_access').select('*');
  if (beanId) q = q.eq('bean_id', beanId);
  if (customerId) q = q.eq('customer_id', customerId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function setBeanAccess(beanId, customerId, mode) {
  if (mode) {
    const { error } = await supabase.from('ws_bean_access').upsert({ bean_id: beanId, customer_id: customerId, mode });
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from('ws_bean_access').delete().eq('bean_id', beanId).eq('customer_id', customerId);
    if (error) throw new Error(error.message);
  }
}

// ===== ランク別価格 =====
export async function fetchTiers() {
  const { data, error } = await supabase.from('ws_tiers').select('*').order('level');
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function saveTiers(tiers) {
  const { error } = await supabase.from('ws_tiers').upsert(tiers.map(({ level, name, min_kg }) => ({ level, name, min_kg })));
  if (error) throw new Error(error.message);
}

export async function fetchTierPrices(beanId) {
  const { data, error } = await supabase.from('ws_tier_prices').select('*').eq('bean_id', beanId);
  if (error) throw new Error(error.message);
  return data ?? [];
}

// 空欄のランクは行ごと消す（通常の卸価格になる）
export async function saveTierPrices(beanId, rows) {
  const { error: delErr } = await supabase.from('ws_tier_prices').delete().eq('bean_id', beanId);
  if (delErr) throw new Error(delErr.message);
  const keep = rows.filter((r) => r.price_1kg != null || r.price_sh400 != null);
  if (!keep.length) return;
  const { error } = await supabase.from('ws_tier_prices').insert(keep.map(({ level, price_1kg, price_sh400 }) => ({ bean_id: beanId, level, price_1kg, price_sh400 })));
  if (error) throw new Error(error.message);
}

export async function fetchMyTier() {
  const { data, error } = await supabase.rpc('ws_my_tier');
  if (error) return null;
  return data;
}

export async function fetchAdminCustomerTiers() {
  const { data, error } = await supabase.rpc('ws_admin_customer_tiers');
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((r) => [r.customer_id, r]));
}

// ===== 書類（納品書・請求書） =====
const DOC_DEFAULT = { name: 'ABOUT US COFFEE', postal: '', address: '', phone: '', email: '', registration_no: '', bank: '', invoice_note: '' };

// 書類に載せる店の情報・登録番号・振込先（管理者だけが読める設定）
export async function fetchDocSettings() {
  const { data, error } = await supabase.from('ws_settings').select('value').eq('key', 'documents').maybeSingle();
  if (error) throw new Error(error.message);
  try {
    return { ...DOC_DEFAULT, ...(data ? JSON.parse(data.value) : {}) };
  } catch {
    return DOC_DEFAULT;
  }
}

export async function saveDocSettings(settings) {
  const { error } = await supabase.from('ws_settings').upsert({ key: 'documents', value: JSON.stringify(settings) });
  if (error) throw new Error(error.message);
}

export async function fetchInvoices(period) {
  let q = supabase.from('ws_invoices').select('*').order('created_at');
  if (period) q = q.eq('period', period);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

// 請求書の下書きを保存（同じ取引先・同じ月は上書き）
export async function saveInvoiceDraft(draft) {
  const row = { ...draft };
  if (!row.invoice_no) {
    const { data, error } = await supabase.rpc('ws_next_invoice_no', { p_period: draft.period });
    if (error) throw new Error(error.message);
    row.invoice_no = data;
  }
  const { data, error } = await supabase.from('ws_invoices').upsert(row, { onConflict: 'customer_id,period' }).select().single();
  if (error) throw new Error(error.message);
  return data;
}

// 確認済みの請求書を発行（発行時の書類を保存し、Apps Script がPDFにしてメール送信）
// 取引先が自分の発行済み請求書を見る（下書きは見えない）
export async function fetchMyInvoices(customerId) {
  const { data, error } = await supabase.from('ws_invoices')
    .select('id, invoice_no, period, issue_date, due_date, total, html, status')
    .eq('customer_id', customerId).eq('status', 'issued').order('period', { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function issueInvoice(id, html) {
  const { data, error } = await supabase.from('ws_invoices')
    .update({ status: 'issued', html, issued_at: new Date().toISOString() })
    .eq('id', id).select().single();
  if (error) throw new Error(error.message);
  return data;
}

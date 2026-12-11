// フレーバーチップの色分け
// 1. FLAVOR_COLOR：お店が1つずつ決めた色（2026-12 確認済み。経緯は scripts/flavor-color-decisions.md）
// 2. 一覧にない新しいフレーバーは、言葉から系統（GROUPS）を推定して色を付ける

// 色の一覧（系統10色 ＋ フレーバー個別に指定された色）
const COLORS = {
  floral: { ja: 'フローラル', chip: 'bg-[#fbf3c8] text-[#8a6d0c]' },               // 薄い黄色
  citrus: { ja: '柑橘', chip: 'bg-[#fde2c4] text-[#b55a0c]' },                     // オレンジ
  berry: { ja: 'ベリー・赤い果実', chip: 'bg-[#fbdde5] text-[#b03a59]' },           // 赤〜ピンク
  wine: { ja: 'ワイン・発酵', chip: 'bg-[#dfcdec] text-[#5b2f7d]' },                // 紫
  stone: { ja: '核果・トロピカル', chip: 'bg-[#fcdccb] text-[#b25634]' },           // ピーチ色
  fruit: { ja: 'その他の果実', chip: 'bg-[#e4f0d4] text-[#4c7428]' },               // 黄緑
  tea: { ja: 'お茶・ハーブ', chip: 'bg-[#d9ede4] text-[#2c6a53]' },                 // 緑
  sweet: { ja: '甘さ', chip: 'bg-[#f5e3c4] text-[#8a5516]' },                       // 琥珀色
  choco: { ja: 'チョコ・ナッツ', chip: 'bg-[#e8dccf] text-[#6a4630]' },             // 茶色
  other: { ja: '質感・その他', chip: 'bg-white text-ink-soft ring-1 ring-cream-line' }, // 白
  // ↓ フレーバー個別の色
  appleRed: { ja: '赤りんごの皮の色', chip: 'bg-[#f3c3c1] text-[#a3161f]' },
  deepRed: { ja: '深い赤', chip: 'bg-[#e6b0b8] text-[#7a0f22]' },
  aqua: { ja: '水色', chip: 'bg-[#d2f0f3] text-[#1f7782]' },
  lilac: { ja: '薄紫', chip: 'bg-[#f3eaf8] text-[#8b67a8]' },
  paleBlue: { ja: '薄い青', chip: 'bg-[#e2e9fb] text-[#3b5ea8]' },
  yellow: { ja: '黄色', chip: 'bg-[#fbe7a1] text-[#7f5c00]' },
  deepYellow: { ja: '濃い黄色', chip: 'bg-[#f5d35a] text-[#5f4300]' },
  lightBrown: { ja: '薄い茶色', chip: 'bg-[#f1e6d8] text-[#8a6a4a]' },
  palePink: { ja: '薄いピンク', chip: 'bg-[#fde8ef] text-[#b4577a]' },
};

// お店が決めたフレーバーごとの色（キーは正規化した名前）
const FLAVOR_COLOR = {
  almond: 'choco', apple: 'appleRed', 'apple cider': 'fruit', apricot: 'stone', bergamot: 'floral', berry: 'berry',
  'black currant': 'deepRed', 'black tea': 'sweet', 'blood orange': 'citrus', bright: 'floral', 'bright acidity': 'other',
  'brown sugar': 'sweet', 'bubble gum': 'aqua', cacao: 'choco', camomile: 'floral', candy: 'sweet', cantaloupe: 'fruit',
  caramel: 'sweet', cassis: 'deepRed', cherry: 'floral', chocolate: 'choco', cider: 'fruit', citric: 'citrus', citrus: 'citrus',
  clean: 'other', 'clean cup': 'other', 'coffee blossom': 'floral', cranberry: 'berry', 'dragon fruit': 'stone',
  'dried date': 'sweet', 'dried flower': 'floral', 'dried rose': 'lilac', 'earl grey': 'sweet', fig: 'wine', floral: 'floral',
  grapefruit: 'floral', 'green tea': 'tea', hazelnut: 'choco', herb: 'tea', honey: 'yellow', iris: 'paleBlue', jasmine: 'floral',
  'jasmine tea': 'tea', juicy: 'citrus', kiwi: 'fruit', lemon: 'floral', 'lemon tea': 'deepYellow', 'long after': 'other',
  loquat: 'citrus', lychee: 'floral', mandarin: 'citrus', melon: 'fruit', 'mild bitterness': 'choco', 'milk chocolate': 'choco',
  'mix nuts': 'choco', muscat: 'floral', nectarine: 'yellow', nuts: 'choco', oat: 'lightBrown', orange: 'citrus',
  'orange peel': 'citrus', peach: 'stone', 'peach woolong tea': 'sweet', pear: 'fruit', perfume: 'lilac', pineapple: 'yellow',
  'pinot noir': 'wine', plum: 'berry', raisin: 'wine', 'red apple': 'appleRed', 'red currant': 'berry', 'red grape': 'wine',
  'ripe strawberry': 'berry', 'roasted almond': 'choco', 'roasted nuts': 'choco', rose: 'lilac', round: 'other',
  'round mouth feel': 'other', sangria: 'wine', smooth: 'other', spicy: 'choco', 'stone fruit': 'yellow', strawberry: 'berry',
  'strawberry jam': 'berry', sweet: 'palePink', 'sweet after': 'palePink', syrupy: 'sweet', tropical: 'stone', vanilla: 'sweet',
  violet: 'lilac', watermelon: 'fruit', 'white flower': 'floral', 'white grape': 'fruit', 'white peach': 'stone',
  'yellow peach': 'stone', yogurt: 'wine', yuzu: 'floral',
};

// シートの綴り違い・表記ゆれを正しい名前にそろえる
const ALIASES = {
  starwberry: 'strawberry', violat: 'violet', purfume: 'perfume', mascut: 'muscat', prum: 'plum', caremel: 'caramel',
  'broown sugar': 'brown sugar', citiric: 'citric', 'white flowre': 'white flower', 'pino noir': 'pinot noir',
  'manderin like': 'mandarin', 'hazel nuts': 'hazelnut', 'water melon': 'watermelon', 'ripe grape fruit': 'grapefruit',
  chamomile: 'camomile', 'peach oolong tea': 'peach woolong tea',
};

function normalize(note) {
  let n = String(note).toLowerCase().trim().replace(/\s+/g, ' ');
  n = n.replace(/^(hint of|slightlly|slightly|obvious|super) /, '');
  return ALIASES[n] ?? n;
}

// 一覧にない新しいフレーバー用：言葉から系統を推定（上から順に判定）
const GROUPS = [
  ['floral', ['floral', 'flower', 'jasmine', 'blossom', 'camomile', 'elderflower']],
  ['lilac', ['rose', 'violet', 'lavender', 'perfume']],
  ['citrus', ['citrus', 'citric', 'orange', 'lime', 'mandarin', 'tangerine']],
  ['floral', ['lemon', 'yuzu', 'grapefruit']],
  ['deepRed', ['currant', 'cassis']],
  ['berry', ['berry', 'strawb', 'raspb', 'blueb', 'cranb', 'pomegranate', 'plum']],
  ['wine', ['wine', 'sangria', 'pinot', 'raisin', 'rum', 'whisky', 'liqueur', 'yogurt', 'yoghurt', 'ferment', 'fig']],
  ['stone', ['peach', 'apricot', 'tropical', 'mango', 'passion', 'papaya', 'dragon fruit', 'guava']],
  ['appleRed', ['red apple']],
  ['fruit', ['apple', 'pear', 'melon', 'cantaloupe', 'kiwi', 'grape', 'cider', 'fruit']],
  ['tea', ['green tea', 'jasmine tea', 'herb', 'mint', 'oolong', 'woolong']],
  ['sweet', ['black tea', 'earl grey', 'caramel', 'sugar', 'syrup', 'candy', 'vanilla', 'maple', 'toffee', 'molasses', 'date']],
  ['yellow', ['honey', 'pineapple', 'nectarine']],
  ['choco', ['chocolate', 'cacao', 'cocoa', 'nut', 'almond', 'hazel', 'walnut', 'peanut', 'roast', 'spic', 'cinnamon', 'bitter']],
  ['tea', ['tea']],
];

export function flavorGroup(note) {
  const n = normalize(note);
  const id = FLAVOR_COLOR[n] ?? GROUPS.find(([, words]) => words.some((w) => n.includes(w)))?.[0] ?? 'other';
  return COLORS[id];
}

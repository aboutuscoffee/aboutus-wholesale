// フレーバーの言葉から、ざっくりした系統（色）を判定する。フレーバーホイールを参考にした大まかな分類
// 上から順に判定するので、より具体的な系統を先に置く（例: "Jasmine Tea" はフローラル、"Lemon tea" は柑橘）
// シートの綴り違い（Starwberry, Violat, Purfume, Mascut, Prum, Caremel など）も拾えるようにしている
const GROUPS = [
  { id: 'floral', ja: 'フローラル', en: 'Floral', chip: 'bg-[#fbf3c8] text-[#8a6d0c]',
    words: ['floral', 'flower', 'flowre', 'jasmine', 'rose', 'violet', 'violat', 'blossom', 'camomile', 'chamomile', 'iris', 'perfume', 'purfume', 'lavender', 'elderflower'] },
  { id: 'citrus', ja: '柑橘', en: 'Citrus', chip: 'bg-[#fde2c4] text-[#b55a0c]',
    words: ['citrus', 'citric', 'citiric', 'orange', 'lemon', 'lime', 'yuzu', 'grapefruit', 'grape fruit', 'bergamot', 'mandarin', 'manderin', 'tangerine'] },
  { id: 'berry', ja: 'ベリー・赤い果実', en: 'Berry & red fruit', chip: 'bg-[#fbdde5] text-[#b03a59]',
    words: ['berry', 'strawb', 'starwb', 'raspb', 'blueb', 'cranb', 'cherry', 'cassis', 'currant', 'red grape', 'pomegranate'] },
  { id: 'wine', ja: 'ワイン・発酵', en: 'Wine & ferment', chip: 'bg-[#ebe0f3] text-[#6a4489]',
    words: ['wine', 'sangria', 'pinot', 'pino noir', 'plum', 'prum', 'raisin', 'rum', 'whisky', 'liqueur', 'yogurt', 'yoghurt'] },
  { id: 'stone', ja: '核果・トロピカル', en: 'Stone & tropical fruit', chip: 'bg-[#fcdccb] text-[#b25634]',
    words: ['peach', 'apricot', 'nectarine', 'stone fruit', 'mango', 'tropical', 'pineapple', 'passion', 'lychee', 'papaya', 'dragon fruit', 'guava'] },
  { id: 'fruit', ja: 'その他の果実', en: 'Other fruit', chip: 'bg-[#e4f0d4] text-[#4c7428]',
    words: ['apple', 'pear', 'melon', 'cantaloupe', 'kiwi', 'fig', 'date', 'loquat', 'grape', 'mascut', 'muscat', 'cider', 'fruit'] },
  { id: 'tea', ja: 'お茶・ハーブ', en: 'Tea & herb', chip: 'bg-[#d9ede4] text-[#2c6a53]',
    words: ['tea', 'earl grey', 'woolong', 'oolong', 'herb', 'mint', 'green'] },
  { id: 'sweet', ja: '甘さ', en: 'Sweet', chip: 'bg-[#f5e3c4] text-[#8a5516]',
    words: ['honey', 'caramel', 'caremel', 'sugar', 'syrup', 'candy', 'vanilla', 'bubble gum', 'jam', 'maple', 'toffee', 'molasses'] },
  { id: 'choco', ja: 'チョコ・ナッツ', en: 'Chocolate & nut', chip: 'bg-[#e8dccf] text-[#6a4630]',
    words: ['chocolate', 'cacao', 'cocoa', 'nut', 'almond', 'hazel', 'walnut', 'peanut', 'oat', 'roast', 'spicy', 'spice', 'cinnamon', 'bitter'] },
];

const OTHER = { id: 'other', ja: '質感・その他', en: 'Texture & others', chip: 'bg-white text-ink-soft ring-1 ring-cream-line' };

export function flavorGroup(note) {
  const n = String(note).toLowerCase();
  return GROUPS.find((g) => g.words.some((w) => n.includes(w))) ?? OTHER;
}

export const FLAVOR_GROUPS = [...GROUPS, OTHER];

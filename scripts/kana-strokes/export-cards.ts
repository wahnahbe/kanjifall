// Writes cards.json: every kana card's id and glyph, in table order, for the
// Blender build (build.py), which cannot read TypeScript. Run with
// `npx tsx scripts/kana-strokes/export-cards.ts`.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALL_KANA_CARDS } from '../../src/shared/kana';

const out = fileURLToPath(new URL('./cards.json', import.meta.url));
const cards = ALL_KANA_CARDS.map((card) => ({ id: card.id, glyph: card.kana[0] }));
writeFileSync(out, `${JSON.stringify(cards, null, 1)}\n`);
console.log(`wrote ${cards.length} cards to ${out}`);

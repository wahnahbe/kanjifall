import { describe, expect, it } from 'vitest';
import { borrowedClip, buildClipIndex, isCustomCardId, planListVoice, voiceOf, type SpokenWord } from '../listVoice';

const jlpt: SpokenWord[] = [
  { id: 'jm-1', kanji: '綺麗', kana: ['きれい'] },
  { id: 'jm-2', kanji: '橋', kana: ['はし'] },
  { id: 'jm-3', kanji: '箸', kana: ['はし'] },
  { id: 'jm-4', kanji: '私', kana: ['わたし', 'わたくし'] },
  { id: 'jm-5', kanji: null, kana: ['りんご'] },
];
const index = buildClipIndex(jlpt);
const word = (id: string, kanji: string | null, kana: string): SpokenWord => ({ id, kanji, kana: [kana] });
const A = 'custom-aaaaaaaaaaaa';
const B = 'custom-bbbbbbbbbbbb';
const C = 'custom-cccccccccccc';

describe('isCustomCardId', () => {
  it('takes the ids the import makes and nothing else', () => {
    expect(isCustomCardId('custom-0123456789ab')).toBe(true);
    for (const id of ['jm-1467640', 'custom-1', 'custom-0123456789AB', 'custom-0123456789abc', '../custom-0123456789ab', 'custom-0123456789ab/..', '']) {
      expect(isCustomCardId(id), id).toBe(false);
    }
  });
});

describe('borrowedClip', () => {
  it('a kana-only word borrows the one JLPT clip that says its reading', () => {
    expect(borrowedClip(word(A, null, 'きれい'), index)).toBe('jm-1');
    expect(borrowedClip(word(A, null, 'りんご'), index)).toBe('jm-5');
  });

  it('borrows nothing when several JLPT words are said that way: they may differ in pitch', () => {
    expect(borrowedClip(word(A, null, 'はし'), index)).toBeNull();
  });

  it('a word with kanji borrows only from the same kanji said the same way', () => {
    expect(borrowedClip(word(A, '橋', 'はし'), index)).toBe('jm-2');
    expect(borrowedClip(word(A, '箸', 'はし'), index)).toBe('jm-3');
    // 端 is also はし, and is neither of them.
    expect(borrowedClip(word(A, '端', 'はし'), index)).toBeNull();
    // The same sounds under other kanji are another word.
    expect(borrowedClip(word(A, '奇麗', 'きれい'), index)).toBeNull();
  });

  it('goes by what the clip says, the first reading, and by the kana as written', () => {
    expect(borrowedClip(word(A, '私', 'わたくし'), index)).toBeNull();
    expect(borrowedClip(word(A, null, 'わたくし'), index)).toBeNull();
    expect(borrowedClip(word(A, null, 'キレイ'), index)).toBeNull();
    expect(borrowedClip(word(A, null, 'ぺけぺけ'), index)).toBeNull();
  });
});

describe('voiceOf', () => {
  it('is the borrowed clip, else the rendered one, else nothing', () => {
    expect(voiceOf(word(A, null, 'きれい'), index, new Set())).toBe('jm-1');
    expect(voiceOf(word(A, null, 'きれい'), index, new Set([A]))).toBe('jm-1');
    expect(voiceOf(word(B, '狛犬', 'こまいぬ'), index, new Set([B]))).toBe(B);
    expect(voiceOf(word(B, '狛犬', 'こまいぬ'), index, new Set([A]))).toBeUndefined();
  });
});

describe('planListVoice', () => {
  const listed = [word(A, null, 'きれい'), word(B, '狛犬', 'こまいぬ'), word(C, null, 'ぺけぺけ')];

  it('renders only what neither borrows a clip nor has one', () => {
    const plan = planListVoice(listed, index, new Set([B]));
    expect(plan.borrowed).toEqual([{ id: A, from: 'jm-1' }]);
    expect(plan.have.map((w) => w.id)).toEqual([B]);
    expect(plan.missing.map((w) => w.id)).toEqual([C]);
    expect(plan.orphans).toEqual([]);
  });

  it('counts a card that is in several lists once', () => {
    const plan = planListVoice([...listed, listed[2], listed[0]], index, new Set());
    expect(plan.missing.map((w) => w.id)).toEqual([B, C]);
    expect(plan.borrowed).toHaveLength(1);
  });

  it('a clip whose card is in no list any more is an orphan', () => {
    const gone = 'custom-dddddddddddd';
    const plan = planListVoice(listed, index, new Set([B, C, gone]));
    expect(plan.orphans).toEqual([gone]);
    expect(plan.missing).toEqual([]);
  });

  it('a clip for a word that borrows one now is an orphan too', () => {
    expect(planListVoice(listed, index, new Set([A, B])).orphans).toEqual([A]);
  });

  it('with no lists left every clip is an orphan and nothing is rendered', () => {
    const plan = planListVoice([], index, new Set([C, B]));
    expect(plan.orphans).toEqual([B, C]);
    expect(plan.missing).toEqual([]);
  });

  it('remake renders the clips it has again, and still borrows', () => {
    const plan = planListVoice(listed, index, new Set([B, C]), true);
    expect(plan.missing.map((w) => w.id)).toEqual([B, C]);
    expect(plan.have).toEqual([]);
    expect(plan.borrowed).toHaveLength(1);
    expect(plan.orphans).toEqual([]);
  });
});

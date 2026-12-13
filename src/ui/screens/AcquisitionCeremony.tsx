import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { sfx } from '../../audio/sfx';
import { speech, SPEECH_WAIT_MS } from '../../audio/speech';
import { loadPool } from '../../data/loader';
import { InputBuffer } from '../../engine/InputBuffer';
import { chooseKanaExample } from '../../kanaExample';
import { romajiFor, scriptsRead, useKanaSolid } from '../../romajiHelp';
import { useSettings } from '../useSettings';
import { kanaGlyph } from '../../shared/kana';
import { kanaHook } from '../../shared/kanaHooks';
import { KANA_STROKE_COUNTS } from '../../shared/kanaStrokes';
import { matchesReading } from '../../engine/matcher';
import type { Card } from '../../engine/types';
import { InkEnso } from '../InkEnso';

interface AcquisitionCeremonyProps {
  cards: Card[];
  onIntroduced: (cardId: string) => void;
  onComplete: () => void;
  /** Cards the player has met before this ceremony: what a kana's example
   *  word is chosen against (kana phase 1 design §5.1). */
  metIds?: ReadonlySet<string>;
}

const NOTHING_MET: ReadonlySet<string> = new Set();

/** Where the stroke pictures are served from (public/strokes/). */
export const STROKES_DIR = '/strokes';

/**
 * A kana's stroke picture (kana phase 5 design §5.2): its address once the
 * picture has loaded, otherwise null. A card with no picture, a picture still
 * loading and a picture that fails to load all give null, so a missing
 * picture is simply left out.
 */
function useStrokePicture(cardId: string | undefined): string | null {
  const url = cardId !== undefined && Object.hasOwn(KANA_STROKE_COUNTS, cardId) ? `${STROKES_DIR}/${cardId}.png` : null;
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    if (url === null) return undefined;
    let live = true;
    const image = new Image();
    image.onload = () => {
      if (live) setLoaded(url);
    };
    image.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return loaded === url ? url : null;
}

function strokeLabel(glyph: string, strokes: number): string {
  return `Stroke order for ${glyph}: ${strokes} ${strokes === 1 ? 'stroke' : 'strokes'}`;
}

/**
 * The moment a word becomes yours (spec §3.1): one new word at a time, with
 * its meaning, an example sentence and its kanji parts, typed once with no
 * timer and nothing falling. Enter advances only on a correct reading;
 * Escape always skips — a word you can't type must never trap you, and a
 * skip still counts as introduced because you did see it.
 */
export function AcquisitionCeremony({ cards, onIntroduced, onComplete, metIds = NOTHING_MET }: AcquisitionCeremonyProps) {
  const [index, setIndex] = useState(0);
  const [buffer] = useState(() => new InputBuffer());
  const [kana, setKana] = useState('');
  const [rejected, setRejected] = useState(false);
  const card = cards[index];

  // A kana's ceremony shows an example word, from N5 first (kana phase 1
  // design §5, phase 2 §2). The words are loaded once, from the loader's
  // cache (every level: N5 has too few katakana words), and only when a kana
  // is being introduced; until they arrive, or if they cannot be had, the
  // kana is introduced without an example.
  const teachesKana = cards.some((c) => c.source === 'kana');
  const [exampleWords, setExampleWords] = useState<readonly Card[] | null>(null);
  useEffect(() => {
    if (!teachesKana) return undefined;
    let cancelled = false;
    loadPool('mixed').then(
      ({ cards: words }) => {
        if (!cancelled) setExampleWords(words);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [teachesKana]);
  // Met: the kana met before, and every kana of this ceremony (§5.1).
  const metGlyphs = useMemo(() => {
    const glyphs = new Set<string>();
    for (const id of [...metIds, ...cards.map((c) => c.id)]) {
      const glyph = kanaGlyph(id);
      if (glyph !== undefined) glyphs.add(glyph);
    }
    return glyphs;
  }, [cards, metIds]);
  // Romaji help under a word's reading (kana phase 1 design §6.2). A kana's
  // reading line is its romaji already.
  const settings = useSettings();
  const { romajiHelp } = settings;
  const solidKana = useKanaSolid();
  const romaji = card !== undefined && card.source !== 'kana' ? romajiFor(card.kana[0], romajiHelp, solidKana, scriptsRead(settings)) : null;
  const example = card !== undefined && card.source === 'kana' && exampleWords !== null
    ? chooseKanaExample(card.kana[0], exampleWords, metGlyphs)
    : null;
  // A kana's memory hook and stroke picture (kana phase 5 design §4.2, §5.2).
  const hook = card !== undefined && card.source === 'kana' ? kanaHook(card.id) : null;
  const strokePicture = useStrokePicture(card?.source === 'kana' ? card.id : undefined);

  const done = cards.length === 0 || index >= cards.length;
  const completedRef = useRef(false);
  useEffect(() => {
    if (done && !completedRef.current) {
      completedRef.current = true;
      onComplete();
    }
  }, [done, onComplete]);

  // The word is said as it is shown (PRD R20, ink-voice spec §5): its
  // reading is already on screen, so nothing is given away. The rest of the
  // ceremony's words are fetched now, so each is ready when its turn comes.
  // The word stays on screen, so its clip is waited for; once the ceremony
  // has moved on from the word, a clip still loading is not said.
  useEffect(() => {
    for (const next of cards) speech.warm(next);
  }, [cards]);
  useEffect(() => {
    if (card === undefined) return undefined;
    speech.speak(card, SPEECH_WAIT_MS);
    return () => speech.forget();
  }, [card]);

  const advance = useCallback(
    (cardId: string) => {
      onIntroduced(cardId);
      buffer.clear();
      setKana('');
      setRejected(false);
      setIndex((i) => i + 1);
    },
    [buffer, onIntroduced],
  );

  useEffect(() => {
    if (card === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        advance(card.id);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (matchesReading(buffer.commitKana(), card)) {
          sfx.ceremonyChime();
          advance(card.id);
        } else {
          setRejected(true);
          buffer.clear();
          setKana('');
        }
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        buffer.backspace();
        setKana(buffer.kana);
        setRejected(false);
        return;
      }
      if (/^[a-zA-Z-]$/.test(e.key)) {
        e.preventDefault();
        buffer.pushKey(e.key);
        setKana(buffer.kana);
        setRejected(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advance, buffer, card]);

  if (card === undefined) return null;

  return (
    <div className="overlay ceremony" data-testid="ceremony">
      {/* Keyed by word: each new word gets its own drop of ink. */}
      <InkEnso key={card.id} />
      <p className="ceremony-label">{card.source === 'kana' ? 'New kana' : 'New word'}</p>
      {/* A kana is its own reading: the glyph, then its romaji where a word's
          reading goes, and no meaning line (kana phase 1 design §5). */}
      <div className="ceremony-glyph">
        <p className="ceremony-word" lang="ja">{card.source === 'kana' ? card.kana[0] : card.kanji ?? card.kana[0]}</p>
        {/* Beside a kana, its stroke order: one picture, filled with the
            theme's ink through a mask (kana phase 5 design §5.2). */}
        {strokePicture !== null && (
          <div
            className="ceremony-strokes"
            role="img"
            aria-label={strokeLabel(card.kana[0], KANA_STROKE_COUNTS[card.id])}
            data-testid="ceremony-strokes"
            style={{ '--strokes': `url("${strokePicture}")` } as CSSProperties}
          />
        )}
      </div>
      <p className="ceremony-reading" data-testid="ceremony-reading">
        {card.source === 'kana' ? card.gloss : card.kana[0]}
      </p>
      {hook !== null && <p className="ceremony-hook" data-testid="ceremony-hook">{hook}</p>}
      {romaji !== null && <p className="ceremony-romaji" data-testid="ceremony-romaji">{romaji}</p>}
      {card.source !== 'kana' && <p className="ceremony-gloss">{card.gloss}</p>}
      {example !== null && (
        <div className="ceremony-sentence ceremony-example" data-testid="ceremony-example">
          <p className="ceremony-sentence-ja" lang="ja">{example.kana}</p>
          <p className="ceremony-example-romaji">{example.romaji}</p>
          <p className="ceremony-sentence-en">{example.gloss}</p>
        </div>
      )}

      {card.kanjiParts && (
        <p className="ceremony-parts" data-testid="ceremony-parts">
          {card.kanjiParts.map((part) => `${part.char} = ${part.meaning}`).join('　·　')}
        </p>
      )}

      {card.sentence && (
        <div className="ceremony-sentence" data-testid="ceremony-sentence">
          <p className="ceremony-sentence-ja">{card.sentence.ja}</p>
          <p className="ceremony-sentence-en">{card.sentence.en}</p>
        </div>
      )}

      <p className={rejected ? 'ceremony-buffer rejected' : 'ceremony-buffer'} data-testid="ceremony-buffer">
        {kana || ' '}
      </p>
      <p className="hint">
        Type it once, then Enter{cards.length > 1 ? ` · ${index + 1} of ${cards.length}` : ''} · Esc to skip
      </p>
      {card.sentence && <p className="ceremony-credit">Sentence: Tatoeba (CC-BY 2.0 FR)</p>}
    </div>
  );
}

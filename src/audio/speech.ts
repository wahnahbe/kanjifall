import { getSettings } from '../data/settings';
import type { Card } from '../engine/types';
import { kanaClipName, kanaSound } from '../shared/kana';
import { isCustomCardId, USER_VOICE_ROUTE } from '../shared/listVoice';
import { audioOutput } from './sfx';

/**
 * The spoken word (PRD R20, ink-voice spec §4): one short clip per JLPT
 * card, rendered ahead of time and served from /voice. Nothing is
 * synthesized here and nothing leaves the machine.
 *
 * A word is one voice at a time. Asking for a word while another is being
 * said fades the older one out as the newer one starts. A clip that is not
 * ready soon after it was asked for is not played at all: a word said late
 * belongs to no moment. How soon is the caller's to say: a word that has
 * just left the field is gone, a word the ceremony is still showing is not.
 * Like the sound effects, a missing clip, a failed
 * decode or a missing AudioContext costs the voice and never the moment.
 */

/** Where the clips are served from, one file per card id. */
export const VOICE_DIR = '/voice';
/** The credit the voice's licence asks for, wherever its clips are used. */
export const VOICE_CREDIT = 'VOICEVOX:玄野武宏';
/** The clip's level against the master gain. The clips are levelled when
 *  they are rendered, so this is the one place the voice is balanced
 *  against the effects. Set by measurement (ink-voice spec §11.6): at 0.7 no
 *  word reaches full scale over the effects of its own moment, or over a
 *  kill, a miss and a lapse on one frame, at any volume. Two misses on one
 *  frame are within 6% of full scale with no word at all, and a word over
 *  them can pass it. */
export const SPEECH_LEVEL = 0.7;
/** How long an interrupted word takes to fade under the word that
 *  interrupts it. At 30 ms it did not click, and was heard as cut off. */
export const SPEECH_FADE_S = 0.12;
/** A clip that arrives later than this after it was asked for is dropped. */
export const SPEECH_LATE_MS = 350;
/** The same, for a word that stays on screen after it is asked for (the
 *  ceremony's). The first clip of a visit is the slow one: the browser
 *  starts its decoder for it (0.65 s in the phase 5 walk). */
export const SPEECH_WAIT_MS = 4000;
/** Decoded clips kept, most recently used last. A wave is 10 to 15 words. */
export const SPEECH_CACHE = 64;

/** The clip for a card, or null when it has none. A JLPT card's is named by
 *  its id. A custom card has one only if the server found one for it, and
 *  says which: a JLPT card's clip that is the same word said, or one the
 *  player rendered for it (`npm run build:voice -- --lists`), which is
 *  kept with the player's data and served by the API. */
export function voiceUrl(card: Pick<Card, 'id' | 'source' | 'voice'>): string | null {
  if (card.source === 'jlpt') return `${VOICE_DIR}/${card.id}.opus`;
  // A kana is said by the clip of its sound, shared by both scripts and by
  // kana that sound alike (kana phase 0 design §4.4).
  if (card.source === 'kana') {
    const sound = kanaSound(card);
    return sound === null ? null : `${VOICE_DIR}/${kanaClipName(sound)}.opus`;
  }
  if (card.voice === undefined) return null;
  return `${isCustomCardId(card.voice) ? USER_VOICE_ROUTE : VOICE_DIR}/${card.voice}.opus`;
}

const clips = new Map<string, Promise<AudioBuffer | null>>();
let latest = 0;
let current: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

export function resetSpeechForTests(): void {
  clips.clear();
  latest = 0;
  current = null;
}

function enabled(): boolean {
  const settings = getSettings();
  return settings.sound && settings.voice;
}

function load(ctx: BaseAudioContext, url: string): Promise<AudioBuffer | null> {
  const known = clips.get(url);
  if (known !== undefined) {
    clips.delete(url); // most recently used last
    clips.set(url, known);
    return known;
  }
  // A clip that fails stays failed for the session: it is not asked for again.
  const pending = fetch(url)
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`${response.status}`))))
    .then((bytes) => ctx.decodeAudioData(bytes))
    .catch(() => null);
  clips.set(url, pending);
  if (clips.size > SPEECH_CACHE) clips.delete(clips.keys().next().value!);
  return pending;
}

function begin(ctx: AudioContext, master: GainNode, buffer: AudioBuffer, onDone?: () => void): void {
  const now = ctx.currentTime;
  if (current !== null) {
    const old = current;
    old.gain.gain.setValueAtTime(SPEECH_LEVEL, now);
    old.gain.gain.linearRampToValueAtTime(0, now + SPEECH_FADE_S);
    old.source.stop(now + SPEECH_FADE_S + 0.01);
  }
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  gain.gain.value = SPEECH_LEVEL;
  source.connect(gain);
  gain.connect(master);
  const mine = { source, gain };
  source.onended = () => {
    if (current === mine) current = null;
    onDone?.();
  };
  current = mine;
  source.start(now);
}

export const speech = {
  /** Fetches and decodes a card's clip, so it is ready when it is wanted.
   *  Does nothing, and builds nothing, while the voice is off. */
  warm(card: Card): void {
    if (!enabled()) return;
    const url = voiceUrl(card);
    if (url === null) return;
    const audio = audioOutput();
    if (audio === null) return;
    void load(audio.ctx, url);
  },

  /** Says a card's word once, unless its clip takes longer than `lateMs`
   *  to be ready. `onDone` is called once when the word is over: said to its
   *  end, cut off by a newer one, or never said at all. It is how a caller
   *  that says words one after another (listening mode) knows when the next
   *  may start. */
  speak(card: Card, lateMs: number = SPEECH_LATE_MS, onDone?: () => void): void {
    if (!enabled()) return onDone?.(); // BEFORE audioOutput: a muted game never builds audio
    const url = voiceUrl(card);
    if (url === null) return onDone?.();
    const audio = audioOutput();
    if (audio === null) return onDone?.();
    latest += 1;
    const mine = latest;
    const askedAt = performance.now();
    const stillWanted = (): boolean => mine === latest && performance.now() - askedAt <= lateMs && enabled();
    let begun = false;
    void load(audio.ctx, url).then(async (buffer) => {
      if (buffer === null || !stillWanted()) return onDone?.();
      // A context still waiting for the page's first key press would hold
      // the word and say it whenever it woke. Wait for it, then ask again
      // whether the word is still wanted.
      if (audio.ctx.state !== 'running') {
        await audio.ctx.resume();
        if (!stillWanted()) return onDone?.();
      }
      begun = true;
      begin(audio.ctx, audio.master, buffer, onDone);
    }).catch(() => {
      // A context that cannot play costs the voice, never the moment.
      if (!begun) onDone?.();
    });
  },

  /** Gives up on a word that is not being said yet: its moment has gone.
   *  A word already being said is left to finish. */
  forget(): void {
    latest += 1;
  },
};
export type Speech = typeof speech;

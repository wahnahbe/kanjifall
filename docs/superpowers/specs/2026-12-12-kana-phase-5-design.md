# Kana, Phase 5: Kana by Ear, Mixed-Script Review, Memory Hooks and Stroke Pictures — Design Spec

**Date:** 2026-12-12
**Status:** Implemented on `kana-phase-5` and merged (PR #41). All four questions in §8 were settled on 2026-12-12.
**Branch:** `kana-phase-5`, cut from `kana-phase-4` (PR #40).
**Scope:** The PRD's last four items, all chosen by the owner for this phase:
- R13: listening for kana;
- R18: mixed-script review;
- R15: a memory hook per kana;
- R14: a stroke picture in the ceremony.

**Builds on:** `2026-12-12-kana-prd.md` and the phase 0–4 designs. §7 lists what it amends.

## 1. Purpose

Phases 0–4 teach both scripts and show the progress. This phase adds:
- two ways to practise what is already known: by ear, and both scripts at once;
- two aids in the ceremony where a kana is first met: a memory hook and the stroke order.

### Non-goals

- Drawing input or stroke-order play (PRD non-goal): the stroke picture is a still image.
- Hooks for words. Hooks are for kana only.
- Changing what solid means. Neither new run counts toward R17 except as §3.4 says.

## 2. Listening for kana (R13)

### 2.1 What it is

Listening mode gains the Hiragana and Katakana pools. A kana's clip is played, a marker falls, and the player types the romaji. On the clear, the reading flank shows the kana as written, as Listening already does for words.

- **Why the script still matters:** か and カ sound the same, but the flank shows the pool's script, so the drill ties a sound to how it is written.
- **The kana clips:** the 113 committed clips (phase 0) are already chosen per card by `speech.ts`. The listening voice needs no change.

### 2.2 What falls

- **Only met kana:** introduced or placed, in that script (§8, Q-C).
- **Nothing new:** a listening run teaches no kana. No ceremony is shown, and no daily new-word goal is spent.
- **Order of draw:** the kana missed most by ear are drawn most, the same way words are weighted.
- **Before any kana is met:** with none met in the chosen script, the chooser says **Meet some hiragana in Kana mode first** and holds Begin, as it already does for Listening with the sound off.

### 2.3 Sounds that are the same

By ear, じ and ぢ, ず and づ, お and を are one sound each.
- The matcher already accepts the sound for any of them (R3), so typing **ji** clears either.
- Two of them falling at once is not an error. Whichever is lower clears first, as with two words that share a reading.

### 2.4 The plan

`computeRunPlan` sends a kana pool to the kana planner whatever the mode. Phase 5 adds a branch: a kana pool in Listening mode gets `computeKanaListeningPlan`.
- **Seen:** the met kana, weighted by their listening attempts.
- **New:** none.
- **Locked:** nothing.

### 2.5 What it counts toward

- **Not solid:** listening attempts don't count toward R17. Solid means reading the glyph fast, and here the glyph is never seen before the clear.
- **Not words learned:** kana cards are already left out (phase 1 §6.4).
- **Recorded as Listening attempts on the kana card.** Patterns' views of when the player plays well count them, as they count every attempt.
- **Owed kana:** a kana dropped by ear is owed in Listening and comes back in its revenge round, as words do.

## 3. Mixed-script review (R18)

### 3.1 What it is

Kana mode gains a third pool, **Both scripts**, holding the 92 base kana (rows 1–10) of hiragana and katakana together. It teaches nothing new.

### 3.2 When it opens

Once both scripts' base kana are solid (R17, placement included). Until then, the pool can be chosen but Begin is held, with the line **Opens when both scripts' first ten rows are solid: N of 92 are**, so the player sees how far there is to go (§8, Q-D).

### 3.3 Look-alikes across the scripts

- **The pairs:** the PRD's cross-script pairs (へ/ヘ, り/リ, か/カ, き/キ, せ/セ, も/モ, や/ヤ) join phase 3's look-alike groups as data.
- **Inside one script:** the phase 3 groups still apply (シ/ツ, ね/れ/わ…).
- **The draw:** in this pool, a drawn kana pulls a look-alike from the other script into the same wave with the phase 3 odds (0.5). The pull uses the same Spawner path, with no new mechanism. Every kana in the pool is met, so any partner can be pulled.

### 3.4 The plan and what it counts toward

- **Records under pool `kana-mix`.**
- **The plan:** all 92 kana, seen, weighted by their kana-mode attempts; nothing new.
- **They count toward solid.** Its attempts are kana-mode attempts on kana cards, so they count toward each kana's R17 as any kana-mode clear does. A kana that slips here stops being solid and comes back into its script's normal runs. The review exists for this.
- **The chart and Patterns' kana mix-ups** include it, as they include every kana run.

## 4. Memory hooks (R15)

### 4.1 What is written

A hook for every kana, about 220 in all, written for this game (§8, Q-B, decided).
- **What a hook is:** an English line of at most about 12 words that ties the shape to the sound. Example: **か — a blade cutting with a "ka!"**
- **Built kana:** a kana built from another can lean on it, but its hook is still its own line:
  - Dakuten: **が — か clears its throat: the two marks make it buzz, "ga".**
  - Yōon: **きゃ — き trips on a small ゃ: "kya".**
  - Loanword kana: **ティ — テ with a small ィ makes "ti", the sound ち lost.**
- **Original:** none is taken from a published mnemonic set (PRD non-goal).
- **The draft is for the owner to review before merging.**

### 4.2 Where it shows

- **In the kana ceremony,** under the romaji, in the dim hint style. It shows only at the ceremony, never during play.
- **When a hook is missing,** the line is left out; there is no placeholder. A test checks that every kana card has one.
- **Storage:** hooks live in `src/shared/kanaHooks.ts` as data, so they can be edited without touching code.

## 5. Stroke pictures (R14)

### 5.1 The source (§8, Q-A, decided: Blender)

- **The stroke data is written for this game.** Each base kana's strokes are written as centre-line curves, in the standard stroke order, as a committed data file: `scripts/kana-strokes/strokes.json`. Kana have 1–4 strokes each.
  - Built kana reuse their parts: dakuten and handakuten marks are added as the last strokes, and small kana are their base kana scaled down.
  - So only the base kana, the small kana's bases, and the two marks are written by hand.
- **Checked against the font.** A Blender script lays each kana's strokes over the Noto Sans CJK JP glyph and measures how much of the glyph's ink the strokes cover. The sans face is used because its even strokes thin to a clean centre line, which the strokes are traced along.
  - A kana whose coverage falls short of 97% fails the check, so a missing or misplaced stroke is caught.
  - One kana has a lower bar: ム, at 90%, because the font runs its base line out past the corner, where no stroke is written.
  - Stroke order and direction can't be checked by a font. They rest on the standard order, and on the owner's review of the contact sheet (§5.3).
- **Rendered in Blender.** The same script renders one picture per kana: the strokes as brush lines, each numbered at its start, on a transparent background.

### 5.2 The picture

- **Files:** `public/strokes/<card id>.png`, about 220, rendered at 2× for sharp display.
- **Shades:** each picture is one colour with varying opacity. The first stroke is fully opaque and later strokes are lighter. The numbers are fully opaque.
- **Theme:** the game shows the picture as a CSS mask filled with the theme's ink colour, so it follows the light and dark themes.
- **In the kana ceremony,** beside the glyph. It is static, with no animation, in keeping with the motion settings.
- **Combined kana:** yōon and loanword kana show their two parts side by side, the small kana smaller.
- **Accessible name:** "Stroke order for か: 3 strokes".
- **When a picture fails to load,** it is left out.

### 5.3 Review

The render script also writes a contact sheet of every picture, `scripts/kana-strokes/contact-sheet.png`, for the owner to review before merging.

## 6. What changes elsewhere

- **Server:**
  - `server/plan.ts`: the Listening branch for kana pools (§2.4) and the `kana-mix` pool (§3.4).
  - New `KANA_POOLS` entry `kana-mix`.
  - The loader and pool labels.
- **Client:**
  - `SetupScreen.tsx`: kana pools in Listening (§2.2); the Both scripts pool with its gate (§3.2).
  - No engine change: the Spawner already pulls look-alikes for any kana pool, so the cross-script groups apply in `kana-mix` as data (§3.3).
  - `AcquisitionCeremony.tsx`: the hook (§4.2) and the stroke picture (§5.2).
- **Data:** `src/shared/kanaHooks.ts`, `src/shared/kanaLookalikes.ts` (cross-script groups), `scripts/kana-strokes/` (stroke data, the Blender script, the contact sheet), `public/strokes/`, and `src/shared/kanaStrokes.ts` (each kana's stroke count, written by the Blender script).

## 7. What this amends

- **PRD R13:** listening draws only met kana and doesn't count toward solid (§2.2, §2.5).
- **PRD R14:** the stroke data is written for this game and checked and rendered in Blender (§5.1).
- **PRD R15:** a hook is written for every kana (§4.1).
- **PRD R18:** it is a pool of Kana mode, and its clears count toward solid (§3.4).

## 8. Before building

- ~~**Q-A. R14: where do the stroke paths come from?**~~ **Decided 2026-12-12: Blender.** Stroke data is written for this game, checked against the font in Blender, and rendered by Blender to one picture per kana, which the game tints to the theme (§5). Rejected: KanjiVG (borrowed data, CC BY-SA), hand-drawn without a check, and deferring.
- ~~**Q-B. R15: a hook for every kana, or the base kana only?**~~ **Decided 2026-12-12: every kana** (§4.1).
- ~~**Q-C. R13: what does a listening run on kana draw?**~~ **Decided 2026-12-12: only met kana**, teaching none (§2.2).
- ~~**Q-D. R18: when does Both scripts open?**~~ **Decided 2026-12-12: when both scripts' base rows are solid** (§3.2).

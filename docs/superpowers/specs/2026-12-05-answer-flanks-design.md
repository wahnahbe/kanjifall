# Answer flanks: design

Date: 2026-12-05. Size: a small change.

## 1. Intent

The game exists to make words stick. A correct answer is the moment the word
is most alive in the player's head, and today the word simply vanishes: the
slash plays and nothing about the word is shown. In reading mode the English
is never seen during play at all.

So: when the player gets a word right, show its reading to the left of the
typing area and its English meaning to the right, where the eyes already are.

```
   あお     [ IN ▏ ]   blue
```

## 2. Goals, non-goals, anti-goals

- Goal: every correct answer leaves the word's reading and meaning beside the
  buffer, in both reading and recall mode.
- Non-goal: showing the kanji there. Josh chose the reading alone (option A)
  over kanji-with-furigana (option B), 2026-12-05.
- Non-goal: any change to the miss reveal on the floor, to scoring, to the
  engine, or to what the server records.
- Anti-goal: anything that pulls the eye off the falling words. The flanks are
  quiet text, with no glow, no pop, and no movement of the buffer itself.

## 3. Decided with Josh

- Left of the buffer: the reading. Right of the buffer: the English gloss.
- It appears on a correct answer.

## 4. My calls (correct any of these)

- **Which reading:** the card's canonical one, `kana[0]`, the same one the
  miss reveal teaches, even when an accepted alternate was typed.
- **How long:** the pair stays until the next correct answer replaces it. It
  arrives at full ink and settles to a dimmer ink after about two seconds, so
  a fresh answer is distinguishable from an old one at a glance.
- **When it clears:** at each wave's pause (the ceremony and the wave beat),
  at game over, and at the start of a run. A miss does not clear it; the
  floor reveal belongs to the missed word and the flanks to the last word won.
- **The buffer never moves:** the band becomes three columns, flank, buffer,
  flank, with equal outer columns, so the buffer stays dead centre whatever
  the text lengths. The reading sits against the buffer's left edge and the
  gloss against its right edge.
- **Type:** the reading in the word face at about 55% of the play word size;
  the gloss in the UI face at the HUD's large size. Both scale with the HUD
  the way the buffer does. One line each; a gloss that cannot fit (it is
  capped at 28 characters, so only on a very narrow window) is cut with an
  ellipsis, never wrapped.
- **Effects levels:** the flanks are game state, so they render at every
  effects level. Only the arrival differs: a bleed-in at full and reduced,
  a plain appearance at off, following the wave label's existing rule. The
  two-second settle is a colour change and happens at every level.
- **Recall mode:** identical. The English repeats what was falling, which is
  accepted; the reading is the part worth seeing again.

## 5. Approaches

1. **React state beside the HUD (chosen).** `useEngine` already turns engine
   events into React state for the ceremony (`introCards`). It keeps one more
   piece, the last card won, set on `wordKilled` and cleared on `waveStarting`,
   `gameOver` and a new run. `GameScreen` passes it to `Hud`, which renders
   the two flanks in the band. No engine change, and it tests with the
   existing HUD and `useEngine` test setups.
2. **Put the last card won in the engine snapshot.** One less prop, but the
   engine would carry a display concern, and every snapshot fixture in the
   test suite would need the new field.
3. **Draw it on the canvas.** The band sits below the canvas in the DOM, so
   the text would be in the wrong layer and could not share the buffer's
   layout or scale.

Josh left the how to me; I picked 1.

## 6. Left to the builder

- The exact dim colour and the bleed timing, from the existing tokens
  (`--color-ink`, `--color-ink-dim`, `--duration-bleed`, `--ease-ink`). No
  new colour literals.
- How the two-second settle is driven (a keyed CSS animation is enough; it
  must restart when the same word is won twice in a row).
- Test ids for the two flanks, and the tests: the HUD shows both texts for a
  given card and neither for none; presence at all three effects levels;
  `useEngine` sets and clears the card on the events above; one end-to-end
  check that a correct answer puts the reading and gloss in the band.

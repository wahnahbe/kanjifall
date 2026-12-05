# Answer Flanks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the player gets a word right, show its reading to the left of the typing buffer and its English gloss to the right.

**Architecture:** `useEngine` already turns engine events into React state (`introCards`). It gains one more piece, `lastWon`, the last card killed. `App` passes it through `GameScreen` to `Hud`, which renders two flank spans inside `.hud-band`. The band becomes a three-column grid so the buffer never moves. The engine, the canvas, scoring and the server are untouched.

**Tech Stack:** React 19 + TypeScript, plain CSS with design tokens (`src/ui/tokens.css`), Vitest + Testing Library (jsdom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-answer-flanks-design.md`

## Global Constraints

- The working copy is CRLF. Edit tracked files with the Edit tool or node, never `sed -i`.
- No colour literals outside `src/ui/tokens.css`; use `--color-ink` and `--color-ink-dim`.
- Every `--duration-*` token must have an equal `MOTION.<name>Ms` entry in `src/design/motion.ts` (enforced by `src/design/__tests__/tokenParity.test.ts`).
- No glow (`text-shadow`, `box-shadow`, `filter`) on the flanks at any effects level.
- The flanks are game state: they render at `effects` = `full`, `reduced` and `off`. Only the bleed-in class is gated, by `visualParams(effects).bleed === 1`, the same rule `Hud` uses for `hud-wave-bleed`.
- The reading shown is always `card.kana[0]`.
- No engine change: `src/engine/**` and `EngineSnapshot` are not modified.
- New props are optional (`lastWon?: Card | null`) so the existing `GameScreen` and `Hud` test fixtures keep compiling.
- Run `npm.cmd run check` (not `npm run`) from PowerShell; PowerShell blocks `npm.ps1` on this machine.

## Review Focus

1. The same word won twice in a row: the flanks must return to full ink for the second win, not stay dim. (Task 2, key test.)
2. An accepted alternate reading was typed (暖かい as あったかい): the flank shows the canonical あたたかい. (Task 2, multi-reading test.)
3. A kana-only card (`kanji: null`) won in recall mode: the reading still shows, nothing throws. (Task 2, kana-only test.)
4. A 28-character gloss on a narrow window: one line, cut with an ellipsis, and the buffer stays centred. (Task 3, browser check.)
5. A new run started while a flank is showing (Revenge, Play Again, or back to title and in again): the new run opens with empty flanks. (Task 1, restart test.)

---

### Task 1: `useEngine` remembers the last word won

**Files:**
- Modify: `src/ui/useEngine.ts`
- Test: `src/ui/__tests__/useEngine.lastWon.test.tsx` (create)

**Interfaces:**
- Produces: `useEngine()` returns `lastWon: Card | null` alongside `snapshot, hostRef, start, resume, introCards`.

- [ ] **Step 1: Write the failing test**

Create `src/ui/__tests__/useEngine.lastWon.test.tsx`. Copy the `PixiStage` mock, the `cards`, `FAST`, `PLAN` fixtures and the `pressKeys` helper from `src/ui/__tests__/useEngine.waves.test.tsx` (same file header, same imports). One `describe('useEngine lastWon')` with two tests, each starting the hook the way the waves test does (`renderHook`, assign `hostRef.current`, `start({ mode: 'reading', cards, seed: 1, config: FAST, plan: PLAN })`, wait for `waveIntro`, `resume()`, wait for `playing`):

```tsx
it('is null until a kill, holds the killed card, and clears at the next wave pause', async () => {
  // ...start, reach waveIntro...
  expect(result.current.lastWon).toBeNull();
  const first = result.current.introCards[0];
  // ...resume, reach playing. Kill `first` and assert in the SAME waitFor
  // callback, straight after the act: the wave pause that follows the kill
  // clears lastWon 50ms later, so a separate poll could miss it.
  await waitFor(() => {
    act(() => pressKeys([...romaji, 'Enter']));
    expect(result.current.lastWon?.id).toBe(first.id);
  }, { timeout: 4000 });
  // wave 2's pause clears it
  await waitFor(() => expect(result.current.snapshot.wave).toBe(2), { timeout: 3000 });
  await waitFor(() => expect(result.current.snapshot.status).toBe('waveIntro'), { timeout: 3000 });
  expect(result.current.lastWon).toBeNull();
});

it('a new run starts with nothing won (Review Focus 5)', async () => {
  // ...start, resume, kill one word; hold the wave open by using
  // config { ...FAST, baseWaveSize: 2, maxWaveSize: 2 } so the kill does not end the wave...
  await waitFor(() => expect(result.current.lastWon).not.toBeNull(), { timeout: 4000 });
  act(() => { result.current.start({ mode: 'reading', cards, seed: 2, config: FAST, plan: PLAN }); });
  expect(result.current.lastWon).toBeNull();
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/ui/__tests__/useEngine.lastWon.test.tsx`
Expected: FAIL, `lastWon` is `undefined` (first test fails at `toBeNull`).

- [ ] **Step 3: Implement `lastWon` in `src/ui/useEngine.ts`**

`const [lastWon, setLastWon] = useState<Card | null>(null);` next to `introCards`. In `start`, `setLastWon(null)` beside `setIntroCards([])`. In `onEvent`: `wordKilled` sets `event.word.card`; `waveStarting` and `gameOver` set `null`. No other event touches it (a miss must not clear it). Add `lastWon` to the returned object.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/ui/__tests__/useEngine.lastWon.test.tsx src/ui/__tests__/useEngine.waves.test.tsx`
Expected: PASS, both files.

- [ ] **Step 5: Commit**

```bash
git add src/ui/useEngine.ts src/ui/__tests__/useEngine.lastWon.test.tsx
git commit -m "feat(flanks): useEngine remembers the last word won"
```

---

### Task 2: The HUD draws the flanks

**Files:**
- Modify: `src/ui/hud/Hud.tsx`
- Modify: `src/index.css` (the `.hud-band` rule near line 408, and new `.hud-flank*` rules after `.hud-buffer-caret`)
- Modify: `src/ui/tokens.css` (duration block, near line 95), `src/design/motion.ts`
- Test: `src/ui/__tests__/Hud.test.tsx`

**Interfaces:**
- Consumes: nothing from Task 1 (takes the card as a prop).
- Produces: `Hud` props become `{ snapshot: EngineSnapshot; waveLabelHidden?: boolean; lastWon?: Card | null }`. DOM: `[data-testid="flank-reading"]` and `[data-testid="flank-gloss"]`, both always present inside `.hud-band`, empty when `lastWon` is null or absent. Token `--duration-linger: 2200ms` / `MOTION.lingerMs = 2200`.

- [ ] **Step 1: Write the failing tests**

Add to `src/ui/__tests__/Hud.test.tsx` (import `Card` from the engine types):

```tsx
const aoi: Card = { id: 'aoi', kanji: '青い', kana: ['あおい'], gloss: 'blue', pos: 'adj-i', jlpt: 5, source: 'jlpt' };

describe('answer flanks (answer-flanks spec)', () => {
  beforeEach(() => { localStorage.clear(); resetSettingsCache(); });
  afterEach(() => { localStorage.clear(); resetSettingsCache(); });

  it('shows the reading left of the buffer and the gloss right of it', () => {
    render(<Hud snapshot={snapshot} lastWon={aoi} />);
    const band = screen.getByTestId('kana-buffer').closest('.hud-band')!;
    expect([...band.children].map((el) => el.getAttribute('data-testid')))
      .toEqual(['flank-reading', 'kana-buffer', 'flank-gloss']);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^あおい$/);
    expect(screen.getByTestId('flank-gloss')).toHaveTextContent(/^blue$/);
  });

  it('keeps both flanks in the band, empty, when nothing has been won', () => {
    render(<Hud snapshot={snapshot} />);
    expect(screen.getByTestId('flank-reading')).toBeEmptyDOMElement();
    expect(screen.getByTestId('flank-gloss')).toBeEmptyDOMElement();
    expect(screen.getByTestId('flank-reading').className).not.toContain('hud-flank-fresh');
  });

  it('shows the canonical reading of a card with alternates (Review Focus 2)', () => {
    render(<Hud snapshot={snapshot} lastWon={{ ...aoi, kanji: '暖かい', kana: ['あたたかい', 'あったかい'], gloss: 'warm' }} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^あたたかい$/);
  });

  it('shows a kana-only card in recall mode (Review Focus 3)', () => {
    render(<Hud snapshot={{ ...snapshot, mode: 'recall' }} lastWon={{ ...aoi, kanji: null, kana: ['ここ'], gloss: 'here' }} />);
    expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^ここ$/);
    expect(screen.getByTestId('flank-gloss')).toHaveTextContent(/^here$/);
  });

  it('remounts the flanks on every kill so the same word won twice lingers twice (Review Focus 1)', () => {
    const { rerender } = render(<Hud snapshot={{ ...snapshot, kills: 1 }} lastWon={aoi} />);
    const before = screen.getByTestId('flank-reading');
    rerender(<Hud snapshot={{ ...snapshot, kills: 2 }} lastWon={aoi} />);
    expect(screen.getByTestId('flank-reading')).not.toBe(before);
    expect(screen.getByTestId('flank-reading').className).toContain('hud-flank-fresh');
  });

  it.each([['full', true], ['reduced', true], ['off', false]] as const)(
    'effects=%s: flanks present, bleed class = %s',
    (effects, bleeds) => {
      updateSettings({ effects });
      render(<Hud snapshot={snapshot} lastWon={aoi} />);
      for (const id of ['flank-reading', 'flank-gloss']) {
        const el = screen.getByTestId(id);
        expect(el).not.toBeEmptyDOMElement();
        expect(el.className.includes('hud-flank-bleed')).toBe(bleeds);
        expect(el.className).toContain('hud-flank-fresh');
      }
    },
  );
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run src/ui/__tests__/Hud.test.tsx`
Expected: FAIL, `Unable to find an element by: [data-testid="flank-reading"]`. The existing Hud tests still pass.

- [ ] **Step 3: Add the linger token**

`src/ui/tokens.css`, in the duration block: `--duration-linger: 2200ms;      /* a won word's flanks hold full ink, then dim */`. `src/design/motion.ts`: `lingerMs: 2200,` in `MOTION`.

- [ ] **Step 4: Render the flanks in `src/ui/hud/Hud.tsx`**

Add the `lastWon?: Card | null` prop. Inside `.hud-band`, before and after `.hud-buffer`:

- `<span key={`r${snapshot.kills}`} className={flankClass('reading')} data-testid="flank-reading">{lastWon?.kana[0] ?? ''}</span>`
- `<span key={`g${snapshot.kills}`} className={flankClass('gloss')} data-testid="flank-gloss">{lastWon?.gloss ?? ''}</span>`

`flankClass(side)` yields `hud-flank hud-flank-<side>`, plus `hud-flank-fresh` when `lastWon` is non-null, plus `hud-flank-bleed` when `lastWon` is non-null and `visualParams(effects).bleed === 1`. The `key` on `snapshot.kills` is what restarts the CSS animation on every kill.

- [ ] **Step 5: Style them in `src/index.css`**

Replace the `.hud-band` layout (keep its `margin-top`, `height`, `flex`, `background`) with a grid, and add the flank rules after `.hud-buffer-caret`:

```css
.hud-band {
  margin-top: auto; height: var(--size-machine-band); flex: none;
  display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center; column-gap: var(--space-5); padding: 0 var(--space-5);
  background: linear-gradient(to top, var(--color-underglow), transparent);
}
/* Answer-flanks spec: the last word won, reading left and gloss right of the
   buffer. Equal outer columns keep the buffer dead centre; one line each,
   never wrapped. State, not decoration: no glow at any effects level. */
.hud-flank {
  min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  line-height: 1.2; color: var(--color-ink-dim);
}
.hud-flank-reading { text-align: right; font-family: var(--font-word); font-size: calc(var(--size-word-play) * 0.55); }
.hud-flank-gloss { text-align: left; font-family: var(--font-ui); font-size: calc(var(--text-lg) * var(--hud-scale)); }
.hud-flank-fresh { animation: flank-linger var(--duration-linger) linear; }
.hud-flank-fresh.hud-flank-bleed {
  animation: flank-linger var(--duration-linger) linear, flank-bleed var(--duration-bleed) var(--ease-ink);
}
@keyframes flank-linger { 0%, 85% { color: var(--color-ink); } }
@keyframes flank-bleed { from { opacity: 0; } }
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx vitest run src/ui/__tests__/Hud.test.tsx src/design/__tests__/tokenParity.test.ts`
Expected: PASS, both files.

- [ ] **Step 7: Commit**

```bash
git add src/ui/hud/Hud.tsx src/index.css src/ui/tokens.css src/design/motion.ts src/ui/__tests__/Hud.test.tsx
git commit -m "feat(flanks): the HUD shows the last word's reading and meaning beside the buffer"
```

---

### Task 3: Wire it through, and prove it in the real game

**Files:**
- Modify: `src/ui/screens/GameScreen.tsx`, `src/App.tsx:172` and `:310`
- Modify: `e2e/game.spec.ts`
- Test: `src/ui/__tests__/GameScreen.flanks.test.tsx` (create)

**Interfaces:**
- Consumes: `useEngine().lastWon: Card | null` (Task 1); `Hud`'s `lastWon` prop and the `flank-reading` / `flank-gloss` test ids (Task 2).
- Produces: `GameScreenProps.lastWon?: Card | null`.

- [ ] **Step 1: Write the failing test**

Create `src/ui/__tests__/GameScreen.flanks.test.tsx` (jsdom header; reuse the `base` snapshot and `neko` card shapes from `GameScreen.waveStart.test.tsx`, with `status: 'playing'`):

```tsx
it('forwards the last word won to the HUD flanks', () => {
  render(
    <GameScreen
      snapshot={playing} hostRef={{ current: null }} introCards={[]} planNotice={null} revengePool={[]} tierAdvance={null}
      lastWon={neko}
      onIntroduced={() => {}} onIntroComplete={() => {}} onRevenge={() => {}} onPlayAgain={() => {}} onTitle={() => {}}
    />,
  );
  expect(screen.getByTestId('flank-reading')).toHaveTextContent(/^ねこ$/);
  expect(screen.getByTestId('flank-gloss')).toHaveTextContent(/^cat$/);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run src/ui/__tests__/GameScreen.flanks.test.tsx`
Expected: FAIL (type error on `lastWon`, or an empty `flank-reading`).

- [ ] **Step 3: Wire the prop**

`GameScreen`: add `lastWon?: Card | null` to `GameScreenProps` with a doc line, destructure it, pass `lastWon={lastWon}` to `<Hud>`. `App.tsx`: destructure `lastWon` from `useEngine()` and pass `lastWon={lastWon}` to `<GameScreen>`.

- [ ] **Step 4: Run the whole check**

Run: `npm.cmd run check`
Expected: `tsc -b` clean, `oxlint` clean, every Vitest file passes.

- [ ] **Step 5: Add the end-to-end assertion**

In `e2e/game.spec.ts`: change `killFirstAirborneWord` to return the reading it typed (`Promise<string>`), and have `dismissIntroAndKillFirstWord` return it too. In the test `reading mode: intro → dismiss → type reading → kill scores`, immediately after the `dismissIntroAndKillFirstWord(page)` call and before any further kill:

```ts
await expect(page.getByTestId('flank-reading')).toHaveText(reading);
await expect(page.getByTestId('flank-gloss')).not.toHaveText('');
```

- [ ] **Step 6: Run the end-to-end suite**

Delete `data/e2e.db` if it exists, then run: `npx playwright test e2e/game.spec.ts`
Expected: all tests in the file pass. Afterwards, check for and stop any node process still listening on port 5183.

- [ ] **Step 7: Check it in the browser (Review Focus 4)**

Start the dev server with `preview_start` (launch config name in `.claude/launch.json`; if the Browser pane is hidden, show it first or the game loop freezes). Start a reading run, win a word, and confirm with a screenshot that the reading sits left of the buffer and the gloss right of it, bright, then dim after about two seconds. Then, with `javascript_tool`, set the gloss flank's text to a 28-character string at a 375px-wide viewport and confirm: the flank's `scrollWidth > clientWidth` with `text-overflow: ellipsis` computed, its height is one line, and the buffer's horizontal centre equals the band's (within 1px). Reset the viewport afterwards.

- [ ] **Step 8: Commit**

```bash
git add src/ui/screens/GameScreen.tsx src/App.tsx src/ui/__tests__/GameScreen.flanks.test.tsx e2e/game.spec.ts
git commit -m "feat(flanks): a correct answer leaves its reading and meaning beside the buffer"
```

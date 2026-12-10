import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

/** Visual-identity spec §7's load-bearing invariant: "anything that conveys
 *  game state renders at every effects level; only decoration scales."
 *  `visualParams(effects)` (src/design/visualParams.ts) only ever returns
 *  scalar strengths (chromaticSplitPx, haloAlpha, glowAlpha, grainAlpha) —
 *  it has no boolean "should this render" field, so a unit test confined to
 *  that module can't catch a regression where a *consumer* starts gating
 *  presence on one of those numbers (e.g. `if (glowAlpha > 0) addChild(floor)`).
 *  That bug would live in PixiStage.ts/WordSprite.ts, not visualParams.ts.
 *
 *  This suite tests it where the risk actually is: it parses the real source
 *  of the two Pixi call sites the QA checklist's "load-bearing assertion"
 *  covers (floor+deadline in PixiStage.ts, reticle+underline in
 *  WordSprite.ts) and proves the statements that create/mount those objects
 *  are never lexically inside an `if` that tests `glowAlpha` or `haloAlpha`
 *  — only their `.filters =` glow assignment is allowed to be. A source-AST
 *  check, not a rendered-output check, because Pixi's `Application.init()`
 *  needs a real WebGL/canvas context this repo's test env doesn't provide
 *  (see WordSprite.test.ts/reticle.test.ts: existing Pixi-adjacent tests
 *  stay at the pure-function level for the same reason). The HUD side of the
 *  same invariant (score/wave/lives/buffer) IS reachable through real
 *  rendering — covered by Hud.test.tsx's "presence survives every effects
 *  level" cases instead. */

function parse(relPath: string): { source: ts.SourceFile; text: string } {
  const filePath = join(process.cwd(), relPath);
  const text = readFileSync(filePath, 'utf8');
  return { source: ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true), text };
}

/** True if `node` sits lexically inside an `if (...)` whose condition text
 *  mentions `token` (e.g. an outer `if (this.glowAlpha > 0) { ... }`). */
function isGatedBy(node: ts.Node, token: string): boolean {
  for (let current: ts.Node | undefined = node.parent; current; current = current.parent) {
    if (ts.isIfStatement(current) && current.expression.getText().includes(token)) return true;
  }
  return false;
}

/** Finds every expression statement in `source` whose exact rendered text
 *  equals `statementText` (e.g. `'this.app.stage.addChild(floor);'`). */
function findStatements(source: ts.SourceFile, statementText: string): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isExpressionStatement(node) && node.getText() === statementText) found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The tokens an `if` may not test around a state statement. The default pair
 *  covers the floor, deadline and target; a statement that has a wider set of
 *  decoration knobs beside it (the lapse reveal) passes its own list. */
const DECORATION_GATES = ['glowAlpha', 'haloAlpha'];

function assertNeverGated(source: ts.SourceFile, statementText: string, gates: string[] = DECORATION_GATES): void {
  const matches = findStatements(source, statementText);
  expect(matches.length, `expected to find \`${statementText}\` in the source`).toBeGreaterThan(0);
  for (const node of matches) {
    for (const gate of gates) {
      expect(isGatedBy(node, gate), `\`${statementText}\` must not be gated on ${gate}`).toBe(false);
    }
  }
}

describe('presence is never gated on a decoration alpha (spec §7)', () => {
  it('PixiStage mounts the floor and the deadline unconditionally', () => {
    const { source } = parse('src/render/PixiStage.ts');
    assertNeverGated(source, 'this.app.stage.addChild(floor);');
    assertNeverGated(source, 'this.app.stage.addChild(deadline);');
  });

  /** The miss reveal is state (lapse spec §6.2): the answer, and for a lapse
   *  the YOU HAD THIS tag, must reach the player at every effects level. The
   *  lit glyph copy beside it IS decoration and sits inside a haloAlpha gate;
   *  the reveal call must stay outside that gate and any flicker or effects
   *  one. */
  it('PixiStage.playMiss spawns the reveal unconditionally', () => {
    const { source } = parse('src/render/PixiStage.ts');
    assertNeverGated(
      source,
      'this.spawnReveal(word, revealLayout(word.card, word.light, wordPx), wordPx);',
      [...DECORATION_GATES, 'flicker', 'effects'],
    );
  });

  it('WordSprite mounts the target reticle brackets unconditionally', () => {
    const { source } = parse('src/render/WordSprite.ts');
    assertNeverGated(source, 'this.view.addChild(brackets);');
  });

  /** The underline is the second of the target's two channels (spec §9.4:
   *  brackets carry shape, the underline carries colour), so gating it on a
   *  decoration alpha would silently reduce the target to colour-only
   *  signalling — the exact defect §9.4 exists to prevent. It mounts inside
   *  the async texture-load `.then()`, so its statement text is `view.…`
   *  (the closure's captured local) rather than `this.view.…`. */
  it('WordSprite mounts the target underline unconditionally', () => {
    const { source } = parse('src/render/WordSprite.ts');
    assertNeverGated(source, 'view.addChild(underline);');
  });

  /** Listening mode's speaking ring is how a voice is put to a place on the
   *  field, so it is state: only its pulse may follow an effects level. */
  it('WordSprite mounts the speaking ring, and shows it, whatever the effects level', () => {
    const { source } = parse('src/render/WordSprite.ts');
    const gates = [...DECORATION_GATES, 'flicker', 'effects', 'bleed'];
    assertNeverGated(source, 'this.view.addChild(this.speakingRing);', gates);
    assertNeverGated(source, 'this.speakingRing.visible = speaking;', gates);
  });

  // Sanity check on the test itself: applyFloorGlow's *filter* assignment
  // legitimately IS gated on glowAlpha (spec §7: "Full glow" / "Reduced
  // glow" / "Flat, no glow" all still render the stroke, just with a
  // different filter). If this ever stopped being true the fixture premise
  // above (there's a real glowAlpha branch nearby, distinct from the
  // presence statements) would be false, and the "unconditional" assertions
  // above would be vacuous rather than meaningful.
  it('the floor glow filter itself IS gated on glowAlpha (control case)', () => {
    const { text } = parse('src/render/PixiStage.ts');
    expect(text).toMatch(/glowAlpha > 0\s*\?/);
  });
});

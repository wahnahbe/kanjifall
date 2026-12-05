// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Card, EngineSnapshot } from '../../engine/types';
import { GameScreen } from '../screens/GameScreen';

const playing: EngineSnapshot = {
  status: 'playing', mode: 'reading', score: 0, lives: 3, wave: 2, combo: 0, maxCombo: 0,
  kills: 0, wrongSubmits: 0, bufferKana: '', bufferRomaji: '', lockedIds: [], missed: [], timeMs: 0,
  maxWaves: 0, cleared: false,
};
const neko: Card = { id: 'neko', kanji: '猫', kana: ['ねこ'], gloss: 'cat', pos: 'n', jlpt: 5, source: 'jlpt' };

describe('GameScreen: answer flanks', () => {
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
});

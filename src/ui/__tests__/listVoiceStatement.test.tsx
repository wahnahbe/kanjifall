// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIST_VOICE_COMMAND } from '../../listVoiceLine';
import { ImportScreen } from '../screens/ImportScreen';
import { SetupScreen } from '../screens/SetupScreen';

/** Where the game says whether a list is spoken: under the list chosen on
 *  the setup screen, and under a preview before it is saved. */

const noop = () => {};
const answer = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);

function stubFetch(routes: { lists?: unknown; preview?: unknown }) {
  vi.stubGlobal('fetch', vi.fn((url: string) => {
    const u = String(url);
    if (u === '/api/lists' && routes.lists !== undefined) return answer(routes.lists);
    if (u === '/api/lists/preview' && routes.preview !== undefined) return answer(routes.preview);
    if (u.includes('/api/plan')) return answer({ newCardIds: [], seenCards: [], runBudget: 0, tiers: [] });
    return Promise.reject(new Error(`unhandled fetch: ${u}`));
  }));
}
afterEach(() => vi.unstubAllGlobals());

const setup = (selected: { id: number; name: string } | null = null) => render(
  <SetupScreen loading={false} error={null} onBegin={noop} onBack={noop} onImport={noop} initialListSelection={selected} />,
);

describe('SetupScreen: the chosen list and its voice', () => {
  const LISTS = [
    { id: 3, name: 'leeches', cardCount: 12, updatedAt: 5, silent: 5 },
    { id: 4, name: 'spoken', cardCount: 8, updatedAt: 4, silent: 0 },
  ];

  it('says nothing while no list is chosen', async () => {
    stubFetch({ lists: LISTS });
    setup();
    await waitFor(() => expect(screen.getByTestId('pool-list-3')).toBeInTheDocument());
    expect(screen.queryByTestId('list-voice')).toBeNull();
  });

  it('counts the silent words of the chosen list and says how to give them a voice', async () => {
    stubFetch({ lists: LISTS });
    setup();
    await waitFor(() => expect(screen.getByTestId('pool-list-3')).toBeInTheDocument());
    await userEvent.click(screen.getByTestId('pool-list-3'));
    expect(screen.getByTestId('list-voice')).toHaveTextContent('5 of its 12 words have no voice yet.');
    expect(screen.getByTestId('list-voice')).toHaveTextContent(LIST_VOICE_COMMAND);
  });

  it('says a wholly spoken list is spoken, with no command', async () => {
    stubFetch({ lists: LISTS });
    setup({ id: 4, name: 'spoken' });
    await waitFor(() => expect(screen.getByTestId('list-voice')).toHaveTextContent('All 8 of its words have a voice.'));
    expect(screen.getByTestId('list-voice')).not.toHaveTextContent('npm');
  });

  it('is gone again when a JLPT pool is chosen', async () => {
    stubFetch({ lists: LISTS });
    setup({ id: 3, name: 'leeches' });
    await waitFor(() => expect(screen.getByTestId('list-voice')).toBeInTheDocument());
    await userEvent.click(screen.getByTestId('pool-n5'));
    expect(screen.queryByTestId('list-voice')).toBeNull();
  });

  it('claims nothing about a list whose silent words were not counted', async () => {
    stubFetch({ lists: [{ id: 3, name: 'old', cardCount: 2, updatedAt: 5 }] });
    setup({ id: 3, name: 'old' });
    await waitFor(() => expect(screen.getByTestId('pool-list-3')).toBeInTheDocument());
    expect(screen.queryByTestId('list-voice')).toBeNull();
  });
});

describe('ImportScreen: the preview and its voice', () => {
  const line = (n: number, status: string) => ({
    line: n, raw: 'x', status, cardId: `c-${n}`, display: { kanji: null, kana: 'x', gloss: 'x' },
  });
  const preview = async (body: unknown) => {
    stubFetch({ preview: body });
    render(<ImportScreen onSaved={noop} onBack={noop} />);
    await userEvent.type(screen.getByTestId('import-text'), 'x');
    await userEvent.click(screen.getByTestId('preview-button'));
    await waitFor(() => expect(screen.getByTestId('preview-table')).toBeInTheDocument());
  };

  it('says nothing before there is a preview', () => {
    stubFetch({});
    render(<ImportScreen onSaved={noop} onBack={noop} />);
    expect(screen.queryByTestId('import-voice')).toBeNull();
  });

  it('counts the words that would be silent, of the ones that would be saved', async () => {
    await preview({
      lines: [line(1, 'jlpt'), line(2, 'custom-new'), line(3, 'custom-new'), { line: 4, raw: 'y', status: 'error', error: 'no' }],
      summary: { total: 4, resolved: 1, customNew: 2, errors: 1, silent: 2 },
    });
    expect(screen.getByTestId('import-voice')).toHaveTextContent('2 of these 3 words have no voice yet.');
    expect(screen.getByTestId('import-voice')).toHaveTextContent(LIST_VOICE_COMMAND);
  });

  it('says so when every word is spoken', async () => {
    await preview({ lines: [line(1, 'jlpt'), line(2, 'jlpt')], summary: { total: 2, resolved: 2, customNew: 0, errors: 0, silent: 0 } });
    expect(screen.getByTestId('import-voice')).toHaveTextContent('All 2 of these words have a voice.');
  });

  it('says nothing of a preview with nothing to save', async () => {
    await preview({ lines: [{ line: 1, raw: 'y', status: 'error', error: 'no' }], summary: { total: 1, resolved: 0, customNew: 0, errors: 1, silent: 0 } });
    expect(screen.queryByTestId('import-voice')).toBeNull();
  });
});

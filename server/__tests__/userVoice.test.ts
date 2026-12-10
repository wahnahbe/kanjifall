import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listCardsResponseSchema, listSummarySchema, previewResponseSchema } from '../../src/shared/api';
import { borrowedClip, planListVoice } from '../../src/shared/listVoice';
import { buildApp } from '../app';
import { customCardId } from '../listImport';
import { makeTestDb } from '../testDb';
import { jlptClipIndex, listedCustomWords, userClips, userVoiceDir } from '../userVoice';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!();
  delete process.env.KOTOBA_VOICE;
});

/** A database, a folder for the player's clips, and the app over both. The
 *  folder is one of its own inside a temporary one, so a test can put a file
 *  beside it. */
function setup(options: { withFolder?: boolean } = {}) {
  const t = makeTestDb();
  cleanups.push(t.cleanup);
  const root = mkdtempSync(join(tmpdir(), 'kotoba-voice-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const voiceDir = join(root, 'voice');
  mkdirSync(voiceDir);
  const app = buildApp(t.handle, options.withFolder === false ? {} : { voiceDir });
  const post = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const clip = (id: string, bytes = 'OggS clip') => writeFileSync(join(voiceDir, `${id}.opus`), bytes);
  return { t, app, post, root, voiceDir, clip };
}

const KOMAINU = customCardId('狛犬', 'こまいぬ');
const PEKE = customCardId(null, 'ぺけぺけ');
const KIREI = customCardId(null, 'きれい');
const HASHI = customCardId(null, 'はし');
// 犬 is a JLPT card; きれい is 綺麗 in the data, written in kana; はし is
// both 橋 and 箸; the other two are in no data.
const LIST = '犬\n狛犬\tこまいぬ\tguardian dog\nきれい\tきれい\tpretty\nはし\tはし\tedge\nぺけぺけ,ぺけぺけ,test word';

describe('userVoiceDir', () => {
  it('is beside the database, unless KOTOBA_VOICE names another folder', () => {
    expect(userVoiceDir('data/kotoba.db')).toBe(join('data', 'voice'));
    process.env.KOTOBA_VOICE = '/somewhere/else';
    expect(userVoiceDir('data/kotoba.db')).toBe('/somewhere/else');
  });
});

describe('userClips', () => {
  it('lists the clips named by a custom card id and nothing else', () => {
    const { voiceDir, clip } = setup();
    clip(KOMAINU);
    clip('jm-1467640');
    clip('custom-nothex');
    writeFileSync(join(voiceDir, 'manifest.json'), '{}');
    writeFileSync(join(voiceDir, `${PEKE}.wav`), '');
    expect([...userClips(voiceDir)]).toEqual([KOMAINU]);
  });

  it('a folder that is not there, or was never named, has no clips', () => {
    const { root } = setup();
    expect(userClips(join(root, 'never-made')).size).toBe(0);
    expect(userClips(undefined).size).toBe(0);
  });
});

describe('the bundled data, through the reuse rule', () => {
  it('a JLPT word written in kana borrows its clip; an ambiguous reading does not', () => {
    const { t } = setup();
    const index = jlptClipIndex(t.handle.sqlite);
    const kirei = borrowedClip({ kanji: null, kana: ['きれい'] }, index);
    expect(kirei).toMatch(/^jm-\d+$/);
    const row = t.handle.sqlite.prepare('SELECT kanji, kana FROM cards WHERE id = ?').get(kirei) as { kanji: string; kana: string };
    expect(row.kanji).not.toBeNull();
    expect((JSON.parse(row.kana) as string[])[0]).toBe('きれい');
    expect(borrowedClip({ kanji: null, kana: ['はし'] }, index)).toBeNull();
    expect(borrowedClip({ kanji: '狛犬', kana: ['こまいぬ'] }, index)).toBeNull();
  });
});

describe('what a build finds in the database', () => {
  it('reads the custom cards of every list, and what it must render', async () => {
    const { t, post, clip, voiceDir } = setup();
    await post('/api/lists', { name: 'one', text: LIST });
    await post('/api/lists', { name: 'two', text: '狛犬\tこまいぬ\tguardian dog\n猫' });
    const listed = listedCustomWords(t.handle.sqlite);
    // No JLPT card among them, and 狛犬 once for each list it is in.
    expect(listed.map((w) => `${w.listId}:${w.id}`)).toEqual([`1:${KOMAINU}`, `1:${KIREI}`, `1:${HASHI}`, `1:${PEKE}`, `2:${KOMAINU}`]);
    expect(listed[0]).toMatchObject({ kanji: '狛犬', kana: ['こまいぬ'] });

    clip(PEKE);
    const plan = planListVoice(listed, jlptClipIndex(t.handle.sqlite), userClips(voiceDir));
    expect(plan.borrowed.map((b) => b.id)).toEqual([KIREI]);
    expect(plan.have.map((w) => w.id)).toEqual([PEKE]);
    expect(plan.missing.map((w) => w.id)).toEqual([KOMAINU, HASHI]);
    expect(plan.orphans).toEqual([]);
  });

  it('a deleted list leaves its clips as orphans, unless another list has the word', async () => {
    const { t, app, post, clip, voiceDir } = setup();
    await post('/api/lists', { name: 'one', text: LIST });
    await post('/api/lists', { name: 'two', text: '狛犬\tこまいぬ\tguardian dog\n提灯\tちょうちん\tlantern' });
    const lantern = customCardId('提灯', 'ちょうちん');
    for (const id of [KOMAINU, HASHI, PEKE, lantern]) clip(id);
    const plan = () => planListVoice(listedCustomWords(t.handle.sqlite), jlptClipIndex(t.handle.sqlite), userClips(voiceDir));
    expect(plan().orphans).toEqual([]);
    await app.request('/api/lists/2', { method: 'DELETE' });
    expect(plan().orphans).toEqual([lantern]);
    await app.request('/api/lists/1', { method: 'DELETE' });
    expect(plan().orphans).toEqual([HASHI, KOMAINU, PEKE, lantern].sort());
    expect(plan().missing).toEqual([]);
  });
});

describe('GET /api/lists/:id/cards', () => {
  it('says which clip says each custom card, and leaves a silent one without', async () => {
    const { app, post, clip } = setup();
    await post('/api/lists', { name: 'one', text: LIST });
    clip(KOMAINU);
    const body = listCardsResponseSchema.parse(await (await app.request('/api/lists/1/cards')).json());
    const voice = new Map(body.customCards.map((c) => [c.id, c.voice]));
    expect(voice.get(KOMAINU)).toBe(KOMAINU);
    expect(voice.get(KIREI)).toMatch(/^jm-\d+$/);
    expect(voice.get(HASHI)).toBeUndefined();
    expect(voice.get(PEKE)).toBeUndefined();
    expect(body.jlptCardIds).toHaveLength(1);
  });

  it('with no folder, only borrowed clips are said', async () => {
    const { app, post } = setup({ withFolder: false });
    await post('/api/lists', { name: 'one', text: LIST });
    const body = listCardsResponseSchema.parse(await (await app.request('/api/lists/1/cards')).json());
    expect(body.customCards.filter((c) => c.voice !== undefined).map((c) => c.id)).toEqual([KIREI]);
  });
});

describe('how many words of a list are silent', () => {
  it('GET /api/lists counts them per list, and a rendered clip is counted at once', async () => {
    const { app, post, clip } = setup();
    await post('/api/lists', { name: 'one', text: LIST });
    await post('/api/lists', { name: 'all jlpt', text: '犬\n猫' });
    const lists = async () => {
      const body = listSummarySchema.array().parse(await (await app.request('/api/lists')).json());
      return Object.fromEntries(body.map((l) => [l.name, `${l.silent}/${l.cardCount}`]));
    };
    expect(await lists()).toEqual({ one: '3/5', 'all jlpt': '0/2' });
    clip(KOMAINU);
    clip(PEKE);
    expect(await lists()).toEqual({ one: '1/5', 'all jlpt': '0/2' });
  });

  it('POST /api/lists/preview counts them among the lines that would be saved', async () => {
    const { post, clip } = setup();
    clip(PEKE);
    const res = await post('/api/lists/preview', { text: `${LIST}\nnot a word` });
    const body = previewResponseSchema.parse(await res.json());
    expect(body.summary).toMatchObject({ total: 6, errors: 1, silent: 2 });
  });
});

describe('GET /api/voice/:file', () => {
  it('serves a rendered clip as audio', async () => {
    const { app, clip } = setup();
    clip(KOMAINU, 'OggS the clip');
    const res = await app.request(`/api/voice/${KOMAINU}.opus`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/ogg');
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('OggS the clip');
  });

  it('answers 404 for a clip that was never rendered, and when there is no folder', async () => {
    const { app } = setup();
    expect((await app.request(`/api/voice/${KOMAINU}.opus`)).status).toBe(404);
    const bare = setup({ withFolder: false });
    expect((await bare.app.request(`/api/voice/${KOMAINU}.opus`)).status).toBe(404);
  });

  it('refuses every name that is not a custom card id and .opus, before looking for a file', async () => {
    const { app, root, voiceDir } = setup();
    // Real files a careless join would reach: one beside the folder, some in it.
    writeFileSync(join(root, 'secret.opus'), 'secret');
    writeFileSync(join(voiceDir, 'manifest.json'), 'secret');
    mkdirSync(join(voiceDir, 'sub'));
    for (const name of [
      '..%2Fsecret.opus', '%2e%2e%2fsecret.opus', '..%5Csecret.opus', '..%252Fsecret.opus',
      'manifest.json', 'jm-1467640.opus', 'custom-0123456789ab', 'custom-0123456789ab.opus.opus',
      'custom-0123456789AB.opus', 'custom-0123456789ab%00.opus', `${KOMAINU}.opus%2F..%2Fmanifest.json`, 'sub',
    ]) {
      const res = await app.request(`/api/voice/${name}`);
      expect(res.status, name).toBe(400);
      expect(await res.text(), name).not.toContain('secret');
    }
    // A path with real slashes is not this route at all.
    for (const path of [`/api/voice/sub/${KOMAINU}.opus`, '/api/voice/../secret.opus', '/api/voice/../../etc/passwd']) {
      const res = await app.request(path);
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).not.toContain('secret');
    }
  });
});

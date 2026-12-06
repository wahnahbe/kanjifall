import { afterEach, describe, expect, it } from 'vitest';
import { DATABASE_ID_HEADER } from '../../src/shared/api';
import { buildApp } from '../app';
import { DbOpenError } from '../db/connect';
import { refusal } from '../localOnly';
import { makeTestDb } from '../testDb';

describe('refusal', () => {
  it.each([
    ['the single-process server', 'localhost:8790', undefined],
    ['its own page posting', 'localhost:8790', 'http://localhost:8790'],
    // Vite's proxy re-addresses the request to the API's port; the page is Vite's.
    ['the dev client through the proxy', 'localhost:8790', 'http://localhost:5173'],
    ['the loopback address', '127.0.0.1:8790', 'http://127.0.0.1:8790'],
    ['the IPv6 loopback address', '[::1]:8790', 'http://[::1]:8790'],
    ['the same computer named two ways', 'localhost:8790', 'http://127.0.0.1:8790'],
    ['no port', 'localhost', 'http://localhost'],
    ['a name in capitals', 'LOCALHOST:8790', 'http://LOCALHOST:8790'],
  ])('answers %s', (_name, host, origin) => {
    expect(refusal(host, origin)).toBeNull();
  });

  it.each([
    ['a rebound domain', 'evil.example:8790', undefined],
    ['a rebound domain, with its matching origin', 'evil.example:8790', 'http://evil.example:8790'],
    ['a rebound domain, claiming a local page', 'evil.example:8790', 'http://localhost:8790'],
    ['a name that only starts like localhost', 'localhost.evil.example:8790', undefined],
    ['a name that only ends like localhost', 'evil.localhost:8790', undefined],
    ['a LAN address', '192.168.1.20:8790', undefined],
    ['every address', '0.0.0.0:8790', undefined],
    ['an empty Host', '', undefined],
    ['a Host with a user in it', 'localhost@evil.example', undefined],
    ['a Host with a path in it', 'evil.example/localhost', undefined],
  ])('refuses %s, by where it is addressed', (_name, host, origin) => {
    expect(refusal(host, origin)).toMatch(/addressed to localhost/);
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['another site on the same port', 'http://evil.example:8790'],
    ['a site that only starts like localhost', 'http://localhost.evil.example'],
    ['a site that only ends like localhost', 'http://evil.localhost:8790'],
    ['a site with localhost as its user', 'http://localhost@evil.example'],
    ['a LAN page', 'http://192.168.1.20:5173'],
    ['a sandboxed or file:// page', 'null'],
    ['an empty Origin', ''],
    ['a browser extension', 'chrome-extension://abcdefghijklmnop'],
  ])('refuses %s, by the page it came from', (_name, origin) => {
    expect(refusal('localhost:8790', origin)).toMatch(/served from this computer/);
  });
});

describe('the app, to a request from somewhere else', () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  function app() {
    const t = makeTestDb();
    cleanup = t.cleanup;
    return { app: buildApp(t.handle), t };
  }

  const REBOUND = { Host: 'evil.example:8790' };
  const CROSS_SITE = { Host: 'localhost:8790', Origin: 'https://evil.example' };

  it('does not take a write a browser sends without asking first', async () => {
    const { app: a, t } = app();
    const res = await a.request('/api/lists', {
      method: 'POST',
      headers: { ...CROSS_SITE, 'Content-Type': 'text/plain' },
      body: JSON.stringify({ name: 'planted', text: 'ねこ' }),
    });
    expect(res.status).toBe(403);
    expect(t.handle.sqlite.prepare('SELECT COUNT(*) AS n FROM lists').get()).toEqual({ n: 0 });
  });

  it.each([
    ['GET', '/api/profile'],
    ['GET', '/api/stats/overview'],
    ['GET', '/api/lists'],
    ['PUT', '/api/profile'],
    ['DELETE', '/api/lists/1'],
    ['GET', '/api/nope'],
    ['GET', '/'],
  ])('answers 403 to %s %s addressed to a rebound domain', async (method, path) => {
    const res = await app().app.request(path, { method, headers: REBOUND });
    expect(res.status).toBe(403);
  });

  it('says nothing about the database when it refuses', async () => {
    const res = await app().app.request('/api/health', { headers: REBOUND });
    expect(res.headers.get(DATABASE_ID_HEADER)).toBeNull();
    expect(Object.keys((await res.json()) as object)).toEqual(['error']);
  });

  it('does not give the database path when the database could not be opened', async () => {
    const broken = buildApp(new DbOpenError('/home/someone/kotoba.db', new Error('locked')));
    const res = await broken.request('/api/health', { headers: REBOUND });
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain('someone');
  });

  it('still answers its own page', async () => {
    const { app: a } = app();
    const own = { Host: 'localhost:8790', Origin: 'http://localhost:8790' };
    expect((await a.request('/api/health', { headers: own })).status).toBe(200);
    const saved = await a.request('/api/lists', {
      method: 'POST',
      headers: { ...own, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'mine', text: 'ねこ' }),
    });
    expect(saved.status).toBe(200);
  });

  it('still answers the dev client, whose proxy re-addresses to the API port', async () => {
    const dev = { Host: 'localhost:8790', Origin: 'http://localhost:5173' };
    const res = await app().app.request('/api/profile', {
      method: 'PUT',
      headers: { ...dev, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetLevel: 3, examDate: '2027-01-15', dailyWordGoal: 35 }),
    });
    expect(res.status).toBe(200);
  });
});

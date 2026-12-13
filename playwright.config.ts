import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  // Spec files run in parallel, and Playwright's default is one worker per
  // file up to half the cores. Every page software-renders a Pixi canvas, and
  // the engine counts a slow frame as at most 100ms of game time
  // (GameEngine.tick), so with five browsers at once a 16-second wave took
  // over 50 and timeouts tuned for two files were reached. Two is what the
  // suite ran at while it had two spec files.
  workers: 2,
  use: { baseURL: 'http://localhost:5183' },
  // 'setup' runs first and alone, once the web server is up: it raises the
  // e2e database's daily goal of new words so the specs cannot spend it
  // between them (e2e/budget.setup.ts has the arithmetic). Every spec waits
  // for it, also when a single spec file is run by name.
  //
  // Every spec starts with the first-run question answered Yes (kana phase 1
  // design §10): the e2e database starts with no runs, so the title would
  // otherwise ask "Can you read hiragana?" over whatever a spec came to test.
  // The settings stored are the defaults plus that answer. kana.spec.ts,
  // which tests the question, starts from empty storage instead.
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts$/ },
    { name: 'specs', dependencies: ['setup'], use: { storageState: 'e2e/kana-answered.storage.json' } },
  ],
  webServer: {
    // dev:e2e hardcodes the client port (5183) and points the API at a
    // dedicated e2e DB — unlike `npm run dev -- --port ...`, whose args the
    // concurrently-wrapped `dev` script silently swallows.
    command: 'npm run dev:e2e',
    url: 'http://localhost:5183',
    reuseExistingServer: false,
    timeout: 120_000, // two processes (vite + tsx server) booting, plus DB migrate/seed
  },
});

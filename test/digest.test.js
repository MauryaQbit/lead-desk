import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startTestServer } from './helpers.js';

const root = fileURLToPath(new URL('..', import.meta.url));

// 2026-01-02 09:00 IST, i.e. 03:30 UTC. The digest should cover 2026-01-01 IST.
const DIGEST_NOW = '2026-01-02T03:30:00.000Z';

test('digest window starts at IST midnight when the server runs in UTC', () => {
  const digestUrl = pathToFileURL(join(root, 'server/lib/digest.js')).href;
  const script = `
    import { digestWindow } from ${JSON.stringify(digestUrl)};
    const w = digestWindow(new Date('${DIGEST_NOW}'));
    console.log(JSON.stringify({ ymd: w.ymd, start: w.start.toISOString(), end: w.end.toISOString() }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root,
    env: { ...process.env, TZ: 'UTC' },
    encoding: 'utf8',
  });
  const w = JSON.parse(out.trim().split('\n').at(-1));

  assert.equal(w.ymd, '2026-01-01');
  // 2026-01-01T00:00:00+05:30 as an absolute instant.
  assert.equal(w.start, '2025-12-31T18:30:00.000Z');
  // 2026-01-01T23:59:59.999+05:30 as an absolute instant.
  assert.equal(w.end, '2026-01-01T18:29:59.999Z');
});

test('morning digest includes a lead from 01:00 IST on the reporting day', async () => {
  const t = await startTestServer({ clock: () => new Date(DIGEST_NOW) });
  const insert = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  // 2026-01-01 01:00 IST
  insert.run('Late Night', 'late@mail.example', 'Hi', 'sales', '2025-12-31T19:30:00.000Z');
  // 2026-01-01 12:00 IST
  insert.run('Midday', 'mid@mail.example', 'Hi', 'sales', '2026-01-01T06:30:00.000Z');
  // 2026-01-02 01:00 IST — belongs to the next day's digest, not this one.
  insert.run('Next Day', 'next@mail.example', 'Hi', 'sales', '2026-01-01T19:30:00.000Z');

  try {
    const res = await t.request('/api/internal/digest', { method: 'POST' });
    assert.equal(res.status, 200);
    assert.equal(res.body.date, '2026-01-01');
    assert.deepEqual(
      res.body.leads.map((l) => l.name),
      ['Late Night', 'Midday'],
    );
  } finally {
    await t.close();
  }
});

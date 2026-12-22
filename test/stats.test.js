import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { createApp } from '../server/app.js';
import { createMailer } from '../server/lib/mailer.js';

// Starts a second, independent app instance (like another Lambda copy)
// backed by the same database.
async function startSecondInstance(db, { clock } = {}) {
  const app = createApp({ db, mailer: createMailer(db, { delayMs: 5 }), clock });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    async stats() {
      const res = await fetch(base + '/api/stats');
      return res.json();
    },
    close: () => new Promise((r) => server.close(r)),
  };
}

function insertLead(db, name, createdAt) {
  db.prepare('INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)').run(
    name,
    `${name.toLowerCase()}@mail.example`,
    'Hi',
    'sales',
    createdAt,
  );
}

test('stats counts leads already in the database on a fresh instance', async () => {
  const t = await startTestServer();
  const second = await startSecondInstance(t.db);
  try {
    // A lead created through another instance / process: it is in the DB,
    // but this instance's memory has never seen a POST.
    insertLead(t.db, 'Existing', new Date().toISOString());

    assert.deepEqual((await t.request('/api/stats')).body, { leadsToday: 1 });
    assert.deepEqual(await second.stats(), { leadsToday: 1 });
  } finally {
    await second.close();
    await t.close();
  }
});

test('stats counts only leads from today in IST', async () => {
  // 2026-01-02 09:00 IST
  const clock = () => new Date('2026-01-02T03:30:00.000Z');
  const t = await startTestServer({ clock });
  try {
    insertLead(t.db, 'EarlyToday', '2026-01-01T19:30:00.000Z'); // 2026-01-02 01:00 IST
    insertLead(t.db, 'MorningToday', '2026-01-02T02:30:00.000Z'); // 2026-01-02 08:00 IST
    insertLead(t.db, 'Yesterday', '2026-01-01T06:30:00.000Z'); // 2026-01-01 12:00 IST

    assert.deepEqual((await t.request('/api/stats')).body, { leadsToday: 2 });
  } finally {
    await t.close();
  }
});

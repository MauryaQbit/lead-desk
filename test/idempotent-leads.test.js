import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTestServer } from './helpers.js';
import { openDb, migrate } from '../server/db.js';

const payload = {
  name: 'Test Person',
  email: 'test@mail.example',
  message: 'Hello',
  team: 'sales',
};

function count(t, table) {
  return t.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
}

test('repeated submission_id returns the same lead and sends one thank-you email', async () => {
  const t = await startTestServer();
  try {
    const first = await t.request('/api/leads', {
      method: 'POST',
      body: { ...payload, submission_id: 'sub-1' },
    });
    const second = await t.request('/api/leads', {
      method: 'POST',
      body: { ...payload, submission_id: 'sub-1' },
    });

    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.equal(second.body.id, first.body.id);
    assert.equal(count(t, 'leads'), 1);
    assert.equal(count(t, 'outbox'), 1);

    // A different submission_id is a genuinely new enquiry.
    const third = await t.request('/api/leads', {
      method: 'POST',
      body: { ...payload, submission_id: 'sub-2' },
    });
    assert.equal(third.status, 201);
    assert.notEqual(third.body.id, first.body.id);
    assert.equal(count(t, 'leads'), 2);
    assert.equal(count(t, 'outbox'), 2);
  } finally {
    await t.close();
  }
});

test('concurrent duplicate submissions still create one lead and one email', async () => {
  const t = await startTestServer();
  try {
    const body = { ...payload, submission_id: 'sub-concurrent' };
    const [a, b] = await Promise.all([
      t.request('/api/leads', { method: 'POST', body }),
      t.request('/api/leads', { method: 'POST', body }),
    ]);

    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.equal(a.body.id, b.body.id);
    assert.equal(count(t, 'leads'), 1);
    assert.equal(count(t, 'outbox'), 1);
  } finally {
    await t.close();
  }
});

test('submission migration applies on a database that already contains duplicates', () => {
  const migrationsDir = fileURLToPath(new URL('../server/migrations/', import.meta.url));
  const staging = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  const db = openDb(':memory:');
  try {
    for (const file of ['001_init.sql', '002_notes.sql', '003_notes_content.sql', '004_fix_notes_content.sql']) {
      copyFileSync(join(migrationsDir, file), join(staging, file));
    }
    migrate(db, staging);

    const insert = db.prepare(
      'INSERT INTO leads (name, email, message, team, submission_id) VALUES (?, ?, ?, ?, ?)',
    );
    const first = Number(insert.run('First', 'first@mail.example', 'Hi', 'sales', 'dup').lastInsertRowid);
    const later = Number(insert.run('Later', 'later@mail.example', 'Hi', 'sales', 'dup').lastInsertRowid);
    insert.run('No Id One', 'noid1@mail.example', 'Hi', 'sales', null);
    insert.run('No Id Two', 'noid2@mail.example', 'Hi', 'sales', null);
    insert.run('Unique', 'unique@mail.example', 'Hi', 'sales', 'unique');

    const ran = migrate(db);
    assert.ok(ran.some((name) => name.startsWith('005')), `expected 005 to run, ran: ${ran.join(', ')}`);

    const byId = (id) => db.prepare('SELECT submission_id FROM leads WHERE id = ?').get(id).submission_id;
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 5);
    assert.equal(byId(first), 'dup');
    assert.equal(byId(later), null);
    assert.equal(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_leads_submission_id'").get()?.name,
      'idx_leads_submission_id',
    );
  } finally {
    db.close();
    rmSync(staging, { recursive: true, force: true });
  }
});

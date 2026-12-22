import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('leads list uses a constant number of queries and keeps owner/notes fields', async () => {
  const t = await startTestServer();
  try {
    addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
    addUser(t.db, { id: 2, role: 'member', team: 'sales' });

    const insertLead = t.db.prepare(
      'INSERT INTO leads (name, email, message, team, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const insertNote = t.db.prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)');
    const base = Date.parse('2026-01-01T00:00:00.000Z');
    for (let i = 0; i < 50; i++) {
      const createdAt = new Date(base + i * 60_000).toISOString();
      const { lastInsertRowid } = insertLead.run(
        `Lead ${i}`,
        `lead${i}@mail.example`,
        'Hi',
        'sales',
        i % 2 === 0 ? 2 : null,
        createdAt,
      );
      for (let n = 0; n < i % 3; n++) {
        insertNote.run(lastInsertRowid, 2, `Note ${n}`, `Note ${n}`);
      }
    }

    // Count every prepared statement the request handler runs.
    const originalPrepare = t.db.prepare.bind(t.db);
    let prepareCalls = 0;
    t.db.prepare = (...args) => {
      prepareCalls += 1;
      return originalPrepare(...args);
    };

    const res = await t.request('/api/leads', { userId: 1 });

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 50);
    // 1 query to load the signed-in user + 1 query for the list.
    // The old per-lead owner/notes lookups would add 2 queries per lead.
    assert.ok(prepareCalls <= 2, `expected at most 2 queries, got ${prepareCalls}`);

    const byName = new Map(res.body.map((lead) => [lead.name, lead]));
    assert.equal(byName.get('Lead 0').owner_name, 'User 2');
    assert.equal(byName.get('Lead 0').notes_count, 0);
    assert.equal(byName.get('Lead 1').owner_name, null);
    assert.equal(byName.get('Lead 1').notes_count, 1);
    assert.equal(byName.get('Lead 2').owner_name, 'User 2');
    assert.equal(byName.get('Lead 2').notes_count, 2);
    assert.equal(byName.get('Lead 3').notes_count, 0);
  } finally {
    await t.close();
  }
});

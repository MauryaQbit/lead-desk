import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, migrate } from '../server/db.js';

const migrationsDir = fileURLToPath(new URL('../server/migrations/', import.meta.url));

test('pending migrations repair notes left empty by migration 003', () => {
  // Stage the production history: apply 001-002, create a note the way
  // notes existed then (body only), then apply the buggy 003.
  const staging = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  const db = openDb(':memory:');
  try {
    for (const file of ['001_init.sql', '002_notes.sql']) {
      copyFileSync(join(migrationsDir, file), join(staging, file));
    }
    migrate(db, staging);

    db.prepare(
      "INSERT INTO users (id, name, email, role, team) VALUES (1, 'User 1', 'user1@test.example', 'admin', 'sales')",
    ).run();
    const leadId = Number(
      db
        .prepare(
          "INSERT INTO leads (name, email, message, team) VALUES ('Lead', 'lead@mail.example', 'Hi', 'sales')",
        )
        .run().lastInsertRowid,
    );
    const oldNoteId = Number(
      db.prepare('INSERT INTO notes (lead_id, author_id, body) VALUES (?, 1, ?)').run(leadId, 'Called, waiting on a reply.')
        .lastInsertRowid,
    );

    copyFileSync(join(migrationsDir, '003_notes_content.sql'), join(staging, '003_notes_content.sql'));
    migrate(db, staging);

    // A note written after 003, with real content, must not be overwritten.
    db.prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, 1, ?, ?)').run(
      leadId,
      'Original body',
      'Edited content',
    );

    // Sanity check on the staged production state: 003 left content empty.
    assert.equal(db.prepare('SELECT content FROM notes WHERE id = ?').get(oldNoteId).content, null);

    // Now apply whatever migrations are pending in the real migrations dir.
    const ran = migrate(db);
    assert.ok(ran.length > 0, 'expected a repair migration to run');

    assert.equal(
      db.prepare('SELECT content FROM notes WHERE id = ?').get(oldNoteId).content,
      'Called, waiting on a reply.',
    );
    assert.equal(
      db.prepare("SELECT content FROM notes WHERE body = 'Original body'").get().content,
      'Edited content',
    );
  } finally {
    db.close();
    rmSync(staging, { recursive: true, force: true });
  }
});

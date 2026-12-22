import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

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

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';
import { leadScope } from '../server/lib/access.js';

// Users: 1 admin/sales, 2 manager/sales, 3 manager/accounts,
//        4 member/sales, 5 member/accounts
async function setup() {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 3, role: 'manager', team: 'accounts' });
  addUser(t.db, { id: 4, role: 'member', team: 'sales' });
  addUser(t.db, { id: 5, role: 'member', team: 'accounts' });

  const insert = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id) VALUES (?, ?, ?, ?, ?)',
  );
  const ids = {};
  ids.salesMine = Number(insert.run('Sales Mine', 'mine@mail.example', 'Hi', 'sales', 4).lastInsertRowid);
  ids.salesUnassigned = Number(insert.run('Sales Open', 'open@mail.example', 'Hi', 'sales', null).lastInsertRowid);
  ids.salesOtherOwner = Number(insert.run('Sales Theirs', 'theirs@mail.example', 'Hi', 'sales', 2).lastInsertRowid);
  ids.accountsMine = Number(insert.run('Accounts Mine', 'acct@mail.example', 'Hi', 'accounts', 5).lastInsertRowid);
  ids.accountsOpen = Number(insert.run('Accounts Open', 'acctopen@mail.example', 'Hi', 'accounts', null).lastInsertRowid);
  return { t, ids };
}

async function listedNames(t, userId) {
  const res = await t.request('/api/leads', { userId });
  assert.equal(res.status, 200);
  return res.body.map((l) => l.name).sort();
}

test('list: admin sees all, managers see only their team, members only own or unassigned', async () => {
  const { t } = await setup();
  try {
    assert.deepEqual(await listedNames(t, 1), [
      'Accounts Mine',
      'Accounts Open',
      'Sales Mine',
      'Sales Open',
      'Sales Theirs',
    ]);
    assert.deepEqual(await listedNames(t, 2), ['Sales Mine', 'Sales Open', 'Sales Theirs']);
    assert.deepEqual(await listedNames(t, 3), ['Accounts Mine', 'Accounts Open']);
    assert.deepEqual(await listedNames(t, 4), ['Sales Mine', 'Sales Open']);
    assert.deepEqual(await listedNames(t, 5), ['Accounts Mine', 'Accounts Open']);
  } finally {
    await t.close();
  }
});

test('detail: out-of-scope leads return 404', async () => {
  const { t, ids } = await setup();
  try {
    // Sales manager cannot open an accounts lead; admin can.
    assert.equal((await t.request(`/api/leads/${ids.accountsMine}`, { userId: 2 })).status, 404);
    assert.equal((await t.request(`/api/leads/${ids.accountsMine}`, { userId: 1 })).status, 200);
    // Accounts manager cannot open a sales lead.
    assert.equal((await t.request(`/api/leads/${ids.salesMine}`, { userId: 3 })).status, 404);
    // Member cannot open a lead assigned to someone else on their own team.
    assert.equal((await t.request(`/api/leads/${ids.salesOtherOwner}`, { userId: 4 })).status, 404);
    // Member can open their own and unassigned team leads.
    assert.equal((await t.request(`/api/leads/${ids.salesMine}`, { userId: 4 })).status, 200);
    assert.equal((await t.request(`/api/leads/${ids.salesUnassigned}`, { userId: 4 })).status, 200);
  } finally {
    await t.close();
  }
});

test('notes: out-of-scope leads cannot be annotated', async () => {
  const { t, ids } = await setup();
  try {
    const denied = await t.request(`/api/leads/${ids.accountsMine}/notes`, {
      method: 'POST',
      userId: 2,
      body: { text: 'Should not be saved' },
    });
    assert.equal(denied.status, 404);
    assert.equal(
      t.db.prepare('SELECT COUNT(*) AS n FROM notes WHERE lead_id = ?').get(ids.accountsMine).n,
      0,
    );

    const allowed = await t.request(`/api/leads/${ids.salesMine}/notes`, {
      method: 'POST',
      userId: 2,
      body: { text: 'Called the customer' },
    });
    assert.equal(allowed.status, 201);
  } finally {
    await t.close();
  }
});

test('unknown roles fail closed instead of falling through to member scope', () => {
  assert.deepEqual(leadScope({ id: 9, role: 'auditor', team: 'sales' }), { where: '1 = 0', params: [] });
});

import express from 'express';
import { createMailer } from './lib/mailer.js';
import { leadScope } from './lib/access.js';
import { runDigest, istDayWindow } from './lib/digest.js';

const TEAMS = ['sales', 'accounts'];

export function createApp({ db, mailer = createMailer(db), clock = () => new Date() } = {}) {
  const app = express();
  app.use(express.json());

  function currentUser(req) {
    const id = Number(req.get('x-user-id'));
    if (!id) return null;
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id) ?? null;
  }

  function requireUser(req, res, next) {
    const user = currentUser(req);
    if (!user) return res.status(401).json({ error: 'Not signed in' });
    req.user = user;
    next();
  }

  // The lead with this id, but only if it is inside the user's scope.
  // Out-of-scope leads look exactly like missing ones (404 below), so
  // knowing an id is not enough to read or annotate someone else's lead.
  function visibleLead(req, leadId) {
    const scope = leadScope(req.user);
    return (
      db
        .prepare(`SELECT leads.* FROM leads WHERE leads.id = ? AND (${scope.where})`)
        .get(leadId, ...scope.params) ?? null
    );
  }

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/users', (req, res) => {
    res.json(db.prepare('SELECT id, name, role, team FROM users ORDER BY id').all());
  });

  // Public enquiry form.
  app.post('/api/leads', async (req, res) => {
    const { name, email, phone, message, team, submission_id } = req.body ?? {};
    if (!name?.trim() || !email?.includes('@') || !message?.trim()) {
      return res.status(400).json({ error: 'Name, a valid email and a message are required' });
    }
    const leadTeam = TEAMS.includes(team) ? team : 'sales';

    // The form reuses one submission_id per attempt (it only mints a new
    // one after a successful send), so a double tap or a retry on a slow
    // connection arrives with an id we have already stored. Treat that
    // as the same submission instead of storing and emailing twice.
    const trimmedSubmissionId = submission_id == null ? null : String(submission_id).trim();
    const submissionId = trimmedSubmissionId ? trimmedSubmissionId : null;

    const findBySubmissionId = () =>
      submissionId
        ? db.prepare('SELECT id FROM leads WHERE submission_id = ?').get(submissionId)
        : null;

    const existing = findBySubmissionId();
    if (existing) {
      return res.status(201).json({ id: Number(existing.id) });
    }

    // Insert before sending the thank-you email, and let the unique index
    // on submission_id be the final guard: if two identical requests race
    // past the check above, one insert wins and the loser falls through
    // the catch with the winner's id and sends no second email.
    let result;
    try {
      result = db
        .prepare('INSERT INTO leads (name, email, phone, message, team, submission_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(name.trim(), email.trim(), phone ?? null, message.trim(), leadTeam, submissionId);
    } catch (err) {
      const winner = findBySubmissionId();
      if (!winner) throw err;
      return res.status(201).json({ id: Number(winner.id) });
    }

    await mailer.send({
      to: email,
      subject: 'Thanks for your enquiry',
      body: `Hi ${name.trim()}, thanks for getting in touch. Our ${leadTeam} team will reply shortly.`,
    });

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  app.get('/api/stats', (req, res) => {
    // Count from the database for today (IST) instead of keeping a
    // per-process counter: Lambda runs many copies, and a fresh or
    // thawed copy would otherwise restart at zero.
    const { start, end } = istDayWindow(clock());
    const { count } = db
      .prepare('SELECT COUNT(*) AS count FROM leads WHERE created_at >= ? AND created_at <= ?')
      .get(start.toISOString(), end.toISOString());
    res.json({ leadsToday: count });
  });

  app.get('/api/leads', requireUser, (req, res) => {
    const scope = leadScope(req.user);
    // One query for the whole list: join the owner and aggregate the
    // notes counts up front instead of querying per lead (N+1), which
    // costs a network round trip each against the hosted database.
    const rows = db
      .prepare(
        `SELECT leads.*, users.name AS owner_name, COALESCE(notes_agg.notes_count, 0) AS notes_count
         FROM leads
         LEFT JOIN users ON users.id = leads.owner_id
         LEFT JOIN (
           SELECT lead_id, COUNT(*) AS notes_count FROM notes GROUP BY lead_id
         ) AS notes_agg ON notes_agg.lead_id = leads.id
         WHERE ${scope.where}
         ORDER BY leads.created_at DESC`,
      )
      .all(...scope.params);

    res.json(rows);
  });

  app.get('/api/leads/:id', requireUser, (req, res) => {
    const lead = visibleLead(req, Number(req.params.id));
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const notes = db
      .prepare(
        `SELECT notes.id, notes.content AS text, notes.created_at, users.name AS author
         FROM notes JOIN users ON users.id = notes.author_id
         WHERE notes.lead_id = ? ORDER BY notes.created_at`,
      )
      .all(lead.id);

    res.json({ ...lead, notes });
  });

  app.post('/api/leads/:id/notes', requireUser, (req, res) => {
    const text = req.body?.text?.trim();
    if (!text) return res.status(400).json({ error: 'Note text is required' });
    const lead = visibleLead(req, Number(req.params.id));
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const result = db
      .prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)')
      .run(lead.id, req.user.id, text, text);
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  // Called by the scheduler every morning at 9:00 AM IST.
  app.post('/api/internal/digest', async (req, res) => {
    res.json(await runDigest(db, mailer, clock()));
  });

  return app;
}

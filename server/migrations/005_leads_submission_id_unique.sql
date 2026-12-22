-- One submission_id may be stored once. SQLite treats NULLs as distinct,
-- so legacy leads without a submission_id are unaffected.
CREATE UNIQUE INDEX idx_leads_submission_id ON leads (submission_id);

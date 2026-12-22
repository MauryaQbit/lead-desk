-- Clear submission_id on later duplicates (earliest lead keeps it) so the
-- index can build on databases where the duplicate bug already ran.
UPDATE leads
SET submission_id = NULL
WHERE submission_id IS NOT NULL
  AND id NOT IN (
    SELECT MIN(id)
    FROM leads
    WHERE submission_id IS NOT NULL
    GROUP BY submission_id
  );

CREATE UNIQUE INDEX idx_leads_submission_id
ON leads (submission_id)
WHERE submission_id IS NOT NULL;

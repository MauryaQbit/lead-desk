-- Keep the earliest lead per submission_id and clear the id on later
-- duplicates, so the index can be built on databases where the duplicate
-- bug already created rows. The leads themselves are preserved.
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

-- Repair notes left empty by 003_notes_content.sql, whose UPDATE used
-- `WHERE content IS NOT NULL` on the just-added column (all NULL, so it
-- matched no rows). 003 has already run in production and the runner
-- skips applied migrations, so the repair has to be a new migration.
-- Only rows that never got content are filled; existing content is kept.
UPDATE notes SET content = body WHERE content IS NULL AND body IS NOT NULL;

-- Repair notes left empty by 003, whose UPDATE ran only WHERE content IS
-- NOT NULL on the just-added column and matched no rows. 003 is already
-- applied in production, so the repair is a new migration.
UPDATE notes SET content = body WHERE content IS NULL AND body IS NOT NULL;

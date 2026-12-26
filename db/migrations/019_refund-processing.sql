-- Up Migration
-- Sales records a return, an admin approves it, then accounts pays it out.
ALTER TABLE returns ADD COLUMN paid_by uuid REFERENCES users(id) ON DELETE SET NULL, ADD COLUMN paid_at timestamptz;
ALTER TABLE returns DROP CONSTRAINT returns_status_check;
-- Returns approved before this change were already paid out.
UPDATE returns SET paid_at = approved_at, status = 'paid' WHERE status = 'approved';
ALTER TABLE returns ADD CONSTRAINT returns_status_check CHECK (status IN ('pending','approved','paid','rejected'));

-- Down Migration
ALTER TABLE returns DROP CONSTRAINT returns_status_check;
UPDATE returns SET status = 'approved' WHERE status = 'paid';
ALTER TABLE returns ADD CONSTRAINT returns_status_check CHECK (status IN ('pending','approved','rejected'));
ALTER TABLE returns DROP COLUMN paid_by, DROP COLUMN paid_at;

-- Up Migration
ALTER TABLE users ADD COLUMN phone text, ADD COLUMN address text, ADD COLUMN employed_on date;
ALTER TABLE audit_logs ADD COLUMN target_id uuid REFERENCES users(id) ON DELETE SET NULL;

-- Down Migration
ALTER TABLE audit_logs DROP COLUMN target_id;
ALTER TABLE users DROP COLUMN phone, DROP COLUMN address, DROP COLUMN employed_on;

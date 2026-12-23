-- Run ONCE per computer, as the postgres superuser:
-- psql -U postgres -v owner_password=CHANGE_ME -v app_password=CHANGE_ME_TOO -f db/setup.sql
\set ON_ERROR_STOP on
CREATE ROLE pos_owner LOGIN PASSWORD :'owner_password';  -- runs migrations
CREATE ROLE pos_app LOGIN PASSWORD :'app_password';      -- used by the running system
CREATE DATABASE agyaniedb OWNER pos_owner;
\connect agyaniedb
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO pos_owner;
GRANT USAGE ON SCHEMA public TO pos_app;
-- No DELETE by default: records are voided or deactivated, not removed.
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO pos_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO pos_app;
ALTER DEFAULT PRIVILEGES FOR ROLE pos_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO pos_app;
ALTER DEFAULT PRIVILEGES FOR ROLE pos_owner IN SCHEMA public GRANT USAGE ON SEQUENCES TO pos_app;

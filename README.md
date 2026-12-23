# Beverage POS

## First-time setup (Windows)
1. Install Node.js 22 or newer (LTS), PostgreSQL (with command line tools), Git and VS Code.
   Add PostgreSQL's `bin` folder to PATH so that `psql` works.
2. `npm ci`
3. `psql -U postgres -v owner_password=CHANGE_ME -v app_password=CHANGE_ME_TOO -f db/setup.sql`
4. `copy .env.example .env`, then put the same passwords in `.env` (use letters and numbers).
5. `npm run db:migrate`
6. In two terminals: `npm run dev:server` and `npm run dev:client`, then open http://localhost:5173

## Database changes
- Every change is a new file: `db/migrations/002_description.sql`. Never edit one that has been committed.
- `npm run db:migrate` applies only the files not yet applied. `npm run db:rollback` undoes the last (development only).
- Migrations recreate the structure, not the data you typed in. Real shop data is entered on the shop PC
  and protected by backups.

## Git
- `main` always works. Build each phase on a branch such as `feature/authentication`, then merge.
- Commit small changes: `feat: ...`, `fix: ...`, `docs: ...`, `chore: ...`
- Never commit `.env`, backups or customer data.

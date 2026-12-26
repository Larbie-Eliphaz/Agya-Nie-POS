# Agya Nie POS

A point-of-sale and shop management system for a wholesale and retail beverage shop, built by **AenexTech**.
Each drink sells singly and by pack, crate or box. It handles orders, payments, stock, credit customers, deliveries, returns, accounts, reports and backups,
and runs on the shop's local network.

## Tech stack
React 19 + Vite · Node.js + Express 5 · PostgreSQL (plain SQL migrations) · Paystack · pg_dump + optional rclone

## Prerequisites
Node.js 22+, PostgreSQL 16+ with its `bin` folder on PATH, Git. rclone only for cloud backup.

## Environment variables (`.env`, never committed)
| Name | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | App connection, user `pos_app` |
| `MIGRATION_DATABASE_URL` | yes | Migrations and backups, user `pos_owner` |
| `PORT` | no | Default 4000 |
| `NODE_ENV` | shop PC | `production` serves the built screens and makes cookies HTTPS-only |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_EMAIL` | for Paystack | Secret key and receipt email |
| `BACKUP_PASSWORD` | for backups | 12+ characters; encrypts every backup |
| `BACKUP_EVERY_HOURS` | no | Default 4 |
| `BACKUP_CLOUD` | no | rclone destination; empty means off |
| `BACKUP_FOLDER`, `BACKUP_USB_FOLDER`, `PG_BIN`, `RCLONE_PATH` | no | Override default locations |

## Run it locally
```
npm ci
psql -U postgres -v owner_password=OWNER_PW -v app_password=APP_PW -f db/setup.sql   # once
copy .env.example .env      # enter the same passwords and the database name from db/setup.sql
npm run db:migrate
npm run user:create         # first super_admin
npm run dev:server          # terminal 1
npm run dev:client          # terminal 2, then open http://localhost:5173
```

## Commands
| Command | Does |
|---|---|
| `npm test` | Automated tests. **Development database only**, it writes test data |
| `npm run build` / `npm start` | Build the screens / run as one application |
| `npm run backup` | Back up now |
| `npm run restore -- <file> <newdb>` | Restore into a new database |

## Documentation
[Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Database](docs/DATABASE.md) ·
[Deployment and runbook](docs/DEPLOYMENT.md) · [Quick start](docs/QUICK-START.md) · [Product scope](docs/PRD.md)

© 2026 AenexTech. All rights reserved.

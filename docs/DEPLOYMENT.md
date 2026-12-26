# Deployment and runbook
AenexTech · Agya Nie POS

> Written for Windows. The production build was tested on Linux; rehearse these steps before the shop visit.

## Network
- Server PC (SSD, 8 GB+) on cable, with a UPS for PC and router.
- Router: change the admin password, WPA2/WPA3, separate guest Wi-Fi, disable UPnP and remote management.
- Reserve a fixed address for the server (examples use 192.168.1.10). No port forwarding from the internet.
- Windows: network profile Private, automatic updates, antivirus on, BitLocker, locked screen, no sleep.
- PostgreSQL: set `listen_addresses = 'localhost'` in `postgresql.conf`.

- Set Windows to time zone (UTC) Accra/Monrovia with automatic time on, on the server and every till.

## Install
1. Install Node.js LTS, PostgreSQL, Git, [Caddy](https://caddyserver.com), [NSSM](https://nssm.cc).
2. Clone to `C:\agyanie`. Follow README "Run it locally" up to `user:create`, with new strong passwords.
3. In `.env` set `NODE_ENV=production` and the backup settings. Run `npm run build`.
4. `C:\agyanie\Caddyfile`:
```
{
  default_sni 192.168.1.10
}
https://192.168.1.10 {
  tls internal
  reverse_proxy 127.0.0.1:4000
}
```
5. In an administrator terminal:
```
nssm install AgyaNiePOS "C:\Program Files\nodejs\node.exe" --env-file=.env server/src/index.js
nssm set AgyaNiePOS AppDirectory C:\agyanie
nssm set AgyaNiePOS AppStdout C:\agyanie\server.log
nssm set AgyaNiePOS AppStderr C:\agyanie\server.log
nssm install AgyaNieHTTPS C:\caddy\caddy.exe run --config C:\agyanie\Caddyfile
nssm set AgyaNieHTTPS AppEnvironmentExtra XDG_DATA_HOME=C:\caddy-data
nssm start AgyaNiePOS
nssm start AgyaNieHTTPS
netsh advfirewall firewall add rule name="Agya Nie POS" dir=in action=allow protocol=TCP localport=443 profile=private
```
6. Copy `C:\caddy-data\caddy\pki\authorities\local\root.crt` to each device and install it as a trusted root.
7. Open `https://192.168.1.10` on each device.
8. Create a `AgyaNie-Backups` folder on the pendrive, then **Backups > Back up now**.

Never run `npm test` on the shop database.

## Updates
Back up, then: `nssm stop AgyaNiePOS` → `git pull` → `npm ci` → `npm run db:migrate` → `npm run build` → `nssm start AgyaNiePOS`.

## When something breaks
| Symptom | Do |
|---|---|
| Devices cannot open the page | Check server is on, address unchanged, `nssm restart AgyaNieHTTPS` |
| "Server is not responding" | `nssm restart AgyaNiePOS`, read `server.log` |
| "Database is not running" | Start the PostgreSQL service in `services.msc` |
| Paystack payment stuck | Check internet, then **Payments > Check** |
| Backup shows a problem | Read the message on **Backups**; check pendrive and disk space |

## Restore
1. `nssm stop AgyaNiePOS`.
2. On a new PC, first run `db/setup.sql` to create the database users.
3. `npm run restore -- backups\agyanie-DATE.enc agyanie_restored` (needs `BACKUP_PASSWORD` and the postgres password).
4. Change the database name in both URLs in `.env`, then `nssm start AgyaNiePOS`.

Practise a restore monthly. Keep the backup password written down away from the shop, and rotate two pendrives.

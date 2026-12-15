# Firefly III Automated Backups & Restore Guide

This guide covers two complementary backup layers for your self-hosted Firefly III instance:

1. **Daily API snapshots (`/api/v1/`)** using the zero-dependency `scripts/finance/backup_firefly.py` script (local `systemd --user`, Linux server `systemd`/`cron`, or Docker Compose).
2. **Full database & server backups** (PostgreSQL or MariaDB, `APP_KEY`, and uploaded attachments) for complete disaster recovery.

---

## 1. API Snapshots (`backup_firefly.py`)

`scripts/finance/backup_firefly.py` exports a complete, gzip-compressed JSON snapshot (`.json.gz`) by automatically paginating through the Firefly III API:

- `about/user`
- `accounts`
- `categories`
- `budgets`
- `bills`
- `piggy-banks`
- `rules`
- `transactions`

### Built-in Security & Privacy Safeguards

- **HTTPS required:** rejects any `FIREFLY_URL` that does not use `https://` or includes embedded credentials, query strings, or fragments.
- **No redirects (`NoRedirect`):** never forwards `Authorization: Bearer ...` headers across HTTP redirects.
- **Atomic writes & strict permissions:** creates the output directory with `0700` and each `.json.gz` file with `0600` via temporary file + `fsync` + `os.replace`.
- **Zero secret or PII logging:** never prints tokens, emails, amounts, or transaction descriptions—only profile name, resource counts, output path, and pruned file count.
- **Multi-profile support:** backs up your personal profile (`FIREFLY_TOKEN` → `personal-YYYYMMDD-HHMMSS.json.gz`) and, when `HOUSEHOLD_FIREFLY_TOKEN` is configured, also backs up your shared household profile (`household-YYYYMMDD-HHMMSS.json.gz`).

### Configuration

Create `~/.config/caudal/env` with `chmod 600`:

```dotenv
FIREFLY_URL="https://firefly.example.com"
FIREFLY_TOKEN="YOUR_PERSONAL_ACCESS_TOKEN"

# Optional: also back up a separate shared household Firefly III user
HOUSEHOLD_FIREFLY_TOKEN="YOUR_HOUSEHOLD_ACCESS_TOKEN"
# Optional if the household user lives on a different HTTPS URL:
# HOUSEHOLD_FIREFLY_URL="https://firefly.example.com"
```

### Manual Usage

```bash
# 1. Dry run (validates connectivity and counts without writing or pruning files)
python3 scripts/finance/backup_firefly.py --dry-run

# 2. Run a backup (saves to ~/.local/share/caudal-firefly-backups, keeps last 14 per profile)
python3 scripts/finance/backup_firefly.py

# 3. Custom destination and retention count
python3 scripts/finance/backup_firefly.py --output-dir /path/to/secure/backups --keep 30
```

### Daily `systemd --user` Timer (Desktop / Laptop)

```bash
# Install ~/.config/systemd/user/caudal-firefly-backup.{service,timer}
bash scripts/finance/install_firefly_backup_timer.sh

# Reload systemd and enable the daily timer (OnCalendar=daily, Persistent=true)
systemctl --user daemon-reload
systemctl --user enable --now caudal-firefly-backup.timer

# Verify
systemctl --user list-timers caudal-firefly-backup.timer
systemctl --user start caudal-firefly-backup.service
journalctl --user -u caudal-firefly-backup.service -n 20 --no-pager
```

---

## 2. 24/7 Server or Docker Scheduling

Running `backup_firefly.py` on an always-on Linux server, VPS, homelab, or Docker host ensures uninterrupted daily snapshots.

### Option A: System `systemd` Service & Timer

1. Create a dedicated system user and directories:
   ```bash
   sudo useradd -r -m -d /var/lib/caudal -s /bin/bash caudal
   sudo git clone https://github.com/<your-org>/caudal.git /opt/caudal
   sudo install -d -m 700 -o caudal -g caudal /etc/caudal /var/backups/caudal-firefly
   ```
2. Create `/etc/caudal/env` with `chmod 600` owned by `caudal:caudal`:
   ```dotenv
   FIREFLY_URL="https://firefly.example.com"
   FIREFLY_TOKEN="YOUR_PERSONAL_ACCESS_TOKEN"
   HOUSEHOLD_FIREFLY_TOKEN="YOUR_HOUSEHOLD_ACCESS_TOKEN"
   ```
3. Create `/etc/systemd/system/caudal-firefly-backup.service`:
   ```ini
   [Unit]
   Description=Caudal Firefly III Daily API Backup
   After=network-online.target
   Wants=network-online.target

   [Service]
   Type=oneshot
   User=caudal
   Group=caudal
   WorkingDirectory=/opt/caudal
   EnvironmentFile=/etc/caudal/env
   ExecStart=/usr/bin/python3 /opt/caudal/scripts/finance/backup_firefly.py --output-dir /var/backups/caudal-firefly --keep 30
   ```
4. Create `/etc/systemd/system/caudal-firefly-backup.timer`:
   ```ini
   [Unit]
   Description=Caudal Firefly III Daily API Backup Timer

   [Timer]
   OnCalendar=daily
   RandomizedDelaySec=15m
   Persistent=true

   [Install]
   WantedBy=timers.target
   ```
5. Enable the timer:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now caudal-firefly-backup.timer
   sudo systemctl list-timers 'caudal-*'
   ```

### Option B: `cron`

```cron
# Daily Firefly III API backup at 03:15
15 3 * * * /usr/bin/flock -n /tmp/caudal-firefly-backup.lock /usr/bin/python3 /opt/caudal/scripts/finance/backup_firefly.py --env-file /etc/caudal/env --output-dir /var/backups/caudal-firefly --keep 30 >> /var/log/caudal-firefly-backup.log 2>&1
```

### Option C: Lightweight Docker Compose Sidecar

```yaml
services:
  caudal-backup:
    image: python:3.12-alpine
    restart: unless-stopped
    env_file:
      - ./caudal-backup.env
    volumes:
      - ./caudal/scripts/finance:/app/scripts/finance:ro
      - ./backups/firefly-api:/backups
    command: >
      sh -c '
      echo "15 3 * * * python3 /app/scripts/finance/backup_firefly.py --output-dir /backups --keep 30" > /etc/crontabs/root &&
      exec crond -f -l 6
      '
```

---

## 3. Full Database & Server Backups (Disaster Recovery)

API JSON snapshots are portable and database-agnostic, but they do **not** replace a full server database dump (which preserves internal IDs, OAuth/PAT tokens, webhooks, preferences, and attachments).

Always back up three items on your Firefly III host:
1. **Database** (PostgreSQL or MariaDB/MySQL).
2. **`APP_KEY`** from Firefly III's `.env` file (required to decrypt stored secrets/fields upon restore).
3. **Uploads volume** (`/var/www/html/storage/upload` inside the Firefly III container).

### PostgreSQL (Docker Compose or Native)

```bash
# Backup (custom compressed format)
umask 077
DATE="$(date -u +%Y%m%d-%H%M%S)"
docker compose exec -T db pg_dump -U firefly -d firefly -Fc \
  > "/var/backups/firefly-db/firefly-pg-${DATE}.dump"

# Restore
docker compose stop app
cat /var/backups/firefly-db/firefly-pg-YYYYMMDD-HHMMSS.dump | \
  docker compose exec -T db pg_restore -U firefly -d firefly --clean --if-exists --no-owner
docker compose start app
docker compose exec app php artisan firefly-iii:upgrade-database
```

### MariaDB / MySQL (Docker Compose or Native)

```bash
# Backup (--single-transaction avoids locking InnoDB tables)
umask 077
DATE="$(date -u +%Y%m%d-%H%M%S)"
docker compose exec -T db sh -c 'mariadb-dump --single-transaction --quick --routines --triggers -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"' \
  | gzip -9 > "/var/backups/firefly-db/firefly-mariadb-${DATE}.sql.gz"

# Restore
docker compose stop app
gunzip -c /var/backups/firefly-db/firefly-mariadb-YYYYMMDD-HHMMSS.sql.gz | \
  docker compose exec -T db sh -c 'mariadb -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"'
docker compose start app
docker compose exec app php artisan firefly-iii:upgrade-database
```

### Attachments (`storage/upload`) & 3-2-1 Offsite Strategy

```bash
umask 077
docker compose exec -T app tar -czf - -C /var/www/html/storage upload \
  > "/var/backups/firefly-db/firefly-uploads-$(date -u +%Y%m%d-%H%M%S).tar.gz"
```

To follow the **3-2-1 backup rule**, replicate `/var/backups/firefly-db` and `/var/backups/caudal-firefly` to encrypted offsite storage (e.g., `restic`, `borgbackup`, or `rclone` to S3 / Backblaze B2) and periodically test a restore against a staging instance.

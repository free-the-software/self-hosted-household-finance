# Backups

**Settings → Backups** makes backups on a schedule and on demand. A backup is one file you can restore everything from.

| Kind | Contains | Default schedule |
|---|---|---|
| Database backup | Every transaction, account, budget, rule and receipt record | Daily at 02:00 |
| Full backup | The database plus every receipt image | Weekly, Sunday at 03:00 |

Each kind has its own schedule (off, daily, weekly or monthly, at an hour you choose, in server time), and either can be started straight away with **Back up now**.

## Setting up

Backups do not start until an administrator sets up encryption on that page. The app creates a key pair and shows the private key **once**: save it in a password manager, away from the backups. The server keeps only the public half, which can encrypt but not decrypt, so a backup file is unreadable even to someone with access to the server. If the private key is lost, encrypted backups cannot be opened. Encryption can be turned off, but only as a deliberate choice.

## Where they go

All backups are written to one folder, `data/backups`. The file name says which kind each is: `finance-db-<date>-<time>` or `finance-full-<date>-<time>`. A backup on the same disk as the data does not survive that disk failing, so either:

* set `BACKUP_DIR_HOST` in `.env` to a folder on another disk or a mounted network share, or
* have another machine pull them with `scripts/pull-backups.sh` (see *Pulling backups to another machine* below), or
* download individual backups from the Backups page.

Old backups are removed after 30 days by default; change that under **Settings → Storage**. The two most recent backups of each kind are always kept, however old, so a slow schedule or a failed run can never leave you with none. A failed or overdue backup is shown as a warning on every page.

## Pulling backups to another machine

`scripts/pull-backups.sh` runs on a second computer and fetches new backup files over SSH. Because that machine does the fetching, the server holds no credentials for it, so a break-in on the server cannot reach or delete the copies. It only ever copies: nothing is deleted on the server, and a local copy is never removed just because the server no longer has it. Old local copies are pruned by age (90 days by default, always keeping the newest three of each kind).

It also tells you when something is wrong, with a desktop notification where available. It reads `backup-status.json` (see below), so its warnings follow the schedule you set in the app with nothing to configure on this machine. It warns when:

* no new backup has arrived for longer than the schedule allows (about 3 days for daily, 9 for weekly, 35 for monthly; a kind that is switched off is never expected),
* the server itself reports a failed or overdue backup,
* the server has stopped refreshing its status, which means its scheduler is not running,
* the server's newest backup is missing here, or a freshly copied file does not match the server's checksum.

If the server cannot be reached it keeps judging by the last status it fetched, so a machine that is simply away from home stays quiet until its copies are really out of date.

Put the settings in `~/.config/finance-backup-pull.env` on that machine:

```bash
FINANCE_BACKUP_SERVER=user@server
FINANCE_BACKUP_DEST=/home/you/Finance_Backups
```

Run `./scripts/pull-backups.sh` once by hand, then schedule it. With systemd, as `~/.config/systemd/user/finance-backup-pull.service`:

```ini
[Unit]
Description=Pull finance app backups from the server

[Service]
Type=oneshot
ExecStart=%h/path/to/finance/scripts/pull-backups.sh
```

and `~/.config/systemd/user/finance-backup-pull.timer`:

```ini
[Unit]
Description=Pull finance app backups from the server every hour

[Timer]
OnStartupSec=5min
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
```

then `systemctl --user enable --now finance-backup-pull.timer`. It needs `rsync` on both machines.

A timer cannot type a password, so give the job its own SSH key, and lock that key down on the server so it can do nothing except read the backups folder. On the machine that pulls:

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/finance_backup_pull -C "finance backup pull (read-only)"
```

On the server, add one line to `~/.ssh/authorized_keys`, made of this prefix followed by the contents of `finance_backup_pull.pub`:

```
command="rrsync -ro /full/path/to/finance/data/backups",restrict ssh-ed25519 AAAA...
```

`rrsync` ships with rsync and limits the key to read-only file transfer from that one folder; `restrict` turns off shells and forwarding. Then add to `finance-backup-pull.env`:

```bash
FINANCE_BACKUP_SSH_KEY=/home/you/.ssh/finance_backup_pull
FINANCE_BACKUP_REMOTE_DIR=.
```

The folder is `.` because the key already points at the backups folder. Point the destination at a folder your own backup or cloud sync already covers to get an offsite copy as well; the files are encrypted, so that is safe as long as your private key is kept somewhere else.

## Restoring

Restoring replaces everything in the app, so it is a command, not a button. Copy the backup file and a file holding your private key into `data/backups/`, then:

```bash
docker compose exec -u app backend python manage.py restore_backup \
    /data/backups/<backup file> --identity /data/backups/<key file>
docker compose restart backend watcher scheduler
```

The command is the same for both kinds of backup. Add `--database-only` to restore the database from a full backup but leave the receipt images as they are. Remove the key file from the server afterwards.

## `backup-status.json`

The app keeps this small file in the backups folder and rewrites it whenever the schedule changes, a backup finishes or fails, and once an hour. It lists the schedule for each kind of backup, the newest good backup of each kind (file name, size, checksum) and the app's own verdict on its backups. It contains no financial data. Anything that copies or monitors the folder can read it instead of guessing the schedule or logging in to the app; `scripts/pull-backups.sh` does.

## The file format

The file format is deliberately plain, so a backup never depends on this app: a tar archive (`manifest.json`, `db.dump` in `pg_dump` custom format, and `media/` in a full backup), encrypted with [age](https://age-encryption.org). By hand: `age -d -i key.txt backup.tar.age | tar -x`, then `pg_restore`.

From the command line: `python manage.py create_backup db` or `create_backup full`. The backup, retention and upload logic has a test suite; run it without a database server using `python manage.py test finance --settings=config.settings_test`. Backups need PostgreSQL; the backend image carries the matching `pg_dump` (see `PG_MAJOR` in `backend/Dockerfile`).

---
[← Back to the README](../README.md)

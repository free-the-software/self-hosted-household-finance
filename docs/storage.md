# Storage and retention

Processed files are kept under `data/` and grow without limit unless you set a policy. **Settings → Storage** shows how much each kind of file uses and lets an administrator choose how long to keep it. Every policy defaults to *keep forever*, so nothing is deleted until you change one.

| Category | Folder | A policy deletes | Always kept |
|---|---|---|---|
| Receipt images | `data/media/receipts` | The image file, by receipt date | The receipt record (date, total, tax, text, transaction link) and any tax split; it shows as "image expired" |
| Receipt archive copies | `data/archive/receipts` | The duplicate copy left after scanning | The image shown in the app and the receipt record |
| Failed receipt scans | `data/archive/failed` | Images the scanner could not read | Everything else |
| Imported bank files | `data/archive/qfx` | The original QFX/OFX/CSV files | Every imported transaction |

* **Preview** lists the exact files a policy would delete, and deletes nothing.
* The scheduler applies the saved policies every night at 03:30 (server time); **Run clean-up now** does it immediately.
* Only staff users can change policies or run a clean-up. Each run that deletes anything is recorded.
* From the command line: `docker compose exec -u app backend python manage.py apply_retention --dry-run`

---
[← Back to the README](../README.md)

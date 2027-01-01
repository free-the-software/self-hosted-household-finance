# Troubleshooting

Run these from the folder the app is in.

* **See what the app is doing,** for example why a bank file didn't import:
  ```bash
  docker compose logs watcher -f      # bank files and receipts as they are picked up
  docker compose logs backend -f      # the web app
  ```
* **Restart the app** after changing `.env`:
  ```bash
  docker compose up -d
  ```
* **Import the files waiting in the dropzone now,** without waiting for the watcher:
  ```bash
  docker compose exec backend python manage.py stage_import
  ```
* **A file couldn't be imported:** the Import Inbox lists it with the reason. Files the app can't read are moved to `data/archive/failed`.
* **Forgot your password:** see [Users and passwords](sign-in.md#users-and-passwords).

---
[← Back to the README](../README.md)

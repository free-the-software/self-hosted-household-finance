# Updating

Run `./scripts/update.sh` in the app's folder. It backs up the database, gets the new version, restarts (database changes apply automatically), and clears Docker's leftover images and build pieces so the disk doesn't slowly fill. `./scripts/update.sh --check` only says what's new.

* **Installed from a release:** it moves to the newest release and downloads its images. To go back to an earlier one: `./scripts/update.sh --to 1.2.0`.
* **Built from the code:** it follows the branch you're on and rebuilds what changed.

Settings → Storage shows your version and the exact command to paste, and (with **Check for new releases** on) says when a new release is out. Clicking it shows the release notes.

## Updating from the app (optional)

`setup.sh` offers this at the end of a new install. To add it to an existing install, run once, on the server, from the app's folder: `./scripts/update-helper.sh install` (it asks for sudo once; run it as the user who runs the app, who must be able to use docker). The helper runs without your login session, so the app's folder must fetch over HTTPS, not SSH; the installer checks, and says how to switch. Admins then get **Update now** under the release notes: after a confirmation, the server runs `./scripts/update.sh` (backup first, as always) and the app shows its progress and log, then offers a reload. The app itself still has no control over Docker: it only leaves a note in `data/update/`, and a small systemd service on the server runs the update. `./scripts/update-helper.sh status` shows the last run; `./scripts/update-helper.sh remove` takes the helper away again.

## System settings

Admins can change these in Settings → Storage: checking for new releases, the low disk space warning (default 5 GB), signing out after idle (default 10 minutes) and the largest upload (default 25 MB). Changes apply at once; **Restore defaults** goes back to the defaults, which `.env` can also set.

---
[← Back to the README](../README.md)

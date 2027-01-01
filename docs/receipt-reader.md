# The receipt reader

> ⚠️ **An optional add-on, in beta.** It often misreads receipts, especially long, creased or faded ones. Treat what it reads as a suggestion: nothing changes until you approve it. It needs about **2.5 GB more disk**, about **2 GB more memory while reading**, and makes the first build 10 minutes or more.

Reads photos of receipts (store, date, total, tax) and suggests the transaction each belongs to. Its model is built into its image, so it runs entirely on your computer: receipts are never sent anywhere. It uses its 2 GB of memory **only while reading**: the model is loaded when a receipt arrives (the first one after a quiet spell takes a little longer) and released after 10 minutes without one. Set `RECEIPT_READER_IDLE_MINUTES` in `.env` to change that, or to `0` to keep it loaded.

* **To add it later:** `./scripts/receipt-reader.sh on` in the app's folder. It adds `receipts` to `COMPOSE_PROFILES` in `.env`, builds the reader and restarts the app. Receipt photos left waiting in the dropzone are read once it's running.
* **To remove it:** `./scripts/receipt-reader.sh off`. It takes it out of `.env`, removes the reader and frees its disk space. Receipts already read stay in the app.
* **Settings → Storage** shows whether it's installed and the exact command to add or remove it, ready to copy. The app can't do it for you: it has no control over Docker, by design.
* **If it's down** (stopped, restarting or still starting), receipt photos wait in the dropzone, and the Receipts page says how many. The watcher checks every minute and has them read as soon as the reader answers. Docker restarts the reader by itself after a crash or a reboot.
* **Without it,** the Receipts page says how to add it, and receipt photos are refused with the same explanation. Everything else works the same.

---
[← Back to the README](../README.md)

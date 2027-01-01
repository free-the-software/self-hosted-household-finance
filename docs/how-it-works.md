# How importing works

What happens to a bank file from the moment it lands in the dropzone.

1. **The watcher** keeps an eye on the dropzone folder (`data/dropzone`). It waits until a file has stopped changing before importing it, so a file still being copied is never read half-written, and it picks up anything left waiting when it starts.
2. **Reading the file.** QFX and OFX files go through a strict reader (ofxtools). Banks often bend the format, so a file it rejects is read again by a more forgiving fallback. CSV files are read by their column headings, whichever bank they come from. A file for an account the app doesn't know yet is held until you say which account it belongs to, and that choice is remembered.
3. **The balance.** The statement's balance is stored with its date, so the app knows which transactions the bank had already counted, and shows a bank-verified balance alongside the one it calculates.
4. **Rules** rename and categorize each transaction.
5. **The Import Inbox** holds them for review, with duplicates and possible matches marked. Approving one writes it to your ledger.
6. **Archiving.** The imported file is moved to `data/archive/qfx`, its name prefixed with the statement's end date (for example `20260228_statement.qfx`), so you keep a tidy record of every download.

A scheduler runs the regular jobs: recurring transactions, backups, and clearing out old files by the rules you set in Settings → Storage.

---
[← Back to the README](../README.md)

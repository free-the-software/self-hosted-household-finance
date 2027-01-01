# Ways to run it

| How | `.env` | Address |
|---|---|---|
| **On its own** (default) | `COMPOSE_FILE` unset | `http://localhost:<port>`, where the port is `APP_PORT` (8080 unless you changed it); this computer only unless `APP_BIND=0.0.0.0` and `DOMAIN_NAME` is the machine's IP or name |
| **Behind Traefik** with HTTPS and optional single sign-on | `COMPOSE_FILE=docker-compose.yaml:docker-compose.traefik.yml` | https://`DOMAIN_NAME` (no port published) |
| **Development** | `COMPOSE_FILE=docker-compose.yaml:docker-compose.dev.yml` | http://localhost:5173 with hot reload; see [CONTRIBUTING.md](../CONTRIBUTING.md) |

**Ready-made images:** an install from a release adds `docker-compose.release.yml` to `COMPOSE_FILE` and sets `APP_TAG` to the release (setup.sh does both). Behind Traefik, list all three: `COMPOSE_FILE=docker-compose.yaml:docker-compose.release.yml:docker-compose.traefik.yml`. The images are published at `ghcr.io/free-the-software/self-hosted-household-finance/` (`backend`, `frontend` and `receipt-reader`) for each release.

Running on its own, sign-in is a username and password on the app's own sign-in page (see [Users and passwords](sign-in.md#users-and-passwords)). Behind a reverse proxy you can switch to single sign-on with Authentik; see [Authentication](sign-in.md). Plain HTTP is fine on your own computer; for anything reachable over a network, put the app behind a reverse proxy with HTTPS.

`docker-compose.traefik.yml` expects a running Traefik on the external Docker network `traefik_default`, entrypoints named `https` and `http`, and a certificate resolver named `cloudflare`; change those names in the file if yours differ.

## What setup.sh does

The script asks which port to use, whether other devices on your network may open the app, whether to add the optional receipt reader, and which version: the latest release (the default) or the code as it is. Then it:

* writes `.env` with a random secret key and database password, readable only by you;
* creates the `data/` folders (bank files, receipts, backups);
* starts everything. **A release** downloads ready-made images (about 1 GB, or 3 GB with the receipt reader), which takes minutes. **Building from the code** takes a few minutes, or 10 minutes or more with the receipt reader;
* creates your login: username **admin** with a one-time password, shown once at the end. When you first sign in, you choose your own password.

Then open the address the script shows at the end, `http://localhost:<port>` with the port you chose (8080 unless you changed it), and sign in. If you let other devices on your network open it, they use this machine's address in place of `localhost`. A new ledger starts with a full set of categories laid out the way most personal-finance programs do it: Income, Auto & Transport, Bills & Utilities, Food & Dining, Home, Taxes, Transfers and so on: 20 categories with 106 subcategories (Settings → Categories; rename, move or delete freely; set `STARTER_CATEGORIES=False` in `.env` for a blank slate). The ones the app files things in itself, such as Mortgage Interest, Property Tax, Home Insurance, PMI, Loan Principal, Escrow and Sales Tax, are found by name wherever you move them. The Transactions page shows where to begin:

**The Import Inbox:** drop in a statement: QFX or OFX if your bank offers it (it carries the account number and balance), or CSV from most banks (the columns are recognised by their headings). A file for an account the app doesn't recognise yet is held until you say which account it belongs to, and that choice is remembered. A file it can't read is listed there with the reason.

---
[← Back to the README](../README.md)

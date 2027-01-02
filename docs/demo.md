# A demo household

To try the app out, take screenshots, or test by hand without using your own money, fill an empty ledger with a made-up household:

```bash
docker compose exec -u app backend python manage.py demo_household
```

It adds:
- six months of history up to today: two paychecks a month, rent, utilities, groceries, eating out, fuel, a credit card paid off each month, and savings;
- budgets for every month through the end of the year, mostly met, with a few close to or over budget so every bar color shows;
- bills coming up, a few renaming rules, a retirement account and a car for net worth, and a card statement waiting in the Import Inbox.

Every name and number in it is invented.

* `--months 12` adds a longer history (1 to 36 months before this one).
* `--seed 2` makes a different household, just as made up. The same seed always makes the same one.

**It only goes into an empty ledger.** If there are any accounts or transactions, it stops without changing anything, so it can never mix with real data. To start again, use a fresh database (or, in a development copy, `--replace`: see below).

## A second copy just for the demo

To keep your own ledger running, put the demo in a second copy of the app with its own database, port and container names:

```bash
git clone https://github.com/free-the-software/self-hosted-household-finance.git smm-demo
cd smm-demo
cp .env.example .env
```

In the new `.env`:
- set the two values marked CHANGE;
- set `APP_PORT=8090`;
- set `CONTAINER_PREFIX=demo`, so its containers don't clash with your main copy's.

Then:

```bash
docker compose up -d --build
docker compose exec backend python manage.py first_admin      # prints a login
docker compose exec -u app backend python manage.py demo_household
```

Open `http://localhost:8090` and sign in. When you're done, `docker compose down -v` in that folder removes the copy and its database.

**Working on the app?** In a development copy (with `DEBUG=True`), `--replace` swaps whatever is in the ledger for the demo household. It deletes every account and transaction, with their budgets, recurring bills, rules and Import Inbox. Users, settings, categories and receipts are kept. It asks you to type REPLACE first (add `--yes` to skip that), and it refuses to run with `DEBUG` off:

```bash
docker compose exec -it -u app backend python manage.py demo_household --replace
```

For a separate copy instead, `./scripts/dev-copy.sh demo` makes an empty development copy alongside your usual one (see [CONTRIBUTING.md](../CONTRIBUTING.md)); run the commands above with `--env-file .env.demo` after `docker compose`.

## Screenshots for the README

The README's pictures live in `docs/images/`. To retake them:
- take them from the demo household;
- use a browser window about 1400–1600 pixels wide;
- for the Dashboard, pick the last full month in the month picker, so the spending line runs the whole month.

| File | What it shows |
|---|---|
| `dashboard.png` | Dashboard, last full month |
| `budget.png` | Budget to Actual |
| `income-statement.png` | Reports → Income Statement, as the flow diagram |
| `import-inbox.png` | Import Inbox with the waiting card statement |
| `phone.png` | The Dashboard on a phone (or a narrow window) |
| `accounts.png` | Accounts, with the chart set to **Max** (the demo's history starts six months back) |
| `cash-flow.png`, `transactions.png`, `rules.png`, `edit-rule.png`, `recurring.png`, `categories.png` | The rest of [the screenshots page](screenshots.md) |

---
[← Back to the README](../README.md)

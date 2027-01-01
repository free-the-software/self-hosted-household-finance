# 🏦 Save More Money

[![Latest release](https://img.shields.io/github/v/release/free-the-software/self-hosted-household-finance)](https://github.com/free-the-software/self-hosted-household-finance/releases)
[![Tests](https://github.com/free-the-software/self-hosted-household-finance/actions/workflows/tests.yml/badge.svg)](https://github.com/free-the-software/self-hosted-household-finance/actions/workflows/tests.yml)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

**Your household's books, on your own computer.** Import your bank data, budget, forecast, and watch your net worth, without giving anyone your bank logins.

![The Dashboard: income, spending, budget by category, net worth and recent transactions](docs/images/dashboard.png)

* 🔒 **Private by design.** No bank connection and no cloud. Your data stays on your server, and the only thing the app asks the internet is whether a new version exists (which you can switch off).
* 📊 **Real reports.** An Income Statement and a Cash Flow Statement for any dates, Budget to Actual by month or year, and balances checked against your bank's own figures.
* ✅ **Nothing goes in without you.** Every import waits for your review, with duplicates flagged and matches suggested.
* 📱 **Works on your phone.** Add it to your home screen like an app; no app store needed ([see it](docs/images/phone.png)).
* 💸 **Free and open source.** No subscription, no ads, no account to create.

## Is it for you?

**It is, if** you want a desktop finance program like Quicken, on software you own and host yourself.

**It isn't (yet), if** you want to import your bank transactions automatically through a bank connection service such as Plaid. For now, you download your transactions from each bank's website (QFX, OFX or CSV) and upload them to the app. You'll also need a computer or home server that can run Docker.

## ✨ What it does

* **Imports from any bank.** QFX and OFX files (which carry the account number and balance), or CSV from most banks, recognized by its column headings. Drop files into the Import Inbox or a watched folder. [How importing works →](docs/how-it-works.md)
* **Rules that tidy up as you go.** Rename messy bank descriptions and file transactions in categories automatically, by description, amount, account or memo.
* **Categories, splits and transfers.** A full starter set of categories you can change freely, one transaction split across several categories, and both sides of a transfer linked.
* **Balances you can trust.** Each account shows whether its balance is **bank verified** (from the bank's own figure) or **calculated** from its transactions.
* **Reports.** An Income Statement and a Cash Flow Statement for any dates, each as a flow diagram, bars or a table, by category and sub-category.
* **Budgets.** Budget to Actual by month and for the year, with green, yellow and red bars as you approach or pass each budget, and a plan for next year built from what you actually spent.
* **Forecasts.** Each account's balance projected from your regular bills and income, with a warning before one would go below zero.
* **Dashboard.** Any month or year to date at a glance: income, expenses, savings rate, budget by category, spending against last month, net worth, and bills coming up. Click a category to see the transactions behind it.
* **Net worth, loans and equity.** Assets and liabilities over time, loans and their payment history, and the equity in a home or car against its loan.
* **Several users, one ledger.** Each person has their own login; optional single sign-on through Authentik.
* **Backups built in.** Encrypted, scheduled, and easy to copy to a second computer. [Backups →](docs/backups.md)
* **Receipt reading (optional, beta).** Drop in photos of receipts; the app reads the store, date and total on your own computer and suggests the transaction each belongs to. [The receipt reader →](docs/receipt-reader.md)

| Budget to Actual | Income Statement |
|---|---|
| ![Budget to Actual, by category and sub-category](docs/images/budget.png) | ![The Income Statement as a flow diagram](docs/images/income-statement.png) |
| **Import Inbox** | **Transactions** |
| ![The Import Inbox: a card statement matched against entries typed in by hand](docs/images/import-inbox.png) | ![The transaction register](docs/images/transactions.png) |

[More screenshots →](docs/screenshots.md)

## 🚀 Quick start

You need Docker with the Compose plugin, and git ([requirements](#-system-requirements)). Then:

```bash
git clone https://github.com/free-the-software/self-hosted-household-finance.git finance
cd finance
./scripts/setup.sh
```

The script asks a few questions (which port, whether other devices on your network may open the app, whether to add the receipt reader), installs the latest release ([what it does](docs/running-it.md#what-setupsh-does)), and prints a one-time login for the user **admin**. Open the address it shows, usually `http://localhost:8080`, and sign in.

Then:
1. **Settings → Accounts:** add your accounts. For bank imports, give each the account number your bank puts in its download files.
2. **Import Inbox:** drop in a statement from your bank.
3. **Review and approve.** Add renaming rules as you go, and later imports sort themselves.

A new ledger starts with a full set of categories (Income, Auto & Transport, Bills & Utilities, Food & Dining, Home and so on) that you can rename, move or delete in Settings → Categories.

**Just looking?** Fill an empty copy with a made-up household: [a demo household](docs/demo.md).

**By hand instead of the script:** `cp .env.example .env`, change the values marked CHANGE, then `docker compose up -d --build` and, once the backend has started, `docker compose exec backend python manage.py first_admin` (it prints your login).

## 🔄 Updating

Run `./scripts/update.sh` in the app's folder. It backs up the database first, gets the new version and restarts. Admins can also update from inside the app, with the release notes shown first. [Updating →](docs/updating.md)

## 💻 System requirements

| | The app | Add for the receipt reader (optional, beta) |
|---|---|---|
| **Operating system** | 64-bit Linux, macOS, or Windows 10/11 with WSL 2 | |
| **Software** | [Docker with the Compose plugin](https://docs.docker.com/engine/install/) (Docker Desktop on macOS and Windows), and git | |
| **Processor** | 2 cores, 64-bit x86 (ARM64 should work but hasn't been tested) | Reading is slow on an ordinary processor: expect tens of seconds per receipt |
| **Memory** | About 1 GB free (2 GB recommended) | About 2 GB more, only while reading receipts |
| **Disk** | About 3 GB for the app and room to build it, plus your data and backups | About 2.5 GB more |
| **Internet** | Only to install and update | A 2 GB download when it's first built |
| **Browser** | Any current browser, on a computer or phone | |

## 📚 Guides

| | |
|---|---|
| [On your phone](docs/phone.md) | Adding it to your home screen, and reaching it away from home |
| [Ways to run it](docs/running-it.md) | On its own, behind Traefik with HTTPS, or for development |
| [Sign-in, users and single sign-on](docs/sign-in.md) | Passwords, adding people, Authentik |
| [Backups](docs/backups.md) | Encryption, schedules, copying to another computer, restoring |
| [Storage and retention](docs/storage.md) | How long old files are kept |
| [The receipt reader](docs/receipt-reader.md) | Adding, removing and using it |
| [How importing works](docs/how-it-works.md) | What happens to a bank file |
| [Troubleshooting](docs/troubleshooting.md) | Logs, restarts, files that didn't import |
| [Screenshots](docs/screenshots.md) | Every page, from the demo household |
| [A demo household](docs/demo.md) | Made-up data for trying it out |

## 🗺️ What's next

Ideas on the list include exporting transactions to CSV, importing your history from Quicken or GnuCash (QIF), and reconciling an account against a statement. **Want something else, or found a bug? [Open an issue](https://github.com/free-the-software/self-hosted-household-finance/issues).**

## 🛠 Built with

React, TypeScript and Tailwind CSS; Python, Django and Django REST Framework; PostgreSQL; Docker Compose. Bank files are read with ofxtools, and the optional receipt reader runs Microsoft's Florence-2 model locally.

## 🤝 Contributing and security

* **Want to help?** See [CONTRIBUTING.md](CONTRIBUTING.md) for setting up a copy to work on, running the tests, and what a change needs.
* **Found a security problem?** Please report it privately, as described in [SECURITY.md](SECURITY.md), not in a public issue.

## 📜 License

Copyright (C) 2026 free-the-software. Free software under the [GNU Affero General Public License](LICENSE), version 3 or later (AGPL-3.0-or-later): you can use, change and share it. If you run a changed version for other people over a network, you must offer them your changed source code; see [CONTRIBUTING.md](CONTRIBUTING.md#running-a-changed-version-for-others).

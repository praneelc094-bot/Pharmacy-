# Pharmacy Log

One website with two sides, plus a public page for every store.

| Who | Where | What they can do |
|---|---|---|
| You (admin) | `/admin` | Register stores (only you can), open any store and change its stock, create logins, make a store view-only, suspend it |
| Shopkeeper | `/manage/…` | See their own store only. Upload stock files, record purchases and sales, download registers. View-only if you turn changes off |
| Customers | `/store-name` | Search medicines, see licence and pharmacist details. Reached by link or QR poster |

## Where the data is

Everything is in your Supabase project "Pharmacy Log": medicines, stock, sales, registers, patients' and doctors' names, stores, photos, uploads and logins. Nothing is saved on the computer that runs the site.

The tables are in a private schema called `pharmacy`. Supabase's public API cannot read them; only this site can, using `DATABASE_URL`. Passwords are stored hashed.

## Connect Supabase (once)

1. Open your project at <https://supabase.com/dashboard>, then **Database > Settings**, and choose **Reset database password**. Use only letters and numbers. Save it in your password manager.
2. Open the file `.env` in this folder and replace `YOUR-PASSWORD` with it. Change nothing else on that line. Never paste the password into a chat or commit it.

## Run it

    npm install
    npm start

The first start prints a setup key. Open `/setup`, enter the key and choose your admin login.

Your public contact details (home page and sign-in page) come from two lines in `.env`: `CONTACT_EMAIL=` and `CONTACT_PHONE=` (10 digits, used for calls and WhatsApp). Restart after changing them.

`npm run demo` shows the site with made-up data held in memory. It never touches Supabase. Logins are at the top of `scripts/demo.js`.
`npm test` runs the checks, also in memory.

## How stock is kept

- Every change is a log entry: purchase, sale, return, expired/damaged, or count correction. Stock is the sum of the entries.
- Entries can't be edited or deleted. A mistake is fixed by adding a correction with a reason.
- Expired batches can't be sold. Selling more than is in stock is refused.
- Schedule H1 sales need the patient's name and the doctor's name and address. Schedule X also needs the patient's address, the prescription number and the supplier's licence.
- A file upload (.xlsx or .csv) either sets the count or adds a supplier's bill. It is always previewed first.

## Signing in

Everyone signs in on `/login` with a mobile number or email and a password: you and the shopkeepers. Passwords are stored in Supabase only as a scrypt hash, so nobody can read them back. Repeated wrong passwords are blocked for 15 minutes.

New passwords need 10 characters with a letter and a number, are typed twice, and are refused if they are built from names, the mobile number, common words or runs like 12345. A new email login is checked for its form, for slips such as `gmial.com`, and (by a DNS lookup of the part after @) for whether that domain receives email. This does not prove the mailbox belongs to the person; that needs a confirmation email. Existing logins and passwords keep working. The rules are in `src/check.js`.

- **A shopkeeper forgot theirs:** send them a new link from the store's details page.
- **You forgot yours:** run `npm run reset-admin`. It prints a link to choose a new one.

## Finding a store

The home page lets anyone search published stores by district (from the list in `src/districts.js`), store name, area or PIN code. The area and PIN code are read from the store's address, so write them there. While no store is published, the page says stores are coming soon. "Get directions" on a store's page opens Google Maps with its address.

## Hindi and English

The link at the top right switches the whole site. Each person's choice is remembered in their browser; English is the default. To change the Hindi wording, edit the right-hand side in `src/hi.js` and restart. Names and notes people type are never translated, and CSV downloads keep their English headings. New English text needs a line in `src/hi.js`; the tests catch missing text on the pages they open.

## Put it online

Use hosting that runs Node 22.13 or newer. Enter the values from `.env.example` as environment variables there, with `BASE_URL` and `TRUST_PROXY=1`, and use HTTPS. The hosting needs no storage of its own. Pick a server near Mumbai, where the database is.

Before real shops use it:

- **Backups:** set up the daily backup below before real records go in.
- **Pausing:** free projects are paused after about a week without use, and the whole site stops until you resume it.
- **Size:** the free plan has a database size limit (500 MB when this was written).

## Backups

`npm run backup` makes one encrypted copy of everything except open sign-ins, reads it back and checks it. It needs `DATABASE_URL` and `BACKUP_KEY` (20 characters or more). **If BACKUP_KEY is lost, the backups can never be opened**, so keep it in a password manager.

Every night, without your PC: make a **private** GitHub repository, add `docs/daily-backup.yml` to it as `.github/workflows/daily-backup.yml`, and add the secrets `DATABASE_URL` and `BACKUP_KEY` under Settings > Secrets and variables > Actions. Never use the public code repository for this. Each copy is kept for 90 days, under Actions.

To restore: make a new, empty Supabase project, run the files in `supabase/migrations` there in order, put its address in `.env`, then `npm run restore -- path/to/file.backup`. It refuses a database that already has records.

## Rules

What the FSDA order and Rule 65 ask for, what is still unconfirmed, and a letter to the drug inspector are in [docs/RULES.md](docs/RULES.md).

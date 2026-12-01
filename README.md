# MoneyBook

Personal money tracker that installs on **Android and Windows** from one codebase (an installable web app / PWA) and syncs through a private folder in **your own Google Drive**.

## Features
- Accounts and account groups: cash, bank, cards, loans, investments. Cards show the statement balance and the charges since the statement.
- Income, expenses and transfers, with categories and subcategories.
- **Money back (refunds & reimbursements).** Mark incoming money as paying back a purchase — a store refund, or a friend paying you back by cash or e-transfer. MoneyBook suggests matching purchases from the last 6 months (adjustable), supports partial refunds, several refunds on one purchase, and one payment covering several purchases. The cash still lands in the account, but reports count the purchase at its **net cost in its own month**, and the linked money is not counted as income. No matching purchase? Choose an expense category it lowers instead.
- **Owed to me.** Tick "Someone owes me for this" on an expense, with who, how much and an optional reminder. It stays on the Owed to me list (More menu, and a banner on Transactions) until you tap **Got paid**.
- **Price book.** Every food item on an AI-read receipt is saved with its size and price per kg, litre or each (and $/lb). See each item by month and year, cheapest store, and the Ontario average price from Statistics Canada. The *vs inflation* tab compares your grocery price change with the official food-from-stores CPI for Ontario, overall and by group. The Android app downloads the government data from Statistics Canada's Web Data Service weekly; it syncs to other devices.
- **Statement check.** After every statement import (PDF or CSV), MoneyBook compares the statement with everything it has on that account for the period. Purchases saved on the wrong card are moved instead of duplicated, a changed amount (tip) is corrected, items in the app but not on the statement are listed (move to another account, delete, or keep for the next statement), and the closing balance is compared. Purchase dates stay as entered; the statement's posting date is kept alongside and used for that account's balance and billing cycle.
- **Credit card billing cycles.** In a card's register, switch between calendar months and billing cycles (from the day after one statement up to the next).
- **Scheduled payments.** Repeat payments and future-dated items show on the calendar and in the "Upcoming" list. They hit your balances **only on their due date**.
- **Reminders.**
  - An upcoming banner in the app.
  - A notification on this device when you open the app.
  - An optional **Google Calendar** event per repeat payment, which alerts you N days before and again on the day, even when the app is closed.
- **Mortgage tracking (Canadian rules).**
  - Tracks balance owing, rate (fixed = semi-annual compounding, variable = monthly) and frequency (monthly, bi-weekly, accelerated, weekly, semi-monthly).
  - Each payment is split into interest and principal automatically.
  - Supports lump-sum prepayments and rate changes at renewal.
  - Shows the payoff date, interest remaining, a "what if I pay extra" calculator, and your projected balance at term renewal.
- **Receipt scanning.**
  - Reads the store, total, date and card last-4 digits on your device (Tesseract OCR). Images never leave the phone.
  - Learns store → account + category from every expense you save, so it gets more accurate over time.
- Sync between devices (per-record merge with deletes tracked), JSON backup and restore, CSV export, works offline.

- **Look and feel.** Three themes — Aurora Glass (dark), Daylight Frost (light) and Graphite (true black for OLED) — or Auto to follow the phone; five accent colours (indigo by default); a *Reduce transparency* switch. Glass top bar, floating dock, summary card, category icon tiles, sheets you can pull down to close, swipe a transaction left to delete (with Undo) or right to duplicate, and light vibration feedback in the Android app (Settings).

## One-time setup (about 20 minutes)

### 1. Host it on GitHub Pages (free, HTTPS)
Google sign-in and installing the app both need an HTTPS address.
1. Create a GitHub repo, e.g. `moneybook`. Upload every file in this folder to the repo root.
2. In the repo, open **Settings › Pages**. Under **Source**, choose *Deploy from a branch*, then pick `main` and `/ (root)`.
3. Your app will be at `https://<your-username>.github.io/moneybook/`.

> Privacy: a public repo exposes only the app code. Your financial data never goes to GitHub; it lives on your devices and in your Google Drive app folder.

### 2. Create a Google OAuth Client ID (free)
1. Go to <https://console.cloud.google.com/> and create a project named "MoneyBook".
2. Open **APIs & Services › Library** and enable the **Google Drive API** and the **Google Calendar API**.
3. Open **APIs & Services › OAuth consent screen**.
   - User type: **External**. Fill in the app name and your email.
   - Scopes: add `.../auth/drive.appdata` and `.../auth/calendar.events`.
   - **Test users:** add your Gmail address (and your spouse's, if they'll use it).
   - Leave the app in *Testing*. That's fine for personal use.
4. Open **APIs & Services › Credentials › Create credentials › OAuth client ID**.
   - Type: **Web application**.
   - **Authorized JavaScript origins:** `https://<your-username>.github.io`. Use the origin only, with no path.
5. Copy the Client ID. It ends in `.apps.googleusercontent.com`.

> Apps left in *Testing* mode may ask you to sign in again about once a week. That's normal for a personal app.

### 3. Install and connect
- **Android:** open the URL in Chrome, then tap **⋮ › Add to Home screen / Install app**.
- **Windows:** open the URL in Edge or Chrome, then click the install icon in the address bar.
- In the app, go to **More › Google Drive sync**, paste the Client ID, and tap **Save & sync now**. Do this once on each device.

## Moving over from Money Manager
1. Create your groups and accounts in **More › Accounts & groups**. Set each account's current balance.
2. Recreate your repeat payments in **More › Repeat payments**. Turn on 🔔 for the ones you want reminders for.
3. Set up the mortgage in **More › Mortgages**.
   - Enter the balance and date from your latest First National statement, plus your rate.
   - Choose **Bi-weekly** and enter your $2,000 payment.
   - Leave "Create the repeating payment" ticked, then delete your old manual "First National" repeat expense.
4. For cards, set the statement day and last 4 digits. The last 4 digits let receipt scans match the right card.

## Updating the app
Upload changed files to the repo. The app picks up the new version the next time it opens.

## Files
| File | Purpose |
|---|---|
| `index.html`, `styles.css` | Shell and styling |
| `js/model.js` | Data model, balances, recurrence, mortgage math, sync merge |
| `js/app.js` | All screens |
| `js/sync.js` | Google sign-in, Drive sync, Calendar reminders |
| `js/receipt.js` | OCR, receipt parsing, merchant learning |
| `js/db.js` | On-device storage (IndexedDB) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installable app and offline support |

## Android app (Samsung / any Android phone)
GitHub Actions builds this repo into a real installable Android app (`ca.kamal.moneybook`). The app is a Trusted Web Activity: it runs this site full-screen through Chrome, so Google sign-in, Drive sync, the camera for receipts and notifications all work.

- **Build:** runs on every change to `android/`, or manually from **Actions › Build Android app › Run workflow**.
- **Secrets needed:** two private repo secrets, `KEYSTORE_B64` (the signing key) and `KEYSTORE_PASSWORD`.
- **Install or update:** on the phone, open **Releases** (the latest "MoneyBook for Android" release) and tap `MoneyBook.apk`. Updates install over the top, and your data is kept.
- **Full-screen (no address bar):** needs `https://lalli87.github.io/.well-known/assetlinks.json`, served from the `lalli87.github.io` repo.
- **Signing key:** the key is never stored in this repo. It lives only in the repo secrets and in your private backup. Every update must be signed with the same key.

## Importing statements, CSVs and screenshots
Use **More › Import statement, CSV or screenshots** and pick several files at once. You can mix banks and cards in one go.
- **Supported layouts:** tuned for Scotiabank (PDF and CSV), Triangle/Canadian Tire (PDF and CSV), CIBC, Meridian (multi-account PDFs and Visa CSV) and EQ Bank/EQ Card CSV. Other banks work through a generic reader.
- **Account matching:** each file is matched to an account by its card/account number endings (set in the account's settings). For files without a number, the app learns the file type after you pick the account once.
- **Duplicates are unticked automatically:**
  - entries already in the app (same account and amount, within 3 days);
  - the same purchase in a PDF and a CSV of the same card;
  - both sides of one transfer (for example, the bank side "Pc To …1234" and the card side "Payment from …5678").
- **Pending items** are unticked until they post.
- **Scheduled entries:** an auto-posted repeat payment is corrected to the statement amount instead of being duplicated.
- **Card statements also save:** statement date, due date, balance due, minimum payment and equal-payment plans. These drive the due-date reminders and cycle prediction.

## Mortgage
- **Lender documents:** import the lender's PDFs (balance statement, annual statements, amortization schedule) from the import screen or the mortgage screen.
  - Balances become checkpoints, so the tracked balance matches the lender.
  - The schedule gives exact future interest/principal splits.
- **Link past payments** converts old lender-payment expenses (and their repeat) into mortgage payments. Each gets a description like "🏡 Principal $… · Interest $… · Balance $…".
- **Future payments** appear as scheduled only. They never reduce balances or monthly totals before their date.

## Reminders and suggestions
- **Needs attention** (top of Transactions) shows:
  - every card statement that isn't paid yet, using the statement balance due, or an estimate from your balance when no statement was imported;
  - utility bills you haven't added yet.
- **Smart suggestions** finds:
  - duplicate or outdated repeat payments;
  - regular charges that aren't scheduled. Phone and internet are added as auto-posting. Utilities become "remind me to add it" repeats, because their amounts vary.

## Privacy
This repository contains only the app's code. Your data lives on your devices and in your Google Drive app folder. Setup files made from your statements are imported through **More › Google Drive sync & backup › Import backup** and are never stored here.

## Planning, tax and security
- **Cash-flow forecast** (Accounts tab or More): shows the next 60 days for each bank account, including repeat payments, bill estimates, unpaid card statements (taken from the account that usually pays each card) and the next predicted statements. "Needs attention" warns you if an account is heading below $0.
- **Budgets** (More › Monthly budgets, or a category's settings): progress shows on the Stats tab, with warnings at 90% and when you're over.
- **Rental & business reports** (More): set a Purpose on accounts, categories, the mortgage or single transactions, choosing Rental, Shared home cost (counted at your rental %), or Business. Reports give tax-year totals by category. Only the interest part of mortgage payments is counted. Business reports also include an HST summary from the HST amounts you enter, and every report can be exported as CSV.
- **App lock** (More › App lock): a PIN plus optional fingerprint/face unlock on each device. The PIN is stored only as a salted hash.
- **Drive backups** (More › Drive backups): a dated copy is saved weekly during sync and the newest 8 are kept. You can restore any of them.
- **End-to-end encryption** (More › Google Drive sync & backup): turns on passphrase encryption for the Drive sync file and backups. Encryption uses AES-256-GCM, with the key made from your passphrase on the device (PBKDF2-SHA256, 600,000 rounds).
  - Google, or anyone who gets into your Google account, sees only ciphertext.
  - Each device asks for the passphrase once and keeps a non-exportable key.
  - The passphrase is never stored or uploaded. If you lose it, the Drive copies can't be recovered.

## Mixed bills (split categories)
- **One transaction, several categories:** a single transaction can be split across categories, for example a Walmart bill that's part groceries and part clothes. Accounts and statements still show one transaction for the full amount. Stats, budgets and reports count each part in its own category.
- **Scanning a receipt** reads its item lines and suggests a category for each one. HST goes on taxable items only, so basic groceries stay tax-free. Correct an item once and the app remembers that word next time.
- **Splitting by hand:** use "🧩 Split across categories" in the editor, or "Usual split here" to reuse your average split at that store.
- **Categories:** duplicate categories (same name) are merged automatically. "Add suggested categories" adds a full set with icons, without duplicating what you have.

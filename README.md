Leveled Hockey — Developer Reference

---

# 1. Local Development Setup

## Prerequisites

- [Node.js](https://nodejs.org) v22+ — install via [fnm](https://github.com/Schniz/fnm):
  ```bash
  curl -fsSL https://fnm.vercel.app/install | bash
  # Reopen terminal, then:
  fnm use --install-if-missing 22
  node --version  # should print v22.x.x
  ```
- A Vercel account — sign up at vercel.com, then ask to be added as a collaborator on the `leveled-hockey` project

## Steps

**1. Install**
```bash
npm install
```

**2. Link to Vercel project**
```bash
npx vercel login
npx vercel link
```
When prompted:
- Set up and deploy? → **Yes**
- Which scope? → select your account
- Link to existing project? → **Yes**
- Project name? → `leveled-hockey`

**3. Pull environment variables**
```bash
npx vercel env pull .env.local
```
This pulls all credentials from the Vercel dashboard into `.env.local`. Never commit this file — it is git-ignored. If a variable is missing, add it in the Vercel dashboard first, then re-run this command.

**4. Start the Stripe webhook listener** (required for registration emails)

Install the [Stripe CLI](https://stripe.com/docs/stripe-cli) if you haven't already, then run:
```bash
stripe login
stripe listen --forward-to localhost:3000/api/stripe-webhook
```
The CLI will print a signing secret like `whsec_test_...`. Add it to `.env.local`:
```
STRIPE_WEBHOOK_SECRET=whsec_test_...
```
Keep this terminal running while you develop. The `STRIPE_WEBHOOK_SECRET` for local dev is **different** from the production one — it comes from `stripe listen`, not the Stripe dashboard.

**5. Start the dev server**
```bash
npx vercel dev
```
Open [http://localhost:3000/register.html](http://localhost:3000/register.html). The calendar should load sessions from Google Sheets.

# 2. Google Sheets Structure

The site reads from two separate Google Spreadsheets, both shared with the service account `leveled-website@leveledhockey.iam.gserviceaccount.com`.

## Schedule Spreadsheet — Schedule Tab

A single flat tab containing all programs. **Header row (row 1) — must be exactly these 9 columns:**

| Program | Date (MM-DD-YY) | Time (24H clock) | End Time (24H clock) | Location | Max Participants | Age Group | Cost | SessionID |
|---|---|---|---|---|---|---|---|---|
| PEP | 05-02-26 | 9:00 | 10:00 | NSWC | 16 | U13 | 55 | PEP_05-02-26_09:00 |
| PUCK SKILLS | 05-09-26 | 9:00 | 10:00 | NSWC | 16 | U15 | 55 | PUCKSKILLS_05-09-26_09:00 |
| BATTLE CAMP | 05-10-26 | 10:00 | 11:00 | NSWC | 20 | U11 | 55 | BATTLECAMP_05-10-26_10:00 |

**Column rules:**
- **Program** — display name of the program. Valid values: `PEP`, `OVERSPEED`, `PUCK SKILLS`, `BATTLE CAMP`, `DEFENSE CAMP`
- **Date** — format `MM-DD-YY` (e.g. `05-02-26`)
- **Time** — format `H:MM` or `HH:MM`, 24-hour clock, no seconds (e.g. `9:00`, `13:00`)
- **End Time** — same format as Time
- **Location** — rink name (e.g. `NSWC`, `Canlan North Van`)
- **Max Participants** — set to `0` to mark a session as full on the calendar
- **Age Group** — values: `U9`, `U11`, `U13`, `U15`
- **Cost** — drop-in price in CAD (e.g. `55`). This is the amount actually charged through Stripe at checkout. Leave blank to fall back to the $55 default.
- **SessionID** — format: `{PROGRAMCODE}_{MM-DD-YY}_{HH:MM}`. Program code is the program name with spaces removed (e.g. `PUCK SKILLS` → `PUCKSKILLS`, `BATTLE CAMP` → `BATTLECAMP`, `DEFENSE CAMP` → `DEFENSECAMP`). Set once, never change. Must be unique — two sessions on the same day for the same program must use different times.

## Schedule Spreadsheet — `DiscountCodes` Tab

Discount codes entered at checkout. Read only by the server (`api/coupons.js`); never exposed to the public. Keep the spreadsheet shared only with the service account and your team.

| Column | Notes |
|---|---|
| **Code** | What the customer types. Case-insensitive. |
| **SessionIDs** | Comma-separated `SessionID`s the code works for (e.g. `PEP_12-10-26_16:00,PEP_12-17-26_16:00`), or `all` for every session. Blank matches no sessions. |
| **DiscountAmount** | Dollars off the price **before** GST (e.g. `10`). Capped so the charge never drops below Stripe's minimum. |

To disable a code, delete its row. There are no expiry dates or usage limits.

## Winter 2027 Power Edge Pro (full-program package)

Wednesday (advanced, `winter-pep-2027`) and Thursday (`winter-pep-2027-thu`) cohorts, 10 sessions each, $630 + GST for the package. Each session has 18 seats: 14 reserved for full-program registrants, 4 sold as drop-ins (also shown on `register.html`). Session IDs/dates are hard-coded in both `winter-pep.js` (client) and `api/winter-pep-config.js` (server) and must match the `SessionID` column of the Schedule sheet. A package purchase writes one Registrations row per session; rows are told apart from drop-ins by the `Winter 2027 Power Edge Pro` prefix in the Session Label column, so do not change that label once registrations exist. A discount code applies to a full-program purchase if its `SessionIDs` include `all`, `WEDNESDAY_PEP` (Wednesday program) or `THURSDAY_PEP` (Thursday program) exactly; the discount comes off the $630 pre-tax price. After the program closes, raise `WINTER_PEP_DROPIN_CAP` in `api/winter-pep-config.js` to open unsold seats to drop-ins.

## Registrations Spreadsheet — `Registrations` Tab

Populated automatically by the Stripe webhook after payment is confirmed. Do not reorder columns.

| Col | Field | Notes |
|---|---|---|
| A | Timestamp | ISO 8601, written by webhook after payment succeeds |
| B | Session ID | e.g. `PEP_05-02-26_09:00` |
| C | Session Label | Human-readable, e.g. `PEP - 05-02-26 at 9:00 (NSWC)` |
| D | Player First | |
| E | Player Last | |
| F | Age Group | U9 / U11 / U13 / U15 / U18 |
| G | Competitive Level | House/C / B / A / AA / AAA / Other |
| H | Association | Current team, e.g. `Burnaby Bulldogs` |
| I | Parent Name | |
| J | Phone | |
| K | Email | |
| L | Discount Code | Code used at checkout, if any. Written by webhook. |
| M | Payment Intent ID | Stripe PI ID (e.g. `pi_3abc...`), written by webhook. Leave blank for cash/e-transfer registrations added manually. |

**Note:** No row is written at form submission — the row is only inserted after Stripe confirms payment via the webhook. Any row present in this sheet is considered an approved registration.


### Manually Adding Registration
Fill out "Session ID", "Player First", and "Player Last" in the Registrations excel (Highlighted in green for your convenience). You can leave all other fields blank. The site will automatically recognize the registration if you do it manually.
---

# 3. Services

## Vercel
**Purpose:** Hosts the website and runs all serverless API functions (`api/*.js`). Handles deployments from GitHub — every push to `main` auto-deploys to production; every PR gets a unique preview URL.

**Cost:** Free (Hobby plan). Includes 100 GB bandwidth/month and serverless function execution within generous limits. Upgrade to Pro ($20 USD/month) if bandwidth or execution limits are exceeded.

---

## GitHub
**Purpose:** Source control and collaboration. The Vercel integration watches this repo and triggers deployments automatically.

**Cost:** Free.

---

## Google Sheets + Google Cloud (Sheets API)
**Purpose:** Acts as the database. The Schedule spreadsheet stores session data that populates the calendar. The Registrations spreadsheet stores every registration submission. A Google Cloud service account authenticates the server's read/write calls.

**Cost:** Free. The Sheets API has a limit of 300 read requests per minute, which is far more than this site needs.

---

## SendGrid
**Purpose:** Sends transactional emails to parents — a confirmation email after payment is received and registration confirmed.

**Cost:** Free tier — 100 emails/day. Sufficient for current volume.

**Required env vars:** `SENDGRID_API_KEY`, `EMAIL_FROM` (must be a verified sender in the SendGrid dashboard).

---


## Stripe
**Purpose:** Handles online payments at registration — supports credit card, Apple Pay, and Google Pay. A webhook (`/api/stripe-webhook`) marks the registration as paid in Google Sheets and sends the confirmation email when payment succeeds.

**Cost:** No monthly fee. Per-transaction fee: **2.9% + $0.30 CAD** per successful charge (standard Canadian rate). On a $55 session, Stripe keeps ~$1.90; the remainder is deposited to the linked bank account.

**Required env vars:** `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.

**Local dev:** Use test keys (`sk_test_...`) and the webhook secret printed by `stripe listen` (see step 4 above).

**Production webhook setup:**
1. Go to **Stripe Dashboard → Developers → Webhooks → Add endpoint**
2. URL: `https://your-domain.com/api/stripe-webhook`
3. Event: `payment_intent.succeeded`
4. Copy the signing secret (`whsec_...`) and add it to Vercel as `STRIPE_WEBHOOK_SECRET` (production environment)

**Note:** The production `STRIPE_WEBHOOK_SECRET` (from the Stripe dashboard) and the local one (from `stripe listen`) are different values — do not mix them up.

---

# 4. Making the Site Visible on Google Search

## Why the site may not appear in Google results

Google doesn't automatically discover new websites. You need to submit it, and the site needs a few files to help Google crawl it correctly.

## Steps

**1. Add a `sitemap.xml` to the project**

A sitemap tells Google which pages exist. Create a file named `sitemap.xml` in the project root:
```xml
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://your-domain.com/</loc></url>
  <url><loc>https://your-domain.com/register.html</loc></url>
  <url><loc>https://your-domain.com/contact.html</loc></url>
</urlset>
```
Replace `your-domain.com` with the actual live domain. Commit and deploy.

**2. Add a `robots.txt` to the project**

A robots.txt tells Google it is allowed to crawl the site. Create a file named `robots.txt` in the project root:
```
User-agent: *
Allow: /

Sitemap: https://your-domain.com/sitemap.xml
```
Replace `your-domain.com` with the actual live domain. Commit and deploy.

**3. Set up Google Search Console**

1. Go to [search.google.com/search-console](https://search.google.com/search-console)
2. Click **Add property** and enter your domain
3. Verify ownership — the easiest method is the **HTML file** option: Google gives you a small `.html` file to drop in the project root, then deploy it
4. Once verified, you have access to the Search Console dashboard for this site

**4. Submit the sitemap**

Inside Google Search Console:
1. Click **Sitemaps** in the left sidebar
2. Enter `sitemap.xml` in the field and click **Submit**

Google will now crawl and index the site. Initial indexing typically takes **a few days to a couple of weeks**.

**5. Request indexing (optional, speeds things up)**

In Google Search Console, use the **URL Inspection** tool:
1. Paste your homepage URL (`https://your-domain.com/`)
2. Click **Request Indexing**

Repeat for `register.html` and `contact.html` if desired.

---

# 5. TODO / Backlog

## Done
- [x] **Google Search visibility** — `sitemap.xml`, `robots.txt`, Search Console submitted, indexing requested.

## Pending
- [ ] **Session end time on cards** — Session cards and week-detail pills currently show only start time (e.g. "9:00 AM"). Display the end time or duration (e.g. "9:00 AM – 10:00 AM") so parents know at a glance how long each session runs.
- [ ] **Email subscription list + admin notifications** — Collect subscriber emails (footer form + opt-in checkbox at registration). Store in Google Sheets. Private admin page lets the site owner compose and blast a notification email to all subscribers, with SMS verification code before sending.

---

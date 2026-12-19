# Charter flight price monitor

Checks Rainbow ([r.pl](https://r.pl/bilety-czarterowe)) charter flight prices every hour,
keeps a price history, emails you when prices drop and publishes a dashboard on GitHub Pages.

Monitored now: **Poznań → Bangkok**, **Poznań → Phu Quoc**, **Katowice → Bangkok**, **Katowice → Phuket**,
**Katowice → Phu Quoc**, **Katowice → Cancun**, **Warszawa → Cancun**, **Katowice → Puerto Vallarta**
and **Warszawa → Penang**, departures 26 Dec 2026 – 28 Feb 2027,
trips of 12–17 days (the charters only offer about 1 or 2 weeks, so this means the two-week trips).

## How it works

- `.github/workflows/monitor.yml` runs every hour (at minute 17) on GitHub Actions and only checks prices.
- `src/check.js` loads one r.pl page per departure date and reads the flight data embedded in the page.
  A trip's price per person is the outbound price plus the return price; the total comes from r.pl.
- Prices are saved to `docs/data/data.json` and committed. A new history point is stored only when a price changes.
- An email is sent when a trip reaches a new lowest price, the cheapest trip changes, or a trip appears
  or comes back. Price rises alone don't send email.
- The dashboard (`docs/`) is a static page. On GitHub Pages it reads `docs/data/data.json` directly from the
  repository (`raw.githubusercontent.com`), so new prices appear without redeploying the page. GitHub caches that
  file for up to 5 minutes. Locally (`npm run serve`) it reads the local file.
- `.github/workflows/pages.yml` publishes the dashboard only when the page files in `docs/` change, or when
  started by hand.
- If a check fails, the workflow run fails (GitHub emails you about failed runs) and the dashboard shows
  a warning. It also warns when prices are more than 3 hours old.

## Configuration

`config.json` holds the departure window, trip length, destinations and the pause between requests.
To add a route, add an entry with a unique `id`, the departure airport code (`from`, e.g. `KTW`) and its
name (`fromName`), and the path from the r.pl charter page URL, for example `/bilety-czarterowe/wietnam/phu-quoc`.
Don't change the `id` of an existing route, or its price history starts over.

Repository secrets (Settings → Secrets and variables → Actions):

| Secret | Purpose |
| --- | --- |
| `TRAVELLER_BIRTH_DATES` | Optional. Birth dates of all travellers, comma separated (`1990-01-01,2015-05-05`). Used for prices and totals; never published. Defaults to 2 adults. |
| `SMTP_HOST`, `SMTP_PORT` | Mail server, for Gmail `smtp.gmail.com` and `465`. |
| `SMTP_USER`, `SMTP_PASS` | Mail account and app password (for Gmail, create an app password). |
| `ALERT_EMAIL_TO` | Where alerts go. |
| `SMTP_FROM` | Optional sender address; defaults to `SMTP_USER`. |

To check that email works, run the workflow manually (Actions → Check flight prices → Run workflow)
with **Send an email with current prices** ticked.

## Running locally

Requires Node.js 22 or later.

```powershell
npm install
npm test            # unit tests
npm run check       # fetch prices now and update docs/data/data.json
npm run serve       # dashboard at http://localhost:8080 (set PORT to change)
npm run test-email  # check prices and send the summary email
```

Local runs read the same settings from a `.env` file (not committed), for example:

```
TRAVELLER_BIRTH_DATES=1990-01-01,1990-01-01
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=you@gmail.com
SMTP_PASS=your-app-password
ALERT_EMAIL_TO=you@gmail.com
```

## Limitations

- r.pl has no public API. The checker reads data embedded in the page, so a site redesign can break it;
  this shows up as a failed run and a dashboard warning rather than wrong prices.
- GitHub may start scheduled runs late or skip one at busy times.
- The repository must be public for free GitHub Pages, so the price history is public.
  Traveller birth dates stay in secrets and are not written to the data file or booking links.

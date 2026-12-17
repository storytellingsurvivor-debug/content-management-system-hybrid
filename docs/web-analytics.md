# Web Analytics (Google Analytics 4)

A Vercel-style traffic dashboard inside the CMS, reading the existing Happy
Milo GA4 property. It adds **no tracker, no database, no paid service**: the
public site keeps its current Google Analytics tag, and the CMS only *reads*
reports through the official GA4 Data API.

Open it: connect to **Happy Milo** in the CMS, then pick the **Web Analytics**
tab (top right of the tab bar). The tab is only shown for the Happy Milo brand.
`?tab=analytics` in the URL (plus the range, filters, metric and comparison
toggle) is kept, so a refresh lands back on the same view once you reconnect.

```
Browser (CMS tab)                   Netlify function (Next route handlers)        Google
──────────────────                  ──────────────────────────────────────        ──────
WebAnalyticsSection ─ x-milo-cms-key ─▶ /api/analytics/overview   ─┐
  (range, filters in URL)              /api/analytics/breakdown   ─┼─ cache ─▶ GA4 Data API v1
RealtimeIndicator (60 s, visible tab) ▶ /api/analytics/realtime   ─┘            (service account)
```

## What you see

| Area | Content | GA4 source |
| --- | --- | --- |
| Header | Range picker (Today, Yesterday, Last 7/14/30/90 days, Custom), refresh, last update, time zone | — |
| Realtime | `● 12 active users · Last 30 min`, refreshed every ~60 s while the tab is visible | `runRealtimeReport` › `activeUsers` |
| Metrics | Visitors, Page Views, Sessions, Bounce Rate + change vs the previous equal period | `totalUsers`, `screenPageViews`, `sessions`, `bounceRate` |
| Chart | Hourly for Today/Yesterday (and single custom days), daily otherwise; optional dashed previous-period line | `dateHour` / `date` |
| Pages card | Pages · Landing pages | `pagePath` · `landingPage` |
| Sources card | Sources · Mediums · Channels · Referrer URLs | `sessionSource` · `sessionMedium` · `sessionDefaultChannelGroup` · `pageReferrer` |
| Countries | Flag, visitors, share | `country` (+ `countryId`) |
| Devices card | Devices · Browsers · Operating systems | `deviceCategory` · `browser` · `operatingSystem` |

Click any row to filter the whole dashboard by it (France, google, `/fr/happy-wall`,
mobile…). Filters on different dimensions combine (France **and** google);
clicking another value of the same dimension replaces it; clicking the active
row, the chip's ×, or **Clear all** removes it. Column headers sort; **View all**
opens up to 1,000 rows with search.

### How the numbers are computed

- **Period totals come straight from GA4** (a report with no date dimension).
  Visitors are never summed from daily uniques, bounce rate is never an average
  of daily rates.
- **"Last N days" = N complete days ending yesterday** (GA4's own convention),
  compared with the N days before. Today is its own preset.
- **Today** is compared with the **same hours of yesterday** (00:00 → current
  hour), not with all of yesterday, so the morning check is fair.
- **Change**: relative % for counts; **percentage points** for bounce rate (a
  lower bounce rate is shown green). Previous = 0 shows "New".
- **Dates are the GA4 property's time zone** (read from GA4, shown in the header).
- The bucket in progress (today / current hour) is drawn **dashed**. Ranges that
  touch the last 48 h carry a note that GA4 may still be processing them.
- GA4 **thresholding** and **"(other)" row** flags returned by GA4 are shown under
  the chart when they apply.
- Shares (%) use GA4's de-duplicated visitors total for the period.
- Expect differences from historical Vercel numbers: different tracking,
  consent handling and visitor definitions.

### Filter compatibility

When filters are active, each report is first checked with GA4's
`checkCompatibility` (result cached 24 h per field combination). A table GA4
cannot compute with the active filters says so instead of silently dropping
the filter; if the headline itself is incompatible the dashboard shows an error.
Note that event-scoped filters (Page) combined with session metrics mean
"sessions that viewed this page", which is how GA4 itself defines them.

## Setup (once)

You need: access to the Google Cloud project that owns the service account,
and **Administrator** (or Editor) rights on the GA4 property to add a user.

### 1. Enable the Google Analytics Data API

1. Open <https://console.cloud.google.com/> and select the service account's
   project (for `happy-milo-analytics@gen-lang-client-0625202573.iam.gserviceaccount.com`
   that is **gen-lang-client-0625202573**).
2. **APIs & Services › Library**, search **Google Analytics Data API**, open it,
   click **Enable**. (Direct link:
   <https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com>.)

### 2. Create the service account (skip if it already exists)

**IAM & Admin › Service Accounts › + Create service account**. Name it e.g.
`happy-milo-analytics`, click **Create and continue**, grant **no project
role** (access is granted in GA4, not in Cloud), **Done**.

### 3. Get the credentials

1. Open the service account › **Keys** › **Add key › Create new key › JSON ›
   Create**. A JSON file downloads.
2. From it you need two values: `client_email` and `private_key`.
3. Never commit this file or paste it in chat/tickets. Once the values are in
   Netlify, delete the local file (you can always create a new key and revoke
   the old one under **Keys**).

If key creation is blocked, an organization policy
(`iam.disableServiceAccountKeyCreation`) is active; an org admin must allow it
for this project.

### 4. Grant Viewer access in GA4

1. <https://analytics.google.com> › **Admin** (gear, bottom left) › make sure the
   Happy Milo property is selected.
2. **Property › Property access management** › **+** › **Add users**.
3. Email: the service account `client_email`. Role: **Viewer**. Untick
   "Notify new users by email". **Add**.

### 5. Find the numeric property ID

**Admin › Property › Property details** › **PROPERTY ID** (top right), a number
such as `559331917`. Do **not** use the `G-XXXXXXX` **measurement ID** from
*Data streams*: that identifies the tracking tag, not the property. The
dashboard refuses a `G-` value with an explicit message.

### 6. Configure the environment variables

| Variable | Value |
| --- | --- |
| `GA_PROPERTY_ID` | numeric property ID, e.g. `559331917` |
| `GA_CLIENT_EMAIL` | `client_email` from the JSON |
| `GA_PRIVATE_KEY` | `private_key` from the JSON, including the `BEGIN/END PRIVATE KEY` lines |

(`GA4_PROPERTY_ID`, `GA4_CLIENT_EMAIL`, `GA4_PRIVATE_KEY` are accepted as aliases.)

**Locally**: copy `.env.example` to `.env.local` (git-ignored) and fill the
three values. The key may stay on one line with `\n` escapes, exactly as in the
JSON, wrapped in double quotes:

```
GA_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n"
```

**Netlify**: *Site configuration › Environment variables › Add a variable*
for each of the three. Scope: **Functions** is enough. For `GA_PRIVATE_KEY`
tick **Contains secret values**. Paste the key either with its `\n` escapes
or as real multi-line text — both work. Then **Deploys › Trigger deploy**:
functions only see new variables after a deploy.

None of these variables has a `NEXT_PUBLIC_` prefix, so they never reach the
browser bundle; they are only read by `src/lib/webAnalytics/config.ts` on the
server.

### 7. Test the connection

1. Open the CMS, connect to **Happy Milo**, open **Web Analytics**. Numbers and
   the green realtime dot mean everything works.
2. Otherwise the dashboard tells you what is wrong:

| Message | Fix |
| --- | --- |
| *Google Analytics is not connected yet — Missing …* | Variable missing on this deploy (step 6), redeploy |
| *GA_PROPERTY_ID holds a G- measurement ID* | Use the numeric ID (step 5) |
| *Google rejected the service account credentials* | Wrong/truncated `GA_PRIVATE_KEY` or `GA_CLIENT_EMAIL` (step 3) |
| *The Google Analytics Data API is not enabled…* | Step 1, wait a few minutes |
| *The service account cannot read this GA4 property* | Step 4, or wrong property ID |
| *quota is exhausted* | Wait; quotas refill hourly/daily |

From a terminal you can also call an endpoint directly (it needs the same Happy
Milo key you type in the CMS):

```bash
curl -s -H "x-milo-cms-key: $HAPPY_SUPABASE_ANON_KEY" https://<your-admin-host>/api/analytics/realtime
```

## Security

- GA4 credentials live only in server environment variables; the GA4 client
  uses the read-only `analytics.readonly` scope and the service account only
  has **Viewer** on the property.
- Every `/api/analytics/*` call must carry the admin's Happy Milo Supabase key
  (`x-milo-cms-key`, sent automatically by the dashboard). The server verifies
  it against the Happy Milo Supabase project — the URL is fixed server-side —
  with the same probe the CMS **Connect** button uses, and remembers a valid
  key (as a SHA-256 hash) for 10 minutes.
- **Limitation**: this is exactly as strong as the CMS's existing access model.
  If that key is also embedded in the public Happy Milo website (common for
  Supabase anon keys), whoever extracts it could read these aggregate traffic
  reports. Hardening the CMS as a whole (Netlify password protection, or real
  Supabase Auth login) would protect this dashboard too.
- All query parameters (range, dates, filters, breakdown, sort, limit) are
  validated on the server; answers are `Cache-Control: private, no-store`.

## Performance and cost

- One dashboard load = **2 GA4 calls** (a `batchRunReports` of 5 reports +
  one `runReport`), plus one tiny time-zone lookup per warm instance every 6 h.
  Other tabs, other sorts and "View all" are fetched only when opened.
- In-memory cache per warm Netlify function instance: 10 min for past ranges,
  5 min for ranges that include today, 45 s for realtime, identical concurrent
  requests share one call. The Refresh button bypasses the cache only for
  entries older than 60 s.
- If GA4 fails (quota, outage), the last cached answer (up to 6 h old) is
  served with a visible "could not refresh" warning; without one, an error is
  shown — a failure is never displayed as zero visitors.
- Realtime polling stops while the browser tab is hidden.
- Expected extra cost: **none**. The GA4 Data API is free within quota
  (standard properties: 200,000 core tokens/day per property; a dashboard load
  uses a few dozen), and a handful of function invocations per visit is far
  below Netlify's included usage.
- Requires Node 22+ (`NODE_VERSION = "22"` in `netlify.toml`); the GA4 client
  is kept out of the Next bundle (`serverExternalPackages`).

## Code map

| Path | Role |
| --- | --- |
| `src/lib/webAnalytics/model.ts` | Shared types, presets, validation, date maths, change computation |
| `src/lib/webAnalytics/config.ts` | Reads/validates `GA_*` env vars, fixes escaped newlines |
| `src/lib/webAnalytics/ga4Client.ts` | Official `@google-analytics/data` client (REST mode) behind `Ga4Api` |
| `src/lib/webAnalytics/reports.ts` | Reporting service: requests, batching, compatibility, normalization, errors |
| `src/lib/webAnalytics/cache.ts` | TTL cache, in-flight dedupe, stale fallback |
| `src/lib/webAnalytics/adminAuth.ts`, `http.ts` | Admin check and JSON/error plumbing of the routes |
| `src/app/api/analytics/{overview,breakdown,realtime}/route.ts` | Endpoints |
| `src/sections/WebAnalyticsSection/` | Dashboard: header, metric tabs, chart, breakdown cards, dialog, realtime |
| `src/lib/webAnalytics/webAnalytics.check.ts` | Fixture-based checks: `node --experimental-strip-types src/lib/webAnalytics/webAnalytics.check.ts` |

Out of scope for this version: Search Console, revenue/conversions, AI
insights, a second tracker, data migration.

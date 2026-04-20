# Watch Them Work

A civic-accountability platform for Ireland that joins three previously-separate datasets:

- **Lobbying returns** (`lobbying.ie` register, 2015-present)
- **Parliamentary questions & divisions** (Oireachtas API, 2015-present)
- **TDs' declared financial interests** (Register of Members' Interests, PDF-extracted)

No public tool in Ireland connects who is being lobbied, about what, and how they then vote or question government. This does.

## What you can do with it

- **Pick your constituency** and see a weekly digest of what the TDs representing you voted on, asked about, and were lobbied by.
- **Browse by topic** (nicotine, housing, immigration, climate, agriculture, health, Palestine) and see the full joined timeline — lobbying returns, parliamentary questions, and divisions interleaved chronologically.
- **Drill into any TD** for a structured profile: who's in their ear (with paid PR agencies flagged), what they're asking about, how they vote.
- **Search and filter** across ~540k questions, 114k lobbying returns, and 2,700 divisions — backed by SQLite FTS5 full-text search.

## A representative example: David Cullinane × nicotine

Cullinane is Sinn Féin's Health spokesperson and Waterford's most-lobbied TD. Pull his nicotine/tobacco file and you see:

- Industry side (JTI Ireland, Vape Business Ireland, Reduced Risk Products Association, CSNA) lobbying him across a decade
- Public-health side (Irish Cancer Society, Irish Heart Foundation, IMO) counter-lobbying
- His parliamentary questions to the Health Minister on the Public Health (Nicotine Inhaling Products) Bill
- A CSNA filing from Jan 2024 that explicitly cites one of his PQs as the reason for their return

All in one timeline, interleaved chronologically. This is the kind of story the data makes visible.

## Coverage

| Dataset | Rows | Range |
|---|---|---|
| Lobbying returns | 113,817 | Sep 2015 → present |
| Lobbying officials lobbied | 10,668 | — |
| Parliamentary questions | 541,403 | Sep 2015 → present |
| Dáil divisions | 2,706 | Sep 2015 → present |
| Vote records (Tá/Níl/Staon) | 239,539 | — |
| TDs (current + historical) | 287 | 32nd, 33rd, 34th Dáileanna |
| Bills with long-title descriptions | 1,493 | — |
| Declared interests | 264 | 2025 register |

The join window is ~10.5 years — every lobbying return has parliamentary data alongside it.

## Stack

- **Node.js + better-sqlite3** — all routes are server-rendered HTML, no frontend framework
- **SQLite + FTS5** — single-file datastore with full-text indexes on questions, lobbying subjects, and vote debate titles
- **Python (pdfplumber)** — for extracting declared interests + donations from PDFs
- Total: ~2,800 lines of JavaScript across 12 modules, one-file CSS

## Running locally

```bash
npm install
# build the database (takes ~20 minutes end-to-end)
node ingest.js                # Oireachtas API: members, votes, PQs (2015→)
node ingest_bills_only.mjs    # bills + sponsors with long titles
node ingest-lobbying.js       # lobbying register sweep (~20 min)
# optionally: python extract_interests.py / extract_donations.py

# start the dashboard
node server.js                # http://localhost:4000
```

First boot builds FTS indexes and warms topic caches (~10s).

## CLI tools

- `node dossier.js "TD Full Name"` — per-TD text report (top lobbyists, policy areas, paid-agency exposure, voting breakdown, recent votes)
- `node bill-file.js "topic"` — full topic file: matching bills + sponsors, divisions with party breakdowns, PQs by asker, lobbying by side, a chronological timeline

Both run against the local SQLite file.

## Project structure

```
server.js                 # http server + routes (~100 lines)
src/
  db.js                   # DB open, FTS + isCurrent migrations, shared queries
  helpers.js              # pure utilities (escaping, date math, translation)
  bills.js                # billInfoForTitle + billChip with cache
  topics.js               # topic config + card/full data functions
  views/
    layout.js             # CSS + layout wrapper
    index.js              # /
    find.js               # /find
    topic.js              # /topics, /topic/:slug
    constituency.js       # /constituency/:name
    profile.js            # /td/:code, /td/:code/raw
    week.js               # /week/:YYYY-MM-DD/constituency/:name
ingest.js                 # Oireachtas API scrape (resumable, paginated past 10k cap)
ingest-lobbying.js        # lobbying.ie sweep (~140k IDs, resumable)
ingest_bills_only.mjs     # bills + long titles
extract_interests.py      # PDF → interests table
extract_donations.py      # PDF → donations table (noisy — WIP)
dossier.js                # CLI: per-TD report
bill-file.js              # CLI: per-topic report
```

## Known limitations

- **Donations data is flaky** — PDF extraction frequently mangles donor names. Table exists but I wouldn't rely on it yet.
- **Interests data lacks per-declaration dates** — only the 2025 register is loaded.
- **No ministerial diary scrape** — ministerial meetings published separately from the lobbying register are not yet captured.
- **Bill↔vote linkage is title-based** — matched on `debateTitle` prefix; occasionally over- or under-matches.
- **`isCurrent` flag is activity-heuristic** — a TD who hasn't voted or asked a PQ since Nov 2024 is treated as "historical" even if they're still formally seated.

## License

[MIT](./LICENSE)

## Data sources

- **[api.oireachtas.ie](https://api.oireachtas.ie/)** — open API, CC-BY-style reuse
- **[api.lobbying.ie](https://www.lobbying.ie/)** — public register under the Regulation of Lobbying Act 2015
- **[oireachtas.ie Register of Members' Interests](https://www.oireachtas.ie/en/members/register-of-members-interests/)** — annual PDF

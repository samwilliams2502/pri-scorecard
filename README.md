# PRI Peril Scorecard

A screening scorecard for four political risk insurance (PRI) perils across emerging and frontier markets, built on public World Bank data.

**Live site:** https://pri.samuelcwilliams.co.uk/ (also reachable at samwilliams2502.github.io/pri-scorecard, which redirects)
**Methodology:** [methodology.html](methodology.html)

> Screening tool, not a pricing model. Scores indicate relative exposure to each peril from public indicators. They do not represent premium rates, underwriting decisions or investment advice.

## What it does

### Country universe

Rebuilt from World Bank metadata on every data refresh (rule in `scoring.json` → `universe`):

- every economy the World Bank classifies as **low, lower-middle or upper-middle income** (regional and income aggregates excluded),
- with a **population of at least 1 million**,
- and data for **at least 50% of the indicators**;
- plus everything in `universe.include` (always in, whatever its income group or coverage; this is how high-income emerging markets such as Saudi Arabia are added),
- minus anything in `universe.exclude`.

Countries dropped for thin coverage are listed in `data.json` under `dropped_for_coverage`. Display names can be tidied in `universe.display_names`.

### Perils

| Peril | Indicators (default weight) |
|---|---|
| Confiscation, expropriation, nationalisation and deprivation (CEND) | WGI Rule of Law (60), WGI Regulatory Quality (40) |
| Political violence | WGI Political Stability / Absence of Violence (100) |
| Currency inconvertibility and transfer restriction | Reserves in months of imports (40), CPI inflation (35), current account % GDP (25) |
| Contract frustration and sovereign non-payment | Debt service % exports (30), external debt % GNI (25), WGI Government Effectiveness (25), WGI Control of Corruption (20) |

- Each indicator is scored 0–100 linearly between fixed "good" and "bad" bounds set in `scoring.json`. Scores are **not** rescaled across the country set.
- Each peril score is the weighted average of its indicator scores, banded Low / Medium / High / Severe.
- There is **no composite score**.
- Each value uses its latest available year, which is shown in the drill-down. Values older than three years are flagged.
- **Structural gaps** are handled by a documented rule in `scoring.json` → `structural_gaps`, not per country. Currently: high-income economies don't report to the World Bank's International Debt Statistics, so when debt service and external debt are the *only* missing contract-frustration indicators for a high-income country, that peril is scored on Government Effectiveness and Control of Corruption alone (weights rescaled) and marked ◇ "Governance-only score".
- **Missing data is never imputed.** Outside the structural-gap rule, a peril with any missing indicator shows as a gap by default. Visitors can opt in to scoring on partial data, which excludes the missing indicator and marks the cell with †.
- Visitors can search by country name or ISO code, filter by region, income group or analyst overlay, and sort any peril column (click once for worst first, again for best first, a third time to return to A–Z).
- Visitors can change indicator weights with sliders. The page says when non-default weights are in use.

## Files

| File | Purpose |
|---|---|
| `index.html`, `assets/` | The scorecard (vanilla HTML/CSS/JS, no build step) |
| `methodology.html` | Methodology page |
| `scoring.json` | Country universe rule, indicator codes, bounds, default weights and bands. Single source of truth for the page and the fetch script |
| `fetch_data.py` | Pulls indicators from the World Bank API and writes `data.json` (standard library only, no API key) |
| `data.json` | Generated. Do not edit by hand |
| `overlay.json` | Analyst overlay (see below) |
| `.github/workflows/refresh-data.yml` | Runs `fetch_data.py` quarterly and on demand, and commits `data.json` |

## Updating CSS or JS

Browsers cache `assets/style.css` and `assets/app.js`, so a returning visitor can see new HTML with old styling. After changing either file, bump the `?v=` value on its `<link>`/`<script>` tag in `index.html` and `methodology.html` (e.g. `?v=20270115-1`).

## Refreshing the data

The **Refresh data** workflow runs at 06:00 UTC on 1 January, April, July and October. To run it now: **Actions → Refresh data → Run workflow**.

If any indicator cannot be fetched, the script exits without writing, so a failed run never replaces good data with gaps.

To run it locally:

```bash
python fetch_data.py
python -m http.server 8000   # then open http://localhost:8000
```

## Analyst overlay

`overlay.json` lets the analyst move one peril for one country up or down **one band** from the model band, with a mandatory one-line rationale. The model score is never changed; the page shows both the model band and the overlay, marked ▲/▼, with the rationale in the tooltip and drill-down.

```json
{
  "overlays": [
    {
      "country": "UKR",
      "peril": "pv",
      "adjustment": 1,
      "rationale": "One line, max 200 characters.",
      "author": "Samuel Williams",
      "date": "2027-01-15"
    }
  ]
}
```

| Field | Rule |
|---|---|
| `country` | ISO3 code of a country in the current universe |
| `peril` | `cend`, `pv`, `ccy` or `cf` |
| `adjustment` | `1` (one band worse) or `-1` (one band better) |
| `rationale` | Required, one line, 200 characters max |
| `author` | Optional |
| `date` | Required, `YYYY-MM-DD` |

Invalid entries are ignored and listed in a notice on the page. Duplicate country–peril pairs keep the first entry.

## Data

World Bank Open Data, licensed CC BY 4.0: Worldwide Governance Indicators, World Development Indicators and International Debt Statistics.

Built by Samuel Williams · [samuelcwilliams.co.uk](https://samuelcwilliams.co.uk)

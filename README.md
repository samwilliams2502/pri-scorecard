# PRI Peril Scorecard

A screening tool that scores about 120 emerging and frontier markets on the four classic political risk insurance (PRI) perils, using public World Bank data. Each peril is scored and banded on its own; there is no composite country score.

**Live site:** https://pri.samuelcwilliams.co.uk/ (also reachable at samwilliams2502.github.io/pri-scorecard, which redirects)
**Methodology:** [methodology.html](methodology.html)

> Screening tool, not a pricing model. Scores indicate relative exposure to each peril from public indicators. They do not represent premium rates, underwriting decisions or investment advice.
>
> Country score, not transaction risk. A score describes country-level conditions associated with each peril. The risk of a particular deal also depends on the sector, the investor and its ownership, where the assets are, the government or state entity involved, the policy wording and any guarantees or mitigants.

## The four perils

- **CEND**: confiscation, expropriation, nationalisation and deprivation of an investor's assets.
- **Political violence**: war, civil war, terrorism, strikes, riots and civil commotion.
- **Currency inconvertibility and transfer restriction**: being unable to convert local currency or move it out of the country.
- **Contract frustration and sovereign non-payment**: a government or state entity failing to honour a contract or a payment obligation.

## What it does

### Country universe

A **rule-based core with selected strategic additions**, rebuilt from World Bank metadata on every data refresh (rule in `scoring.json` → `universe`):

- every economy the World Bank classifies as **low, lower-middle or upper-middle income** (regional and income aggregates excluded),
- with a **population of at least 1 million**,
- and data for **at least 50% of the indicators**;
- plus everything in `universe.include` (always in, whatever its income group or coverage; this is how high-income emerging markets such as Saudi Arabia are added),
- minus anything in `universe.exclude`.

Most of the include list (the original 25 markets) already qualifies under the rule. The countries that are in only because of the include list are the selected strategic additions; after the December 2026 refresh these are nine high-income markets: Saudi Arabia, UAE, Qatar, Kuwait, Oman, Bahrain, Chile, Panama and Uruguay (110 rule-based + 9 additions = 119). The page and the methodology page show this split live.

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
- Each value uses its latest available year, which is shown in the drill-down. Values older than three years are flagged. Because each indicator uses its own latest year, one peril score can combine different years; the drill-down states each peril's data years and says when they are mixed (in practice the WGI-only perils are always single-year, while currency inconvertibility often mixes years).
- **Structural gaps** are handled by a documented rule in `scoring.json` → `structural_gaps`, not per country. Currently: high-income economies don't report to the World Bank's International Debt Statistics, so when debt service and external debt are the *only* missing contract-frustration indicators for a high-income country, that peril is scored on Government Effectiveness and Control of Corruption alone (weights rescaled) and marked ◇ "Governance-only score". These scores use a different indicator set and **are not directly comparable** with full four-indicator scores; the page says so in the legend, under the table, in the tooltip and in the drill-down.
- **Missing data is never imputed.** Outside the structural-gap rule, a peril with any missing indicator shows as a gap by default. Visitors can opt in to scoring on partial data, which excludes the missing indicator and marks the cell with †.
- Visitors can search by country name or ISO code, filter by region, income group or analyst overlay, and sort any peril column (click once for worst first, again for best first, a third time to return to A–Z).
- Visitors can change indicator weights with sliders. The page says when non-default weights are in use.

## Files

| File | Purpose |
|---|---|
| `index.html`, `assets/` | The scorecard (vanilla HTML/CSS/JS, no build step) |
| `methodology.html` | Methodology page. Each section has a yellow “To write” box of questions; replace the box with the text once written. The side panels are filled live from `scoring.json`, `data.json` and `overlay.json` by `assets/methodology.js`, styled by `assets/methodology.css` |
| `scoring.json` | Country universe rule, indicator codes, bounds, default weights and bands. Single source of truth for the page and the fetch script |
| `fetch_data.py` | Pulls indicators from the World Bank API and writes `data.json` (standard library only, no API key) |
| `data.json` | Generated. Do not edit by hand |
| `overlay.json` | Analyst overlay (see below) |
| `.github/workflows/refresh-data.yml` | Runs `fetch_data.py` quarterly and on demand, rebuilds the preview image, and commits `data.json` and `assets/og-card.png` |
| `make_og_card.py`, `og/card.html` | Build the 1200×630 link preview image (`assets/og-card.png`) from the live heatmap in headless Chrome. Run `python make_og_card.py` to rebuild it by hand |

## Updating CSS or JS

Browsers cache `assets/style.css` and `assets/app.js`, so a returning visitor can see new HTML with old styling. The same applies to `assets/methodology.css` and `assets/methodology.js` (linked from `methodology.html` only). After changing any of them, bump the `?v=` value on its `<link>`/`<script>` tag in `index.html` and `methodology.html` (e.g. `?v=20270115-1`).

## Refreshing the data

The **Refresh data** workflow runs at 06:00 UTC on 1 January, April, July and October. To run it now: **Actions → Refresh data → Run workflow**.

GitHub pauses scheduled workflows in a public repository after 60 days with no activity. If the repository has been quiet for two months before a refresh date, check the Actions tab and re-enable the workflow if it shows as disabled.

If any indicator cannot be fetched, the script exits without writing, so a failed run never replaces good data with gaps.

To run it locally:

```bash
python fetch_data.py
python serve.py   # then open http://localhost:8000 (serves /methodology like GitHub Pages does)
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

## How it was built

Samuel Williams designed the framework: the choice of perils, the indicators behind each one, the weights, the country inclusion rule, the structural-gap rule and the overlay rules. The bounds and cut-offs are his provisional calls and are set out on the methodology page.

The site and data pipeline were built with AI-assisted tooling (Claude Code), working from that design. Every scoring choice lives in `scoring.json`, so it can be read and challenged without reading the code.

## Data

World Bank Open Data, licensed CC BY 4.0: Worldwide Governance Indicators, World Development Indicators and International Debt Statistics.

Built by Samuel Williams · [samuelcwilliams.co.uk](https://samuelcwilliams.co.uk)

#!/usr/bin/env python3
"""Fetch the scorecard's indicators from the World Bank API and write data.json.

Standard library only, no API key. Countries, indicators and candidate
World Bank codes are read from scoring.json so there is one source of truth.

For every country and indicator the script keeps the latest year with a
non-null value. Missing values are written as null and are never filled.

If any indicator cannot be fetched at all, the script exits non-zero and
does not overwrite data.json, so a failed refresh never replaces good data
with gaps.

Usage:
    python fetch_data.py                 # writes ./data.json
    python fetch_data.py --out other.json
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://api.worldbank.org/v2"
ROOT = Path(__file__).resolve().parent
LOOKBACK_YEARS = 15
RETRIES = 4
TIMEOUT = 60


def get_json(url: str):
    last_err = None
    for attempt in range(RETRIES):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "pri-scorecard-fetch/1.0"})
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as err:
            last_err = err
            time.sleep(2 ** attempt)
    raise RuntimeError(f"request failed after {RETRIES} attempts: {url} ({last_err})")


def fetch_series(code: str, source: int, iso3s: list[str], start: int, end: int):
    """Return (rows, meta) for one indicator across all countries, or None if the API rejects it."""
    countries = ";".join(iso3s)
    params = urllib.parse.urlencode(
        {"format": "json", "per_page": 20000, "date": f"{start}:{end}", "source": source}
    )
    url = f"{API}/country/{countries}/indicator/{urllib.parse.quote(code)}?{params}"
    payload = get_json(url)

    # Errors come back as [{"message": [...]}]
    if not isinstance(payload, list) or len(payload) < 2 or payload[1] is None:
        return None
    meta, rows = payload[0], payload[1]

    pages = int(meta.get("pages", 1) or 1)
    for page in range(2, pages + 1):
        more = get_json(f"{url}&page={page}")
        if isinstance(more, list) and len(more) > 1 and more[1]:
            rows.extend(more[1])
    return rows, meta


def latest_by_country(rows: list[dict]) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for row in rows:
        iso3 = row.get("countryiso3code") or (row.get("country") or {}).get("id")
        value = row.get("value")
        if not iso3 or value is None:
            continue
        try:
            year = int(row["date"])
        except (KeyError, ValueError, TypeError):
            continue
        if iso3 not in out or year > out[iso3]["year"]:
            out[iso3] = {"value": round(float(value), 4), "year": year}
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--config", default=str(ROOT / "scoring.json"))
    parser.add_argument("--out", default=str(ROOT / "data.json"))
    args = parser.parse_args()

    config = json.loads(Path(args.config).read_text(encoding="utf-8"))
    iso3s = [c["iso3"] for c in config["countries"]]
    end = dt.date.today().year
    start = end - LOOKBACK_YEARS

    indicators_out: dict[str, dict] = {}
    values: dict[str, dict] = {iso: {} for iso in iso3s}
    failures: list[str] = []

    for key, spec in config["indicators"].items():
        result = None
        used = None
        for code, source in spec["candidates"]:
            try:
                result = fetch_series(code, source, iso3s, start, end)
            except RuntimeError as err:
                print(f"  ! {key}: {err}", file=sys.stderr)
                result = None
            if result and latest_by_country(result[0]):
                used = (code, source)
                break
            result = None

        if result is None:
            print(f"FAIL {key}: no candidate code returned data", file=sys.stderr)
            failures.append(key)
            continue

        rows, meta = result
        latest = latest_by_country(rows)
        indicators_out[key] = {
            "wb_code": used[0],
            "wb_source": used[1],
            "wb_lastupdated": meta.get("lastupdated"),
        }
        for iso in iso3s:
            values[iso][key] = latest.get(iso)  # None when missing: a gap, never imputed
        print(f"ok   {key:<4} {used[0]:<20} {len(latest)}/{len(iso3s)} countries")

    if failures:
        print(f"Aborting without writing: {', '.join(failures)} could not be fetched.", file=sys.stderr)
        return 1

    data = {
        "generated_utc": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
        "source": "World Bank Open Data API (WDI, WGI, IDS)",
        "indicators": indicators_out,
        "values": values,
    }
    Path(args.out).write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

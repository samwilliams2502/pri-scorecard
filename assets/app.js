/* PRI peril scorecard: vanilla JS, no build step.
 * Loads scoring.json (config), data.json (World Bank values) and overlay.json
 * (analyst overlay), scores each peril 0-100 against fixed bounds, and renders
 * a heatmap, a per-country drill-down and weight sliders.
 */
(() => {
  "use strict";

  const state = {
    config: null,
    data: null,
    overlays: new Map(), // "ISO|peril" -> overlay
    overlayErrors: [],
    weights: {}, // peril -> { indicator: weight }
    allowPartial: false,
    countries: [], // from data.json, or the always-include list before the first refresh
    filter: { q: "", region: "", income: "", overlayOnly: false },
    sort: { key: "name", dir: 1, step: 0 },
    selected: null,
  };

  // ---------- helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) {
      if (c == null) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  };
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const fmt = (v, dp = 1) => (v == null ? "—" : Number(v).toFixed(dp));

  async function loadJSON(path, { optional = false } = {}) {
    const res = await fetch(path, { cache: "no-cache" });
    if (!res.ok) {
      if (optional) return null;
      throw new Error(`${path}: HTTP ${res.status}`);
    }
    return res.json();
  }

  // ---------- scoring ----------
  function indicatorScore(key, value) {
    if (value == null) return null;
    const { good, bad } = state.config.indicators[key];
    return clamp(((good - value) / (good - bad)) * 100, 0, 100);
  }

  function getValue(iso, key) {
    const v = state.data?.values?.[iso]?.[key];
    return v && v.value != null ? v : null;
  }

  function perilScore(iso, peril) {
    const weights = state.weights[peril.id];
    let total = 0, covered = 0, acc = 0;
    const parts = [];
    for (const [key, w] of Object.entries(weights)) {
      if (w <= 0) continue;
      total += w;
      const v = getValue(iso, key);
      const s = v ? indicatorScore(key, v.value) : null;
      parts.push({ key, weight: w, value: v, score: s });
      if (s != null) { covered += w; acc += s * w; }
    }
    if (total === 0) return { score: null, reason: "No indicators weighted", parts, coverage: 0 };
    const coverage = covered / total;
    if (covered === 0) return { score: null, reason: "No data", parts, coverage };
    if (coverage < 1) {
      const rule = structuralRule(iso, peril, parts);
      if (rule) return { score: acc / covered, structural: rule, parts, coverage };
      if (!state.allowPartial) return { score: null, reason: "Incomplete data", parts, coverage };
    }
    return { score: acc / covered, partial: coverage < 1, parts, coverage };
  }

  // A documented structural gap (scoring.json "structural_gaps"): the only missing
  // indicators are ones a whole class of country does not report.
  function structuralRule(iso, peril, parts) {
    const country = state.countries.find((c) => c.iso3 === iso);
    if (!country) return null;
    const missing = parts.filter((p) => p.score == null).map((p) => p.key);
    return (state.config.structural_gaps || []).find((r) =>
      r.peril === peril.id &&
      r.income_groups.includes(country.income) &&
      missing.length > 0 &&
      missing.every((k) => r.indicators.includes(k))) || null;
  }

  // Years of the values behind a peril score (indicators that have data).
  function perilYears(parts) {
    const ys = parts.filter((p) => p.value).map((p) => p.value.year);
    if (!ys.length) return null;
    const min = Math.min(...ys), max = Math.max(...ys);
    const stale = new Date().getFullYear() - min > state.config.stale_after_years;
    return { min, max, mixed: min !== max, stale };
  }
  const yearsText = (y) => (y.mixed ? `${y.min}–${y.max}` : String(y.max));

  // Plain statement that a structural-rule score uses a different indicator set.
  function comparabilityText(rule) {
    const peril = state.config.perils.find((p) => p.id === rule.peril);
    const all = Object.keys(peril.weights).length;
    const used = all - rule.indicators.length;
    return `Scored on ${used} of ${all} ${peril.label.toLowerCase()} indicators, so not directly comparable with full scores.`;
  }

  function bandIndex(score) {
    const bands = state.config.bands;
    let idx = 0;
    bands.forEach((b, i) => { if (score >= b.min) idx = i; });
    return idx;
  }

  // Borderline: the model score sits within `borderline.margin` points of a band
  // cut-off (scoring.json "borderline"), so a small change in data, bounds or
  // weights could move it into the next band. Uses the model score, before any overlay.
  const borderMargin = () => Number(state.config.borderline?.margin ?? 2);
  function borderline(score) {
    const margin = borderMargin();
    if (score == null || !(margin > 0)) return null;
    let best = null;
    state.config.bands.forEach((b, i) => {
      if (i === 0) return;
      const dist = Math.abs(score - b.min);
      if (dist <= margin && (!best || dist < best.dist)) {
        best = { dist, cut: b.min, above: score >= b.min, upper: b, lower: state.config.bands[i - 1] };
      }
    });
    return best;
  }
  const pts = (d) => { const r = Math.round(d * 10) / 10; return r === 0 ? "less than 0.1 points" : `${fmt(r)} point${r === 1 ? "" : "s"}`; };
  function borderlineText(bl) {
    const side = bl.above ? "above" : "below";
    const other = bl.above ? bl.lower.label : bl.upper.label;
    return `Borderline: ${pts(bl.dist)} ${side} the ${bl.upper.label} cut-off (${bl.cut}). A small change in data, bounds or weights could move it to ${other}.`;
  }
  const blMark = (cls = "") => el("span", { class: `bl-mark ${cls}`.trim(), "aria-hidden": "true" });

  function evaluate(iso, peril) {
    const r = perilScore(iso, peril);
    const ov = state.overlays.get(`${iso}|${peril.id}`) || null;
    if (r.score == null) return { ...r, base: null, final: null, overlay: ov, borderline: null };
    const base = bandIndex(r.score);
    const final = ov ? clamp(base + ov.adjustment, 0, state.config.bands.length - 1) : base;
    return { ...r, base, final, overlay: ov, borderline: borderline(r.score) };
  }

  // ---------- overlay validation ----------
  function loadOverlays(json) {
    const perilIds = new Set(state.config.perils.map((p) => p.id));
    const isos = new Set(state.countries.map((c) => c.iso3));
    const list = Array.isArray(json?.overlays) ? json.overlays : [];
    list.forEach((o, i) => {
      const where = `overlay #${i + 1}`;
      const problems = [];
      if (!isos.has(o.country)) problems.push("country not in the current universe");
      if (!perilIds.has(o.peril)) problems.push("unknown peril");
      if (o.adjustment !== 1 && o.adjustment !== -1) problems.push("adjustment must be +1 or -1");
      if (typeof o.rationale !== "string" || !o.rationale.trim()) problems.push("missing rationale");
      else if (o.rationale.length > 200 || /[\r\n]/.test(o.rationale)) problems.push("rationale must be one line, max 200 characters");
      if (typeof o.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) problems.push("date must be YYYY-MM-DD");
      const key = `${o.country}|${o.peril}`;
      if (!problems.length && state.overlays.has(key)) problems.push("duplicate country-peril pair");
      if (problems.length) state.overlayErrors.push(`${where} (${o.country ?? "?"}/${o.peril ?? "?"}): ${problems.join("; ")}`);
      else state.overlays.set(key, { ...o, rationale: o.rationale.trim() });
    });
  }

  // ---------- filtering ----------
  const norm = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  function overlayCount(iso) {
    return state.config.perils.filter((p) => state.overlays.has(`${iso}|${p.id}`)).length;
  }

  function filteredCountries() {
    const { q, region, income, overlayOnly } = state.filter;
    const nq = norm(q.trim());
    return state.countries.filter((c) =>
      (!nq || norm(c.name).includes(nq) || c.iso3.toLowerCase() === nq) &&
      (!region || c.region === region) &&
      (!income || c.income === income) &&
      (!overlayOnly || overlayCount(c.iso3) > 0));
  }

  function setupFilters() {
    const uniq = (key, label) => {
      const m = new Map();
      for (const c of state.countries) if (c[key]) m.set(c[key], c[label] || c[key]);
      return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    };
    const fill = (sel, entries) => { for (const [v, t] of entries) sel.append(el("option", { value: v, text: t })); };
    const regionSel = $("#f-region"), incomeSel = $("#f-income");
    fill(regionSel, uniq("region", "region"));
    const order = ["LIC", "LMC", "UMC", "HIC"];
    fill(incomeSel, uniq("income", "income_label").sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])));
    regionSel.disabled = regionSel.options.length <= 1;
    incomeSel.disabled = incomeSel.options.length <= 1;

    $("#f-search").addEventListener("input", (e) => { state.filter.q = e.target.value; renderTable(); });
    regionSel.addEventListener("change", (e) => { state.filter.region = e.target.value; renderTable(); });
    incomeSel.addEventListener("change", (e) => { state.filter.income = e.target.value; renderTable(); });
    $("#f-overlay").addEventListener("change", (e) => { state.filter.overlayOnly = e.target.checked; renderTable(); });
    $("#f-clear").addEventListener("click", () => {
      state.filter = { q: "", region: "", income: "", overlayOnly: false };
      $("#f-search").value = ""; regionSel.value = ""; incomeSel.value = ""; $("#f-overlay").checked = false;
      renderTable();
    });
    const nOv = new Set([...state.overlays.keys()].map((k) => k.split("|")[0])).size;
    $("#f-overlay-count").textContent = `(${nOv})`;
  }

  // ---------- rendering: heatmap ----------
  function sortedCountries() {
    const { key, dir } = state.sort;
    const rows = filteredCountries().map((c) => ({
      ...c,
      evals: Object.fromEntries(state.config.perils.map((p) => [p.id, evaluate(c.iso3, p)])),
    }));
    rows.sort((a, b) => {
      if (key === "name") return dir * a.name.localeCompare(b.name);
      const av = a.evals[key], bv = b.evals[key];
      // Gaps always sort last, whatever the direction.
      if (av.final == null && bv.final == null) return a.name.localeCompare(b.name);
      if (av.final == null) return 1;
      if (bv.final == null) return -1;
      return dir * (av.final - bv.final || av.score - bv.score);
    });
    return rows;
  }

  function renderTable() {
    const table = $("#heatmap");
    table.replaceChildren();
    const perils = state.config.perils;

    // Sorting cycles per column: first direction -> reversed -> back to A-Z by country.
    // Peril columns start worst-first; the country column just toggles A-Z / Z-A.
    const DEFAULT_SORT = { key: "name", dir: 1, step: 0 };
    const nextSort = (key) => {
      const cur = state.sort;
      if (key === "name") return cur.key === "name" ? { key, dir: -cur.dir, step: 0 } : { ...DEFAULT_SORT };
      if (cur.key !== key) return { key, dir: -1, step: 1 };
      return cur.step === 1 ? { key, dir: 1, step: 2 } : { ...DEFAULT_SORT };
    };
    const headCell = (label, key, sub) => {
      const active = state.sort.key === key;
      const ariaSort = active ? (state.sort.dir === 1 ? "ascending" : "descending") : "none";
      return el("th", { scope: "col", "aria-sort": ariaSort, class: "sortable" },
        el("button", {
          class: "sort", type: "button",
          title: key === "name" ? "Sort by country" : "Sort: worst first, then best first, then back to A–Z",
          onclick: () => { state.sort = nextSort(key); renderTable(); },
        },
          el("span", { class: "th-label" }, label,
            el("span", { class: "sort-ind", "aria-hidden": "true", text: active ? (state.sort.dir === 1 ? " ↑" : " ↓") : "" })),
          sub ? el("span", { class: "th-sub", text: sub }) : null));
    };

    table.append(el("thead", {}, el("tr", {},
      headCell("Country", "name"),
      perils.map((p) => headCell(p.label, p.id, p.long)))));

    const tbody = el("tbody");
    const rows = sortedCountries();
    for (const row of rows) {
      const tr = el("tr", { class: state.selected === row.iso3 ? "selected" : null });
      const nOv = overlayCount(row.iso3);
      tr.append(el("th", { scope: "row" },
        el("button", { class: "country", type: "button", onclick: () => select(row.iso3) }, row.name),
        nOv ? el("span", { class: "ov-badge", title: `Analyst overlay on ${nOv} peril${nOv > 1 ? "s" : ""}`, "aria-label": `Analyst overlay on ${nOv} peril${nOv > 1 ? "s" : ""}`, text: "overlay" }) : null));
      for (const p of perils) tr.append(renderCell(row, p));
      tbody.append(tr);
    }
    if (!rows.length) {
      tbody.append(el("tr", {}, el("td", { colspan: perils.length + 1, class: "empty", text: "No countries match these filters." })));
    }
    table.append(tbody);
    $("#f-count").textContent = `Showing ${rows.length} of ${state.countries.length} countries`;
    const cue = $("#detail-cue");
    if (cue) {
      const sel = state.countries.find((c) => c.iso3 === state.selected);
      cue.hidden = !sel;
      if (sel) cue.querySelector("span").textContent = sel.name;
    }
  }

  function renderCell(row, peril) {
    const ev = row.evals[peril.id];
    const bands = state.config.bands;
    if (ev.final == null) {
      return el("td", { class: "cell gap", "data-tip": `${row.name} · ${peril.label}\n${ev.reason}` },
        el("button", { type: "button", class: "cell-btn", onclick: () => select(row.iso3) },
          el("span", { class: "band-label", text: "No score" }),
          el("span", { class: "score", text: ev.reason })));
    }
    const band = bands[ev.final];
    const tipLines = [
      `${row.name} · ${peril.label}`,
      `Model score ${fmt(ev.score)} → ${bands[ev.base].label}`,
    ];
    if (ev.borderline) tipLines.push(borderlineText(ev.borderline));
    if (ev.partial) tipLines.push(`Partial data: ${Math.round(ev.coverage * 100)}% of weight covered`);
    if (ev.structural) tipLines.push(`${ev.structural.marker} ${ev.structural.note} ${comparabilityText(ev.structural)}`);
    const yrs = perilYears(ev.parts);
    if (yrs) tipLines.push(`Data years ${yearsText(yrs)}${yrs.mixed ? " (mixed)" : ""}${yrs.stale ? " · includes a value older than " + state.config.stale_after_years + " years" : ""}`);
    if (ev.overlay) tipLines.push(`Overlay ${ev.overlay.adjustment > 0 ? "+1" : "−1"} → ${band.label}: ${ev.overlay.rationale}`);

    const bl = ev.borderline;
    return el("td", { class: `cell band-${band.id}${bl ? " borderline" : ""}`, "data-tip": tipLines.join("\n") },
      el("button", {
        type: "button", class: "cell-btn", onclick: () => select(row.iso3),
        "aria-label": `${row.name}, ${peril.label}: ${band.label}, score ${fmt(ev.score, 0)}${bl ? `, borderline, ${pts(bl.dist)} ${bl.above ? "above" : "below"} the ${bl.upper.label} cut-off` : ""}`,
      },
        el("span", { class: "band-label" },
          band.label,
          ev.overlay ? el("span", { class: "ov-mark", title: "Analyst overlay applied", text: ev.overlay.adjustment > 0 ? " ▲" : " ▼" }) : null),
        el("span", { class: "score" }, fmt(ev.score, 0),
          ev.partial ? el("span", { class: "partial-mark", title: "Partial data", text: " †" }) : null,
          ev.structural ? el("span", { class: "partial-mark", title: ev.structural.note, text: ` ${ev.structural.marker}` }) : null)));
  }

  // ---------- rendering: drill-down ----------
  function select(iso) {
    state.selected = iso;
    document.body.classList.add("has-country");
    history.replaceState(null, "", `#${iso}`);
    renderTable();
    renderDetail();
    const box = $("#detail");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    box.classList.remove("flash");
    void box.offsetWidth; // restart the animation
    box.classList.add("flash");
    $("#detail-title")?.focus({ preventScroll: true });
  }

  function backToTable() {
    const iso = state.selected;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    $("#heatmap-title").scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    const row = [...document.querySelectorAll("#heatmap tbody tr.selected")][0];
    if (row && iso) {
      row.scrollIntoView({ block: "nearest" });
      row.querySelector("button.country")?.focus({ preventScroll: true });
    }
  }

  function renderDetail() {
    const box = $("#detail");
    box.replaceChildren();
    if (!state.selected) {
      box.append(el("p", { class: "muted", text: "Select a country to see the raw indicators, data years and gaps behind each peril score." }));
      return;
    }
    const country = state.countries.find((c) => c.iso3 === state.selected);
    const bands = state.config.bands;
    const thisYear = new Date().getFullYear();
    const staleAfter = state.config.stale_after_years;

    const refreshed = state.data?.generated_utc?.slice(0, 10);
    box.append(el("div", { class: "print-only print-head" },
      el("span", { class: "print-brand", text: "PRI Peril Scorecard · samuelcwilliams.co.uk" }),
      el("span", { text: `Country sheet${refreshed ? ` · data refreshed ${refreshed}` : ""}` })));
    box.append(el("div", { class: "detail-head" },
      el("h2", { id: "detail-title", tabindex: "-1" }, country.name),
      el("div", { class: "detail-actions no-print" },
        el("button", { type: "button", class: "btn print-btn", onclick: () => window.print() }, "Print / save as PDF"),
        el("a", { href: "#heatmap-title", class: "back-link", onclick: (e) => { e.preventDefault(); backToTable(); } }, "↑ Back to table"))));
    const facts = [country.region, country.income_label,
      country.population ? `population ${(country.population / 1e6).toFixed(1)}m` : null].filter(Boolean);
    if (facts.length) box.append(el("p", { class: "muted small facts", text: facts.join(" · ") }));

    // Print-only summary: the four perils side by side, band names as text so it reads in black and white.
    box.append(el("div", { class: "print-only print-summary" },
      state.config.perils.map((p) => {
        const ev = evaluate(country.iso3, p);
        const marks = [ev.partial ? "†" : null, ev.structural ? ev.structural.marker : null,
          ev.overlay && ev.final != null ? (ev.overlay.adjustment > 0 ? "▲ overlay" : "▼ overlay") : null].filter(Boolean).join(" ");
        return el("div", { class: `ps-item${ev.final == null ? " gap" : ` band-${bands[ev.final].id}`}` },
          el("span", { class: "ps-peril", text: p.label }),
          el("span", { class: "ps-band", text: ev.final == null ? "No score" : bands[ev.final].label }),
          el("span", { class: "ps-score", text: ev.final == null ? ev.reason : `${fmt(ev.score, 0)} / 100${marks ? "  " + marks : ""}` }));
      })));

    for (const p of state.config.perils) {
      const ev = evaluate(country.iso3, p);
      const section = el("section", { class: "peril-detail" });
      const badge = ev.final == null
        ? el("span", { class: "badge gap", text: `No score: ${ev.reason}` })
        : el("span", { class: `badge band-${bands[ev.final].id}` }, `${bands[ev.final].label} · ${fmt(ev.score, 0)}`);

      section.append(el("h3", {}, p.label, " ", badge));
      section.append(el("p", { class: "muted small", text: p.long }));

      if (ev.overlay && ev.final == null) {
        section.append(el("div", { class: "overlay-note" },
          el("strong", { text: "Analyst overlay recorded but not applied: " }),
          "there is no model score to adjust. ",
          el("span", { text: ev.overlay.rationale })));
      } else if (ev.overlay) {
        section.append(el("div", { class: "overlay-note" },
          el("strong", { text: `Analyst overlay ${ev.overlay.adjustment > 0 ? "+1 band" : "−1 band"}: ` }),
          ev.base === ev.final
            ? `${bands[ev.base].label} (already at the band limit, no change). `
            : `${bands[ev.base].label} → ${bands[ev.final].label}. `,
          el("span", { text: ev.overlay.rationale }),
          el("span", { class: "muted small", text: ` (${[ev.overlay.author, ev.overlay.date].filter(Boolean).join(", ")})` })));
      }
      if (ev.borderline) {
        section.append(el("p", { class: "borderline-note small" }, blMark("inline"),
          `${borderlineText(ev.borderline)} Model score ${fmt(ev.score)}${ev.overlay ? ", before the analyst overlay" : ""}.`));
      }
      if (ev.structural) {
        section.append(el("p", { class: "partial-note small" }, `${ev.structural.marker} ${ev.structural.label}: ${ev.structural.note} Weights are rescaled across the indicators that are reported. `,
          el("strong", { class: "comparability", text: comparabilityText(ev.structural) })));
      }
      if (ev.partial) {
        section.append(el("p", { class: "partial-note small", text: `† Partial data: scored on ${Math.round(ev.coverage * 100)}% of the weight. Missing indicators are excluded, not filled.` }));
      }

      const yrs = perilYears(ev.parts);
      if (yrs) {
        const msg = yrs.mixed
          ? `Data years ${yearsText(yrs)}: this score combines indicators from different years, so it may not describe one point in time.`
          : `Data year ${yrs.max}.`;
        section.append(el("p", { class: `years-note small muted${yrs.mixed ? " mixed" : ""}` }, msg,
          yrs.stale ? ` At least one value is older than ${staleAfter} years (⚠ below).` : ""));
      }

      const tbl = el("table", { class: "ind-table" },
        el("thead", {}, el("tr", {},
          el("th", { scope: "col", text: "Indicator" }),
          el("th", { scope: "col", class: "num", text: "Value" }),
          el("th", { scope: "col", class: "num", text: "Year" }),
          el("th", { scope: "col", class: "num", text: "Indicator score" }),
          el("th", { scope: "col", class: "num", text: "Weight" }))));
      const tb = el("tbody");
      const weights = state.weights[p.id];
      // When missing indicators are excluded (structural rule or partial mode), show the effective share.
      const rescaled = ev.score != null && ev.coverage < 1;
      const wTotal = Object.entries(weights)
        .filter(([k]) => !rescaled || getValue(country.iso3, k))
        .reduce((acc, [, w]) => acc + w, 0);
      for (const [key, w] of Object.entries(weights)) {
        const spec = state.config.indicators[key];
        const v = getValue(country.iso3, key);
        const stale = v && thisYear - v.year > staleAfter;
        tb.append(el("tr", { class: v ? null : "missing" },
          el("td", {}, spec.label, el("span", { class: "muted small code", text: ` ${state.data?.indicators?.[key]?.wb_code ?? spec.candidates[0][0]}` })),
          el("td", { class: "num" }, v ? `${fmt(v.value, 2)}${spec.unit ? " " + spec.unit : ""}` : el("span", { class: "gap-text", text: "No data" })),
          el("td", { class: `num${stale ? " stale" : ""}`, title: stale ? `Older than ${staleAfter} years` : null }, v ? `${v.year}${stale ? " ⚠" : ""}` : "—"),
          el("td", { class: "num", text: v ? fmt(indicatorScore(key, v.value), 0) : "—" }),
          el("td", { class: "num", text: rescaled && !v ? "—" : wTotal ? `${Math.round((w / wTotal) * 100)}%` : "0%" })));
      }
      tbl.append(tb);
      section.append(el("div", { class: "table-wrap" }, tbl));
      box.append(section);
    }

    // Print-only footer: custom weights (if any), refresh date, disclaimer, link back.
    const defaults = defaultWeights();
    const custom = state.config.perils.filter((p) => JSON.stringify(state.weights[p.id]) !== JSON.stringify(defaults[p.id]));
    const shares = (w) => {
      const total = Object.values(w).reduce((a, b) => a + b, 0);
      return Object.entries(w).map(([k, v]) => `${state.config.indicators[k].label} ${total ? Math.round((v / total) * 100) : 0}%`).join(", ");
    };
    const foot = el("div", { class: "print-only print-foot" });
    if (custom.length) {
      foot.append(el("p", { class: "print-weights" }, el("strong", { text: "Custom weights in use (scores differ from the published defaults). " }),
        custom.map((p) => `${p.label}: ${shares(state.weights[p.id])} (default ${shares(defaults[p.id])}).`).join(" ")));
    } else {
      foot.append(el("p", { text: "Published default weights." }));
    }
    if (!state.allowPartial) foot.append(el("p", { text: "Perils with incomplete data are shown as No score; missing indicators are never filled." }));
    foot.append(el("p", {}, el("strong", { text: "Screening tool, not a pricing model. " }),
      "Scores indicate relative exposure to each peril from public indicators; they are not premium rates, underwriting decisions or investment advice. ",
      el("strong", { text: "Country score ≠ transaction risk: " }),
      "the risk of a particular deal also depends on the sector, investor, asset location, state counterparty, policy wording and mitigants."));
    foot.append(el("p", {}, `Data: World Bank Open Data (WGI, WDI, IDS), CC BY 4.0${refreshed ? `, refreshed ${refreshed}` : ""}. Method and source: `,
      el("span", { class: "print-url", text: `pri.samuelcwilliams.co.uk/#${country.iso3}` }), ". Built by Samuel Williams."));
    box.append(foot);
  }

  // ---------- rendering: weight sliders ----------
  function defaultWeights() {
    return Object.fromEntries(state.config.perils.map((p) => [p.id, { ...p.weights }]));
  }

  function renderWeights() {
    const box = $("#weights");
    box.replaceChildren();
    for (const p of state.config.perils) {
      const fs = el("fieldset", { class: "weight-group" }, el("legend", { text: p.label }));
      const keys = Object.keys(p.weights);
      for (const key of keys) {
        const id = `w-${p.id}-${key}`;
        const out = el("output", { for: id, class: "w-out" });
        const input = el("input", {
          type: "range", id, min: 0, max: 100, step: 5, value: state.weights[p.id][key],
          oninput: (e) => { state.weights[p.id][key] = Number(e.target.value); refresh(); },
        });
        const lbl = state.config.indicators[key].label;
        fs.append(el("div", { class: "w-row" }, el("label", { for: id, text: lbl }), input, out));
      }
      if (keys.length === 1) fs.append(el("p", { class: "muted small", text: "Single indicator: the weight only matters if set to zero." }));
      box.append(fs);
    }
    updateWeightOutputs();
  }

  function updateWeightOutputs() {
    for (const p of state.config.perils) {
      const w = state.weights[p.id];
      const total = Object.values(w).reduce((a, b) => a + b, 0);
      for (const key of Object.keys(w)) {
        const out = $(`output[for="w-${p.id}-${key}"]`);
        if (out) out.textContent = total ? `${Math.round((w[key] / total) * 100)}%` : "0%";
      }
    }
    const changed = JSON.stringify(state.weights) !== JSON.stringify(defaultWeights());
    $("#weights-status").textContent = changed ? "Custom weights in use. Scores differ from the published defaults." : "Default weights.";
    $("#weights-status").classList.toggle("custom", changed);
  }

  function refresh() {
    updateWeightOutputs();
    renderTable();
    renderDetail();
  }

  // ---------- tooltip ----------
  function setupTooltip() {
    const tip = $("#tooltip");
    const show = (target, x, y) => {
      tip.textContent = target.getAttribute("data-tip");
      tip.hidden = false;
      const r = tip.getBoundingClientRect();
      const left = clamp(x + 14, 8, window.innerWidth - r.width - 8);
      const top = y + 14 + r.height > window.innerHeight ? y - r.height - 10 : y + 14;
      tip.style.transform = `translate(${left}px, ${top}px)`;
    };
    document.addEventListener("pointermove", (e) => {
      const t = e.target.closest?.("[data-tip]");
      if (t) show(t, e.clientX, e.clientY); else tip.hidden = true;
    });
    document.addEventListener("focusin", (e) => {
      const t = e.target.closest?.("[data-tip]");
      if (t) { const r = t.getBoundingClientRect(); show(t, r.left, r.bottom); } else tip.hidden = true;
    });
    document.addEventListener("scroll", () => { tip.hidden = true; }, { passive: true });
  }

  // ---------- notices ----------
  function notice(kind, ...content) {
    $("#notices").append(el("div", { class: `notice ${kind}`, role: kind === "error" ? "alert" : "status" }, ...content));
  }

  function renderMeta() {
    const d = state.data;
    if (!d) return;
    const years = [];
    for (const iso of Object.keys(d.values)) for (const v of Object.values(d.values[iso])) if (v) years.push(v.year);
    const range = years.length ? `${Math.min(...years)}–${Math.max(...years)}` : "n/a";
    const inRule = new Set(state.config.universe.income_levels);
    const added = state.countries.filter((c) => c.income && !inRule.has(c.income));
    const universe = added.length
      ? `${state.countries.length} countries: ${state.countries.length - added.length} from the income, population and data-coverage rule, plus ${added.length} selected strategic addition${added.length > 1 ? "s" : ""} outside it (${added.map((c) => c.name).join(", ")}).`
      : `${state.countries.length} countries, all from the income, population and data-coverage rule.`;
    $("#data-meta").textContent = `${universe} Data refreshed ${d.generated_utc.slice(0, 10)} from the World Bank API. Indicator years range ${range}; each value uses its latest available year, so one peril score can combine different years (shown in each drill-down).`;
  }

  function renderLegend() {
    const box = $("#legend");
    const bands = state.config.bands;
    bands.forEach((b, i) => {
      const hi = i + 1 < bands.length ? bands[i + 1].min : 100;
      box.append(el("span", { class: "legend-item" },
        el("span", { class: `swatch band-${b.id}`, "aria-hidden": "true" }), `${b.label} ${b.min}–${hi}`));
    });
    box.append(el("span", { class: "legend-item" }, el("span", { class: "swatch gap", "aria-hidden": "true" }), "No score"));
    const m = borderMargin();
    if (m > 0) {
      box.append(el("span", { class: "legend-item", title: `Model score within ${m} points of a band cut-off (${bands.slice(1).map((b) => b.min).join(", ")}). Recalculated when the weights change.` },
        el("span", { class: "swatch legend-bl", "aria-hidden": "true" }, blMark()), `Borderline (±${m})`));
    }
    const foot = [];
    for (const r of state.config.structural_gaps || []) {
      box.append(el("span", { class: "legend-item", title: `${r.note} ${comparabilityText(r)}` }, el("span", { class: "legend-mark", "aria-hidden": "true", text: r.marker }), r.label));
      foot.push(`${r.marker} ${r.label}: ${r.note} ${comparabilityText(r)}`);
    }
    const f = $("#structural-foot");
    if (f && foot.length) { f.textContent = foot.join(" "); f.hidden = false; }
  }

  // ---------- init ----------
  async function init() {
    try {
      state.config = await loadJSON("scoring.json");
    } catch (err) {
      notice("error", `Could not load scoring.json (${err.message}).`);
      return;
    }
    state.weights = defaultWeights();

    const [data, overlay] = await Promise.all([
      loadJSON("data.json", { optional: true }).catch(() => null),
      loadJSON("overlay.json", { optional: true }).catch(() => null),
    ]);
    state.data = data;
    if (!data) {
      notice("warn", "No data yet. data.json is generated by the “Refresh data” GitHub Action; every cell shows as a gap until it has run.");
    }
    state.countries = (data?.countries?.length ? data.countries : state.config.universe.include.map((c) => ({ ...c })))
      .slice().sort((a, b) => a.name.localeCompare(b.name));
    if (overlay) loadOverlays(overlay);
    if (state.overlayErrors.length) {
      notice("warn", el("strong", { text: "Some overlay entries were ignored: " }),
        el("ul", {}, state.overlayErrors.map((m) => el("li", { text: m }))));
    }

    $("#detail-cue").addEventListener("click", (e) => { e.preventDefault(); if (state.selected) select(state.selected); });
    $("#partial-toggle").addEventListener("change", (e) => { state.allowPartial = e.target.checked; refresh(); });
    $("#reset-weights").addEventListener("click", () => { state.weights = defaultWeights(); renderWeights(); refresh(); });

    setupFilters();
    renderLegend();
    renderMeta();
    renderWeights();
    renderTable();
    renderDetail();
    setupTooltip();

    // Deep link to a country drill-down, e.g. /#ARG (used on the printed sheet).
    const fromHash = () => {
      const iso = location.hash.slice(1).toUpperCase();
      if (iso !== state.selected && state.countries.some((c) => c.iso3 === iso)) select(iso);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
  }

  init();
})();

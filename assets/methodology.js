/*
 * Methodology page: fills the side panels with facts read live from
 * scoring.json, data.json and overlay.json, so the numbers never drift from
 * the model. Facts only: no prose arguments are generated here.
 */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const nf = (n, dp = 0) => Number(n).toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp });

  function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null) continue;
      if (k === "text") n.textContent = v;
      else if (k === "class") n.className = v;
      else n.setAttribute(k, v);
    }
    kids.flat().forEach((c) => { if (c != null) n.append(c.nodeType ? c : String(c)); });
    return n;
  }

  // <dl class="m-facts">: [term, value] pairs, each wrapped in a div for layout.
  function facts(id, pairs) {
    const dl = $(id);
    if (!dl) return;
    pairs.filter(Boolean).forEach(([t, d]) => dl.append(el("div", {}, el("dt", { text: t }), el("dd", {}, d))));
  }

  // Table with a header row. Cells: string, Node, or { v, num: true }.
  // Each <td> carries data-label so ".stack" tables can become stacked rows on phones.
  function table(target, head, rows, { caption } = {}) {
    const t = typeof target === "string" ? $(target) : target;
    if (!t) return t;
    if (caption) t.append(el("caption", { text: caption }));
    t.append(el("thead", {}, el("tr", {}, head.map((h, i) =>
      el("th", { scope: "col", class: typeof h === "object" && h.num ? "num" : null, text: typeof h === "object" ? h.v : h })))));
    t.append(el("tbody", {}, rows.map((r) => el("tr", {}, r.map((c, i) => {
      const isObj = c && typeof c === "object" && !c.nodeType;
      const label = typeof head[i] === "object" ? head[i].v : head[i];
      return el(i === 0 ? "th" : "td", { scope: i === 0 ? "row" : null, class: isObj && c.num ? "num" : null, "data-label": label },
        isObj ? c.v : c);
    })))));
    return t;
  }

  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const sigFmt = (x) => {
    const a = Math.abs(x);
    return a >= 100 ? nf(x, 0) : a >= 10 ? nf(x, 1) : nf(x, 2);
  };
  const withUnit = (v, unit) => (!unit ? v : unit.startsWith("%") ? `${v}${unit}` : `${v} ${unit}`);

  async function load(path) {
    const res = await fetch(path, { cache: "no-cache" });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.json();
  }

  async function render() {
    let cfg;
    try { cfg = await load("scoring.json"); } catch (e) { return; } // panels stay empty
    const [data, overlay] = await Promise.all([
      load("data.json").catch(() => null),
      load("overlay.json").catch(() => null),
    ]);

    const ind = cfg.indicators;
    const u = cfg.universe;
    const countries = data?.countries || [];
    const values = data?.values || {};
    const val = (iso, k) => { const v = values[iso]?.[k]; return v && v.value != null ? v : null; };
    const additions = countries.filter((c) => c.income && !u.income_levels.includes(c.income));
    const nInd = Object.keys(ind).length;
    const dateFmt = (s) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

    // 01 At a glance
    facts("cfg-glance", [
      countries.length ? ["Countries scored", nf(countries.length)] : null,
      ["Perils", String(cfg.perils.length)],
      ["Indicators", String(nInd)],
      ["Composite score", "None: each peril is scored separately"],
      data?.generated_utc ? ["Data last refreshed", dateFmt(data.generated_utc)] : null,
    ]);

    // 02 Universe
    const incomeNames = { LIC: "low", LMC: "lower-middle", UMC: "upper-middle", HIC: "high" };
    facts("cfg-universe", [
      ["Income groups", u.income_levels.map((g) => `${incomeNames[g] || g} income`).join(", ")],
      ["Population floor", nf(u.min_population)],
      ["Data coverage floor", `${Math.round(u.min_indicator_share * 100)}% of indicators`],
      countries.length ? ["Rule-based core", `${nf(countries.length - additions.length)} countries`] : null,
      countries.length ? ["Strategic additions", additions.length ? `${additions.length}: ${additions.map((c) => c.name).join(", ")}` : "None"] : null,
      ["Excluded by hand", u.exclude.length ? u.exclude.join(", ") : "None"],
      data && Array.isArray(data.dropped_for_coverage) ? ["Dropped for low coverage", data.dropped_for_coverage.length ? String(data.dropped_for_coverage.length) : "None"] : null,
    ]);
    $("cfg-include").textContent = `${u.include.length} countries, always in whatever their income group or coverage: ${u.include.map((c) => c.name).join(", ")}.`;

    // 03 Perils
    const perilBox = $("cfg-perils");
    cfg.perils.forEach((p) => {
      perilBox.append(el("div", { class: "m-peril" },
        el("p", { class: "m-peril-name", text: p.label }),
        el("p", { class: "m-peril-long", text: p.long }),
        el("p", { class: "m-peril-ind", text: Object.keys(p.weights).map((k) => ind[k].label).join(" · ") })));
    });

    // 04 Indicators and coverage
    const usedBy = (k) => cfg.perils.filter((p) => k in p.weights).map((p) => p.label).join(", ");
    table("cfg-indicators", ["Indicator", "Peril", "World Bank code", { v: "Coverage", num: true }],
      Object.entries(ind).map(([k, i]) => {
        const n = countries.filter((c) => val(c.iso3, k)).length;
        return [i.label, usedBy(k), el("code", { text: data?.indicators?.[k]?.wb_code || i.candidates[0][0] }),
          { v: countries.length ? `${n} of ${countries.length}` : "—", num: true }];
      }));

    // 05 Weights
    const wBox = $("cfg-weights");
    cfg.perils.forEach((p) => {
      const total = Object.values(p.weights).reduce((a, b) => a + b, 0);
      table(wBox.appendChild(el("table", { class: "m-table m-weights" })),
        total === 100 ? [p.label, { v: "Weight", num: true }] : [p.label, { v: "Weight", num: true }, { v: "Share", num: true }],
        Object.entries(p.weights).map(([k, w]) => total === 100
          ? [ind[k].label, { v: `${w}%`, num: true }]
          : [ind[k].label, { v: String(w), num: true }, { v: `${Math.round((w / total) * 100)}%`, num: true }]));
    });

    // 07 Bounds vs observed range
    table("cfg-bounds", ["Indicator", { v: "Good (0)", num: true }, { v: "Bad (100)", num: true }, { v: "Observed min / median / max", num: true }, { v: "At a bound", num: true }],
      Object.entries(ind).map(([k, i]) => {
        const xs = countries.map((c) => val(c.iso3, k)).filter(Boolean).map((v) => v.value);
        const lo = Math.min(i.good, i.bad), hi = Math.max(i.good, i.bad);
        const atGood = xs.filter((x) => (i.good > i.bad ? x >= i.good : x <= i.good)).length;
        const atBad = xs.filter((x) => (i.good > i.bad ? x <= i.bad : x >= i.bad)).length;
        return [i.label,
          { v: withUnit(String(i.good), i.unit), num: true },
          { v: withUnit(String(i.bad), i.unit), num: true },
          { v: xs.length ? `${sigFmt(Math.min(...xs))} / ${sigFmt(median(xs))} / ${sigFmt(Math.max(...xs))}` : "—", num: true },
          { v: xs.length ? `${atGood} good · ${atBad} bad` : "—", num: true }];
      }));

    // 08 Bands
    table("cfg-bands", ["Band", { v: "Score range", num: true }],
      cfg.bands.map((b, i) => [
        el("span", { class: "m-band" }, el("span", { class: `m-swatch band-${b.id}`, "aria-hidden": "true" }), b.label),
        { v: `${b.min}–${i + 1 < cfg.bands.length ? cfg.bands[i + 1].min : 100}`, num: true }]));

    if (cfg.borderline) {
      $("cfg-bands").after(el("p", { class: "m-note", text: `Borderline: a score within ${cfg.borderline.margin ?? 2} points of a cut-off is marked as borderline on the heatmap. This is display only and does not change the score or band.` }));
    }

    // 09 Missing data
    if (countries.length) {
      table("cfg-missing", ["Indicator", { v: "Countries missing", num: true }],
        Object.entries(ind).map(([k, i]) => [i.label, { v: String(countries.filter((c) => !val(c.iso3, k)).length), num: true }]));
    }
    const thisYear = new Date().getFullYear();
    const structural = (cfg.structural_gaps || []).map((r) => {
      const peril = cfg.perils.find((p) => p.id === r.peril);
      const others = Object.keys(peril.weights).filter((k) => !r.indicators.includes(k));
      const n = countries.filter((c) => r.income_groups.includes(c.income) &&
        r.indicators.some((k) => !val(c.iso3, k)) && others.every((k) => val(c.iso3, k))).length;
      return `${r.marker} rule: for ${peril.label.toLowerCase()}, ${r.income_groups.map((g) => `${incomeNames[g] || g}-income`).join(", ")} countries whose only missing indicators are ${r.indicators.map((k) => ind[k].label.split(" (")[0].toLowerCase()).join(" and ")} are scored on the other ${others.length} indicators${countries.length ? ` (${n} countries at the last refresh)` : ""}.`;
    });
    $("cfg-structural").textContent = [
      ...structural,
      `A value older than ${cfg.stale_after_years} years (before ${thisYear - cfg.stale_after_years}) is flagged as stale in the drill-down.`,
    ].join(" ");

    // 10 Overlays
    const rules = overlay?._schema?.rules || [];
    const ovRules = $("cfg-overlay-rules");
    const f = overlay?._schema?.fields || {};
    [overlay?._schema?.about,
      f.adjustment ? `Adjustment: ${f.adjustment}` : null,
      f.rationale ? `Rationale: ${f.rationale}` : null,
      f.date ? `Date: ${f.date}` : null,
      ...rules].filter(Boolean).forEach((r) => ovRules.append(el("li", { text: r })));
    const list = Array.isArray(overlay?.overlays) ? overlay.overlays : [];
    const nameOf = (iso) => countries.find((c) => c.iso3 === iso)?.name || iso;
    const perilOf = (id) => cfg.perils.find((p) => p.id === id)?.label || id;
    if (!list.length) {
      $("cfg-overlays").append(el("p", { class: "m-note", text: "None published yet." }));
    } else {
      table($("cfg-overlays").appendChild(el("table", { class: "m-table stack" })),
        ["Country", "Peril", { v: "Move", num: true }, "Date"],
        list.map((o) => [nameOf(o.country), perilOf(o.peril), { v: o.adjustment > 0 ? "+1 band" : "−1 band", num: true }, o.date || "—"]));
    }

    // 13 Sources
    const groups = [
      ["Worldwide Governance Indicators", (k) => /WGI|^(RL|RQ|PV|GE|CC)\./.test(data?.indicators?.[k]?.wb_code || ind[k].candidates[0][0])],
      ["International Debt Statistics", (k) => /^DT\./.test(data?.indicators?.[k]?.wb_code || ind[k].candidates[0][0])],
      ["World Development Indicators", (k) => !/WGI|^(RL|RQ|PV|GE|CC)\.|^DT\./.test(data?.indicators?.[k]?.wb_code || ind[k].candidates[0][0])],
    ];
    const srcBox = $("cfg-sources");
    groups.forEach(([name, test]) => {
      const keys = Object.keys(ind).filter(test);
      if (!keys.length) return;
      const dates = keys.map((k) => data?.indicators?.[k]?.wb_lastupdated).filter(Boolean).sort();
      srcBox.append(el("div", { class: "m-peril" },
        el("p", { class: "m-peril-name", text: `World Bank, ${name}` }),
        el("p", { class: "m-peril-ind", text: keys.map((k) => ind[k].label.split(" (")[0]).join(" · ") }),
        dates.length ? el("p", { class: "m-peril-long", text: `Last updated by source: ${dateFmt(dates[dates.length - 1])}` }) : null));
    });
    facts("cfg-refresh", [
      data?.generated_utc ? ["Scorecard data refreshed", dateFmt(data.generated_utc)] : null,
      ["Refresh schedule", "Automatic, quarterly (1 January, April, July and October), and on demand"],
    ]);
  }

  // Contents: open on wide screens (sticky sidebar), collapsed on phones.
  function toc() {
    const details = $("toc-details");
    if (!details) return;
    const wide = window.matchMedia("(min-width: 1100px)");
    const sync = () => { details.open = wide.matches; };
    sync();
    wide.addEventListener("change", sync);
    details.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => { if (!wide.matches) details.open = false; }));

    // Mark the section in view.
    const links = new Map([...details.querySelectorAll("a")].map((a) => [a.getAttribute("href").slice(1), a]));
    const seen = new Map();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target.id, e.isIntersecting));
      const current = [...links.keys()].find((id) => seen.get(id));
      links.forEach((a, id) => { if (id === current) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
    }, { rootMargin: "-10% 0px -70% 0px" });
    links.forEach((_, id) => { const s = $(id); if (s) io.observe(s); });
  }

  toc();
  render();
})();

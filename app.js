/* Budget app - all data stays in this browser (localStorage). */
"use strict";

const KEY = "budget-app-v1";
const SPEND = ["Rent", "Groceries", "Eating out & delivery", "Transit & Uber", "Shopping",
  "Bills & subscriptions", "Money sent home", "Other card payments", "Other"];
const SAVE = "Moved to investments";
const EXTRA = "Extra income";
const CATS = ["Income", EXTRA, ...SPEND, SAVE, "Ignore"];
const CAT_HELP = {
  Income: "Take-home pay (counted in savings)",
  [EXTRA]: "Benefits, one-off deposits, refunds from others - shown separately, not counted in savings",
  [SAVE]: "Your own money moved to an investment account (e.g. Wealthsimple). Not spending - it stays part of your savings.",
  Ignore: "Not counted (card payments already itemised, transfers between your own accounts)",
};

const DEFAULT_RULES = [
  ["PAYMENT RECEIVED", "Ignore"], ["AMERICAN EXPRESS", "Ignore"],
  ["PAYROLL DEPOSIT", "Income"], ["BENEFIT", EXTRA],
  ["DEPOSIT - FREE INTERAC", "Other"], ["E-TRANSFER", "Money sent home"],
  ["INSTACART", "Groceries"], ["COSTCO", "Groceries"], ["SAFEWAY", "Groceries"],
  ["DASHMART", "Groceries"], ["DESIMART", "Groceries"],
  ["UBER TRIP", "Transit & Uber"], ["UBERTRIP", "Transit & Uber"], ["UBER HOLDINGS", "Transit & Uber"], ["COMPASS", "Transit & Uber"],
  ["DASHPASS", "Eating out & delivery"], ["UBER ONE", "Eating out & delivery"],
  ["UBER EATS", "Eating out & delivery"], ["UBEREATS", "Eating out & delivery"], ["DOORDASH", "Eating out & delivery"],
  ["HOT POT", "Eating out & delivery"], ["SUSHI", "Eating out & delivery"], ["GRILL", "Eating out & delivery"],
  ["CAMBIE", "Eating out & delivery"], ["THE YARD", "Eating out & delivery"],
  ["UNIQLO", "Shopping"], ["BANANA", "Shopping"], ["BARBER", "Shopping"], ["AMAZON", "Shopping"],
  ["AMZN", "Shopping"], ["SHOPPERS", "Shopping"],
  ["APPLE", "Bills & subscriptions"], ["ANTHROPIC", "Bills & subscriptions"], ["NUMBERBARN", "Bills & subscriptions"],
  ["TELUS", "Bills & subscriptions"], ["ANYTIME FITNESS", "Bills & subscriptions"],
  ["MEMBERSHIP FEE", "Bills & subscriptions"], ["MONTHLY FEES", "Bills & subscriptions"],
  ["WEALTHSIMPLE", SAVE],
  ["BMO MASTERCARD", "Other card payments"],
].map(([text, cat, amount, nextMonth]) => ({ text, cat, amount: amount ?? null, nextMonth: !!nextMonth }));

/* ---------- state ---------- */
let S = load();
let view = "overview";
let selMonth = null;
let txFilter = { month: "", cat: "", q: "" };
let flash = "";

function blank() { return { version: 1, tx: [], rules: DEFAULT_RULES.map(r => ({ ...r })), limits: {}, imports: [] }; }
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.tx)) return migrate(s); } catch (e) {}
  return blank();
}
function migrate(s) {
  // older versions called the investment category "Savings"
  for (const t of s.tx || []) if (t.cat === "Savings") t.cat = SAVE;
  for (const r of s.rules || []) if (r.cat === "Savings") r.cat = SAVE;
  return s;
}
function save() { localStorage.setItem(KEY, JSON.stringify(S)); }

/* ---------- helpers ---------- */
const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n, dec = 0) => {
  if (n == null || Math.abs(n) < 0.005) return "–";
  const s = Math.abs(n).toLocaleString("en-CA", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return (n < 0 ? "−$" : "$") + s;
};
const ym = d => d.slice(0, 7);
const nextYm = k => { let [y, m] = k.split("-").map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${String(m).padStart(2, "0")}`; };
const monthName = (k, long) => { const [y, m] = k.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleString("en-CA", { month: long ? "long" : "short", year: long ? "numeric" : undefined }); };
const uid = () => "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function ruleFor(t) {
  const d = t.desc.toUpperCase();
  return S.rules.find(r => d.includes(r.text.toUpperCase()) && (r.amount == null || Math.abs(r.amount - t.amount) < 0.005));
}
function catOf(t) {
  if (t.cat) return t.cat;
  const r = ruleFor(t);
  if (r) return r.cat;
  return t.amount < 0 ? EXTRA : "Other";
}
function monthOf(t) {
  if (t.month) return t.month;
  if (!t.cat) { const r = ruleFor(t); if (r && r.nextMonth && Number(t.date.slice(8, 10)) >= 25) return nextYm(ym(t.date)); }
  return ym(t.date);
}

/* totals[month] = { cat: amount }, amounts as "money out" (income negative) */
function totals() {
  const out = {};
  for (const t of S.tx) {
    const c = catOf(t); if (c === "Ignore") continue;
    const m = monthOf(t);
    (out[m] ||= {})[c] = (out[m][c] || 0) + t.amount;
  }
  return out;
}
function monthSummary(tm = {}) {
  const income = -(tm.Income || 0);
  const extra = -(tm[EXTRA] || 0);
  const spending = SPEND.reduce((a, c) => a + (tm[c] || 0), 0);
  // savings = everything left after spending (money moved to investments is still yours)
  return { income, extra, spending, saved: income - spending, invested: tm[SAVE] || 0 };
}
function months() { return Object.keys(totals()).sort(); }

/* running total at the end of month m (or the last real transaction, if earlier) */
function runningAt(m) {
  if (!S.start || S.start.amount == null || !S.start.date) return null;
  const real = S.tx.filter(t => !t.estimate);
  const last = real.reduce((a, t) => t.date > a ? t.date : a, "");
  const [y, mo] = m.split("-").map(Number);
  let end = `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`;
  if (last && last < end) end = last;
  const upto = real.filter(t => t.date >= S.start.date && t.date <= end);
  const bank = S.start.amount - upto.filter(t => t.source === "Chequing").reduce((a, t) => a + t.amount, 0);
  const invested = upto.filter(t => catOf(t) === SAVE).reduce((a, t) => a + t.amount, 0);
  const total = S.start.amount - upto.filter(t => !["Ignore", SAVE].includes(catOf(t))).reduce((a, t) => a + t.amount, 0);
  return { bank, invested, owed: bank + invested - total, total, asOf: end };
}

/* ---------- import ---------- */
function cellDate(v) {
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  if (typeof v === "number" && window.XLSX) { const p = XLSX.SSF.parse_date_code(v); return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`; }
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (!isNaN(d)) return cellDate(d);
  return null;
}
const norm = s => String(s ?? "").replace(/\s+/g, " ").trim();
const num = v => typeof v === "number" ? v : Number(String(v).replace(/[$,\s]/g, ""));

function parseRows(rows) {
  // Amex: header row "Date | Date Processed | Description | Amount"
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i].map(x => norm(x));
    if (r[0] === "Date" && r[2] === "Description" && r[3] === "Amount") {
      return { source: "Amex", list: rows.slice(i + 1).filter(x => x[0]).map(x => ({ date: cellDate(x[0]), desc: norm(x[2]), amount: num(x[3]) })) };
    }
    const di = r.indexOf("Date"), de = r.indexOf("Description"), sd = r.indexOf("Sub-description"), am = r.indexOf("Amount");
    if (di >= 0 && de >= 0 && sd >= 0 && am >= 0) {
      return { source: "Chequing", list: rows.slice(i + 1).filter(x => x[di]).map(x => ({ date: cellDate(x[di]), desc: `${norm(x[de])} - ${norm(x[sd])}`, amount: -num(x[am]) })) };
    }
  }
  return null;
}

async function importFiles(files) {
  if (!window.XLSX) { alert("The spreadsheet reader didn't load. Check your internet connection and reload."); return; }
  const msgs = [];
  for (const f of files) {
    if (/\.json$/i.test(f.name)) { await restoreBackup(f); continue; }
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { cellDates: true });
      let parsed = null;
      for (const name of wb.SheetNames) {
        parsed = parseRows(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: "" }));
        if (parsed) break;
      }
      if (!parsed) { msgs.push(`${f.name}: format not recognised (supports Amex and the bank's chequing export)`); continue; }
      const have = new Set(S.tx.map(t => t.id));
      const seen = {};
      let added = 0, dup = 0;
      for (const t of parsed.list) {
        if (!t.date || isNaN(t.amount)) continue;
        const k = `${parsed.source}|${t.date}|${t.desc}|${t.amount.toFixed(2)}`;
        seen[k] = (seen[k] || 0) + 1;
        const id = `${k}|${seen[k]}`;
        if (have.has(id)) { dup++; continue; }
        S.tx.push({ id, date: t.date, desc: t.desc, amount: Math.round(t.amount * 100) / 100, source: parsed.source });
        added++;
      }
      S.imports.push({ name: f.name, at: new Date().toISOString(), added });
      msgs.push(`${f.name}: ${added} new transaction${added === 1 ? "" : "s"}${dup ? `, ${dup} already here` : ""}`);
    } catch (e) { msgs.push(`${f.name}: couldn't read (${e.message})`); }
  }
  S.tx.sort((a, b) => a.date.localeCompare(b.date));
  save(); flash = msgs.join("<br>"); render();
}

async function restoreBackup(f) {
  try {
    const d = JSON.parse(await f.text());
    if (!d || !Array.isArray(d.tx)) throw new Error("not a budget backup");
    if (S.tx.length && !confirm(`Replace everything in this browser with the backup "${f.name}"?`)) return;
    S = migrate({ ...blank(), ...d });
    if (Array.isArray(d.addRules)) { S.rules = [...d.addRules, ...S.rules]; delete S.addRules; }
    save(); selMonth = null;
    flash = `Restored backup ${esc(f.name)}: ${S.tx.length} transactions.`;
  } catch (e) { flash = `Couldn't restore ${esc(f.name)}: ${esc(e.message)}`; }
  render();
}
function exportBackup() {
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `budget-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------- views ---------- */
function render() {
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.view === view));
  const app = $("#app");
  const top = flash ? `<div class="msg">${flash}</div>` : "";
  flash = "";
  if (!S.tx.length && view === "overview") { app.innerHTML = top + emptyView(); bindDropArea(); return; }
  app.innerHTML = top + ({ overview, transactions, limits, rules, data }[view])();
  bind[view]?.();
  bindDropArea();
}

function emptyView() {
  return `<div class="card empty"><h2>Start your budget</h2>
  <p class="muted">Drop your Amex or chequing statement exports (.xlsx or .csv) here, or restore a backup file.</p>
  <div class="droparea" id="droparea"><input type="file" id="files" multiple accept=".xlsx,.xls,.csv,.json"></div></div>`;
}

function overview() {
  const T = totals(), ms = Object.keys(T).sort();
  if (!selMonth || !T[selMonth]) selMonth = ms[ms.length - 1];
  const sm = monthSummary(T[selMonth]);
  const shown = ms.slice(-12);
  const opts = ms.map(m => `<option value="${m}" ${m === selMonth ? "selected" : ""}>${monthName(m, true)}</option>`).join("");
  return `
  <div class="row" style="margin-bottom:12px"><select id="mpick">${opts}</select>
    <span class="spacer"></span><label class="small muted">Import statements <input type="file" id="files" multiple accept=".xlsx,.xls,.csv,.json"></label></div>
  <div class="tiles">
    <div class="tile"><div class="lab">Take-home pay</div><div class="num">${money(sm.income)}</div>${sm.extra ? `<div class="small muted">+ ${money(sm.extra)} extra (not counted)</div>` : ""}</div>
    <div class="tile"><div class="lab">Spending</div><div class="num">${money(sm.spending)}</div></div>
    <div class="tile"><div class="lab">Saved (pay − spending)</div><div class="num ${sm.saved >= 0 ? "pos" : "neg"}">${money(sm.saved)}</div>
      ${sm.invested ? `<div class="small muted">incl. ${money(sm.invested)} moved to investments</div>` : ""}</div>
  </div>
  ${avgCard(ms, T)}
  <div class="card chart"><h2>Saved each month</h2>${savedChart(shown, T)}
    <div class="small muted">Pay minus spending. Below the line = you spent more than you earned. Click a bar to see that month.</div></div>
  ${limitsCard(T[selMonth] || {})}
  <div class="card"><h2>Month by month</h2><div class="scroll">${monthTable(shown, T)}</div></div>`;
}

function avgCard(ms, T) {
  const am = avgMonths(ms);
  if (!am.length) return "";
  const A = f => am.reduce((a, m) => a + f(monthSummary(T[m])), 0) / am.length;
  const sv = A(s => s.saved);
  return `<div class="card"><h2>Average per month, ${monthName(am[0], true)} – ${monthName(am[am.length - 1], true)}</h2>
    <div class="row" style="gap:28px">
      <div><div class="small muted">Take-home pay</div><div style="font-size:20px;font-weight:650">${money(A(s => s.income))}</div></div>
      <div><div class="small muted">Spending</div><div style="font-size:20px;font-weight:650">${money(A(s => s.spending))}</div></div>
      <div><div class="small muted">Saved</div><div style="font-size:20px;font-weight:650;color:var(${sv >= 0 ? "--good" : "--crit"})">${money(sv)}</div></div>
    </div><div class="small muted" style="margin-top:6px">Pay only - extra money in is not counted. Change the start month under "Month by month".</div></div>`;
}

function savedChart(ms, T) {
  if (!ms.length) return "";
  const vals = ms.map(m => monthSummary(T[m]).saved);
  const W = 480, H = 210, padL = 8, padR = 8, top = 24, bot = 44;
  const max = Math.max(0, ...vals), min = Math.min(0, ...vals);
  const span = (max - min) || 1;
  const y = v => top + (max - v) / span * (H - top - bot);
  const slot = (W - padL - padR) / ms.length, bw = Math.min(56, slot * 0.6);
  let g = `<line class="zero" x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}"/>`;
  ms.forEach((m, i) => {
    const v = vals[i], x = padL + slot * i + (slot - bw) / 2, y0 = y(0), y1 = y(v);
    const h = Math.max(Math.abs(y1 - y0), Math.abs(v) > 0.005 ? 2 : 0);
    const r = Math.min(4, h / 2), up = v >= 0;
    const yy = up ? y0 - h : y0;
    // rounded data-end only, anchored square to the baseline
    const path = up
      ? `M${x},${y0} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${y0} Z`
      : `M${x},${y0} V${yy + h - r} Q${x},${yy + h} ${x + r},${yy + h} H${x + bw - r} Q${x + bw},${yy + h} ${x + bw},${yy + h - r} V${y0} Z`;
    const dim = m !== selMonth ? " dim" : "";
    g += `<g class="bar${dim}" data-m="${m}" data-tip="${esc(monthName(m, true))}: saved ${esc(money(v, 2))}">
      <rect x="${padL + slot * i}" y="${top - 20}" width="${slot}" height="${H - top - bot + 20}" fill="transparent"/>
      ${h ? `<path d="${path}" fill="var(${up ? "--pos" : "--neg"})"/>` : ""}
      <text class="val" x="${x + bw / 2}" y="${up ? yy - 6 : yy + h + 14}" text-anchor="middle">${money(v)}</text>
      <text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${monthName(m)}</text></g>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Saved each month">${g}</svg>`;
}

function limitsCard(tm) {
  const cats = SPEND.filter(c => S.limits[c] > 0);
  if (!cats.length) return `<div class="card"><h2>Spending limits</h2><p class="muted small">No limits set yet. Add some on the <button class="link" data-go="limits">Limits</button> tab.</p></div>`;
  const rows = cats.map(c => {
    const spent = tm[c] || 0, lim = S.limits[c], pct = spent / lim;
    const cls = pct > 1 ? "over" : pct >= 0.8 ? "warn" : "";
    const st = pct > 1 ? `⚠ Over by ${money(spent - lim)}` : pct >= 0.8 ? `▲ ${money(lim - spent)} left` : `${money(lim - spent)} left`;
    return `<div class="lim ${cls}"><div>${esc(c)}<div class="small muted">${money(spent)} of ${money(lim)}</div></div>
      <div class="bar"><i style="width:${Math.min(100, Math.max(0, pct * 100))}%"></i></div><div class="st">${st}</div></div>`;
  }).join("");
  return `<div class="card"><h2>Spending limits – ${monthName(selMonth, true)}</h2>${rows}</div>`;
}

/* months that are complete (the month of the latest real transaction is still in progress) */
function partialMonth() {
  const last = S.tx.filter(t => !t.estimate).reduce((a, t) => t.date > a ? t.date : a, "");
  if (!last) return null;
  const [y, m] = last.slice(0, 7).split("-").map(Number);
  return Number(last.slice(8, 10)) < new Date(y, m, 0).getDate() ? last.slice(0, 7) : null;
}
function avgMonths(ms) {
  const part = partialMonth();
  const full = ms.filter(m => m !== part);
  const from = S.avgFrom && full.includes(S.avgFrom) ? S.avgFrom : full[Math.max(0, full.length - 3)];
  return full.filter(m => m >= from);
}

function monthTable(ms, T) {
  const cell = (v, cls = "") => `<td class="num ${cls}">${money(v)}</td>`;
  const am = avgMonths(ms);
  const avg = f => am.length ? am.reduce((a, m) => a + f(m), 0) / am.length : null;
  const acell = (v, cls = "") => `<td class="num avg ${cls}">${money(v)}</td>`;
  const SM = Object.fromEntries(ms.map(m => [m, monthSummary(T[m])]));
  const row = (label, f, cls = "", colour = false) => {
    const a = avg(f);
    return `<tr class="${cls}"><td>${label}</td>${ms.map(m => { const v = f(m); return cell(v, colour ? (v >= 0 ? "pos" : "neg") : ""); }).join("")}${acell(a, colour && a != null ? (a >= 0 ? "pos" : "neg") : "")}</tr>`;
  };
  const avgLabel = am.length ? `Avg ${monthName(am[0])}–${monthName(am[am.length - 1])}` : "Avg";
  const head = `<tr><th></th>${ms.map(m => `<th class="num">${monthName(m)}${m === partialMonth() ? "*" : ""}</th>`).join("")}<th class="num avg">${avgLabel}</th></tr>`;
  let b = row("<b>Take-home pay</b>", m => SM[m].income);
  for (const c of SPEND) {
    if (!ms.some(m => Math.abs((T[m] || {})[c] || 0) > 0.005)) continue;
    b += row(esc(c), m => (T[m] || {})[c] || 0);
  }
  b += row("Total spending", m => SM[m].spending, "total");
  b += row("Saved (pay − spending)", m => SM[m].saved, "saverow", true);
  if (ms.some(m => Math.abs(SM[m].extra) > 0.005)) b += row("Extra money in (not counted above)", m => SM[m].extra, "sub");
  if (ms.some(m => Math.abs(SM[m].invested) > 0.005)) b += row("of which moved to investments", m => SM[m].invested, "sub");
  const R = ms.map(runningAt);
  const blank = `<td></td>`;
  if (R[0]) {
    b += `<tr><td colspan="${ms.length + 2}" style="padding-top:18px"><b>Running total</b> <span class="small muted">– end of each month, includes extra money in</span></td></tr>`;
    b += `<tr class="sub"><td>Bank balance</td>${R.map(r => cell(r.bank)).join("")}${blank}</tr>`;
    b += `<tr class="sub"><td>+ Moved to investments</td>${R.map(r => cell(r.invested)).join("")}${blank}</tr>`;
    b += `<tr class="sub"><td>− Still owed on cards</td>${R.map(r => cell(r.owed)).join("")}${blank}</tr>`;
    b += `<tr class="total"><td>What you have minus what you owe</td>${R.map(r => cell(r.total)).join("")}${blank}</tr>`;
    b += `<tr class="sub"><td colspan="${ms.length + 2}">Last month is up to ${R[R.length - 1].asOf}. Savings per month and this total differ by timing (rent paid the month before, cards paid later) and by extra money in.</td></tr>`;
  } else {
    b += `<tr class="sub"><td colspan="${ms.length + 2}">Add your starting bank balance on the Data tab to see a running total.</td></tr>`;
  }
  const full = ms.filter(m => m !== partialMonth());
  const pick = `<label class="small muted">Average from <select id="avgfrom">${full.map(m => `<option value="${m}" ${m === am[0] ? "selected" : ""}>${monthName(m, true)}</option>`).join("")}</select></label>`;
  return `<div class="row" style="margin-bottom:8px">${pick}${partialMonth() ? `<span class="small muted">* month still in progress, not in the average</span>` : ""}</div><table>${head}${b}</table>`;
}

function transactions() {
  const ms = months();
  const f = txFilter, q = f.q.toLowerCase();
  const list = S.tx.filter(t => (!f.month || monthOf(t) === f.month) && (!f.cat || catOf(t) === f.cat) && (!q || t.desc.toLowerCase().includes(q)))
    .slice().sort((a, b) => b.date.localeCompare(a.date));
  const catOpts = (sel) => CATS.map(c => `<option ${c === sel ? "selected" : ""}>${esc(c)}</option>`).join("");
  const rows = list.map(t => {
    const c = catOf(t), m = monthOf(t);
    const monthOpts = [...new Set([ym(t.date), nextYm(ym(t.date)), m, ...ms])].sort()
      .map(x => `<option value="${x}" ${x === m ? "selected" : ""}>${monthName(x)}</option>`).join("");
    return `<tr data-id="${esc(t.id)}" class="${t.estimate ? "est" : ""}">
      <td>${t.date}</td>
      <td>${esc(t.desc)}${t.estimate ? '<span class="tag">estimate</span>' : ""}${t.manual ? '<span class="tag">added by hand</span>' : ""}<div class="small muted">${esc(t.source || "")}${t.note ? " · " + esc(t.note) : ""}</div></td>
      <td class="num">${money(t.amount, 2)}</td>
      <td><select class="cat">${catOpts(c)}</select> <button class="link always" title="Always put transactions like this in the chosen category">always</button></td>
      <td><select class="mon">${monthOpts}</select></td>
      <td>${t.manual ? '<button class="link danger del">delete</button>' : ""}</td></tr>`;
  }).join("");
  return `
  <div class="card"><h2>Add by hand</h2>
    <form id="addf" class="row">
      <input type="date" name="date" required value="${new Date().toISOString().slice(0, 10)}">
      <input name="desc" placeholder="Description" required style="flex:1;min-width:160px">
      <input name="amount" type="number" step="0.01" min="0" placeholder="Amount" required style="width:110px">
      <select name="dir"><option value="out">Money out</option><option value="in">Money in</option></select>
      <select name="cat">${catOpts("Other")}</select>
      <label class="small"><input type="checkbox" name="estimate"> estimate</label>
      <button class="primary">Add</button>
    </form></div>
  <div class="card">
    <div class="row" style="margin-bottom:10px">
      <select id="fm"><option value="">All months</option>${ms.map(m => `<option value="${m}" ${m === f.month ? "selected" : ""}>${monthName(m, true)}</option>`).join("")}</select>
      <select id="fc"><option value="">All categories</option>${CATS.map(c => `<option ${c === f.cat ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
      <input id="fq" placeholder="Search" value="${esc(f.q)}">
      <span class="spacer"></span><span class="small muted">${list.length} shown · money in shows as negative</span>
    </div>
    <div class="scroll"><table><tr><th>Date</th><th>Description</th><th class="num">Amount</th><th>Category</th><th>Counts for</th><th></th></tr>${rows}</table></div>
  </div>`;
}

function limits() {
  const T = totals(), ms = Object.keys(T).sort().slice(-3);
  const avg = c => ms.length ? ms.reduce((a, m) => a + ((T[m] || {})[c] || 0), 0) / ms.length : 0;
  const rows = SPEND.map(c => `<tr><td>${esc(c)}</td><td class="num">${money(avg(c))}</td>
    <td><input type="number" min="0" step="10" data-lim="${esc(c)}" value="${S.limits[c] ?? ""}" placeholder="no limit" style="width:120px"></td></tr>`).join("");
  return `<div class="card"><h2>Monthly spending limits</h2>
  <p class="small muted">Set a limit for any category. The Overview shows how much of it you've used in the month you're looking at.</p>
  <table><tr><th>Category</th><th class="num">Avg last ${ms.length} months</th><th>Limit per month</th></tr>${rows}</table></div>`;
}

function rules() {
  const rows = S.rules.map((r, i) => `<tr data-i="${i}">
    <td><input class="rt" value="${esc(r.text)}" style="width:100%"></td>
    <td><input class="ra" type="number" step="0.01" value="${r.amount ?? ""}" placeholder="any" style="width:90px"></td>
    <td><select class="rc">${CATS.map(c => `<option ${c === r.cat ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></td>
    <td><input type="checkbox" class="rn" ${r.nextMonth ? "checked" : ""}></td>
    <td><button class="link up" ${i ? "" : "disabled"}>↑</button><button class="link danger del">delete</button></td></tr>`).join("");
  return `<div class="card"><h2>Category rules</h2>
  <p class="small muted">A transaction goes in the first rule whose text appears in its description (and amount matches, if set). Changing a single transaction's category on the Transactions tab overrides the rules.</p>
  <div class="scroll"><table><tr><th>Description contains</th><th>Amount</th><th>Category</th><th title="Paid on or after the 25th counts toward next month (e.g. rent paid early)">Next month if paid ≥ 25th</th><th></th></tr>${rows}</table></div>
  <p><button id="addrule">Add rule</button> <button id="resetrules" class="link">Reset to default rules</button></p></div>
  <div class="card"><h2>What the categories mean</h2><table>${CATS.map(c => `<tr><td>${esc(c)}</td><td class="small muted">${esc(CAT_HELP[c] || "Spending")}</td></tr>`).join("")}</table></div>`;
}

function data() {
  const imp = S.imports.slice(-15).reverse().map(i => `<tr><td>${esc(i.name)}</td><td>${i.at.slice(0, 10)}</td><td class="num">${i.added}</td></tr>`).join("");
  return `<div class="card"><h2>Import statements</h2>
    <p class="small muted">Amex "activity" exports and the chequing account export (.xlsx or .csv). Importing the same statement twice is safe – repeats are skipped. You can also drop files anywhere on the page.</p>
    <div class="droparea" id="droparea"><input type="file" id="files" multiple accept=".xlsx,.xls,.csv,.json"></div>
    ${imp ? `<h2 style="margin-top:16px">Recent imports</h2><table><tr><th>File</th><th>Imported</th><th class="num">New</th></tr>${imp}</table>` : ""}</div>
  <div class="card"><h2>Starting bank balance</h2>
    <p class="small muted">Your chequing balance at the start of your first statement. Used for the running total.</p>
    <div class="row"><label>Date <input type="date" id="sdate" value="${esc(S.start?.date || "")}"></label>
    <label>Balance $ <input type="number" step="0.01" id="samt" value="${S.start?.amount ?? ""}" style="width:130px"></label></div></div>
  <div class="card"><h2>Backup</h2>
    <p class="small muted">Your data lives only in this browser. Download a backup to keep it safe, or to move it to your phone or another computer (open the app there and restore the file).</p>
    <div class="row"><button id="exp" class="primary">Download backup</button>
    <label>Restore backup <input type="file" id="restore" accept=".json"></label></div></div>
  <div class="card"><h2>Start over</h2><p class="small muted">${S.tx.length} transactions stored.</p><button id="wipe" class="danger">Erase all data in this browser</button></div>`;
}

/* ---------- events ---------- */
const bind = {
  overview() {
    $("#mpick")?.addEventListener("change", e => { selMonth = e.target.value; render(); });
    $("#avgfrom")?.addEventListener("change", e => { S.avgFrom = e.target.value; save(); render(); });
    document.querySelectorAll(".chart .bar").forEach(b => {
      b.addEventListener("click", () => { selMonth = b.dataset.m; render(); });
      b.addEventListener("mousemove", e => showTip(e, b.dataset.tip));
      b.addEventListener("mouseleave", hideTip);
    });
    document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => { view = b.dataset.go; render(); }));
  },
  transactions() {
    $("#fm").addEventListener("change", e => { txFilter.month = e.target.value; render(); });
    $("#fc").addEventListener("change", e => { txFilter.cat = e.target.value; render(); });
    const fq = $("#fq");
    fq.addEventListener("input", e => { txFilter.q = e.target.value; render(); const n = $("#fq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
    $("#addf").addEventListener("submit", e => {
      e.preventDefault();
      const f = new FormData(e.target), amt = Number(f.get("amount"));
      S.tx.push({ id: uid(), date: f.get("date"), desc: norm(f.get("desc")), amount: f.get("dir") === "in" ? -amt : amt,
        source: "Added by hand", manual: true, estimate: !!f.get("estimate"), cat: f.get("cat") });
      S.tx.sort((a, b) => a.date.localeCompare(b.date)); save(); flash = "Added."; render();
    });
    document.querySelectorAll("tr[data-id]").forEach(tr => {
      const t = S.tx.find(x => x.id === tr.dataset.id);
      $(".cat", tr).addEventListener("change", e => { t.cat = e.target.value; save(); render(); });
      $(".mon", tr).addEventListener("change", e => { t.month = e.target.value === ym(t.date) ? undefined : e.target.value; save(); render(); });
      $(".always", tr).addEventListener("click", () => {
        const cat = $(".cat", tr).value;
        const guess = t.desc.replace(/[*#].*$/, "").split(" ").slice(0, 2).join(" ");
        const text = prompt(`Always put transactions whose description contains this text in "${cat}":`, guess);
        if (!text) return;
        S.rules.unshift({ text: text.trim(), cat, amount: null, nextMonth: false });
        // let the new rule decide for matching transactions that only had this one-off override
        S.tx.forEach(x => { if (!x.manual && x.cat && x.desc.toUpperCase().includes(text.trim().toUpperCase())) delete x.cat; });
        save(); flash = `New rule: "${esc(text)}" → ${esc(cat)}`; render();
      });
      $(".del", tr)?.addEventListener("click", () => { if (confirm("Delete this entry?")) { S.tx = S.tx.filter(x => x !== t); save(); render(); } });
    });
  },
  limits() {
    document.querySelectorAll("[data-lim]").forEach(i => i.addEventListener("change", e => {
      const v = Number(e.target.value); if (v > 0) S.limits[e.target.dataset.lim] = v; else delete S.limits[e.target.dataset.lim]; save();
    }));
  },
  rules() {
    document.querySelectorAll("tr[data-i]").forEach(tr => {
      const i = Number(tr.dataset.i), r = S.rules[i];
      $(".rt", tr).addEventListener("change", e => { r.text = e.target.value; save(); });
      $(".ra", tr).addEventListener("change", e => { r.amount = e.target.value === "" ? null : Number(e.target.value); save(); });
      $(".rc", tr).addEventListener("change", e => { r.cat = e.target.value; save(); });
      $(".rn", tr).addEventListener("change", e => { r.nextMonth = e.target.checked; save(); });
      $(".up", tr).addEventListener("click", () => { [S.rules[i - 1], S.rules[i]] = [S.rules[i], S.rules[i - 1]]; save(); render(); });
      $(".del", tr).addEventListener("click", () => { S.rules.splice(i, 1); save(); render(); });
    });
    $("#addrule").addEventListener("click", () => { S.rules.unshift({ text: "", cat: "Other", amount: null, nextMonth: false }); save(); render(); });
    $("#resetrules").addEventListener("click", () => { if (confirm("Replace your rules with the default rules?")) { S.rules = DEFAULT_RULES.map(r => ({ ...r })); save(); render(); } });
  },
  data() {
    $("#exp").addEventListener("click", exportBackup);
    const setStart = () => { const d = $("#sdate").value, a = $("#samt").value; S.start = d && a !== "" ? { date: d, amount: Number(a) } : null; save(); };
    $("#sdate").addEventListener("change", setStart); $("#samt").addEventListener("change", setStart);
    $("#restore").addEventListener("change", e => e.target.files[0] && restoreBackup(e.target.files[0]));
    $("#wipe").addEventListener("click", () => {
      if (confirm("Erase every transaction, rule and limit stored in this browser? Download a backup first if you want to keep them.")) {
        S = blank(); save(); selMonth = null; flash = "All data erased."; render();
      }
    });
  },
};
function bindDropArea() { $("#files")?.addEventListener("change", e => importFiles([...e.target.files])); }
function showTip(e, text) { const t = $("#tip"); t.textContent = text; t.hidden = false; t.style.left = e.clientX + 12 + "px"; t.style.top = e.clientY + 12 + "px"; }
function hideTip() { $("#tip").hidden = true; }

document.querySelectorAll("#tabs button").forEach(b => b.addEventListener("click", () => { view = b.dataset.view; render(); }));
let dragDepth = 0;
addEventListener("dragenter", e => { if (e.dataTransfer?.types?.includes("Files")) { dragDepth++; $("#drop").hidden = false; } });
addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; $("#drop").hidden = true; } });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); dragDepth = 0; $("#drop").hidden = true; if (e.dataTransfer.files.length) importFiles([...e.dataTransfer.files]); });
render();

/* ============================================================
   data.jsx — mock data + billing logic for the Music Billing app
   Exposes everything on window.MB
   ============================================================ */

const DEMO_TODAY = '2026-06-26'; // mockup "today" so the demo shows completed + planned lessons

const DEFAULTS = {
  hourlyRate: 100,
  defaultDay: 5, // 0=Sun ... 5=Fri
  teacher: 'Ms. Tanaka',
  payTo: 'Sora Tanaka',
  children: [
    { id: 'leela', name: 'Leela', defaultLen: 45, color: '#6B73A6', tint: '#E5E5F0', ink: '#3E4470' },
    { id: 'neel',  name: 'Neel',  defaultLen: 60, color: '#7C8A56', tint: '#E8EBDC', ink: '#4C5733' },
  ],
};

/* ---------- date helpers (string 'YYYY-MM-DD', no TZ surprises) ---------- */
const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;          // m is 0-indexed
const parseYMD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const monthKey = (s) => s.slice(0, 7);
const addMonthsKey = (key, delta) => {
  let [y, m] = key.split('-').map(Number); m = m - 1 + delta;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  return `${y}-${pad(m + 1)}`;
};
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS_ABBR = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOW_ABBR = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const monthLabel = (key) => { const [y, m] = key.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const dateLong = (s) => { const d = parseYMD(s); return `${MONTHS_ABBR[d.getMonth()]} ${d.getDate()}`; };
const dowOf = (s) => parseYMD(s).getDay();

// all dates in a month-key that fall on weekday `dow`
function weekdaysInMonth(key, dow) {
  const [y, m] = key.split('-').map(Number);
  const out = [];
  const last = new Date(y, m, 0).getDate();
  for (let d = 1; d <= last; d++) {
    if (new Date(y, m - 1, d).getDay() === dow) out.push(ymd(y, m - 1, d));
  }
  return out;
}

/* ---------- seed lessons ----------
   type: 'plan' (scheduled), 'skip' (planned->cancelled, credit), 'makeup' (extra in arrears, charge)
   Past 'plan' lessons render as Completed; future 'plan' as Planned.            */
let _uid = 0;
const uid = () => `L${++_uid}`;

function seedLessons() {
  const out = [];
  const childLen = { leela: 45, neel: 60 };
  // Plan every Friday of May, June, July for both kids
  ['2026-05', '2026-06', '2026-07'].forEach((key) => {
    weekdaysInMonth(key, 5).forEach((date) => {
      DEFAULTS.children.forEach((c) => out.push({ id: uid(), date, childId: c.id, lengthMin: childLen[c.id], type: 'plan' }));
    });
  });

  const removePlan = (date, childId) => {
    const i = out.findIndex((l) => l.date === date && l.childId === childId && l.type === 'plan');
    if (i >= 0) out.splice(i, 1);
  };

  // --- MAY exceptions (arrears for the June invoice — already paid, shown in history) ---
  // Skip = original plan stays in the DB, a 'skip' entry is layered on top (credit in arrears).
  out.push({ id: uid(), date: '2026-05-22', childId: 'leela', lengthMin: 45, type: 'skip', note: 'Out sick' });
  out.push({ id: uid(), date: '2026-05-27', childId: 'leela', lengthMin: 45, type: 'makeup', note: 'Makeup for May 22' });

  // --- JUNE exceptions (arrears for the July invoice — the live example) ---
  out.push({ id: uid(), date: '2026-06-19', childId: 'neel', lengthMin: 60, type: 'skip', note: 'Family travel' });
  out.push({ id: uid(), date: '2026-06-23', childId: 'neel', lengthMin: 60, type: 'makeup', note: 'Recital prep, added' });

  // --- JULY plan exception: skip the holiday Friday (no lesson, called out in the email) ---
  removePlan('2026-07-03', 'leela');
  removePlan('2026-07-03', 'neel');

  return out;
}

/* ---------- payments ledger ---------- */
function seedPayments() {
  return [
    { month: '2026-04', status: 'paid', amount: 875,  paidDate: '2026-03-29', method: 'Zelle' },
    { month: '2026-05', status: 'paid', amount: 875,  paidDate: '2026-04-27', method: 'Zelle' },
    { month: '2026-06', status: 'paid', amount: 875,  paidDate: '2026-05-30', method: 'Zelle' },
    // July is the next one — unpaid / due
    { month: '2026-07', status: 'due',  amount: null, paidDate: null, method: null },
  ];
}

/* ============================================================
   BILLING
   ============================================================ */
const money = (rate, lengthMin) => (lengthMin / 60) * rate;
const fmt = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtSigned = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* Build the full invoice breakdown for `invMonth` (string 'YYYY-MM').
   Plan = this month's planned lessons. Arrears = prior month skips (credit) + makeups (charge). */
function buildInvoice(state, invMonth) {
  const { settings, lessons } = state;
  const rate = settings.hourlyRate;
  const childById = Object.fromEntries(settings.children.map((c) => [c.id, c]));
  const prevMonth = addMonthsKey(invMonth, -1);

  const inMonth = (l, k) => monthKey(l.date) === k;

  // ---- plan rows, grouped by child ----
  const planLessons = lessons.filter((l) => l.type === 'plan' && inMonth(l, invMonth));
  const planByChild = settings.children.map((c) => {
    const ls = planLessons.filter((l) => l.childId === c.id).sort((a, b) => a.date.localeCompare(b.date));
    const amount = ls.reduce((s, l) => s + money(rate, l.lengthMin), 0);
    return { child: c, lessons: ls, count: ls.length, amount };
  }).filter((g) => g.count > 0);
  const planTotal = planByChild.reduce((s, g) => s + g.amount, 0);

  // ---- which default-day lessons are skipped THIS month (call-outs for the email) ----
  const defaultDays = weekdaysInMonth(invMonth, settings.defaultDay);
  const plannedDates = new Set(planLessons.map((l) => l.date));
  const holidaySkips = defaultDays.filter((d) => !plannedDates.has(d));

  // ---- arrears: credits (prior-month skips) ----
  const credits = lessons.filter((l) => l.type === 'skip' && inMonth(l, prevMonth))
    .map((l) => ({ ...l, child: childById[l.childId], amount: money(rate, l.lengthMin) }));
  const creditTotal = credits.reduce((s, l) => s + l.amount, 0);

  // ---- arrears: makeup charges (prior-month makeups) ----
  const makeups = lessons.filter((l) => l.type === 'makeup' && inMonth(l, prevMonth))
    .map((l) => ({ ...l, child: childById[l.childId], amount: money(rate, l.lengthMin) }));
  const makeupTotal = makeups.reduce((s, l) => s + l.amount, 0);

  const total = planTotal - creditTotal + makeupTotal;

  return {
    invMonth, prevMonth, rate,
    planByChild, planTotal, holidaySkips,
    credits, creditTotal, makeups, makeupTotal, total,
  };
}

/* lessons on a given date (raw rows) */
function lessonsOn(state, date) {
  return state.lessons.filter((l) => l.date === date);
}

/* Merge raw rows into display "chips" for a date.
   A skipped lesson = a 'plan' row + a 'skip' row layered on top (same child).
   We keep the plan visible (strikethrough) and attach its skip, rather than
   rendering the skip as a separate chip. Makeups are their own chips.        */
function dayChips(state, date) {
  const all = state.lessons.filter((l) => l.date === date);
  const skips = all.filter((l) => l.type === 'skip');
  const used = new Set();
  const items = [];
  all.filter((l) => l.type === 'plan').forEach((p) => {
    const skip = skips.find((s) => s.childId === p.childId && !used.has(s.id));
    if (skip) used.add(skip.id);
    items.push({ kind: 'plan', entry: p, skip: skip || null, childId: p.childId, lengthMin: p.lengthMin, date });
  });
  all.filter((l) => l.type === 'makeup').forEach((m) => {
    items.push({ kind: 'makeup', entry: m, skip: null, childId: m.childId, lengthMin: m.lengthMin, date });
  });
  // orphan skip rows (no surviving plan) — still render as a skipped chip
  skips.filter((s) => !used.has(s.id)).forEach((s) => {
    items.push({ kind: 'plan', entry: s, skip: s, childId: s.childId, lengthMin: s.lengthMin, date, orphan: true });
  });
  return items.sort((a, b) => a.childId.localeCompare(b.childId));
}

const isPast = (date) => date < DEMO_TODAY;

/* display state of a merged chip */
function chipStatus(item) {
  if (item.skip) return 'skipped';
  if (item.kind === 'makeup') return 'makeup';
  return isPast(item.date) ? 'completed' : 'planned';
}

/* display state of a raw lesson row (kept for any legacy callers) */
function lessonStatus(l) {
  if (l.type === 'skip') return 'skipped';
  if (l.type === 'makeup') return 'makeup';
  return l.date < DEMO_TODAY ? 'completed' : 'planned';
}

/* ---------- compose the invoice email body ----------
   (Placeholder copy — the user will supply the final wording.) */
function invoiceEmail(state, inv) {
  const { settings } = state;
  const L = [];
  L.push(`Hi ${settings.teacher},`);
  L.push('');
  L.push(`Here is the plan and payment for ${monthLabel(inv.invMonth)}.`);
  L.push('');
  L.push(`PLANNED LESSONS — ${monthLabel(inv.invMonth)}`);
  // group all planned lessons by date, then list children on one line per day
  const byDate = {};
  inv.planByChild.forEach((g) => {
    g.lessons.forEach((l) => {
      (byDate[l.date] = byDate[l.date] || []).push({ name: g.child.name, lengthMin: l.lengthMin, amount: money(inv.rate, l.lengthMin) });
    });
  });
  Object.keys(byDate).sort().forEach((date) => {
    const parts = byDate[date]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((k) => `${k.name} ${k.lengthMin} min (${fmt(k.amount)})`);
    const dayTotal = byDate[date].reduce((s, k) => s + k.amount, 0);
    L.push(`  • ${dateLong(date)} (${DOW_ABBR[dowOf(date)]}) — ${parts.join(', ')} — ${fmt(dayTotal)}`);
  });
  if (inv.holidaySkips.length) {
    L.push('');
    L.push('  No lesson on: ' + inv.holidaySkips.map(dateLong).join(', ') + ' (skipped)');
  }
  L.push(`  Subtotal (plan): ${fmt(inv.planTotal)}`);
  if (inv.credits.length || inv.makeups.length) {
    L.push('');
    L.push(`ADJUSTMENTS FROM ${monthLabel(inv.prevMonth).toUpperCase()}`);
    inv.credits.forEach((l) => L.push(`  • Credit — ${dateLong(l.date)} ${l.child.name} skipped (${l.lengthMin} min): ${fmtSigned(-l.amount)}`));
    inv.makeups.forEach((l) => L.push(`  • Makeup — ${dateLong(l.date)} ${l.child.name} (${l.lengthMin} min): ${fmt(l.amount)}`));
  }
  L.push('');
  L.push(`TOTAL DUE: ${fmt(inv.total)}`);
  L.push('');
  L.push('Thank you!');
  return L.join('\n');
}

window.MB = {
  DEMO_TODAY, DEFAULTS,
  MONTHS, MONTHS_ABBR, DOW_ABBR,
  ymd, parseYMD, monthKey, addMonthsKey, monthLabel, dateLong, dowOf, weekdaysInMonth,
  seedLessons, seedPayments,
  money, fmt, fmtSigned, buildInvoice, lessonsOn, dayChips, chipStatus, isPast, lessonStatus, invoiceEmail,
};

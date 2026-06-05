# Build Prompt — “Music billing” Lesson Billing App

A prompt + spec to build the real application. Hand this, plus the `design-system/` folder and the `Music Billing App.html` mockup, to an engineer or coding agent.

---

## 1. One-line prompt

> Build a calendar-first web app that tracks weekly music lessons for two children and generates a monthly “pay-a-month-ahead, trued-up” invoice the family copies into an email to their teacher.

---

## 2. Context & goal

A family pays one music teacher for weekly lessons given to two children, **Leela** (45 min default) and **Neel** (60 min default). The teacher bills at an hourly rate (default **$100/hr**, editable). The family **pays a month ahead for the planned lessons**, then **trues up** that payment against what actually happened the prior month (lessons that were skipped → credit; makeup/extra lessons that were added → charge).

The kids log in through the month to keep the plan current; the parent reviews and sends payment. **There are no roles** — one shared view.

The primary surface is a **monthly calendar**. At month end the app produces an **invoice email** the user copies via a button (final email wording supplied separately by the user — see §7).

---

## 3. Users & access
- Single shared workspace, **no role distinction**. Kids and parent see and edit the same data.
- Responsive: desktop (calendar needs room) **and** mobile (kids edit on phones).

---

## 4. Data model

### Settings (singleton)
| field | type | default | notes |
|---|---|---|---|
| `hourlyRate` | number | `100` | editable; re-prices every lesson |
| `defaultDay` | 0–6 | `5` (Fri) | default weekday for lessons |
| `teacher` | string | — | shown on invoice email header |
| `payTo` | string | — | payee name |

### Child
| field | type | example |
|---|---|---|
| `id` | string | `leela` |
| `name` | string | `Leela` |
| `defaultLen` | number (min) | `45` |
| `color` / `tint` / `ink` | hex | identity color used across UI |

Default children: Leela 45 min (periwinkle `#6B73A6`), Neel 60 min (olive `#7C8A56`). Children are configurable.

### Lesson (the core entry — one row per child per occurrence)
| field | type | notes |
|---|---|---|
| `id` | string | |
| `date` | `YYYY-MM-DD` | |
| `childId` | string | |
| `lengthMin` | number | defaults to child’s `defaultLen`, **overridable per lesson** (lengths occasionally vary) |
| `type` | `plan` \| `skip` \| `makeup` | see below |
| `note` | string? | e.g. “Family travel”, “Recital prep” |

**Type semantics**
- `plan` — a scheduled lesson. If its `date` is **in the past**, it is treated as **completed** automatically (no separate “completed” flag — “by default a lesson is completed if in the past unless we say we skipped it”). If in the future, it shows as **planned**.
- `skip` — marks a planned lesson as cancelled. **A skip never overwrites the plan row** — the original `plan` row stays in the DB and a **separate `skip` row is layered on top** (same `date` + `childId`), matching the user’s model: `(Jun 19, Neel, 60, plan)` **and** `(Jun 19, Neel, 60, skip)`. **Always credited** (no notice rules). Retains its `lengthMin` so the credit amount is known. **Applies to arrears.**
- `makeup` — an extra/makeup lesson added outside the original plan. **Charged. Applies to arrears.**

**Click interaction on a lesson chip (important):**
- **Past lesson** → clicking does **not** delete it; it **toggles a skip** on top. The chip stays visible with a **strikethrough** and a small **“CREDIT”** tag; clicking again restores it (removes the skip row). This preserves the audit trail of what was planned vs. what actually happened.
- **Future lesson** → clicking **removes** it (a future plan change, nothing to credit).
- The inline editor offers the same actions explicitly (Mark skipped / Restore / Delete).

Occasional 2×/week is handled **ad hoc** — just add a second lesson on any day. No recurring “2×” rule needed.

### Payment (one per month)
| field | type | notes |
|---|---|---|
| `month` | `YYYY-MM` | invoice month |
| `status` | `paid` \| `due` | |
| `amount` | number? | recorded when paid |
| `paidDate` | `YYYY-MM-DD`? | |
| `method` | string? | e.g. “Zelle” |

---

## 5. Billing logic (the heart of it)

Money for a lesson = `lengthMin / 60 × hourlyRate`.

For **invoice month `M`** (paid at the start of `M`, trued up against `M-1`):

```
planCharge   = Σ money(l)  for l in M where type = 'plan'        // this month's plan, grouped by child
skipCredit   = Σ money(l)  for l in (M-1) where type = 'skip'    // prior-month cancellations → credit
makeupCharge = Σ money(l)  for l in (M-1) where type = 'makeup'  // prior-month extras → charge

TOTAL DUE = planCharge − skipCredit + makeupCharge
```

**Skipped-day call-outs:** any `defaultDay` weekday in month `M` with **no** planned lesson is listed in the email as “no lesson / skipped” (e.g. a holiday Friday). This satisfies “call out which days are skipped.”

All figures use tabular mono and format to 2 decimals; credits render negative (e.g. `−$100.00`).

Worked example baked into the mock (today ≈ Jun 26, 2026):
- **July plan:** Leela 4×45m = $300, Neel 4×60m = $400 → plan subtotal **$700** (Jul 3 holiday Friday skipped, called out).
- **June arrears:** Neel skipped Jun 19 (60m) → **−$100**; Neel makeup Jun 23 (60m) → **+$100**.
- **Total due: $700.00.**

---

## 6. Screens

1. **Calendar (primary).** Month grid, lesson chips per day color-coded by child and state (completed = filled tint, planned = dashed outline, skipped = strikethrough red-brown, makeup = green “+”). Default-day column gets a subtle clay edge marker. Month nav prev/next. The page title reads **“Lesson plan: {Month}”** and updates with the nav. A **summary bar** sits above the grid showing **Lesson total − Less credits = Net fee** (live as you edit the plan), with an **“Open invoice”** button. The grid is **money-forward (ledger)**: chips show each lesson’s `$` (skips show the negative credit), and a sticky right **tally rail** itemizes the live running total (plan by child − credits + makeups = total) with an “Open invoice” button.
2. **Add/edit a lesson** — a **lightweight inline popover** anchored to the clicked day (becomes a bottom sheet on mobile). *Not* a heavy modal. Lists existing lessons on that day with quick actions (mark skip ✕ / restore ✓ / delete 🗑), plus a small add form: child toggle, length (pre-filled to default, overridable), type (Lesson / Makeup).
3. **Invoice / email preview** — header has a **“Mark as paid”** button (stamps the month Paid with amount/date/method; shows the stamp instead once paid). Left: itemized breakdown — planned lessons **grouped by date** (chronological; each row lists the children + lengths for that day and the day’s total), plan subtotal, adjustments from prior month, total due, holiday call-out. Right: the rendered **email body** with a **Copy email** button (clipboard; falls back to `execCommand`). Month nav to view other invoices.
4. **Settings** — hourly rate, default lesson day, teacher/payee, and per-child default length (with live per-lesson price). Everything feeds the math.
5. **History / ledger** — table of months: status badge (Paid/Due), amount, paid-on date, method. Due rows get a **Mark paid** action; clicking a row opens that month’s invoice.

A persistent sidebar (desktop) / top bar (mobile) navigates the four sections and shows a **“Next due”** card.

---

## 7. The invoice email

Generate the body from live figures. **The user will supply the final wording** — drop it into the `invoiceEmail()` function (see `app/data.jsx`), keeping the live tokens (planned lessons list, skipped-day call-out, adjustments, total). Until then a sensible placeholder template is used. The only required UX is a **button that copies the text body**.

---

## 8. Design system

Use the **“Clay”** system in `design-system/` (`tokens.css` + `Design System.html`):
- **Aesthetic:** warm editorial — ivory paper (`#F2ECE1`), warm ink, a single **clay** accent (`#C25E3C`); muted child + status colors so clay leads the eye.
- **Type:** Newsreader (serif display) · Hanken Grotesk (UI sans) · JetBrains Mono (labels & figures).
- **Money is always tabular mono**, aligned to the cent.
- Components defined: buttons, badges, lesson chips, calendar day cell, invoice lines, inputs, tally rail, history table. Reuse the CSS variables in `tokens.css`.

---

## 9. Tech notes
- Mockup is React (in-browser Babel) for demonstration; production can use any stack. Keep the **billing logic pure and unit-tested** — it’s the part that must be exactly right.
- Persist data (the mock uses `localStorage`; production wants a small DB — one row per lesson, per the user’s explicit model: `(Jul 1, Neel, 60, plan)`, `(Jun 19, Neel, 60, skip)`, `(Jun 23, Neel, 60, makeup)`).
- Dates are handled as plain `YYYY-MM-DD` strings to avoid timezone drift.
- Mock “today” is pinned (`DEMO_TODAY`) so the demo shows completed + planned + skip + makeup together; production uses the real date.

## 10. Out of scope (confirm before adding)
Reminders/notifications, multiple teachers, online payment processing, PDF invoices, auth/roles. Ask before building any of these.

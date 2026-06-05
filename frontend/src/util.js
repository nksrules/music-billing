// Display/format helpers and date utilities. Pure functions only — no API,
// no state. The canonical billing math lives in Python (billing.py); this
// file holds the small bits the UI needs for rendering chips and grids.

const pad = (n) => String(n).padStart(2, '0')

export const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}` // m is 0-indexed
export const parseYMD = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export const monthKey = (s) => s.slice(0, 7)
export const addMonthsKey = (key, delta) => {
  let [y, m] = key.split('-').map(Number)
  m = m - 1 + delta
  y += Math.floor(m / 12)
  m = ((m % 12) + 12) % 12
  return `${y}-${pad(m + 1)}`
}
export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
export const MONTHS_ABBR = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]
export const DOW_ABBR = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}
export const dateLong = (s) => {
  const d = parseYMD(s)
  return `${MONTHS_ABBR[d.getMonth()]} ${d.getDate()}`
}
export const dowOf = (s) => parseYMD(s).getDay()

export const money = (rate, lengthMin) => (lengthMin / 60) * rate
export const fmt = (n) =>
  '$' + Number(n).toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })
export const fmtSigned = (n) =>
  (n < 0 ? '−' : '') +
  '$' +
  Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })

// Merge raw lesson rows on a date into display chips. A 'skip' row is layered
// onto a same-child 'plan' row. Makeups are their own chips. Mirrors
// billing.day_chips() in Python.
export function dayChips(lessons, date) {
  const all = lessons.filter((l) => l.date === date)
  const skips = all.filter((l) => l.type === 'skip')
  const plans = all.filter((l) => l.type === 'plan')
  const makeups = all.filter((l) => l.type === 'makeup')
  const used = new Set()
  const items = []
  for (const p of plans) {
    const skip = skips.find((s) => s.child_id === p.child_id && !used.has(s.id))
    if (skip) used.add(skip.id)
    items.push({
      kind: 'plan', entry: p, skip: skip || null,
      childId: p.child_id, lengthMin: p.length_min, date,
    })
  }
  for (const m of makeups) {
    items.push({
      kind: 'makeup', entry: m, skip: null,
      childId: m.child_id, lengthMin: m.length_min, date,
    })
  }
  for (const s of skips) {
    if (used.has(s.id)) continue
    items.push({
      kind: 'plan', entry: s, skip: s,
      childId: s.child_id, lengthMin: s.length_min, date, orphan: true,
    })
  }
  return items.sort((a, b) => a.childId.localeCompare(b.childId))
}

export function chipStatus(item, today) {
  if (item.skip) return 'skipped'
  if (item.kind === 'makeup') return 'makeup'
  return item.date < today ? 'completed' : 'planned'
}

export const isPast = (date, today) => date < today

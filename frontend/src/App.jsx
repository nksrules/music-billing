import { useEffect, useMemo, useState, useCallback } from 'react'
import Icon from './Icon.jsx'
import Calendar from './Calendar.jsx'
import { InvoiceView, HistoryView, SettingsView } from './Views.jsx'
import { api } from './api.js'
import { monthKey, addMonthsKey, monthLabel, fmt } from './util.js'

const NAV = [
  { id: 'calendar', label: 'Calendar', icon: 'cal' },
  { id: 'invoice',  label: 'Invoice',  icon: 'receipt' },
  { id: 'history',  label: 'History',  icon: 'clock' },
  { id: 'settings', label: 'Settings', icon: 'gear' },
]

const TITLES = {
  calendar: { t: 'Lesson plan', s: 'Tap any day to add, skip, or edit a lesson.' },
  invoice:  { t: 'Invoice',     s: 'Month-ahead plan, trued up against last month.' },
  history:  { t: 'Payment history', s: 'Every month, what was billed and paid.' },
  settings: { t: 'Settings',    s: 'Rate, lesson days, children, teacher.' },
}

export default function App() {
  const [state, setState] = useState(null)        // {settings, children, lessons, payments, today}
  const [view, setView] = useState('calendar')
  const [month, setMonth] = useState(null)        // current calendar month YYYY-MM
  const [invoiceMonth, setInvoiceMonth] = useState(null)
  const [invoice, setInvoice] = useState(null)    // invoice for `month` (calendar tally)
  const [invoiceInv, setInvoiceInv] = useState(null) // invoice for the Invoice view

  // Initial load.
  useEffect(() => {
    api.state().then((s) => {
      setState(s)
      // Default calendar to next month (the month being planned/paid for).
      const todayMonth = monthKey(s.today)
      const next = addMonthsKey(todayMonth, 1)
      setMonth(next)
      setInvoiceMonth(next)
    })
  }, [])

  // Refresh the *calendar* invoice (used by summary bar + tally rail) whenever
  // the data set or month changes. This is what makes the tally feel live.
  const refreshCalendarInvoice = useCallback(async (m) => {
    if (!m) return
    const inv = await api.invoice(m)
    setInvoice(inv)
  }, [])

  useEffect(() => {
    if (month) refreshCalendarInvoice(month)
  }, [month, state?.lessons, refreshCalendarInvoice])

  // Refresh the *Invoice view* whenever its month changes, or after a mutation.
  useEffect(() => {
    if (invoiceMonth && view === 'invoice') {
      api.invoice(invoiceMonth).then(setInvoiceInv)
    }
  }, [invoiceMonth, view, state?.lessons, state?.payments, state?.settings])

  // IMPORTANT: all hooks must run on every render. useMemo below must come
  // before any early return (React error #310 otherwise).
  const dueInv = useMemo(() => {
    if (!state) return null
    const due = state.payments.find((p) => p.status === 'due')
    if (!due) return null
    if (due.month === month && invoice?.total != null) {
      return { month: due.month, total: invoice.total }
    }
    return { month: due.month, total: null }
  }, [state, invoice, month])

  if (!state || !month) {
    return <div className="empty-state" style={{ padding: 80 }}>Loading…</div>
  }

  // --- mutations: each calls the API, then patches local state so the UI
  // updates without a full /api/state refetch. The next invoice refresh
  // picks up the change.
  const addLesson = async (body) => {
    const created = await api.createLesson(body)
    setState((s) => ({ ...s, lessons: [...s.lessons, created] }))
  }

  const deleteItem = async (item) => {
    // The "chip" might have a plan row and/or a skip row layered on top.
    // Delete whatever underlies it.
    const ids = [item.entry?.id, item.skip?.id].filter(Boolean)
    for (const id of ids) {
      // Same id appearing twice (plan AND skip both pointed at item.entry):
      if (ids.indexOf(id) !== ids.lastIndexOf(id)) continue
      try { await api.deleteLesson(id) } catch (_) {}
    }
    setState((s) => ({
      ...s,
      lessons: s.lessons.filter((l) => !ids.includes(l.id)),
    }))
  }

  const toggleSkip = async (item) => {
    if (!item.entry || item.entry.type !== 'plan') {
      // Orphan skip — just delete it.
      return deleteItem(item)
    }
    const { action, lessons: updated } = await api.toggleSkip(item.entry.id)
    setState((s) => {
      // Drop all lessons matching this (date, child_id) and replace with `updated`.
      const filtered = s.lessons.filter(
        (l) => !(l.date === item.entry.date && l.child_id === item.entry.child_id),
      )
      return { ...s, lessons: [...filtered, ...updated] }
    })
    return action
  }

  const markPaid = async (m, amount) => {
    const updated = await api.markPaid(m, { amount })
    setState((s) => {
      const others = s.payments.filter((p) => p.month !== m)
      return { ...s, payments: [...others, updated] }
    })
  }

  const setSettings = async (patch) => {
    const updated = await api.patchSettings(patch)
    setState((s) => ({ ...s, settings: updated }))
  }

  const setChild = async (cid, patch) => {
    const updated = await api.patchChild(cid, patch)
    setState((s) => ({
      ...s,
      children: s.children.map((c) => (c.id === cid ? updated : c)),
    }))
  }

  const openInvoice = (m) => {
    setView('invoice')
    setInvoiceMonth(m)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="mark">♪</div>
          <div>
            <div className="bt">Music billing</div>
            <div className="bs">Lessons &amp; payments</div>
          </div>
        </div>
        {NAV.map((n) => (
          <div
            key={n.id}
            className={`nav-item ${view === n.id ? 'active' : ''}`}
            onClick={() => setView(n.id)}
          >
            <span className="ico"><Icon name={n.icon} size={18} /></span>{n.label}
          </div>
        ))}
        <div className="nav-spacer"></div>
        {dueInv && (
          <div className="nav-foot">
            <div className="due-card" onClick={() => openInvoice(dueInv.month)}>
              <div className="l">Next due · {monthLabel(dueInv.month)}</div>
              <div className="a tnum">{dueInv.total != null ? fmt(dueInv.total) : '—'}</div>
              <div className="m">Tap to view invoice →</div>
            </div>
          </div>
        )}
      </aside>

      <div className="mtop">
        <div className="brand" style={{ padding: 0 }}>
          <div className="mark">♪</div>
          <div><div className="bt">Music billing</div></div>
        </div>
        <div className="mnav">
          {NAV.map((n) => (
            <div
              key={n.id}
              className={`nb ${view === n.id ? 'active' : ''}`}
              onClick={() => setView(n.id)}
            >
              <Icon name={n.icon} size={19} />
            </div>
          ))}
        </div>
      </div>

      <main className="main">
        <div className="page">
          <div className="page-head">
            <div>
              <div className="page-title">
                {TITLES[view].t}
                {view === 'calendar' ? ': ' + monthLabel(month).split(' ')[0] : ''}
              </div>
              <div className="page-sub">{TITLES[view].s}</div>
            </div>

            {view === 'calendar' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <div className="monthnav">
                  <button className="iconbtn" onClick={() => setMonth(addMonthsKey(month, -1))}>
                    <Icon name="chevL" size={18} />
                  </button>
                  <div className="mlabel">{monthLabel(month)}</div>
                  <button className="iconbtn" onClick={() => setMonth(addMonthsKey(month, 1))}>
                    <Icon name="chevR" size={18} />
                  </button>
                </div>
              </div>
            )}

            {view === 'invoice' && (
              <div className="monthnav">
                <button className="iconbtn" onClick={() => setInvoiceMonth(addMonthsKey(invoiceMonth, -1))}>
                  <Icon name="chevL" size={18} />
                </button>
                <div className="mlabel">{monthLabel(invoiceMonth)}</div>
                <button className="iconbtn" onClick={() => setInvoiceMonth(addMonthsKey(invoiceMonth, 1))}>
                  <Icon name="chevR" size={18} />
                </button>
              </div>
            )}
          </div>

          {view === 'calendar' && (
            <Calendar
              settings={state.settings}
              childrenList={state.children}
              lessons={state.lessons}
              invoice={invoice}
              month={month}
              today={state.today}
              onAdd={addLesson}
              onToggleSkip={toggleSkip}
              onDeleteItem={deleteItem}
              onOpenInvoice={openInvoice}
            />
          )}
          {view === 'invoice' && (
            <InvoiceView
              settings={state.settings}
              invoice={invoiceInv}
              onMarkPaid={markPaid}
            />
          )}
          {view === 'history' && (
            <HistoryView
              payments={state.payments}
              monthTotals={{ [invoice?.inv_month]: invoice?.total }}
              onOpenInvoice={openInvoice}
              onMarkPaid={markPaid}
            />
          )}
          {view === 'settings' && (
            <SettingsView
              settings={state.settings}
              childrenList={state.children}
              onSettings={setSettings}
              onChild={setChild}
            />
          )}
        </div>
      </main>
    </div>
  )
}

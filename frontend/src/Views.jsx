import { useState } from 'react'
import Icon from './Icon.jsx'
import { DOW_ABBR, dowOf, dateLong, monthLabel, fmt, fmtSigned, money } from './util.js'

export function InvoiceView({ settings, invoice, onMarkPaid }) {
  const inv = invoice
  const [copied, setCopied] = useState(false)
  const pay = inv?.payment

  // Group planned lessons by date for the itemized list.
  const planByDate = {}
  ;(inv?.plan_by_child ?? []).forEach((g) => {
    g.lessons.forEach((l) => {
      ;(planByDate[l.date] = planByDate[l.date] || []).push({
        child_name: g.child_name,
        length_min: l.length_min,
        amount: money(inv.rate, l.length_min),
      })
    })
  })
  const planDates = Object.keys(planByDate).sort()

  const copy = async () => {
    const text = inv?.email_body ?? ''
    try {
      await navigator.clipboard.writeText(text)
    } catch (e) {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy') } catch (_) {}
      document.body.removeChild(ta)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  if (!inv) return <div className="empty-state">Loading…</div>

  return (
    <div className="inv-grid">
      <div className="inv-card">
        <div className="ihead">
          <div>
            <div className="ititle">{monthLabel(inv.inv_month)} invoice</div>
            <div className="imeta">
              Paid a month ahead · trued up against {monthLabel(inv.prev_month)} ·
              rate {fmt(inv.rate)}/hr
            </div>
          </div>
          <div className="ipay">
            {pay && pay.status === 'paid' ? (
              <div className="paid-stamp">
                <span className="badge badge-paid">● Paid</span>
                <span className="ps-meta">
                  {fmt(pay.amount)}
                  {pay.paid_date ? ' · ' + dateLong(pay.paid_date) + ', ' + pay.paid_date.slice(0, 4) : ''}
                  {pay.method ? ' · ' + pay.method : ''}
                </span>
              </div>
            ) : (
              <button className="btn btn-primary" onClick={() => onMarkPaid(inv.inv_month, inv.total)}>
                <Icon name="check" size={16} />Mark as paid
              </button>
            )}
          </div>
        </div>

        <div className="igroup-h">Planned lessons — {monthLabel(inv.inv_month)}</div>
        {planDates.map((date) => {
          const items = planByDate[date].sort((a, b) => a.child_name.localeCompare(b.child_name))
          const dayTotal = items.reduce((s, k) => s + k.amount, 0)
          return (
            <div className="iline" key={date}>
              <div className="il">
                {DOW_ABBR[dowOf(date)]}, {dateLong(date)}
                <small>
                  {items.map((k) => `${k.child_name} ${k.length_min}m`).join(' · ')}
                </small>
              </div>
              <div className="ia tnum">{fmt(dayTotal)}</div>
            </div>
          )
        })}
        <div className="iline sub">
          <div className="il">Plan subtotal</div>
          <div className="ia tnum">{fmt(inv.plan_total)}</div>
        </div>

        {(inv.credits.length > 0 || inv.makeups.length > 0) && (
          <>
            <div className="igroup-h">Adjustments from {monthLabel(inv.prev_month)}</div>
            {inv.credits.map((l) => (
              <div className="iline credit" key={l.id}>
                <div className="il">
                  Credit — {l.child_name} skipped
                  <small>
                    {dateLong(l.date)} · {l.length_min}m{l.note ? ' · ' + l.note : ''}
                  </small>
                </div>
                <div className="ia tnum">{fmtSigned(-l.amount)}</div>
              </div>
            ))}
            {inv.makeups.map((l) => (
              <div className="iline" key={l.id}>
                <div className="il">
                  Makeup — {l.child_name}
                  <small>
                    {dateLong(l.date)} · {l.length_min}m{l.note ? ' · ' + l.note : ''}
                  </small>
                </div>
                <div className="ia tnum">{fmt(l.amount)}</div>
              </div>
            ))}
          </>
        )}

        <div className="iline total">
          <div className="il">Total due</div>
          <div className="ia tnum">{fmt(inv.total)}</div>
        </div>

        {inv.holiday_skips.length > 0 && (
          <div className="callout">
            No lesson on {inv.holiday_skips.map(dateLong).join(', ')} — called out in the email below.
          </div>
        )}
      </div>

      <div>
        <div className="email-card">
          <div className="email-top">
            <div>
              <div className="et">To: {settings.teacher || '—'}</div>
              <div className="es">
                Subject: Music lessons — {monthLabel(inv.inv_month)} ({fmt(inv.total)})
              </div>
            </div>
            <button className="btn btn-primary" onClick={copy}>
              <Icon name={copied ? 'check' : 'copy'} size={16} />
              {copied ? 'Copied' : 'Copy email'}
            </button>
          </div>
          <div className="email-body">{inv.email_body}</div>
        </div>
        <p
          style={{
            fontSize: 12, color: 'var(--ink-3)',
            margin: '12px 4px 0', lineHeight: 1.6,
          }}
        >
          Placeholder wording — drop your final email copy into{' '}
          <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>
            billing.invoice_email()
          </code>{' '}
          and it renders here with live figures.
        </p>
      </div>
    </div>
  )
}

export function HistoryView({ payments, monthTotals, onOpenInvoice, onMarkPaid }) {
  const rows = [...payments].sort((a, b) => b.month.localeCompare(a.month))
  return (
    <table className="htable">
      <thead>
        <tr>
          <th>Month</th><th>Status</th><th>Amount</th>
          <th>Paid on</th><th>Method</th><th></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const total = monthTotals[p.month] ?? p.amount ?? 0
          return (
            <tr key={p.month} className="clickable" onClick={() => onOpenInvoice(p.month)}>
              <td><span className="hmonth">{monthLabel(p.month)}</span></td>
              <td>
                {p.status === 'paid'
                  ? <span className="badge badge-paid">● Paid</span>
                  : <span className="badge badge-due">● Due</span>}
              </td>
              <td className="tnum">{fmt(p.status === 'paid' ? p.amount : total)}</td>
              <td className="tnum" style={{ color: 'var(--ink-3)' }}>
                {p.paid_date ? dateLong(p.paid_date) + ', ' + p.paid_date.slice(0, 4) : '—'}
              </td>
              <td style={{ color: 'var(--ink-3)' }}>{p.method || '—'}</td>
              <td style={{ textAlign: 'right' }}>
                {p.status === 'due' ? (
                  <button
                    className="btn btn-ghost"
                    onClick={(e) => { e.stopPropagation(); onMarkPaid(p.month, total) }}
                  >Mark paid</button>
                ) : (
                  <span style={{ color: 'var(--ink-4)' }}>
                    <Icon name="arrow" size={16} />
                  </span>
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function SettingsView({ settings, childrenList, onSettings, onChild }) {
  const DOW = [
    'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
  ]
  return (
    <div className="set-grid">
      <div className="set-card">
        <h3>Billing</h3>
        <div className="sd">Everything here flows straight into the invoice math.</div>
        <div className="frow">
          <label>Hourly rate</label>
          <div className="inline-field">
            <span className="pre">$</span>
            <input
              className="field"
              style={{ width: 110 }}
              type="number"
              min="0"
              step="5"
              value={settings.hourly_rate}
              onChange={(e) => onSettings({ hourly_rate: Number(e.target.value) })}
            />
            <span className="post">/ hour</span>
          </div>
          <span className="hint">
            She changes this occasionally — it re-prices every lesson.
          </span>
        </div>
        <div className="frow">
          <label>Default lesson day</label>
          <select
            className="field"
            style={{ maxWidth: 220 }}
            value={settings.default_day}
            onChange={(e) => onSettings({ default_day: Number(e.target.value) })}
          >
            {DOW.map((d, i) => <option key={i} value={i}>{d}</option>)}
          </select>
          <span className="hint">
            Empty default days show up in the invoice as "skipped".
          </span>
        </div>
      </div>

      <div className="set-card">
        <h3>Teacher</h3>
        <div className="sd">Used on the invoice email header.</div>
        <div className="frow">
          <label>Name</label>
          <input
            className="field"
            value={settings.teacher}
            onChange={(e) => onSettings({ teacher: e.target.value })}
          />
        </div>
        <div className="frow">
          <label>Pay to</label>
          <input
            className="field"
            value={settings.pay_to}
            onChange={(e) => onSettings({ pay_to: e.target.value })}
          />
        </div>
      </div>

      <div className="set-card" style={{ gridColumn: '1 / -1' }}>
        <h3>Children</h3>
        <div className="sd">
          Default length is pre-filled when you add a lesson — you can still
          override any single lesson.
        </div>
        {childrenList.map((c) => (
          <div className="child-row" key={c.id}>
            <span className="cdot" style={{ background: c.color }}></span>
            <div>
              <div className="cn">{c.name}</div>
              <div className="cl">Identity color {c.color}</div>
            </div>
            <div className="cedit inline-field">
              <input
                className="field"
                style={{ width: 84 }}
                type="number"
                min="15"
                step="15"
                value={c.default_len}
                onChange={(e) => onChild(c.id, { default_len: Number(e.target.value) })}
              />
              <span className="post">min default</span>
              <span className="len-chip" style={{ marginLeft: 8 }}>
                {fmt(money(settings.hourly_rate, c.default_len))} / lesson
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

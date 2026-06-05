/* ============================================================
   Views.jsx — Invoice, History, Settings
   Exposes window.InvoiceView, window.HistoryView, window.SettingsView
   ============================================================ */

function InvoiceView({ state, month, onMarkPaid }) {
  const inv = MB.buildInvoice(state, month);
  const email = MB.invoiceEmail(state, inv);
  const [copied, setCopied] = React.useState(false);
  const pay = state.payments.find((p) => p.month === month);

  // group planned lessons by date (sorted), children sorted within each day
  const planByDate = {};
  inv.planByChild.forEach((g) => g.lessons.forEach((l) => {
    (planByDate[l.date] = planByDate[l.date] || []).push({ child: g.child, lengthMin: l.lengthMin, amount: MB.money(inv.rate, l.lengthMin) });
  }));
  const planDates = Object.keys(planByDate).sort();

  const copy = async () => {
    try { await navigator.clipboard.writeText(email); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = email; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (_) {} document.body.removeChild(ta);
    }
    setCopied(true); setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="inv-grid">
      <div className="inv-card">
        <div className="ihead">
          <div>
            <div className="ititle">{MB.monthLabel(inv.invMonth)} invoice</div>
            <div className="imeta">Paid a month ahead · trued up against {MB.monthLabel(inv.prevMonth)} · rate {MB.fmt(inv.rate)}/hr</div>
          </div>
          <div className="ipay">
            {pay && pay.status === 'paid' ? (
              <div className="paid-stamp">
                <span className="badge badge-paid">● Paid</span>
                <span className="ps-meta">{MB.fmt(pay.amount)}{pay.paidDate ? ' · ' + MB.dateLong(pay.paidDate) + ', ' + pay.paidDate.slice(0, 4) : ''}{pay.method ? ' · ' + pay.method : ''}</span>
              </div>
            ) : (
              <button className="btn btn-primary" onClick={() => onMarkPaid && onMarkPaid(month, inv.total)}>
                <Icon name="check" size={16} />Mark as paid
              </button>
            )}
          </div>
        </div>

        <div className="igroup-h">Planned lessons — {MB.monthLabel(inv.invMonth)}</div>
        {planDates.map((date) => {
          const items = planByDate[date].sort((a, b) => a.child.name.localeCompare(b.child.name));
          const dayTotal = items.reduce((s, k) => s + k.amount, 0);
          return (
            <div className="iline" key={date}>
              <div className="il">{MB.DOW_ABBR[MB.dowOf(date)]}, {MB.dateLong(date)}
                <small>{items.map((k) => `${k.child.name} ${k.lengthMin}m`).join(' · ')}</small>
              </div>
              <div className="ia tnum">{MB.fmt(dayTotal)}</div>
            </div>
          );
        })}
        <div className="iline sub"><div className="il">Plan subtotal</div><div className="ia tnum">{MB.fmt(inv.planTotal)}</div></div>

        {(inv.credits.length > 0 || inv.makeups.length > 0) && (
          <React.Fragment>
            <div className="igroup-h">Adjustments from {MB.monthLabel(inv.prevMonth)}</div>
            {inv.credits.map((l) => (
              <div className="iline credit" key={l.id}>
                <div className="il">Credit — {l.child.name} skipped<small>{MB.dateLong(l.date)} · {l.lengthMin}m{l.note ? ' · ' + l.note : ''}</small></div>
                <div className="ia tnum">{MB.fmtSigned(-l.amount)}</div>
              </div>
            ))}
            {inv.makeups.map((l) => (
              <div className="iline" key={l.id}>
                <div className="il">Makeup — {l.child.name}<small>{MB.dateLong(l.date)} · {l.lengthMin}m{l.note ? ' · ' + l.note : ''}</small></div>
                <div className="ia tnum">{MB.fmt(l.amount)}</div>
              </div>
            ))}
          </React.Fragment>
        )}

        <div className="iline total"><div className="il">Total due</div><div className="ia tnum">{MB.fmt(inv.total)}</div></div>

        {inv.holidaySkips.length > 0 && (
          <div className="callout">No lesson on {inv.holidaySkips.map(MB.dateLong).join(', ')} — called out in the email below.</div>
        )}
      </div>

      <div>
        <div className="email-card">
          <div className="email-top">
            <div>
              <div className="et">To: {state.settings.teacher}</div>
              <div className="es">Subject: Music lessons — {MB.monthLabel(inv.invMonth)} ({MB.fmt(inv.total)})</div>
            </div>
            <button className="btn btn-primary" onClick={copy}>
              <Icon name={copied ? 'check' : 'copy'} size={16} />{copied ? 'Copied' : 'Copy email'}
            </button>
          </div>
          <div className="email-body">{email}</div>
        </div>
        <p style={{ fontSize: 12, color: 'var(--ink-3)', margin: '12px 4px 0', lineHeight: 1.6 }}>
          Placeholder wording — drop your final email copy into <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>invoiceEmail()</code> and it renders here with live figures.
        </p>
      </div>
    </div>
  );
}
window.InvoiceView = InvoiceView;

/* ---------------------------------------------------------------- */
function HistoryView({ state, onOpenInvoice, onMarkPaid }) {
  const rows = [...state.payments].sort((a, b) => b.month.localeCompare(a.month));
  return (
    <table className="htable">
      <thead>
        <tr><th>Month</th><th>Status</th><th>Amount</th><th>Paid on</th><th>Method</th><th></th></tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const inv = MB.buildInvoice(state, p.month);
          return (
            <tr key={p.month} className="clickable" onClick={() => onOpenInvoice(p.month)}>
              <td><span className="hmonth">{MB.monthLabel(p.month)}</span></td>
              <td>{p.status === 'paid'
                ? <span className="badge badge-paid">● Paid</span>
                : <span className="badge badge-due">● Due</span>}</td>
              <td className="tnum">{MB.fmt(p.status === 'paid' ? p.amount : inv.total)}</td>
              <td className="tnum" style={{ color: 'var(--ink-3)' }}>{p.paidDate ? MB.dateLong(p.paidDate) + ', ' + p.paidDate.slice(0, 4) : '—'}</td>
              <td style={{ color: 'var(--ink-3)' }}>{p.method || '—'}</td>
              <td style={{ textAlign: 'right' }}>
                {p.status === 'due'
                  ? <button className="btn btn-ghost" onClick={(e) => { e.stopPropagation(); onMarkPaid(p.month, inv.total); }}>Mark paid</button>
                  : <span style={{ color: 'var(--ink-4)' }}><Icon name="arrow" size={16} /></span>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
window.HistoryView = HistoryView;

/* ---------------------------------------------------------------- */
function SettingsView({ state, onSettings, onChild }) {
  const { settings } = state;
  const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return (
    <div className="set-grid">
      <div className="set-card">
        <h3>Billing</h3>
        <div className="sd">Everything here flows straight into the invoice math.</div>
        <div className="frow">
          <label>Hourly rate</label>
          <div className="inline-field">
            <span className="pre">$</span>
            <input className="field" style={{ width: 110 }} type="number" min="0" step="5" value={settings.hourlyRate}
              onChange={(e) => onSettings({ hourlyRate: Number(e.target.value) })} />
            <span className="post">/ hour</span>
          </div>
          <span className="hint">She changes this occasionally — it re-prices every lesson.</span>
        </div>
        <div className="frow">
          <label>Default lesson day</label>
          <select className="field" style={{ maxWidth: 220 }} value={settings.defaultDay}
            onChange={(e) => onSettings({ defaultDay: Number(e.target.value) })}>
            {DOW.map((d, i) => <option key={i} value={i}>{d}</option>)}
          </select>
          <span className="hint">Empty default days show up in the invoice as “skipped”.</span>
        </div>
      </div>

      <div className="set-card">
        <h3>Teacher</h3>
        <div className="sd">Used on the invoice email header.</div>
        <div className="frow">
          <label>Name</label>
          <input className="field" value={settings.teacher} onChange={(e) => onSettings({ teacher: e.target.value })} />
        </div>
        <div className="frow">
          <label>Pay to</label>
          <input className="field" value={settings.payTo} onChange={(e) => onSettings({ payTo: e.target.value })} />
        </div>
      </div>

      <div className="set-card" style={{ gridColumn: '1 / -1' }}>
        <h3>Children</h3>
        <div className="sd">Default length is pre-filled when you add a lesson — you can still override any single lesson.</div>
        {settings.children.map((c) => (
          <div className="child-row" key={c.id}>
            <span className="cdot" style={{ background: c.color }}></span>
            <div>
              <div className="cn">{c.name}</div>
              <div className="cl">Identity color {c.color}</div>
            </div>
            <div className="cedit inline-field">
              <input className="field" style={{ width: 84 }} type="number" min="15" step="15" value={c.defaultLen}
                onChange={(e) => onChild(c.id, { defaultLen: Number(e.target.value) })} />
              <span className="post">min default</span>
              <span className="len-chip" style={{ marginLeft: 8 }}>{MB.fmt(MB.money(settings.hourlyRate, c.defaultLen))} / lesson</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
window.SettingsView = SettingsView;

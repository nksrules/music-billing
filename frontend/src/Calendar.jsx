import { useState } from 'react'
import Icon from './Icon.jsx'
import {
  DOW_ABBR, dowOf, ymd, fmt, fmtSigned, money, dayChips, chipStatus, monthLabel,
  parseYMD, MONTHS_ABBR, dateLong, isPast,
} from './util.js'

function LessonChip({ item, child, rate, today, onClick }) {
  const status = chipStatus(item, today)
  const skipped = status === 'skipped'
  const amt = money(rate, item.lengthMin)
  const lenText = skipped ? fmtSigned(-amt) : fmt(amt)
  const style = { '--child-tint': child.tint, '--child-ink': child.ink }
  const dotColor = skipped
    ? 'var(--skip)'
    : status === 'makeup'
      ? 'var(--makeup)'
      : child.color
  const pastPlan = item.kind === 'plan' && isPast(item.date, today)
  const title = pastPlan
    ? skipped
      ? 'Click to restore lesson'
      : 'Click to mark skipped (credit)'
    : 'Click to remove'
  return (
    <div
      className={`lchip is-${status}`}
      style={style}
      title={title}
      onClick={(e) => { e.stopPropagation(); onClick(item) }}
    >
      <span className="dot" style={{ background: dotColor }}></span>
      <span className="nm">{child.name}</span>
      <span className="len">{lenText}</span>
      <span className="del">
        <Icon name={pastPlan && skipped ? 'check' : 'x'} size={12} />
      </span>
    </div>
  )
}

function LessonEditor({
  date, rect, settings, children, lessons, today,
  onClose, onAdd, onToggleSkip, onDeleteItem,
}) {
  const existing = dayChips(lessons, date)
  const [childId, setChildId] = useState(children[0].id)
  const child = children.find((c) => c.id === childId)
  const [lengthMin, setLengthMin] = useState(child.default_len)
  const [type, setType] = useState('plan')

  // Keep length synced to the child's default when switching child.
  const onPickChild = (cid) => {
    setChildId(cid)
    const c = children.find((x) => x.id === cid)
    setLengthMin(c.default_len)
  }

  const style = {}
  if (rect) {
    const W = 268, M = 12
    let left = rect.right + 8
    if (left + W > window.innerWidth - M) {
      left = Math.max(M, rect.left - W - 8)
    }
    if (left < M) left = M
    let top = rect.top
    const estH = Math.min(440, window.innerHeight - 2 * M)
    if (top + estH > window.innerHeight - M) {
      top = Math.max(M, window.innerHeight - estH - M)
    }
    style.left = left + 'px'
    style.top = top + 'px'
  }

  const d = parseYMD(date)
  const title = `${DOW_ABBR[d.getDay()]} ${MONTHS_ABBR[d.getMonth()]} ${d.getDate()}`

  return (
    <>
      <div className="pop-scrim" onClick={onClose}></div>
      <div className="editor" style={style} onClick={(e) => e.stopPropagation()}>
        <div className="eh">
          <div className="ed">{title}</div>
          <div className="ex" onClick={onClose}><Icon name="x" size={16} /></div>
        </div>

        {existing.length > 0 && (
          <div className="existing">
            {existing.map((item) => {
              const c = children.find((x) => x.id === item.childId)
              const status = chipStatus(item, today)
              const skipped = status === 'skipped'
              const pastPlan = item.kind === 'plan' && isPast(item.date, today)
              return (
                <div className="exrow" key={item.entry.id}>
                  <span
                    className="dot"
                    style={{
                      background: skipped
                        ? 'var(--skip)'
                        : status === 'makeup'
                          ? 'var(--makeup)'
                          : c.color,
                    }}
                  ></span>
                  <span
                    className="xn"
                    style={skipped ? { textDecoration: 'line-through', color: 'var(--skip)' } : null}
                  >
                    {c.name}
                  </span>
                  <span className="xl">
                    {skipped
                      ? 'skipped · credit'
                      : status === 'makeup'
                        ? 'makeup ' + item.lengthMin + 'm'
                        : item.lengthMin + 'm'}
                  </span>
                  <span className="xact">
                    {pastPlan && !skipped && (
                      <button
                        className="miniact"
                        title="Mark skipped (credit)"
                        onClick={() => onToggleSkip(item)}
                      >
                        <Icon name="x" size={14} />
                      </button>
                    )}
                    {pastPlan && skipped && (
                      <button
                        className="miniact"
                        title="Restore lesson"
                        onClick={() => onToggleSkip(item)}
                      >
                        <Icon name="check" size={14} />
                      </button>
                    )}
                    <button
                      className="miniact danger"
                      title="Delete"
                      onClick={() => onDeleteItem(item)}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </span>
                </div>
              )
            })}
          </div>
        )}

        <div className="elabel">Add lesson</div>
        <div className="choice">
          {children.map((c) => (
            <button
              key={c.id}
              className={childId === c.id ? 'sel' : ''}
              onClick={() => onPickChild(c.id)}
            >
              <span className="dot" style={{ background: c.color }}></span>{c.name}
            </button>
          ))}
        </div>

        <div className="elabel">Length</div>
        <div className="len-row">
          <input
            className="field"
            type="number"
            min="15"
            step="15"
            value={lengthMin}
            onChange={(e) => setLengthMin(Number(e.target.value))}
          />
          <span className="len-chip">
            min · {fmt(money(settings.hourly_rate, lengthMin))}
          </span>
        </div>

        <div className="elabel">Type</div>
        <div className="choice">
          <button
            className={type === 'plan' ? 'sel' : ''}
            onClick={() => setType('plan')}
          >Lesson</button>
          <button
            className={type === 'makeup' ? 'sel' : ''}
            onClick={() => setType('makeup')}
          >Makeup</button>
        </div>

        <div className="ea">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            onClick={() => {
              onAdd({ date, child_id: childId, length_min: lengthMin, type })
              onClose()
            }}
          >Add</button>
        </div>
      </div>
    </>
  )
}

export default function Calendar({
  settings, childrenList, lessons, invoice, month, today,
  onAdd, onToggleSkip, onDeleteItem, onOpenInvoice,
}) {
  const [editor, setEditor] = useState(null)
  const rate = settings.hourly_rate

  const handleChip = (item) => {
    if (item.kind === 'plan' && isPast(item.date, today)) {
      onToggleSkip(item)
    } else {
      onDeleteItem(item)
    }
  }

  const [y, m] = month.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const startDow = first.getDay()
  const daysInMonth = new Date(y, m, 0).getDate()
  const cells = []
  for (let i = 0; i < startDow; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(ymd(y, m - 1, d))
  while (cells.length % 7 !== 0) cells.push(null)

  const openEditor = (date, e) =>
    setEditor({ date, rect: e.currentTarget.getBoundingClientRect() })

  return (
    <div className="cal-wrap">
      <div className="cal-summary">
        <div className="cs-item">
          <span className="cs-label">Lesson total</span>
          <span className="cs-val tnum">
            {fmt((invoice?.plan_total ?? 0) + (invoice?.makeup_total ?? 0))}
          </span>
        </div>
        <span className="cs-op">−</span>
        <div className="cs-item">
          <span className="cs-label">Less credits</span>
          <span className="cs-val tnum credit">{fmt(invoice?.credit_total ?? 0)}</span>
        </div>
        <span className="cs-op">=</span>
        <div className="cs-item net">
          <span className="cs-label">Net fee</span>
          <span className="cs-val tnum">{fmt(invoice?.total ?? 0)}</span>
        </div>
        <button className="btn btn-primary cs-cta" onClick={() => onOpenInvoice(month)}>
          <Icon name="receipt" size={16} />Open invoice
        </button>
      </div>

      <div className="cal-body with-rail">
        <div>
          <div className="legend">
            {childrenList.map((c) => (
              <span className="li" key={c.id}>
                <span className="sw" style={{ background: c.color }}></span>
                {c.name} · {c.default_len}m
              </span>
            ))}
            <span className="li"><span className="sw dash"></span>Planned</span>
            <span className="li">
              <span className="sw" style={{ background: 'var(--skip)' }}></span>
              Skipped (credit)
            </span>
            <span className="li">
              <span className="sw" style={{ background: 'var(--makeup)' }}></span>
              Makeup (charge)
            </span>
          </div>

          <div className="calendar">
            <div className="weekday-row">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d}>{d}</div>
              ))}
            </div>
            <div className="grid">
              {cells.map((date, i) => {
                if (!date) return <div className="cell out" key={'b' + i}></div>
                const isToday = date === today
                const isDefault = dowOf(date) === settings.default_day
                const dnum = Number(date.slice(-2))
                return (
                  <div
                    className={`cell compact ${isToday ? 'today' : ''} ${isDefault ? 'dflt' : ''}`}
                    key={date}
                    onClick={(e) => openEditor(date, e)}
                  >
                    <div className="cell-date">
                      <span className="num">{dnum}</span>
                      <span className="cell-add"><Icon name="plus" size={13} /></span>
                    </div>
                    {dayChips(lessons, date).map((item) => (
                      <LessonChip
                        key={item.entry.id}
                        item={item}
                        child={childrenList.find((c) => c.id === item.childId)}
                        rate={rate}
                        today={today}
                        onClick={handleChip}
                      />
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        <div className="rail">
          <h3>{monthLabel(month)} tally</h3>
          <div className="rsub">Live total as you edit the plan</div>
          {(invoice?.plan_by_child ?? []).map((g) => (
            <div className="trow" key={g.child_id}>
              <span className="k">
                {g.child_name}
                <small>
                  {g.count} × {g.lessons[0] ? g.lessons[0].length_min : ''}m planned
                </small>
              </span>
              <span className="v tnum">{fmt(g.amount)}</span>
            </div>
          ))}
          {(invoice?.credits ?? []).map((l) => (
            <div className="trow credit" key={l.id}>
              <span className="k">
                Credit · {l.child_name}
                <small>{dateLong(l.date)} skipped</small>
              </span>
              <span className="v tnum">{fmtSigned(-l.amount)}</span>
            </div>
          ))}
          {(invoice?.makeups ?? []).map((l) => (
            <div className="trow" key={l.id}>
              <span className="k">
                Makeup · {l.child_name}
                <small>{dateLong(l.date)}</small>
              </span>
              <span className="v tnum">{fmt(l.amount)}</span>
            </div>
          ))}
          <div className="trow tot">
            <span className="k">Total</span>
            <span className="v tnum">{fmt(invoice?.total ?? 0)}</span>
          </div>
          <button className="btn btn-primary" onClick={() => onOpenInvoice(month)}>
            <Icon name="receipt" size={16} />Open invoice
          </button>
        </div>
      </div>

      {editor && (
        <LessonEditor
          date={editor.date}
          rect={editor.rect}
          settings={settings}
          children={childrenList}
          lessons={lessons}
          today={today}
          onClose={() => setEditor(null)}
          onAdd={onAdd}
          onToggleSkip={onToggleSkip}
          onDeleteItem={onDeleteItem}
        />
      )}
    </div>
  )
}

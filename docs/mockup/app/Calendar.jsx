/* ============================================================
   Calendar.jsx — primary monthly view, 2 variants + inline editor
   variant 'grid'   : schedule-focused (shows minutes), no rail
   variant 'ledger' : money-focused (shows $ on chips) + live tally rail
   Exposes window.Calendar
   ============================================================ */
const { useState, useRef, useEffect } = React;

function LessonChip({ item, child, variant, rate, onClick }) {
  const status = MB.chipStatus(item);
  const skipped = status === 'skipped';
  const amt = MB.money(rate, item.lengthMin);
  const lenText = variant === 'ledger'
    ? (skipped ? MB.fmtSigned(-amt) : MB.fmt(amt))
    : (skipped ? 'skip' : status === 'makeup' ? '+mk' : status === 'planned' ? 'plan' : item.lengthMin + 'm');
  const style = { '--child-tint': child.tint, '--child-ink': child.ink };
  const dotColor = skipped ? 'var(--skip)' : status === 'makeup' ? 'var(--makeup)' : child.color;
  const pastPlan = item.kind === 'plan' && MB.isPast(item.date);
  const title = pastPlan ? (skipped ? 'Click to restore lesson' : 'Click to mark skipped (credit)') : 'Click to remove';
  const showLen = variant === 'ledger' || !skipped;
  return (
    <div className={`lchip is-${status}`} style={style} title={title}
      onClick={(e) => { e.stopPropagation(); onClick(item); }}>
      <span className="dot" style={{ background: dotColor }}></span>
      <span className="nm">{child.name}</span>
      {skipped && variant !== 'ledger' && <span className="credit-tag">Credit</span>}
      {showLen && <span className="len">{lenText}</span>}
      <span className="del"><Icon name={pastPlan && skipped ? 'check' : 'x'} size={12} /></span>
    </div>
  );
}

function LessonEditor({ date, rect, state, onClose, onAdd, onToggleSkip, onDeleteItem }) {
  const { settings } = state;
  const existing = MB.dayChips(state, date);
  const [childId, setChildId] = useState(settings.children[0].id);
  const child = settings.children.find((c) => c.id === childId);
  const [lengthMin, setLengthMin] = useState(child.defaultLen);
  const [type, setType] = useState('plan');

  // keep length synced to the child's default when you switch child
  useEffect(() => { setLengthMin(settings.children.find((c) => c.id === childId).defaultLen); }, [childId]);

  // position: anchored popover on desktop, CSS turns it into a sheet on mobile
  const style = {};
  if (rect) {
    const W = 268, M = 12;
    let left = rect.right + 8;
    if (left + W > window.innerWidth - M) left = Math.max(M, rect.left - W - 8);
    if (left < M) left = M;
    let top = rect.top;
    const estH = Math.min(440, window.innerHeight - 2 * M);
    if (top + estH > window.innerHeight - M) top = Math.max(M, window.innerHeight - estH - M);
    style.left = left + 'px'; style.top = top + 'px';
  }

  const d = MB.parseYMD(date);
  const title = `${MB.DOW_ABBR[d.getDay()]} ${MB.MONTHS_ABBR[d.getMonth()]} ${d.getDate()}`;

  return (
    <React.Fragment>
      <div className="pop-scrim" onClick={onClose}></div>
      <div className="editor" style={style} onClick={(e) => e.stopPropagation()}>
        <div className="eh">
          <div className="ed">{title}</div>
          <div className="ex" onClick={onClose}><Icon name="x" size={16} /></div>
        </div>

        {existing.length > 0 && (
          <div className="existing">
            {existing.map((item) => {
              const c = settings.children.find((x) => x.id === item.childId);
              const status = MB.chipStatus(item);
              const skipped = status === 'skipped';
              const pastPlan = item.kind === 'plan' && MB.isPast(item.date);
              return (
                <div className="exrow" key={item.entry.id}>
                  <span className="dot" style={{ background: skipped ? 'var(--skip)' : status === 'makeup' ? 'var(--makeup)' : c.color }}></span>
                  <span className="xn" style={skipped ? { textDecoration: 'line-through', color: 'var(--skip)' } : null}>{c.name}</span>
                  <span className="xl">{skipped ? 'skipped · credit' : status === 'makeup' ? 'makeup ' + item.lengthMin + 'm' : item.lengthMin + 'm'}</span>
                  <span className="xact">
                    {pastPlan && !skipped && (
                      <button className="miniact" title="Mark skipped (credit)" onClick={() => onToggleSkip(item)}><Icon name="x" size={14} /></button>
                    )}
                    {pastPlan && skipped && (
                      <button className="miniact" title="Restore lesson" onClick={() => onToggleSkip(item)}><Icon name="check" size={14} /></button>
                    )}
                    <button className="miniact danger" title="Delete" onClick={() => onDeleteItem(item)}><Icon name="trash" size={14} /></button>
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="elabel">Add lesson</div>
        <div className="choice">
          {settings.children.map((c) => (
            <button key={c.id} className={childId === c.id ? 'sel' : ''} onClick={() => setChildId(c.id)}>
              <span className="dot" style={{ background: c.color }}></span>{c.name}
            </button>
          ))}
        </div>

        <div className="elabel">Length</div>
        <div className="len-row">
          <input className="field" type="number" min="15" step="15" value={lengthMin}
            onChange={(e) => setLengthMin(Number(e.target.value))} />
          <span className="len-chip">min · {MB.fmt(MB.money(settings.hourlyRate, lengthMin))}</span>
        </div>

        <div className="elabel">Type</div>
        <div className="choice">
          <button className={type === 'plan' ? 'sel' : ''} onClick={() => setType('plan')}>Lesson</button>
          <button className={type === 'makeup' ? 'sel' : ''} onClick={() => setType('makeup')}>Makeup</button>
        </div>

        <div className="ea">
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => { onAdd({ date, childId, lengthMin, type }); onClose(); }}>Add</button>
        </div>
      </div>
    </React.Fragment>
  );
}

function Calendar({ state, month, variant, onAdd, onUpdate, onDelete, onToggleSkip, onDeleteItem, onOpenInvoice }) {
  const { settings } = state;
  const [editor, setEditor] = useState(null);
  const rate = settings.hourlyRate;

  const handleChip = (item) => {
    if (item.kind === 'plan' && MB.isPast(item.date)) onToggleSkip(item);
    else onDeleteItem(item);
  };

  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y, m, 0).getDate();
  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(MB.ymd(y, m - 1, d));
  while (cells.length % 7 !== 0) cells.push(null);

  const openEditor = (date, e) => setEditor({ date, rect: e.currentTarget.getBoundingClientRect() });
  const inv = MB.buildInvoice(state, month);

  return (
    <div className="cal-wrap">
      <div className="cal-summary">
        <div className="cs-item">
          <span className="cs-label">Lesson total</span>
          <span className="cs-val tnum">{MB.fmt(inv.planTotal + inv.makeupTotal)}</span>
        </div>
        <span className="cs-op">−</span>
        <div className="cs-item">
          <span className="cs-label">Less credits</span>
          <span className="cs-val tnum credit">{MB.fmt(inv.creditTotal)}</span>
        </div>
        <span className="cs-op">=</span>
        <div className="cs-item net">
          <span className="cs-label">Net fee</span>
          <span className="cs-val tnum">{MB.fmt(inv.total)}</span>
        </div>
        <button className="btn btn-primary cs-cta" onClick={() => onOpenInvoice(month)}><Icon name="receipt" size={16} />Open invoice</button>
      </div>

      <div className={`cal-body ${variant === 'ledger' ? 'with-rail' : ''}`}>
      <div>
        <div className="legend">
          {settings.children.map((c) => (
            <span className="li" key={c.id}><span className="sw" style={{ background: c.color }}></span>{c.name} · {c.defaultLen}m</span>
          ))}
          <span className="li"><span className="sw dash"></span>Planned</span>
          <span className="li"><span className="sw" style={{ background: 'var(--skip)' }}></span>Skipped (credit)</span>
          <span className="li"><span className="sw" style={{ background: 'var(--makeup)' }}></span>Makeup (charge)</span>
        </div>

        <div className="calendar">
          <div className="weekday-row">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}
          </div>
          <div className="grid">
            {cells.map((date, i) => {
              if (!date) return <div className="cell out" key={'b' + i}></div>;
              const isToday = date === MB.DEMO_TODAY;
              const isDefault = MB.dowOf(date) === settings.defaultDay;
              const dnum = Number(date.slice(-2));
              return (
                <div className={`cell ${variant === 'ledger' ? 'compact' : ''} ${isToday ? 'today' : ''} ${isDefault ? 'dflt' : ''}`}
                  key={date} onClick={(e) => openEditor(date, e)}>
                  <div className="cell-date">
                    <span className="num">{dnum}</span>
                    <span className="cell-add"><Icon name="plus" size={13} /></span>
                  </div>
                  {MB.dayChips(state, date).map((item) => (
                    <LessonChip key={item.entry.id} item={item} child={settings.children.find((c) => c.id === item.childId)} variant={variant} rate={rate} onClick={handleChip} />
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {variant === 'ledger' && (
        <div className="rail">
          <h3>{MB.monthLabel(month)} tally</h3>
          <div className="rsub">Live total as you edit the plan</div>
          {inv.planByChild.map((g) => (
            <div className="trow" key={g.child.id}>
              <span className="k">{g.child.name}<small>{g.count} × {g.lessons[0] ? g.lessons[0].lengthMin : g.child.defaultLen}m planned</small></span>
              <span className="v tnum">{MB.fmt(g.amount)}</span>
            </div>
          ))}
          {inv.credits.map((l) => (
            <div className="trow credit" key={l.id}><span className="k">Credit · {l.child.name}<small>{MB.dateLong(l.date)} skipped</small></span><span className="v tnum">{MB.fmtSigned(-l.amount)}</span></div>
          ))}
          {inv.makeups.map((l) => (
            <div className="trow" key={l.id}><span className="k">Makeup · {l.child.name}<small>{MB.dateLong(l.date)}</small></span><span className="v tnum">{MB.fmt(l.amount)}</span></div>
          ))}
          <div className="trow tot"><span className="k">Total</span><span className="v tnum">{MB.fmt(inv.total)}</span></div>
          <button className="btn btn-primary" onClick={() => onOpenInvoice(month)}><Icon name="receipt" size={16} />Open invoice</button>
        </div>
      )}
      </div>

      {editor && (
        <LessonEditor date={editor.date} rect={editor.rect} state={state}
          onClose={() => setEditor(null)} onAdd={onAdd} onToggleSkip={onToggleSkip} onDeleteItem={onDeleteItem} />
      )}
    </div>
  );
}
window.Calendar = Calendar;

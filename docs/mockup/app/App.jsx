/* ============================================================
   App.jsx — shell, navigation, state + persistence
   ============================================================ */
const { useState: useS, useEffect: useE } = React;

const DATA_KEY = 'mb_data_v2';
const UI_KEY = 'mb_ui_v2';

function freshData() {
  return {
    settings: JSON.parse(JSON.stringify(MB.DEFAULTS)),
    lessons: MB.seedLessons(),
    payments: MB.seedPayments(),
  };
}
function loadData() {
  try { const s = localStorage.getItem(DATA_KEY); if (s) return JSON.parse(s); } catch (e) {}
  return freshData();
}
function loadUI() {
  try { const s = localStorage.getItem(UI_KEY); if (s) return JSON.parse(s); } catch (e) {}
  return { view: 'calendar', month: '2026-06', invoiceMonth: '2026-07', variant: 'grid' };
}

let _lid = 1000;

function App() {
  const [data, setData] = useS(loadData);
  const [ui, setUI] = useS(loadUI);

  useE(() => { localStorage.setItem(DATA_KEY, JSON.stringify(data)); }, [data]);
  useE(() => { localStorage.setItem(UI_KEY, JSON.stringify(ui)); }, [ui]);

  const setView = (view) => setUI((u) => ({ ...u, view }));
  const setMonth = (delta) => setUI((u) => ({ ...u, month: MB.addMonthsKey(u.month, delta) }));
  const setVariant = (variant) => setUI((u) => ({ ...u, variant }));
  const openInvoice = (m) => setUI((u) => ({ ...u, view: 'invoice', invoiceMonth: m }));

  // ---- data mutations ----
  const addLesson = (l) => setData((d) => ({ ...d, lessons: [...d.lessons, { ...l, id: 'U' + (++_lid) }] }));
  const updateLesson = (id, patch) => setData((d) => ({ ...d, lessons: d.lessons.map((x) => x.id === id ? { ...x, ...patch } : x) }));
  const deleteLesson = (id) => setData((d) => ({ ...d, lessons: d.lessons.filter((x) => x.id !== id) }));
  // toggle a skip on top of a PAST planned lesson (keeps the plan row, adds/removes a 'skip' row)
  const toggleSkip = (item) => setData((d) => {
    if (item.skip) return { ...d, lessons: d.lessons.filter((x) => x.id !== item.skip.id) };
    const skip = { id: 'U' + (++_lid), date: item.entry.date, childId: item.entry.childId, lengthMin: item.entry.lengthMin, type: 'skip' };
    return { ...d, lessons: [...d.lessons, skip] };
  });
  // delete a whole chip (plan + any skip layered on it)
  const deleteItem = (item) => setData((d) => ({ ...d, lessons: d.lessons.filter((x) => x.id !== item.entry.id && (!item.skip || x.id !== item.skip.id)) }));
  const setSettings = (patch) => setData((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  const setChild = (cid, patch) => setData((d) => ({ ...d, settings: { ...d.settings, children: d.settings.children.map((c) => c.id === cid ? { ...c, ...patch } : c) } }));
  const markPaid = (month, amount) => setData((d) => {
    const exists = d.payments.some((p) => p.month === month);
    const paidRow = { month, status: 'paid', amount, paidDate: MB.DEMO_TODAY, method: 'Zelle' };
    return { ...d, payments: exists ? d.payments.map((p) => p.month === month ? { ...p, ...paidRow } : p) : [...d.payments, paidRow] };
  });
  const resetAll = () => { setData(freshData()); };

  const dueInv = (() => {
    const due = data.payments.find((p) => p.status === 'due');
    if (!due) return null;
    return { month: due.month, total: MB.buildInvoice(data, due.month).total };
  })();

  const NAV = [
    { id: 'calendar', label: 'Calendar', icon: 'cal' },
    { id: 'invoice', label: 'Invoice', icon: 'receipt' },
    { id: 'history', label: 'History', icon: 'clock' },
    { id: 'settings', label: 'Settings', icon: 'gear' },
  ];

  const titles = {
    calendar: { t: 'Lesson plan', s: 'Tap any day to add, skip, or edit a lesson.' },
    invoice: { t: 'Invoice', s: 'Month-ahead plan, trued up against last month.' },
    history: { t: 'Payment history', s: 'Every month, what was billed and paid.' },
    settings: { t: 'Settings', s: 'Rate, lesson days, children, teacher.' },
  };

  return (
    <div className="app-shell">
      {/* ---- Sidebar (desktop) ---- */}
      <aside className="sidebar">
        <div className="brand">
          <div className="mark">♪</div>
          <div><div className="bt">Music billing</div><div className="bs">Lessons &amp; payments</div></div>
        </div>
        {NAV.map((n) => (
          <div key={n.id} className={`nav-item ${ui.view === n.id ? 'active' : ''}`} onClick={() => setView(n.id)}>
            <span className="ico"><Icon name={n.icon} size={18} /></span>{n.label}
          </div>
        ))}
        <div className="nav-spacer"></div>
        {dueInv && (
          <div className="nav-foot">
            <div className="due-card" onClick={() => openInvoice(dueInv.month)}>
              <div className="l">Next due · {MB.monthLabel(dueInv.month)}</div>
              <div className="a tnum">{MB.fmt(dueInv.total)}</div>
              <div className="m">Tap to view invoice →</div>
            </div>
          </div>
        )}
      </aside>

      {/* ---- Mobile top nav ---- */}
      <div className="mtop">
        <div className="brand" style={{ padding: 0 }}>
          <div className="mark">♪</div>
          <div><div className="bt">Music billing</div></div>
        </div>
        <div className="mnav">
          {NAV.map((n) => (
            <div key={n.id} className={`nb ${ui.view === n.id ? 'active' : ''}`} onClick={() => setView(n.id)}>
              <Icon name={n.icon} size={19} />
            </div>
          ))}
        </div>
      </div>

      {/* ---- Main ---- */}
      <main className="main">
        <div className="page">
          <div className="page-head">
            <div>
              <div className="page-title">{titles[ui.view].t}{ui.view === 'calendar' ? ': ' + MB.monthLabel(ui.month).split(' ')[0] : ''}</div>
              <div className="page-sub">{titles[ui.view].s}</div>
            </div>

            {ui.view === 'calendar' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                <div className="monthnav">
                  <button className="iconbtn" onClick={() => setMonth(-1)}><Icon name="chevL" size={18} /></button>
                  <div className="mlabel">{MB.monthLabel(ui.month)}</div>
                  <button className="iconbtn" onClick={() => setMonth(1)}><Icon name="chevR" size={18} /></button>
                </div>
              </div>
            )}

            {ui.view === 'invoice' && (
              <div className="monthnav">
                <button className="iconbtn" onClick={() => setUI((u) => ({ ...u, invoiceMonth: MB.addMonthsKey(u.invoiceMonth, -1) }))}><Icon name="chevL" size={18} /></button>
                <div className="mlabel">{MB.monthLabel(ui.invoiceMonth)}</div>
                <button className="iconbtn" onClick={() => setUI((u) => ({ ...u, invoiceMonth: MB.addMonthsKey(u.invoiceMonth, 1) }))}><Icon name="chevR" size={18} /></button>
              </div>
            )}

            {ui.view === 'settings' && (
              <button className="btn btn-ghost" onClick={resetAll}>Reset demo data</button>
            )}
          </div>

          {ui.view === 'calendar' && (
            <Calendar state={data} month={ui.month} variant="ledger"
              onAdd={addLesson} onUpdate={updateLesson} onDelete={deleteLesson}
              onToggleSkip={toggleSkip} onDeleteItem={deleteItem} onOpenInvoice={openInvoice} />
          )}
          {ui.view === 'invoice' && <InvoiceView state={data} month={ui.invoiceMonth} onMarkPaid={markPaid} />}
          {ui.view === 'history' && <HistoryView state={data} onOpenInvoice={openInvoice} onMarkPaid={markPaid} />}
          {ui.view === 'settings' && <SettingsView state={data} onSettings={setSettings} onChild={setChild} />}
        </div>
      </main>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);

/* icons.jsx — minimal stroke icons. Exposes window.Icon */
function Icon({ name, size = 18, stroke = 2, style }) {
  const p = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: stroke, strokeLinecap: 'round', strokeLinejoin: 'round', style,
  };
  switch (name) {
    case 'chevL': return <svg {...p}><path d="M15 18l-6-6 6-6" /></svg>;
    case 'chevR': return <svg {...p}><path d="M9 18l6-6-6-6" /></svg>;
    case 'plus':  return <svg {...p}><path d="M12 5v14M5 12h14" /></svg>;
    case 'cal':   return <svg {...p}><rect x="3" y="4.5" width="18" height="16" rx="2.5" /><path d="M3 9h18M8 3v3M16 3v3" /></svg>;
    case 'receipt': return <svg {...p}><path d="M5 3v18l2-1.4 2 1.4 2-1.4 2 1.4 2-1.4 2 1.4V3l-2 1.4L14 3l-2 1.4L10 3 8 4.4 5 3z" /><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" /></svg>;
    case 'gear':  return <svg {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 13a7.6 7.6 0 000-2l1.7-1.3-1.7-3-2 .8a7.6 7.6 0 00-1.7-1l-.3-2.1h-3.4l-.3 2.1a7.6 7.6 0 00-1.7 1l-2-.8-1.7 3L4.6 11a7.6 7.6 0 000 2l-1.7 1.3 1.7 3 2-.8a7.6 7.6 0 001.7 1l.3 2.1h3.4l.3-2.1a7.6 7.6 0 001.7-1l2 .8 1.7-3L19.4 13z" /></svg>;
    case 'clock': return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case 'copy':  return <svg {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 012-2h8" /></svg>;
    case 'check': return <svg {...p}><path d="M5 13l4 4L19 7" /></svg>;
    case 'x':     return <svg {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>;
    case 'trash': return <svg {...p}><path d="M4 7h16M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2M7 7l1 13h8l1-13" /></svg>;
    case 'arrow': return <svg {...p}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
    default: return null;
  }
}
window.Icon = Icon;

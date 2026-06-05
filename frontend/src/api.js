// Talks to the Flask JSON API. Relative URLs only — resolved against the
// <base> tag set by the Flask shell (so it works both standalone and behind
// the gateway at /app/music-billing/).

async function req(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`${res.status} ${res.statusText}: ${text}`)
  }
  if (res.status === 204) return null
  return res.json()
}

export const api = {
  state: () => req('api/state'),
  invoice: (month) => req(`api/invoice?month=${month}`),

  createLesson: (body) =>
    req('api/lessons', { method: 'POST', body: JSON.stringify(body) }),
  patchLesson: (id, body) =>
    req(`api/lessons/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteLesson: (id) =>
    req(`api/lessons/${id}`, { method: 'DELETE' }),
  toggleSkip: (planId, note) =>
    req('api/lessons/skip-toggle', {
      method: 'POST',
      body: JSON.stringify({ plan_id: planId, note }),
    }),

  markPaid: (month, body = {}) =>
    req(`api/payments/${month}/pay`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  patchSettings: (body) =>
    req('api/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  patchChild: (cid, body) =>
    req(`api/children/${cid}`, { method: 'PATCH', body: JSON.stringify(body) }),
}

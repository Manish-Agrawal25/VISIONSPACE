const API_BASE = 'https://visionspace-2a0m.onrender.com'
const TOKEN_KEY = 'vs_token'

export const getToken = () => {
  try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
}
export const setToken = (token) => {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch { /* storage unavailable: the session just will not survive a refresh */ }
}

function messageFrom(body, status) {
  const d = body && body.detail
  if (typeof d === 'string') return d
  if (Array.isArray(d)) return d.map((x) => x.msg || 'Invalid input').join('; ')
  return status === 413 ? 'The file is too large' : 'Request failed. Is the backend running?'
}

// One place for every request: adds the login token, turns errors into readable messages.
export async function request(url, { method = 'GET', json, body, headers = {}, raw = false, auth = true } = {}) {
  const h = { ...headers }
  const token = getToken()
  if (auth && token) h.Authorization = `Bearer ${token}`
  let payload = body
  if (json !== undefined) {
    payload = JSON.stringify(json)
    h['Content-Type'] = 'application/json'
  }
  let res
  try {
    res = await fetch(`${API_BASE}${url}`, { method, headers: h, body: payload })
  } catch {
    throw new Error('Cannot reach the server. Is the backend running?')
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    if (res.status === 401 && auth && token) window.dispatchEvent(new Event('vs:unauthorized'))
    const e = new Error(messageFrom(err, res.status))
    e.status = res.status
    throw e
  }
  return raw ? res : res.json()
}

export const fileForm = (file, extra = {}) => {
  const form = new FormData()
  form.append('file', file)
  for (const [k, v] of Object.entries(extra)) form.append(k, v)
  return form
}

export function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const formatDate = (iso) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

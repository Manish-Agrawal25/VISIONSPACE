import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { getToken, request, setToken } from './api.js'

const AuthContext = createContext(null)
export const useAuth = () => useContext(AuthContext)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)

  const clear = useCallback(() => {
    setToken(null)
    setUser(null)
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!getToken()) {
      setReady(true)
      return undefined
    }
    request('/api/auth/me')
      .then((r) => !cancelled && setUser(r.user))
      .catch(() => !cancelled && clear())
      .finally(() => !cancelled && setReady(true))
    return () => { cancelled = true }
  }, [clear])

  // An expired or revoked token anywhere in the app sends the user back to the login page
  useEffect(() => {
    window.addEventListener('vs:unauthorized', clear)
    return () => window.removeEventListener('vs:unauthorized', clear)
  }, [clear])

  const finish = (r) => {
    setToken(r.token)
    setUser(r.user)
  }
  const login = async (email, password) =>
    finish(await request('/api/auth/login', { method: 'POST', json: { email, password }, auth: false }))
  const register = async (name, email, password) =>
    finish(await request('/api/auth/register', { method: 'POST', json: { name, email, password }, auth: false }))
  const logout = async () => {
    try { await request('/api/auth/logout', { method: 'POST' }) } catch { /* the token is dropped locally anyway */ }
    clear()
  }
  const rename = async (name) => {
    const r = await request('/api/auth/me', { method: 'PATCH', json: { name } })
    setUser(r.user)
  }

  return (
    <AuthContext.Provider value={{ user, ready, login, register, logout, rename }}>{children}</AuthContext.Provider>
  )
}

export function AuthPage() {
  const { login, register } = useAuth()
  const [tab, setTab] = useState('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      if (tab === 'login') await login(email, password)
      else await register(name, email, password)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand big"><span className="logo-mark" />Vision Space</div>
        <p className="auth-sub">Turn floor plans into furnished 3D rooms.</p>
        <div className="segmented full">
          <button type="button" className={tab === 'login' ? 'on' : ''} onClick={() => { setTab('login'); setError('') }}>Log in</button>
          <button type="button" className={tab === 'register' ? 'on' : ''} onClick={() => { setTab('register'); setError('') }}>Create account</button>
        </div>
        <form onSubmit={submit}>
          {tab === 'register' && (
            <label className="stack">Name
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoComplete="name" />
            </label>
          )}
          <label className="stack">E-mail
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </label>
          <label className="stack">Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
              minLength={tab === 'register' ? 8 : undefined}
              autoComplete={tab === 'login' ? 'current-password' : 'new-password'} />
          </label>
          {tab === 'register' && <p className="hint">At least 8 characters.</p>}
          {error && <div className="form-error">{error}</div>}
          <button className="btn primary wide" disabled={busy}>
            {busy ? 'Please wait…' : tab === 'login' ? 'Log in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  )
}

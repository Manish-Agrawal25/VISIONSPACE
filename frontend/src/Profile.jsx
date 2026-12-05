import { useEffect, useState } from 'react'
import { formatDate, request } from './api.js'
import { useAuth } from './auth.jsx'

export default function Profile({ onClose, onLogout }) {
  const { user, rename } = useAuth()
  const [stats, setStats] = useState(null)
  const [name, setName] = useState(user.name)
  const [note, setNote] = useState('')

  const load = () => request('/api/auth/me').then((r) => setStats(r.stats)).catch(() => {})
  useEffect(() => { load() }, [])

  const saveName = async () => {
    if (!name.trim() || name.trim() === user.name) return
    try { await rename(name.trim()); setNote('Name updated.') } catch (e) { setNote(e.message) }
  }
  const cleanup = async () => {
    try {
      const r = await request('/api/models/cleanup', { method: 'POST' })
      setNote(r.removed ? `Removed ${r.removed} unused model(s), freed ${(r.freed_bytes / 1048576).toFixed(1)} MB.` : 'No unused models to remove.')
      load()
    } catch (e) { setNote(e.message) }
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head"><h2>Profile</h2><button className="icon-btn" onClick={onClose}>×</button></div>
        <div className="avatar big">{user.name.slice(0, 1).toUpperCase()}</div>
        <label className="stack">Name
          <span className="row">
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveName()} />
            <button className="btn" onClick={saveName}>Save</button>
          </span>
        </label>
        <div className="readout"><span>E-mail</span><b>{user.email}</b></div>
        <div className="readout"><span>Member since</span><b>{formatDate(user.created_at)}</b></div>
        {stats && (
          <>
            <div className="readout"><span>Projects</span><b>{stats.projects}</b></div>
            <div className="readout"><span>Stored models</span><b>{stats.models} ({(stats.model_bytes / 1048576).toFixed(1)} MB)</b></div>
          </>
        )}
        <button className="btn" onClick={cleanup}>Remove unused stored models</button>
        <p className="hint">Deletes uploaded or generated models that no saved project uses (models from the last 10 minutes are kept).</p>
        {note && <div className="note">{note}</div>}
        <button className="btn danger wide" onClick={onLogout}>Log out</button>
      </div>
    </div>
  )
}

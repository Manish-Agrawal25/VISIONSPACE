import { useEffect, useState } from 'react'
import { formatDate, request } from './api.js'
import { useAuth } from './auth.jsx'
import Profile from './Profile.jsx'
import { Segmented } from './ui.jsx'
import { newScene } from './walls.js'

export default function Dashboard({ onOpen }) {
  const { user, logout } = useAuth()
  const [projects, setProjects] = useState(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [profile, setProfile] = useState(false)
  const [renaming, setRenaming] = useState(null) // { id, name }
  const [form, setForm] = useState({ name: '', mode: 'manual', width: 6, depth: 5 })

  const load = () =>
    request('/api/projects').then(setProjects).catch((e) => { setError(e.message); setProjects([]) })
  useEffect(() => { load() }, [])

  const guard = async (task) => {
    setError('')
    try { await task() } catch (e) { setError(e.message) }
  }
  const open = (id) => guard(async () => onOpen(await request(`/api/projects/${id}`)))
  const create = (e) => {
    e.preventDefault()
    const w = Math.min(200, Math.max(2, +form.width || 6))
    const d = Math.min(200, Math.max(2, +form.depth || 5))
    guard(async () => {
      const p = await request('/api/projects', {
        method: 'POST', json: { name: form.name.trim() || 'Untitled project', data: newScene(form.mode, w, d) },
      })
      onOpen(p)
    })
  }
  const duplicate = (id) => guard(async () => { await request(`/api/projects/${id}/duplicate`, { method: 'POST' }); await load() })
  const remove = (p) => {
    if (!window.confirm(`Delete "${p.name}"? This cannot be undone.`)) return
    guard(async () => { await request(`/api/projects/${p.id}`, { method: 'DELETE' }); await load() })
  }
  const saveName = () => {
    const r = renaming
    setRenaming(null)
    if (!r || !r.name.trim()) return
    guard(async () => { await request(`/api/projects/${r.id}`, { method: 'PUT', json: { name: r.name.trim() } }); await load() })
  }

  return (
    <div className="dash">
      <header className="topbar">
        <div className="brand"><span className="logo-mark" />Vision Space</div>
        <div className="spacer" />
        <button className="user-chip" onClick={() => setProfile(true)}>
          <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>{user.name}
        </button>
        <button className="btn ghost" onClick={logout}>Log out</button>
      </header>

      <main className="dash-main">
        <div className="dash-head">
          <div><h1>My Projects</h1><p className="hint">{projects ? `${projects.length} project${projects.length === 1 ? '' : 's'}` : 'Loading…'}</p></div>
          <button className="btn primary" onClick={() => setCreating(true)}>+ New project</button>
        </div>
        {error && <div className="form-error">{error}</div>}

        {projects && projects.length === 0 && (
          <div className="empty">
            <h3>No projects yet</h3>
            <p>Create a project to build a room from a floor plan or draw one from scratch.</p>
            <button className="btn primary" onClick={() => setCreating(true)}>Create your first project</button>
          </div>
        )}

        <div className="cards">
          {(projects || []).map((p) => (
            <article className="card" key={p.id}>
              <button className="thumb" onClick={() => open(p.id)} aria-label={`Open ${p.name}`}>
                {p.thumbnail ? <img src={p.thumbnail} alt="" /> : <span className="thumb-empty">No preview yet</span>}
              </button>
              <div className="card-body">
                {renaming?.id === p.id ? (
                  <input
                    className="rename" autoFocus value={renaming.name} maxLength={100}
                    onChange={(e) => setRenaming({ id: p.id, name: e.target.value })}
                    onBlur={saveName}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setRenaming(null) }}
                  />
                ) : (
                  <h3 title={p.name}>{p.name}</h3>
                )}
                <p className="hint">Modified {formatDate(p.updated_at)}</p>
                <div className="card-actions">
                  <button className="btn small primary" onClick={() => open(p.id)}>Open</button>
                  <button className="btn small" onClick={() => setRenaming({ id: p.id, name: p.name })}>Rename</button>
                  <button className="btn small" onClick={() => duplicate(p.id)}>Duplicate</button>
                  <button className="btn small danger" onClick={() => remove(p)}>Delete</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>

      {creating && (
        <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && setCreating(false)}>
          <form className="modal" onSubmit={create}>
            <div className="modal-head"><h2>New project</h2><button type="button" className="icon-btn" onClick={() => setCreating(false)}>×</button></div>
            <label className="stack">Project name
              <input autoFocus value={form.name} maxLength={100} placeholder="Untitled project" onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <div className="stack">How do you want to start?
              <Segmented full value={form.mode} onChange={(mode) => setForm({ ...form, mode })}
                options={[{ value: 'manual', label: 'Manual Room Builder' }, { value: 'blueprint', label: 'Blueprint to 3D' }]} />
            </div>
            <p className="hint">
              {form.mode === 'manual'
                ? 'Start with a rectangular room and draw, edit and connect your own walls.'
                : 'Upload a floor plan image and Vision Space detects the walls. You can still edit them afterwards.'}
            </p>
            <div className="row">
              <label className="stack grow">Width (m)<input type="number" min="2" max="200" step="0.5" value={form.width} onChange={(e) => setForm({ ...form, width: e.target.value })} /></label>
              <label className="stack grow">Depth (m)<input type="number" min="2" max="200" step="0.5" value={form.depth} onChange={(e) => setForm({ ...form, depth: e.target.value })} /></label>
            </div>
            <button className="btn primary wide">Create project</button>
          </form>
        </div>
      )}
      {profile && <Profile onClose={() => setProfile(false)} onLogout={logout} />}
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import Profile from './Profile.jsx'
import Properties from './Properties.jsx'
import Sidebar from './Sidebar.jsx'
import Viewport from './Viewport.jsx'
import { useAuth } from './auth.jsx'
import { download, fileForm, request } from './api.js'
import { Segmented } from './ui.jsx'
import { legacyToSegment, normalizeScene, perimeterWalls, resolveWalls, uid } from './walls.js'

const MAX_GLB_MB = 60

export default function Editor({ project, onClose }) {
  const { user, logout } = useAuth()
  const initial = useMemo(() => normalizeScene(project.data), [project.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---- scene + undo/redo. sceneRef is the source of truth; React state mirrors it for rendering.
  const [scene, setScene] = useState(initial)
  const sceneRef = useRef(initial)
  const past = useRef([])
  const future = useRef([])
  const lastEdit = useRef({ key: null, t: 0 })
  const [, setHistoryTick] = useState(0)

  const [name, setName] = useState(project.name)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState(null)
  const [mode, setModeState] = useState(initial.mode === 'manual' ? 'manual' : 'blueprint')
  const [tool, setTool] = useState('select')
  const [view, setView] = useState('3d')
  const [appMode, setAppMode] = useState('edit')
  const [selection, setSelection] = useState(null)
  const [gridSize, setGridSize] = useState(0.25)
  const [thickness, setThickness] = useState(0.15)
  const [drawStart, setDrawStart] = useState(null)
  const [planWidth, setPlanWidth] = useState(10)
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState(null)
  const [modelsVersion, setModelsVersion] = useState(0)
  const [showProfile, setShowProfile] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [locked, setLocked] = useState(false)
  const viewportRef = useRef(null)
  const walking = appMode === 'walk'

  // Every change goes through apply(). Edits with the same `key` made within 1.5 s count as one
  // undo step (dragging a slider, moving furniture); edits without a key are always separate.
  const apply = (change, key = null) => {
    const prev = sceneRef.current
    const next = typeof change === 'function' ? change(prev) : { ...prev, ...change }
    if (next === prev) return
    const now = Date.now()
    const merge = key && key === lastEdit.current.key && now - lastEdit.current.t < 1500
    if (!merge) {
      past.current.push(prev)
      if (past.current.length > 100) past.current.shift()
      future.current = []
    }
    lastEdit.current = { key, t: now }
    sceneRef.current = next
    setScene(next)
    setDirty(true)
    setHistoryTick((n) => n + 1)
  }
  const undo = () => {
    if (!past.current.length || walking) return
    future.current.push(sceneRef.current)
    sceneRef.current = past.current.pop()
    lastEdit.current = { key: null, t: 0 }
    setScene(sceneRef.current)
    setDirty(true)
    setDrawStart(null)
    setHistoryTick((n) => n + 1)
  }
  const redo = () => {
    if (!future.current.length || walking) return
    past.current.push(sceneRef.current)
    sceneRef.current = future.current.pop()
    lastEdit.current = { key: null, t: 0 }
    setScene(sceneRef.current)
    setDirty(true)
    setDrawStart(null)
    setHistoryTick((n) => n + 1)
  }
  const canUndo = past.current.length > 0 && !walking
  const canRedo = future.current.length > 0 && !walking

  const notify = (text, kind = 'info') => setToast({ text, kind, id: Date.now() })
  useEffect(() => {
    if (!toast) return undefined
    const t = setTimeout(() => setToast(null), toast.kind === 'error' ? 7000 : 3500)
    return () => clearTimeout(t)
  }, [toast])

  const resolved = useMemo(
    () => resolveWalls(scene.walls, scene),
    [scene.walls, scene.height, scene.wallColor], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const wall = selection?.kind === 'wall' ? scene.walls.find((w) => w.id === selection.id) : null
  const item = selection?.kind === 'item' ? scene.items.find((i) => i.id === selection.id) : null

  // ---- scene edits
  const patchScene = (patch, key) => apply(patch, key ? `scene-${key}` : null)
  const updateItem = (id, patch, key) =>
    apply((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }), key ?? null)
  const updateWall = (id, fn, key) =>
    apply((s) => ({ ...s, walls: s.walls.map((w) => (w.id === id ? fn(w) : w)) }), key ? `wall-${id}-${key}` : null)
  const addWall = (seg) =>
    apply((s) => ({ ...s, walls: [...s.walls, { id: uid(), thickness, join: true, ...seg }] }))
  const addItem = (type, url, label) => {
    const id = uid('f')
    apply((s) => ({ ...s, items: [...s.items, { id, type, name: label, url, x: 0, z: 0, rotation: 0, scale: 1 }] }))
    setSelection({ kind: 'item', id })
  }
  const duplicateItem = () => {
    if (!item) return
    const id = uid('f')
    apply((s) => ({ ...s, items: [...s.items, { ...item, id, x: item.x + 0.4, z: item.z + 0.4 }] }))
    setSelection({ kind: 'item', id })
  }
  const deleteSelection = () => {
    if (!selection) return
    if (selection.kind === 'wall') apply((s) => ({ ...s, walls: s.walls.filter((w) => w.id !== selection.id) }))
    else apply((s) => ({ ...s, items: s.items.filter((i) => i.id !== selection.id) }))
    setSelection(null)
  }
  const dragKey = useRef(null)
  const beginItemDrag = (id) => { dragKey.current = `drag-${id}-${Date.now()}` }
  const moveItem = (id, x, z) => updateItem(id, { x, z }, dragKey.current)

  // In blueprint mode resizing stretches the walls (so a detected plan keeps its layout);
  // in manual mode it only changes the floor.
  const resize = (key, value) => {
    if (!(value >= 2 && value <= 200)) return
    apply((s) => {
      if (mode === 'manual') return { ...s, [key]: value }
      const k = value / s[key]
      const [a, b, pos] = key === 'width' ? ['ax', 'bx', 'x'] : ['az', 'bz', 'z']
      return {
        ...s, [key]: value,
        walls: s.walls.map((w) => ({ ...w, [a]: w[a] * k, [b]: w[b] * k })),
        items: s.items.map((i) => ({ ...i, [pos]: i[pos] * k })),
      }
    })
  }
  const changeMode = (m) => { setModeState(m); setDirty(true) }

  // ---- async helpers
  const run = async (label, task) => {
    setBusy(label)
    try { await task() } catch (e) { notify(e.message, 'error') } finally { setBusy('') }
  }

  const uploadPlan = (file) => run('Detecting walls…', async () => {
    const res = await request(`/api/floorplan?width_m=${planWidth}`, { method: 'POST', body: fileForm(file), raw: true })
    const plan = await res.json()
    apply((s) => ({
      ...s, width: +plan.width.toFixed(2), depth: +plan.depth.toFixed(2),
      walls: plan.walls.map(legacyToSegment),
    }))
    setSelection(null)
    notify(`Detected ${plan.walls.length} walls.`)
  })

  const storeModel = async (blob, label, kind) => {
    const file = new File([blob], `${label}.glb`, { type: 'model/gltf-binary' })
    const stored = await request('/api/models', { method: 'POST', body: fileForm(file, { label, kind }) })
    setModelsVersion((n) => n + 1)
    addItem('model', stored.url, stored.label)
  }
  const uploadGlb = (file) => run('Uploading model…', async () => {
    if (!/\.glb$/i.test(file.name)) throw new Error('Please choose a .glb file')
    if (file.size > MAX_GLB_MB * 1048576) throw new Error(`The model is larger than ${MAX_GLB_MB} MB`)
    await storeModel(file, file.name.replace(/\.glb$/i, ''), 'uploaded')
  })
  const photoTo3d = (file) => run('Generating 3D model (30–90 s, the first run is slower)…', async () => {
    const res = await request('/api/photo-to-3d', { method: 'POST', body: fileForm(file), raw: true })
    await storeModel(await res.blob(), `${file.name.replace(/\.[^.]+$/, '')} (3D)`, 'generated')
  })

  const save = async () => {
    if (saving) return
    setSaving(true)
    try {
      const thumbnail = appMode === 'edit' && viewportRef.current ? viewportRef.current.capture() : null
      const data = { ...sceneRef.current, mode }
      await request(`/api/projects/${project.id}`, { method: 'PUT', json: { name: name.trim() || 'Untitled project', data, ...(thumbnail ? { thumbnail } : {}) } })
      setDirty(false)
      setSavedAt(new Date())
    } catch (e) {
      notify(e.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const fileName = () => (name.trim() || 'room').replace(/[^\w\- ]+/g, '_')
  const exportFull = () => run('Exporting scene…', async () => {
    download(await viewportRef.current.exportGlb(), `${fileName()}.glb`)
  })
  const exportWalls = () => run('Exporting walls…', async () => {
    const s = sceneRef.current
    const res = await request('/api/export', {
      method: 'POST', raw: true,
      json: {
        walls: resolveWalls(s.walls, s).map((w) => ({
          cx: w.cx, cz: w.cz, length: w.length, angle: w.angle, thickness: w.thickness, height: w.height, color: w.color,
        })),
        height: s.height, wall_color: s.wallColor, floor_width: s.width, floor_depth: s.depth, floor_color: s.floorColor,
      },
    })
    download(await res.blob(), `${fileName()}-walls.glb`)
  })

  // ---- walkthrough
  const canvasEl = () => document.querySelector('.viewport canvas')
  const lockPointer = () => {
    try {
      const r = canvasEl()?.requestPointerLock()
      if (r && r.catch) r.catch(() => {})
    } catch { /* the overlay offers another try */ }
  }
  const enterWalk = () => {
    setSelection(null)
    setDrawStart(null)
    setExportOpen(false)
    setAppMode('walk')
    lockPointer() // must run inside the click that started the walkthrough
  }
  const exitWalk = () => {
    if (document.pointerLockElement) document.exitPointerLock()
    setAppMode('edit')
  }
  useEffect(() => {
    const change = () => setLocked(!!document.pointerLockElement && document.pointerLockElement === canvasEl())
    document.addEventListener('pointerlockchange', change)
    return () => document.removeEventListener('pointerlockchange', change)
  }, [])

  const chooseTool = (t) => { setTool(t); setDrawStart(null); if (t === 'draw') setSelection(null) }
  const leave = () => {
    if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) return
    if (document.pointerLockElement) document.exitPointerLock()
    onClose()
  }
  const doLogout = () => {
    if (dirty && !window.confirm('You have unsaved changes. Log out without saving?')) return
    logout()
  }

  // ---- keyboard shortcuts
  const keyHandler = useRef(null)
  keyHandler.current = (e) => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)
    const mod = e.ctrlKey || e.metaKey
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return }
    if (walking) return
    if (typing) return
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo() }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selection) { e.preventDefault(); deleteSelection() }
    else if (e.key === 'Escape') {
      if (drawStart) setDrawStart(null)
      else if (tool === 'draw') setTool('select')
      else setSelection(null)
    } else if (e.key === 'Enter' && drawStart) setDrawStart(null)
  }
  useEffect(() => {
    const h = (e) => keyHandler.current(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  useEffect(() => {
    if (!dirty) return undefined
    const h = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])
  useEffect(() => { if (!exportOpen) return undefined
    const close = () => setExportOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [exportOpen])

  const hint = tool === 'draw' && !walking
    ? (drawStart ? 'Click to place the wall end · double-click or Esc to stop · Shift = 15° steps' : 'Click on the floor to start a wall')
    : null

  return (
    <div className={`editor ${walking ? 'is-walking' : ''}`}>
      <header className="topbar">
        <button className="brand link" onClick={leave} title="Back to My Projects"><span className="logo-mark" />Vision Space</button>
        <button className="btn ghost small" onClick={leave}>‹ My Projects</button>
        <input
          className="project-name" value={name} maxLength={100} aria-label="Project name"
          onChange={(e) => { setName(e.target.value); setDirty(true) }}
        />
        <span className={`save-state ${dirty ? 'dirty' : ''}`}>
          {saving ? 'Saving…' : dirty ? 'Unsaved changes' : savedAt ? `Saved ${savedAt.toLocaleTimeString([], { timeStyle: 'short' })}` : 'All changes saved'}
        </span>
        <div className="spacer" />
        <div className="mode-toggle">
          <Segmented value={appMode} onChange={(v) => (v === 'walk' ? enterWalk() : exitWalk())}
            options={[{ value: 'edit', label: 'Edit' }, { value: 'walk', label: 'Walkthrough' }]} />
        </div>
        {!walking && (
          <Segmented value={view} onChange={setView} options={[{ value: '3d', label: '3D' }, { value: 'top', label: 'Top' }]} />
        )}
        <button className="btn ghost" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">↶ Undo</button>
        <button className="btn ghost" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)">↷ Redo</button>
        <button className="btn primary" onClick={save} disabled={saving} title="Save (Ctrl+S)">Save</button>
        <div className="menu-wrap" onClick={(e) => e.stopPropagation()}>
          <button className="btn ghost" onClick={() => setExportOpen((o) => !o)} disabled={!!busy}>Export ▾</button>
          {exportOpen && (
            <div className="menu">
              <button onClick={() => { setExportOpen(false); exportFull() }}>
                Full scene (.glb)<small>Walls, floor and furniture, rendered in your browser</small>
              </button>
              <button onClick={() => { setExportOpen(false); exportWalls() }}>
                Room walls only (.glb)<small>Built by the server from the wall list</small>
              </button>
            </div>
          )}
        </div>
        <button className="user-chip" onClick={() => setShowProfile(true)} title="Profile">
          <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
        </button>
        <button className="btn ghost" onClick={doLogout}>Log out</button>
      </header>

      <div className="editor-body">
        <Sidebar
          scene={scene} mode={mode} setMode={changeMode} tool={tool} setTool={chooseTool}
          gridSize={gridSize} setGridSize={setGridSize} thickness={thickness} setThickness={setThickness}
          planWidth={planWidth} setPlanWidth={setPlanWidth} busy={!!busy} disabled={walking}
          modelsVersion={modelsVersion} notify={notify}
          onUploadPlan={uploadPlan} onUploadGlb={uploadGlb} onPhotoTo3d={photoTo3d}
          onResetRect={() => apply((s) => ({ ...s, walls: perimeterWalls(s.width, s.depth) }))}
          onPerimeter={() => apply((s) => ({ ...s, walls: [...s.walls, ...perimeterWalls(s.width, s.depth)] }))}
          onClearWalls={() => { if (window.confirm('Remove all walls? You can undo this.')) { apply((s) => ({ ...s, walls: [] })); setSelection(null) } }}
          onResize={resize} onScene={patchScene} onAddFurniture={addItem}
        />

        <section className="viewport">
          <Viewport
            ref={viewportRef} scene={scene} resolved={resolved} editing={!walking} tool={tool} view={view}
            selection={selection} gridSize={gridSize} thickness={thickness} drawStart={drawStart}
            onSelect={setSelection} onDrawStart={setDrawStart} onAddWall={addWall}
            onItemDragStart={beginItemDrag} onItemMove={moveItem}
          />
          {hint && <div className="status-bar">{hint}</div>}
          {busy && <div className="busy"><span className="spinner" />{busy}</div>}
          {walking && (
            <>
              <button className="btn primary exit-walk" onClick={exitWalk}>← Back to editing</button>
              {!locked && (
                <div className="walk-overlay" onClick={lockPointer}>
                  <div className="walk-card">
                    <h3>Walkthrough</h3>
                    <p>Click to look around with the mouse.</p>
                    <p className="hint">WASD or arrow keys to move · Shift to run · Esc to release the mouse</p>
                    <button className="btn" onClick={(e) => { e.stopPropagation(); exitWalk() }}>Return to editing</button>
                  </div>
                </div>
              )}
              {locked && <div className="crosshair" />}
            </>
          )}
        </section>

        <Properties
          scene={scene} walking={walking} wall={wall} item={item}
          onWallChange={(fn, key) => updateWall(wall.id, fn, key)}
          onItemChange={(patch, key) => updateItem(item.id, patch, key ? key : null)}
          onDelete={deleteSelection} onDuplicateItem={duplicateItem}
        />
      </div>

      {toast && <div className={`toast ${toast.kind}`} role="status">{toast.text}</div>}
      {showProfile && <Profile onClose={() => setShowProfile(false)} onLogout={doLogout} />}
    </div>
  )
}

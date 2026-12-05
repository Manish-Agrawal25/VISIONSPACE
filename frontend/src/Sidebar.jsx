import { useEffect, useState } from 'react'
import { request } from './api.js'
import { ColorField, FileButton, NumField, Section, Segmented, SelectField, Slider } from './ui.jsx'

// Library categories = folder names under public/models/
const CATEGORIES = [
  { key: 'sofas', label: 'Sofas' },
  { key: 'chairs', label: 'Chairs' },
  { key: 'tables', label: 'Tables' },
  { key: 'beds', label: 'Beds' },
  { key: 'storage', label: 'Storage' },
  { key: 'other', label: 'Other' },
]
const CATEGORY_KEYS = CATEGORIES.map((c) => c.key)
const MANIFEST_HELP =
  'Furniture library not found. Run generate-library-manifest.ps1 from the project root, then refresh the page.'
const GRID_OPTIONS = [
  { value: '0', label: 'Off' }, { value: '0.1', label: '0.1 m' }, { value: '0.25', label: '0.25 m' },
  { value: '0.5', label: '0.5 m' }, { value: '1', label: '1 m' },
]
const FINISHES = [{ value: 'matte', label: 'Matte' }, { value: 'satin', label: 'Satin' }, { value: 'gloss', label: 'Gloss' }]

export default function Sidebar(p) {
  const { scene, mode, setMode, tool, setTool, gridSize, setGridSize, thickness, setThickness, disabled } = p
  const [library, setLibrary] = useState([])
  const [libraryError, setLibraryError] = useState('')
  const [category, setCategory] = useState('sofas')
  const [modelUrl, setModelUrl] = useState('')
  const [myModels, setMyModels] = useState([])

  // Furniture manifest (frontend/public/models/library.json), loaded once
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/models/library.json', { cache: 'no-store' })
        if (!res.ok) throw new Error('missing')
        const data = await res.json() // a missing file may come back as index.html, which fails here
        if (!Array.isArray(data)) throw new Error('invalid')
        const models = data
          .filter((m) => m && typeof m.url === 'string' && typeof m.label === 'string')
          .map((m) => {
            const c = String(m.category || '').toLowerCase()
            return { category: CATEGORY_KEYS.includes(c) ? c : 'other', label: m.label, url: m.url }
          })
        if (cancelled) return
        if (!models.length) {
          setLibraryError('The furniture library is empty. Add .glb files to frontend/public/models/ and run generate-library-manifest.ps1.')
          return
        }
        setLibrary(models)
        const first = CATEGORIES.find((c) => models.some((m) => m.category === c.key))
        if (first) setCategory(first.key)
      } catch {
        if (!cancelled) setLibraryError(MANIFEST_HELP)
      }
    })()
    return () => { cancelled = true }
  }, [])

  // The user's own uploaded / generated models (stored on the server)
  useEffect(() => {
    let cancelled = false
    request('/api/models').then((m) => !cancelled && setMyModels(m)).catch(() => {})
    return () => { cancelled = true }
  }, [p.modelsVersion])

  const removeModel = async (m) => {
    if (!window.confirm(`Delete "${m.label}" from your stored models?`)) return
    try {
      await request(`/api/models/${m.id}`, { method: 'DELETE' })
    } catch (e) {
      if (e.status !== 409 || !window.confirm(`${e.message}\n\nDelete it anyway?`)) {
        if (e.status !== 409) p.notify(e.message, 'error')
        return
      }
      try { await request(`/api/models/${m.id}?force=true`, { method: 'DELETE' }) } catch (e2) { p.notify(e2.message, 'error'); return }
    }
    setMyModels((list) => list.filter((x) => x.id !== m.id))
  }

  const countIn = (key) => library.filter((m) => m.category === key).length
  const categoryModels = library.filter((m) => m.category === category)
  const current = categoryModels.find((m) => m.url === modelUrl) ?? categoryModels[0]
  const libraryReady = library.length > 0

  return (
    <aside className={`panel left ${disabled ? 'disabled' : ''}`} inert={disabled ? '' : undefined}>
      <div className="mode-switch">
        <Segmented
          full value={mode} onChange={setMode}
          options={[{ value: 'blueprint', label: 'Blueprint to 3D' }, { value: 'manual', label: 'Manual Room Builder' }]}
        />
      </div>

      {mode === 'blueprint' ? (
        <Section title="Blueprint">
          <NumField label="Real width" unit="m" value={p.planWidth} min={1} max={200} step={0.5} onCommit={p.setPlanWidth} />
          <FileButton accept="image/*" onFile={p.onUploadPlan} disabled={p.busy}>Upload floor plan image</FileButton>
          <p className="hint">Use a clean plan with dark, straight walls. The detected walls replace the current ones (you can undo).</p>
          <button className="btn" onClick={p.onResetRect}>Reset to rectangle</button>
        </Section>
      ) : (
        <Section title="Room builder">
          <p className="hint">Set the floor size under Room settings, then draw walls with the Draw tool.</p>
          <div className="row">
            <button className="btn" onClick={p.onPerimeter}>Add perimeter walls</button>
            <button className="btn danger" onClick={p.onClearWalls} disabled={!scene.walls.length}>Clear all walls</button>
          </div>
        </Section>
      )}

      <Section title="Wall tools" badge={`${scene.walls.length}`}>
        <Segmented
          full value={tool} onChange={setTool}
          options={[{ value: 'select', label: 'Select' }, { value: 'draw', label: 'Draw wall' }]}
        />
        <SelectField label="Snap to grid" value={String(gridSize)} onChange={(v) => setGridSize(+v)} options={GRID_OPTIONS} />
        <NumField label="New wall thickness" unit="m" value={thickness} min={0.05} max={1} step={0.05} onCommit={setThickness} />
        <p className="hint">
          {tool === 'draw'
            ? 'Click to start a wall, click again to place it. Double-click or press Esc to stop. Hold Shift for 15° steps. Ends snap to existing wall ends.'
            : 'Click a wall to select it and edit it on the right.'}
        </p>
      </Section>

      <Section title="Room settings">
        <NumField label="Floor width" unit="m" value={scene.width} min={2} max={200} step={0.5} onCommit={(v) => p.onResize('width', v)} />
        <NumField label="Floor depth" unit="m" value={scene.depth} min={2} max={200} step={0.5} onCommit={(v) => p.onResize('depth', v)} />
        <NumField label="Wall height" unit="m" value={scene.height} min={2} max={6} step={0.1} onCommit={(v) => p.onScene({ height: v }, 'height')} />
        <Slider label="Wall opacity" value={scene.opacity} min={0.15} max={1} step={0.05} onChange={(v) => p.onScene({ opacity: v }, 'opacity')} format={(v) => `${Math.round(v * 100)}%`} />
        <ColorField label="Wall colour" value={scene.wallColor} onChange={(v) => p.onScene({ wallColor: v }, 'wallColor')} />
        <SelectField label="Wall finish" value={scene.wallFinish} onChange={(v) => p.onScene({ wallFinish: v })} options={FINISHES} />
        <ColorField label="Floor colour" value={scene.floorColor} onChange={(v) => p.onScene({ floorColor: v }, 'floorColor')} />
        <SelectField label="Floor finish" value={scene.floorFinish} onChange={(v) => p.onScene({ floorFinish: v })} options={FINISHES} />
      </Section>

      <Section title="Furniture library" badge={libraryReady ? library.length : null}>
        {libraryError && <div className="warn">{libraryError}</div>}
        <SelectField
          label="Category" value={category} disabled={!libraryReady}
          onChange={(v) => { setCategory(v); setModelUrl('') }}
          options={CATEGORIES.map((c) => ({ value: c.key, label: `${c.label}${libraryReady ? ` (${countIn(c.key)})` : ''}` }))}
        />
        <label className="field stack-field">
          <span>Model</span>
          <select value={current ? current.url : ''} disabled={!libraryReady || !categoryModels.length} onChange={(e) => setModelUrl(e.target.value)}>
            {!categoryModels.length && <option value="">No models</option>}
            {categoryModels.map((m) => <option key={m.url} value={m.url}>{m.label}</option>)}
          </select>
        </label>
        <button className="btn primary wide" disabled={!current} onClick={() => current && p.onAddFurniture(current.category, current.url, current.label)}>
          Add selected furniture
        </button>
      </Section>

      <Section title="Your 3D models" badge={myModels.length || null}>
        <div className="row">
          <FileButton accept=".glb" onFile={p.onUploadGlb} disabled={p.busy}>Upload .glb</FileButton>
          <FileButton accept="image/*" onFile={p.onPhotoTo3d} disabled={p.busy}>Photo to 3D</FileButton>
        </div>
        <p className="hint">Uploaded and generated models are stored on your account and stay after a refresh. Photo to 3D needs TripoSR on the server and takes up to a minute.</p>
        {myModels.length === 0 ? (
          <p className="hint">Nothing stored yet.</p>
        ) : (
          <ul className="model-list">
            {myModels.map((m) => (
              <li key={m.id}>
                <span title={m.label}>{m.label}<em>{m.kind === 'generated' ? 'photo' : 'upload'}</em></span>
                <button className="btn small" onClick={() => p.onAddFurniture('model', m.url, m.label)}>Add</button>
                <button className="icon-btn" title="Delete stored model" onClick={() => removeModel(m)}>×</button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </aside>
  )
}

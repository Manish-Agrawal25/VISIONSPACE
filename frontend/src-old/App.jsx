import { useEffect, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { Grid, OrbitControls } from '@react-three/drei'
import { Plane, Vector3 } from 'three'
import Furniture from './Furniture.jsx'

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

const T = 0.15 // wall thickness
const roomWalls = (w, d) => [
  { x: 0, z: -d / 2, w: w + T, d: T },
  { x: 0, z: d / 2, w: w + T, d: T },
  { x: -w / 2, z: 0, w: T, d: d + T },
  { x: w / 2, z: 0, w: T, d: d + T },
]
const floorPlane = new Plane(new Vector3(0, 1, 0), 0)
const START = {
  width: 6, depth: 5, height: 2.8, wallColor: '#e8e2d6', floorColor: '#b08968',
  opacity: 1, walls: roomWalls(6, 5), items: [],
}

async function api(url, body, headers) {
  const res = await fetch(url, { method: 'POST', body, headers })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    throw new Error(typeof err.detail === 'string' ? err.detail : 'Request failed. Is the backend running?')
  }
  return res
}

const fileForm = (file) => {
  const form = new FormData()
  form.append('file', file)
  return form
}

function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export default function App() {
  const [scene, setScene] = useState(START)
  const [selected, setSelected] = useState(null)
  const [dragging, setDragging] = useState(false)
  const [planWidth, setPlanWidth] = useState(10)
  const [view, setView] = useState('3d')
  const [message, setMessage] = useState('')

  // Furniture library (loaded from /models/library.json)
  const [library, setLibrary] = useState([])
  const [libraryError, setLibraryError] = useState('')
  const [category, setCategory] = useState('sofas')
  const [modelUrl, setModelUrl] = useState('')

  const item = scene.items.find((i) => i.id === selected)
  const set = (patch) => setScene((s) => ({ ...s, ...patch }))
  const update = (id, patch) =>
    setScene((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }))
  const remove = () => {
    setScene((s) => ({ ...s, items: s.items.filter((i) => i.id !== selected) }))
    setSelected(null)
  }
  const add = (type, url, name) => {
    const id = Date.now()
    setScene((s) => ({
      ...s,
      items: [...s.items, { id, type, name, url, x: 0, z: 0, rotation: 0, scale: 1 }],
    }))
    setSelected(id)
  }

  useEffect(() => {
    const stop = () => setDragging(false)
    window.addEventListener('pointerup', stop)
    return () => window.removeEventListener('pointerup', stop)
  }, [])

  // Load the furniture manifest once on startup
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch('/models/library.json', { cache: 'no-store' })
        if (!res.ok) throw new Error('missing')
        const data = await res.json() // a missing file may return index.html, which fails here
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

  const countIn = (key) => library.filter((m) => m.category === key).length
  const categoryModels = library.filter((m) => m.category === category)
  const current = categoryModels.find((m) => m.url === modelUrl) ?? categoryModels[0]

  async function run(task, text = 'Working...') {
    setMessage(text)
    try {
      await task()
      setMessage('')
    } catch (e) {
      setMessage(e.message)
    }
  }

  const onFile = (task, text) => (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (file) run(() => task(file), text)
  }

  const uploadPlan = onFile(async (file) => {
    const res = await api(`/api/floorplan?width_m=${planWidth}`, fileForm(file))
    const plan = await res.json()
    set({ walls: plan.walls, width: +plan.width.toFixed(2), depth: +plan.depth.toFixed(2) })
  })

  const uploadPhoto3d = onFile(async (file) => {
    const res = await api('/api/photo-to-3d', fileForm(file))
    add('model', URL.createObjectURL(await res.blob()), 'Photo model')
  }, 'Generating 3D model (30–90 s, the first run is slower)...')

  const uploadModel = onFile(async (file) => {
    add('model', URL.createObjectURL(file), file.name.replace(/\.glb$/i, ''))
  })

  const loadProject = onFile(async (file) => {
    const data = JSON.parse(await file.text())
    if (!Array.isArray(data.walls) || !Array.isArray(data.items)) throw new Error('Not a project file')
    setScene({ ...START, ...data })
    setSelected(null)
  })

  // Library models save as /models/... paths. Blob URLs die with the page, so they are left out.
  const saveProject = () => {
    const items = scene.items.filter((i) => i.url && i.url.startsWith('/'))
    const skipped = scene.items.length - items.length
    download(new Blob([JSON.stringify({ ...scene, items })]), 'project.json')
    if (skipped) setMessage(`${skipped} uploaded/generated model(s) were left out of the project file.`)
  }

  const exportGlb = () =>
    run(async () => {
      const res = await api('/api/export', JSON.stringify({ walls: scene.walls, height: scene.height }), {
        'Content-Type': 'application/json',
      })
      download(await res.blob(), 'room.glb')
    })

  // Resizing stretches the current walls, so detected floor plans keep their layout
  const resize = (key, value) => {
    if (!(value >= 2 && value <= 200)) return
    setScene((s) => {
      const k = value / s[key]
      const [pos, len] = key === 'width' ? ['x', 'w'] : ['z', 'd']
      const walls = s.walls.map((w) => ({ ...w, [pos]: w[pos] * k, [len]: w[len] > T * 2 ? w[len] * k : w[len] }))
      const items = s.items.map((i) => ({ ...i, [pos]: i[pos] * k }))
      return { ...s, [key]: value, walls, items }
    })
  }

  const drag = (e) => {
    if (!dragging || !item) return
    const point = e.ray.intersectPlane(floorPlane, new Vector3())
    if (!point) return
    const limit = (v, size) => Math.max(-size / 2, Math.min(size / 2, v))
    update(item.id, { x: limit(point.x, scene.width), z: limit(point.z, scene.depth) })
  }

  const number = (label, key) => (
    <label>
      {label}
      <input type="number" min="2" step="0.5" key={scene[key]} defaultValue={scene[key]}
        onBlur={(e) => resize(key, +e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} />
    </label>
  )
  const slider = (label, value, min, max, step, onChange) => (
    <label>
      {label}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </label>
  )
  const picker = (label, value, onChange) => (
    <label>
      {label}
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  )

  const span = Math.max(scene.width, scene.depth)
  const libraryReady = library.length > 0

  return (
    <div className="app">
      <aside>
        <h1>Floor Plan to 3D</h1>
        <div className="message">{message}</div>

        <h2>1. Floor plan</h2>
        <label>
          Real width (m)
          <input type="number" min="1" max="200" value={planWidth} onChange={(e) => setPlanWidth(e.target.value)} />
        </label>
        <input type="file" accept="image/*" onChange={uploadPlan} />

        <h2>2. Room</h2>
        {number('Width (m)', 'width')}
        {number('Depth (m)', 'depth')}
        {slider('Wall height', scene.height, 2, 5, 0.1, (v) => set({ height: v }))}
        {slider('Wall opacity', scene.opacity, 0.15, 1, 0.05, (v) => set({ opacity: v }))}
        {picker('Wall colour', scene.wallColor, (v) => set({ wallColor: v }))}
        {picker('Floor colour', scene.floorColor, (v) => set({ floorColor: v }))}
        <button onClick={() => set({ walls: roomWalls(scene.width, scene.depth) })}>Reset to rectangle</button>

        <h2>3. Furniture</h2>
        <div className="library">
          {libraryError && <div className="warn">{libraryError}</div>}
          <label>
            Category
            <select
              value={category}
              disabled={!libraryReady}
              onChange={(e) => { setCategory(e.target.value); setModelUrl('') }}
            >
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key} disabled={libraryReady && countIn(c.key) === 0}>
                  {c.label}{libraryReady ? ` (${countIn(c.key)})` : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            Model
            <select
              value={current ? current.url : ''}
              disabled={!libraryReady || categoryModels.length === 0}
              onChange={(e) => setModelUrl(e.target.value)}
            >
              {categoryModels.length === 0 && <option value="">No models</option>}
              {categoryModels.map((m) => <option key={m.url} value={m.url}>{m.label}</option>)}
            </select>
          </label>
          <div className="count">{library.length} furniture models available</div>
          <button
            className="primary"
            disabled={!current}
            onClick={() => current && add(current.category, current.url, current.label)}
          >
            Add Selected Furniture
          </button>
        </div>
        <p className="hint">Generate a 3D model from a photo (needs TripoSR, takes up to a minute):</p>
        <input type="file" accept="image/*" onChange={uploadPhoto3d} />
        <p className="hint">Or upload your own .glb:</p>
        <input type="file" accept=".glb" onChange={uploadModel} />

        {item && (
          <>
            <h2>Selected: {item.name ?? item.type}</h2>
            {slider('Rotate', item.rotation, 0, 360, 15, (v) => update(item.id, { rotation: v }))}
            {slider('Size', item.scale, 0.5, 1.8, 0.05, (v) => update(item.id, { scale: v }))}
            <button onClick={remove}>Remove</button>
          </>
        )}

        <h2>4. View and save</h2>
        <button className={view === '3d' ? 'active' : ''} onClick={() => setView('3d')}>3D view</button>
        <button className={view === 'top' ? 'active' : ''} onClick={() => setView('top')}>Top view</button>
        <button onClick={saveProject}>Save project</button>
        <button onClick={exportGlb}>Export walls (GLB)</button>
        <p className="hint">Open a saved project:</p>
        <input type="file" accept=".json" onChange={loadProject} />
        <p className="hint">Drag furniture to move it. Drag empty space to rotate, scroll to zoom, right-drag to pan.</p>
      </aside>

      <main>
        <Canvas key={`${view}-${span}`} shadows onPointerMissed={() => setSelected(null)}
          camera={{ position: view === 'top' ? [0, span * 1.8, 0.01] : [span, span, span], fov: 50 }}>
          <ambientLight intensity={0.9} />
          <directionalLight position={[5, 10, 4]} intensity={1.6} castShadow />
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow onPointerMove={drag}>
            <planeGeometry args={[scene.width, scene.depth]} />
            <meshStandardMaterial color={scene.floorColor} />
          </mesh>
          {/* invisible larger plane so dragging works while the pointer is over furniture or walls */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} onPointerMove={drag}>
            <planeGeometry args={[500, 500]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
          {scene.walls.map((w, i) => (
            <mesh key={i} position={[w.x, scene.height / 2, w.z]} receiveShadow>
              <boxGeometry args={[w.w, scene.height, w.d]} />
              <meshStandardMaterial color={scene.wallColor} transparent={scene.opacity < 1} opacity={scene.opacity} />
            </mesh>
          ))}
          {scene.items.map((i) => (
            <Furniture key={i.id} item={i} selected={i.id === selected}
              onSelect={(e) => {
                e.stopPropagation()
                setSelected(i.id)
                setDragging(true)
              }} />
          ))}
          <Grid position={[0, -0.03, 0]} infiniteGrid cellSize={0.5} sectionSize={1} fadeDistance={60} />
          <OrbitControls makeDefault enabled={!dragging} enableRotate={view === '3d'} />
        </Canvas>
      </main>
    </div>
  )
}

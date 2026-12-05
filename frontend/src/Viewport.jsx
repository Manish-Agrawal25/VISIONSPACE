import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { Grid, Html, OrbitControls } from '@react-three/drei'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { MOUSE, Plane, Raycaster, Vector2, Vector3 } from 'three'
import Furniture from './Furniture.jsx'
import Walkthrough from './Walkthrough.jsx'
import { lockAngle, sceneBounds, snapPoint, wallGeom } from './walls.js'

const FINISH = {
  matte: { roughness: 1, metalness: 0 },
  satin: { roughness: 0.6, metalness: 0 },
  gloss: { roughness: 0.25, metalness: 0.05 },
}
const floorPlane = new Plane(new Vector3(0, 1, 0), 0)
const noRaycast = () => null

// Click-to-place wall drawing. Uses the canvas element directly so it works even when the
// pointer is over existing walls or furniture. A press that moved is a camera drag, not a click.
function DrawTool({ walls, gridSize, thickness, height, drawStart, onDrawStart, onAddWall }) {
  const { gl, camera } = useThree()
  const [cursor, setCursor] = useState(null)

  useEffect(() => {
    const el = gl.domElement
    const ray = new Raycaster()
    const ndc = new Vector2()
    const hit = new Vector3()
    let down = null

    const ground = (e) => {
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      return ray.ray.intersectPlane(floorPlane, hit) ? { x: hit.x, z: hit.z } : null
    }
    const snapped = (raw, shift) => {
      if (shift && drawStart) {
        const p = lockAngle(drawStart, raw, 15, gridSize)
        return { x: p.x, z: p.z, kind: 'angle' }
      }
      return snapPoint(raw, walls, gridSize)
    }
    const move = (e) => {
      const p = ground(e)
      if (p) setCursor(snapped(p, e.shiftKey))
    }
    const press = (e) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY }
    }
    const release = (e) => {
      if (e.button !== 0 || !down) return
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
      down = null
      if (moved > 5) return
      const raw = ground(e)
      if (!raw) return
      const p = snapped(raw, e.shiftKey)
      if (!drawStart) {
        onDrawStart({ x: p.x, z: p.z })
      } else if (Math.hypot(p.x - drawStart.x, p.z - drawStart.z) < 0.05) {
        onDrawStart(null) // clicking the same point again (double-click) ends the chain
      } else {
        onAddWall({ ax: drawStart.x, az: drawStart.z, bx: p.x, bz: p.z })
        onDrawStart({ x: p.x, z: p.z }) // the next wall continues from here
      }
    }
    const leave = () => setCursor(null)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerdown', press)
    el.addEventListener('pointerup', release)
    el.addEventListener('pointerleave', leave)
    return () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerdown', press)
      el.removeEventListener('pointerup', release)
      el.removeEventListener('pointerleave', leave)
    }
  }, [gl, camera, walls, gridSize, drawStart, onDrawStart, onAddWall])

  const preview = useMemo(() => {
    if (!drawStart || !cursor) return null
    const g = wallGeom({ ax: drawStart.x, az: drawStart.z, bx: cursor.x, bz: cursor.z })
    return g.length > 0.01 ? g : null
  }, [drawStart, cursor])

  return (
    <group>
      {cursor && (
        <mesh position={[cursor.x, 0.03, cursor.z]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
          <ringGeometry args={[0.07, 0.12, 24]} />
          <meshBasicMaterial color={cursor.kind === 'point' ? '#16a34a' : '#4f46e5'} />
        </mesh>
      )}
      {drawStart && (
        <mesh position={[drawStart.x, 0.03, drawStart.z]} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast}>
          <circleGeometry args={[0.1, 20]} />
          <meshBasicMaterial color="#4f46e5" />
        </mesh>
      )}
      {preview && (
        <>
          <mesh position={[preview.cx, height / 2, preview.cz]} rotation={[0, -preview.angle, 0]} raycast={noRaycast}>
            <boxGeometry args={[preview.length, height, thickness]} />
            <meshBasicMaterial color="#4f46e5" transparent opacity={0.4} depthWrite={false} />
          </mesh>
          <Html position={[preview.cx, height + 0.25, preview.cz]} center style={{ pointerEvents: 'none' }}>
            <div className="measure">
              {preview.length.toFixed(2)} m · {Math.round(((preview.angle * 180) / Math.PI + 360) % 360)}°
            </div>
          </Html>
        </>
      )}
    </group>
  )
}

// Places the camera for the 3D / top views and restores it after a walkthrough
function CameraRig({ view, editing, span, controlsRef }) {
  const { camera } = useThree()
  const saved = useRef(null)
  const framed = useRef(0)

  const frame = (v) => {
    camera.rotation.order = 'XYZ'
    camera.fov = 50
    camera.updateProjectionMatrix()
    if (v === 'top') camera.position.set(0, span * 1.8, 0.01)
    else camera.position.set(span, span, span)
    const c = controlsRef.current
    if (c) {
      c.target.set(0, 0, 0)
      c.update()
    } else {
      camera.lookAt(0, 0, 0)
    }
    framed.current = span
  }

  useEffect(() => { if (editing && !saved.current) frame(view) }, [view]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // re-frame only when the room size changed a lot (e.g. after a floor plan upload)
    if (editing && framed.current && (span / framed.current > 1.5 || span / framed.current < 0.67)) frame(view)
  }, [span]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = controlsRef.current
    if (!editing) {
      saved.current = { pos: camera.position.clone(), target: c ? c.target.clone() : new Vector3() }
      camera.fov = 70
      camera.updateProjectionMatrix()
    } else if (saved.current) {
      camera.rotation.order = 'XYZ'
      camera.fov = 50
      camera.updateProjectionMatrix()
      camera.position.copy(saved.current.pos)
      if (c) {
        c.target.copy(saved.current.target)
        c.update()
      }
      saved.current = null
    }
  }, [editing]) // eslint-disable-line react-hooks/exhaustive-deps

  return null
}

// Gives the editor access to the live three.js scene: thumbnails and full-scene export
function Bridge({ bridge, contentRef }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    bridge.current.capture = (w = 360, h = 225) => {
      const src = gl.domElement
      if (!src.width || !src.height) return null
      gl.render(scene, camera) // draw right before reading so the buffer is not empty
      const out = document.createElement('canvas')
      out.width = w
      out.height = h
      const ctx = out.getContext('2d')
      ctx.fillStyle = '#dfe7ee'
      ctx.fillRect(0, 0, w, h)
      const want = w / h
      let sw = src.width
      let sh = src.height
      let sx = 0
      let sy = 0
      if (sw / sh > want) { sw = sh * want; sx = (src.width - sw) / 2 } else { sh = sw / want; sy = (src.height - sh) / 2 }
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, w, h)
      return out.toDataURL('image/jpeg', 0.8)
    }
    bridge.current.exportGlb = () =>
      new Promise((resolve, reject) => {
        const root = contentRef.current.clone(true) // export a copy: editor helpers are stripped from it
        const helpers = []
        root.traverse((o) => { if (o.userData && o.userData.noExport) helpers.push(o) })
        helpers.forEach((o) => o.parent && o.parent.remove(o))
        new GLTFExporter().parse(
          root,
          (result) => resolve(new Blob([result], { type: 'model/gltf-binary' })),
          (err) => reject(err instanceof Error ? err : new Error('GLB export failed')),
          { binary: true },
        )
      })
  }, [gl, scene, camera, bridge, contentRef])
  return null
}

function World(props) {
  const {
    scene, resolved, editing, tool, view, selection, gridSize, thickness, drawStart,
    onSelect, onDrawStart, onAddWall, onItemDragStart, onItemMove, bridge,
  } = props
  const [dragId, setDragId] = useState(null)
  const contentRef = useRef()
  const controlsRef = useRef()

  const bounds = useMemo(() => sceneBounds(scene, resolved), [scene.width, scene.depth, resolved])
  const span = Math.max(scene.width, scene.depth, bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ)
  const finishWall = FINISH[scene.wallFinish] ?? FINISH.matte
  const finishFloor = FINISH[scene.floorFinish] ?? FINISH.satin
  const opacity = editing ? scene.opacity : 1
  const selecting = editing && tool === 'select'
  const drawing = editing && tool === 'draw'

  useEffect(() => {
    const stop = () => setDragId(null)
    window.addEventListener('pointerup', stop)
    return () => window.removeEventListener('pointerup', stop)
  }, [])
  useEffect(() => { if (!selecting) setDragId(null) }, [selecting])

  const drag = (e) => {
    if (dragId == null) return
    const p = e.ray.intersectPlane(floorPlane, new Vector3())
    if (!p) return
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
    onItemMove(dragId, clamp(p.x, bounds.minX, bounds.maxX), clamp(p.z, bounds.minZ, bounds.maxZ))
  }

  const gridCell = gridSize > 0 ? gridSize : 0.5

  return (
    <>
      <color attach="background" args={['#dde5ee']} />
      <ambientLight intensity={0.9} />
      <directionalLight
        key={Math.ceil(span)}
        position={[span * 0.6, span * 1.4, span * 0.5]}
        intensity={1.6}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-span}
        shadow-camera-right={span}
        shadow-camera-top={span}
        shadow-camera-bottom={-span}
        shadow-camera-near={0.5}
        shadow-camera-far={span * 4}
      />

      <group ref={contentRef}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow onPointerMove={drag}>
          <planeGeometry args={[scene.width, scene.depth]} />
          <meshStandardMaterial color={scene.floorColor} {...finishFloor} />
        </mesh>

        {resolved.map((w, i) => {
          const h = w.height + (i % 4) * 0.001 // tiny offsets stop coplanar tops flickering where walls overlap
          const selected = editing && selection?.kind === 'wall' && selection.id === w.id
          return (
            <group key={w.id}>
              <mesh
                position={[w.cx, h / 2, w.cz]}
                rotation={[0, -w.angle, 0]}
                castShadow
                receiveShadow
                onPointerDown={selecting ? (e) => { e.stopPropagation(); onSelect({ kind: 'wall', id: w.id }) } : undefined}
                onClick={selecting ? (e) => e.stopPropagation() : undefined}
              >
                <boxGeometry args={[w.length, h, w.thickness]} />
                <meshStandardMaterial color={w.color} {...finishWall} transparent={opacity < 1} opacity={opacity} />
              </mesh>
              {selected && (
                <mesh
                  position={[w.cx, h / 2, w.cz]}
                  rotation={[0, -w.angle, 0]}
                  raycast={noRaycast}
                  userData={{ noExport: true }}
                >
                  <boxGeometry args={[w.length + 0.05, h + 0.05, w.thickness + 0.05]} />
                  <meshBasicMaterial color="#4f46e5" transparent opacity={0.35} depthWrite={false} />
                </mesh>
              )}
            </group>
          )
        })}

        {scene.items.map((item) => (
          <Furniture
            key={item.id}
            item={item}
            selected={selection?.kind === 'item' && selection.id === item.id}
            interactive={selecting}
            onSelect={(e) => {
              e.stopPropagation()
              onSelect({ kind: 'item', id: item.id })
              onItemDragStart(item.id)
              setDragId(item.id)
            }}
          />
        ))}
      </group>

      {/* large invisible plane: keeps dragging working over walls and furniture, and clears the selection */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.02, 0]}
        onPointerMove={drag}
        onClick={(e) => { if (selecting && e.delta <= 4) onSelect(null) }}
      >
        <planeGeometry args={[500, 500]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {editing && <Grid position={[0, -0.03, 0]} infiniteGrid cellSize={0.5} sectionSize={1} fadeDistance={60} />}
      {drawing && (
        <Grid
          position={[0, 0.01, 0]}
          args={[scene.width, scene.depth]}
          cellSize={gridCell}
          sectionSize={Math.max(1, gridCell * 4)}
          cellColor="#94a3b8"
          sectionColor="#475569"
          fadeDistance={200}
        />
      )}

      {drawing && (
        <DrawTool
          walls={scene.walls}
          gridSize={gridSize}
          thickness={thickness}
          height={scene.height}
          drawStart={drawStart}
          onDrawStart={onDrawStart}
          onAddWall={onAddWall}
        />
      )}

      {!editing && <Walkthrough resolved={resolved} items={scene.items} bounds={bounds} />}

      <CameraRig view={view} editing={editing} span={span} controlsRef={controlsRef} />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        enabled={editing && dragId == null}
        enableRotate={view === '3d'}
        maxPolarAngle={Math.PI / 2 - 0.02}
        mouseButtons={{ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN }}
      />
      <Bridge bridge={bridge} contentRef={contentRef} />
    </>
  )
}

const Viewport = forwardRef(function Viewport(props, ref) {
  const bridge = useRef({})
  useImperativeHandle(ref, () => ({
    capture: (...a) => (bridge.current.capture ? bridge.current.capture(...a) : null),
    exportGlb: () => (bridge.current.exportGlb ? bridge.current.exportGlb() : Promise.reject(new Error('The 3D view is not ready'))),
  }), [])
  return (
    <Canvas
      shadows
      dpr={[1, 1.5]}
      camera={{ position: [8, 8, 8], fov: 50, near: 0.05, far: 600 }}
    >
      <World {...props} bridge={bridge} />
    </Canvas>
  )
})

export default Viewport

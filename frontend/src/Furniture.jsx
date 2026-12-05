import { Component, Suspense, useEffect, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import { Box3, Vector3 } from 'three'

// Measured footprint of every loaded model, used by the walkthrough for collisions:
// item id -> { hx, hz, height } (half width, half depth, height in metres, before the item's scale)
export const footprints = new Map()

// Real-world length (metres) of the longest side, per library category.
// Uploaded / generated models ("model") and unknown types use the default.
// The old single-name types are kept so older projects still size correctly.
const SIZE = {
  sofas: 2, chairs: 0.9, tables: 1.4, beds: 2.1, storage: 1.8, other: 1.2,
  sofa: 2, chair: 0.9, table: 1.4, bed: 2.1, wardrobe: 2,
}
const DEFAULT_SIZE = 1.2

// The original materials of each model, so a colour tint can be switched off again
const originals = new WeakMap()

// Loads any GLB url, fits its longest side to `size`, centres it and stands it on the floor
function Model({ url, size, itemId, tint }) {
  const { scene } = useGLTF(url, false)
  const { object, fit, offset, foot } = useMemo(() => {
    const object = scene.clone(true) // clone so the same file can be placed many times
    object.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true
        o.receiveShadow = true
      }
    })
    const box = new Box3().setFromObject(object)
    const dims = box.getSize(new Vector3())
    const centre = box.getCenter(new Vector3())
    const longest = Math.max(dims.x, dims.y, dims.z) || 1
    const fit = size / longest
    return {
      object,
      fit,
      offset: [-centre.x, -box.min.y, -centre.z],
      foot: { hx: (dims.x * fit) / 2, hz: (dims.z * fit) / 2, height: dims.y * fit },
    }
  }, [scene, size])

  useEffect(() => {
    footprints.set(itemId, foot)
    return () => footprints.delete(itemId)
  }, [itemId, foot])

  // Optional colour tint: multiplies the model's own colours. Materials are cloned per
  // instance so other copies of the same model are not affected.
  useEffect(() => {
    object.traverse((o) => {
      if (!o.isMesh) return
      if (!originals.has(o)) originals.set(o, o.material)
      const base = originals.get(o)
      if (!tint) {
        o.material = base
        return
      }
      const tinted = (Array.isArray(base) ? base : [base]).map((m) => {
        const c = m.clone()
        if (c.color) c.color.set(tint)
        return c
      })
      o.material = Array.isArray(base) ? tinted : tinted[0]
    })
  }, [object, tint])

  return (
    <group scale={fit}>
      <primitive object={object} position={offset} />
    </group>
  )
}

// A missing or broken file shows a red box instead of crashing the app
class Safe extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) { console.warn(`Could not load model ${this.props.url}:`, error) }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <mesh position={[0, 0.25, 0]}>
        <boxGeometry args={[0.5, 0.5, 0.5]} />
        <meshStandardMaterial color="red" />
      </mesh>
    )
  }
}

export default function Furniture({ item, selected, interactive = true, onSelect }) {
  const size = SIZE[item.type] ?? DEFAULT_SIZE
  return (
    <group
      position={[item.x, 0, item.z]}
      rotation={[0, (item.rotation * Math.PI) / 180, 0]}
      scale={item.scale}
      onPointerDown={interactive ? onSelect : undefined}
      onClick={interactive ? (e) => e.stopPropagation() : undefined}
    >
      <Safe url={item.url}>
        <Suspense fallback={null}>
          <Model url={item.url} size={size} itemId={item.id} tint={item.tint} />
        </Suspense>
      </Safe>
      {selected && interactive && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} raycast={() => null} userData={{ noExport: true }}>
          <ringGeometry args={[size * 0.55, size * 0.6, 48]} />
          <meshBasicMaterial color="#4f46e5" />
        </mesh>
      )}
    </group>
  )
}

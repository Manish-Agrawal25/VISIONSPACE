import { Component, Suspense, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import { Box3, Vector3 } from 'three'

// Real-world length (metres) of the longest side of each category.
// Uploaded/generated models ("model") and unknown types use the default.
// Old single-name types (sofa, chair...) are kept so older project files still size correctly.
const SIZE = {
  sofas: 2, chairs: 0.9, tables: 1.4, beds: 2.1, storage: 1.8, other: 1.2,
  sofa: 2, chair: 0.9, table: 1.4, bed: 2.1, wardrobe: 2,
}
const DEFAULT_SIZE = 1.2

// Loads any GLB url, fits its longest side to `size`, centres it and stands it on the floor
function Model({ url, size }) {
  const { scene } = useGLTF(url, false)
  const { object, fit, offset } = useMemo(() => {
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
    return {
      object,
      fit: size / longest,
      offset: [-centre.x, -box.min.y, -centre.z],
    }
  }, [scene, size])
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

export default function Furniture({ item, selected, onSelect }) {
  const size = SIZE[item.type] ?? DEFAULT_SIZE
  return (
    <group
      position={[item.x, 0, item.z]}
      rotation={[0, (item.rotation * Math.PI) / 180, 0]}
      scale={item.scale}
      onPointerDown={onSelect}
    >
      <Safe url={item.url}>
        <Suspense fallback={null}>
          <Model url={item.url} size={size} />
        </Suspense>
      </Safe>
      {selected && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <ringGeometry args={[size * 0.55, size * 0.6, 48]} />
          <meshBasicMaterial color="#2563eb" />
        </mesh>
      )}
    </group>
  )
}

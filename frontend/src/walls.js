// Wall geometry helpers. Plain JS (no React/three) so they can be tested on their own.
//
// A wall is a centre-line segment: { id, ax, az, bx, bz, thickness, height?, color?, join? }
//   - height/color fall back to the room's wall height/colour when missing
//   - join:false (blueprint walls) means "do not extend the ends to fill corners"
// Angle convention: angle = atan2(bz - az, bx - ax). A box built with length along local X and
// rotated by rotation.y = -angle lies exactly on the segment.

export const DEFAULT_THICKNESS = 0.15
const JOIN_EPS = 0.05

let counter = 0
export const uid = (prefix = 'w') =>
  `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

// Old projects and the floor-plan API describe walls as axis-aligned boxes {x, z, w, d}
export function legacyToSegment(r) {
  const horizontal = r.w >= r.d
  const length = horizontal ? r.w : r.d
  const thickness = horizontal ? r.d : r.w
  return horizontal
    ? { id: uid(), ax: r.x - length / 2, az: r.z, bx: r.x + length / 2, bz: r.z, thickness, join: false }
    : { id: uid(), ax: r.x, az: r.z - length / 2, bx: r.x, bz: r.z + length / 2, thickness, join: false }
}

// Four joined walls whose centre-lines run along the floor edges
export function perimeterWalls(width, depth, thickness = DEFAULT_THICKNESS) {
  const x = width / 2
  const z = depth / 2
  const seg = (ax, az, bx, bz) => ({ id: uid(), ax, az, bx, bz, thickness, join: true })
  return [seg(-x, -z, x, -z), seg(x, -z, x, z), seg(x, z, -x, z), seg(-x, z, -x, -z)]
}

export const DEFAULT_SCENE = {
  mode: 'blueprint',
  width: 6, depth: 5, height: 2.8,
  wallColor: '#e8e2d6', floorColor: '#b08968',
  wallFinish: 'matte', floorFinish: 'satin',
  opacity: 1, walls: [], items: [],
}

export function newScene(mode, width, depth) {
  return { ...DEFAULT_SCENE, mode, width, depth, walls: perimeterWalls(width, depth) }
}

// Accepts anything that was ever saved (old rectangles, missing ids/fields) and returns a clean scene
export function normalizeScene(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const scene = { ...DEFAULT_SCENE, ...src }
  scene.walls = (Array.isArray(src.walls) ? src.walls : []).map((w) =>
    w.ax !== undefined ? { ...w, id: w.id ?? uid() } : legacyToSegment(w))
  scene.items = (Array.isArray(src.items) ? src.items : []).map((i) => ({
    x: 0, z: 0, rotation: 0, scale: 1, ...i, id: i.id ?? uid('f'),
  }))
  return scene
}

export const wallGeom = (w) => {
  const dx = w.bx - w.ax
  const dz = w.bz - w.az
  return {
    cx: (w.ax + w.bx) / 2, cz: (w.az + w.bz) / 2,
    length: Math.hypot(dx, dz), angle: Math.atan2(dz, dx),
  }
}

// Rebuild the end points from centre / length / angle (degrees); used by the properties panel
export function withGeom(w, { cx, cz, length, angleDeg }) {
  const g = wallGeom(w)
  const c = cx ?? g.cx
  const z = cz ?? g.cz
  const len = Math.max(0.05, length ?? g.length)
  const a = angleDeg === undefined ? g.angle : (angleDeg * Math.PI) / 180
  const hx = (Math.cos(a) * len) / 2
  const hz = (Math.sin(a) * len) / 2
  return { ...w, ax: c - hx, az: z - hz, bx: c + hx, bz: z + hz }
}

// Turns the stored segments into drawable boxes. Where two walls meet end to end, each is
// lengthened by half of the other's thickness so the outer corner has no notch.
export function resolveWalls(walls, defaults) {
  return walls.map((w) => {
    const g = wallGeom(w)
    const thickness = w.thickness ?? DEFAULT_THICKNESS
    let extA = 0
    let extB = 0
    if (w.join !== false && g.length > 1e-6) {
      for (const o of walls) {
        if (o === w) continue
        const half = (o.thickness ?? DEFAULT_THICKNESS) / 2
        const touches = (x, z) =>
          Math.hypot(x - o.ax, z - o.az) < JOIN_EPS || Math.hypot(x - o.bx, z - o.bz) < JOIN_EPS
        if (touches(w.ax, w.az)) extA = Math.max(extA, half)
        if (touches(w.bx, w.bz)) extB = Math.max(extB, half)
      }
    }
    const ux = g.length > 1e-6 ? (w.bx - w.ax) / g.length : 1
    const uz = g.length > 1e-6 ? (w.bz - w.az) / g.length : 0
    const sx = w.ax - ux * extA
    const sz = w.az - uz * extA
    const ex = w.bx + ux * extB
    const ez = w.bz + uz * extB
    return {
      id: w.id, ax: w.ax, az: w.az, bx: w.bx, bz: w.bz,
      cx: (sx + ex) / 2, cz: (sz + ez) / 2,
      length: Math.hypot(ex - sx, ez - sz), angle: g.angle, thickness,
      height: w.height ?? defaults.height, color: w.color ?? defaults.wallColor,
    }
  })
}

// Grid and end-point snapping. Returns the snapped point and what it snapped to.
export function snapPoint(p, walls, grid, radius = 0.3) {
  let best = null
  let bestDist = radius
  for (const w of walls) {
    for (const [x, z] of [[w.ax, w.az], [w.bx, w.bz]]) {
      const d = Math.hypot(p.x - x, p.z - z)
      if (d < bestDist) {
        bestDist = d
        best = { x, z, kind: 'point' }
      }
    }
  }
  if (best) return best
  if (grid > 0) return { x: Math.round(p.x / grid) * grid, z: Math.round(p.z / grid) * grid, kind: 'grid' }
  return { x: p.x, z: p.z, kind: 'free' }
}

// Shift-drag: keep the length but lock the direction to steps of `stepDeg`
export function lockAngle(start, end, stepDeg = 15, grid = 0) {
  const dx = end.x - start.x
  const dz = end.z - start.z
  let len = Math.hypot(dx, dz)
  if (grid > 0) len = Math.round(len / grid) * grid
  const step = (stepDeg * Math.PI) / 180
  const a = Math.round(Math.atan2(dz, dx) / step) * step
  return { x: start.x + Math.cos(a) * len, z: start.z + Math.sin(a) * len }
}

// The area a walkthrough may use: floor plus every wall, with a small margin
export function sceneBounds(scene, resolved) {
  let minX = -scene.width / 2
  let maxX = scene.width / 2
  let minZ = -scene.depth / 2
  let maxZ = scene.depth / 2
  for (const w of resolved) {
    const reach = Math.abs(Math.cos(w.angle)) * w.length / 2 + Math.abs(Math.sin(w.angle)) * w.thickness / 2
    const reachZ = Math.abs(Math.sin(w.angle)) * w.length / 2 + Math.abs(Math.cos(w.angle)) * w.thickness / 2
    minX = Math.min(minX, w.cx - reach)
    maxX = Math.max(maxX, w.cx + reach)
    minZ = Math.min(minZ, w.cz - reachZ)
    maxZ = Math.max(maxZ, w.cz + reachZ)
  }
  const m = 0.5
  return { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m }
}

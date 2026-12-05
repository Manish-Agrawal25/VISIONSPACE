// 2D collision for the first-person walkthrough (top-down: x and z). Plain JS, testable on its own.
// An obstacle is an oriented rectangle { cx, cz, hx, hz, angle } (half sizes, angle = direction of local x).

export const PLAYER_RADIUS = 0.28

export const wallObstacles = (resolved) =>
  resolved.map((w) => ({ cx: w.cx, cz: w.cz, hx: w.length / 2, hz: w.thickness / 2, angle: w.angle, kind: 'wall' }))

// footprints: Map(itemId -> { hx, hz, height }) measured from the loaded models (unscaled)
export function furnitureObstacles(items, footprints) {
  const out = []
  for (const item of items) {
    const f = footprints.get(item.id)
    if (!f || f.height * item.scale < 0.25) continue // rugs and flat things can be walked over
    out.push({
      cx: item.x, cz: item.z, hx: f.hx * item.scale, hz: f.hz * item.scale,
      angle: -(item.rotation * Math.PI) / 180, kind: 'furniture',
    })
  }
  return out
}

const toLocal = (o, x, z) => {
  const c = Math.cos(o.angle)
  const s = Math.sin(o.angle)
  const dx = x - o.cx
  const dz = z - o.cz
  return [dx * c + dz * s, -dx * s + dz * c]
}
const toWorld = (o, lx, lz) => {
  const c = Math.cos(o.angle)
  const s = Math.sin(o.angle)
  return [o.cx + lx * c - lz * s, o.cz + lx * s + lz * c]
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

// Pushes a circle out of one rectangle. Returns true if it moved.
export function pushOut(pos, radius, o) {
  const [lx, lz] = toLocal(o, pos.x, pos.z)
  const qx = clamp(lx, -o.hx, o.hx)
  const qz = clamp(lz, -o.hz, o.hz)
  let nx = lx - qx
  let nz = lz - qz
  const dist = Math.hypot(nx, nz)
  if (dist >= radius) return false
  let tx
  let tz
  if (dist > 1e-9) {
    tx = qx + (nx / dist) * radius
    tz = qz + (nz / dist) * radius
  } else {
    // centre is inside the rectangle: leave through the nearest side
    const gaps = [o.hx - lx, lx + o.hx, o.hz - lz, lz + o.hz]
    const side = gaps.indexOf(Math.min(...gaps))
    tx = side === 0 ? o.hx + radius : side === 1 ? -o.hx - radius : lx
    tz = side === 2 ? o.hz + radius : side === 3 ? -o.hz - radius : lz
  }
  const [wx, wz] = toWorld(o, tx, tz)
  pos.x = wx
  pos.z = wz
  return true
}

export function resolveCollisions(pos, radius, obstacles, bounds) {
  for (let pass = 0; pass < 4; pass++) {
    let moved = false
    for (const o of obstacles) moved = pushOut(pos, radius, o) || moved
    if (bounds) {
      pos.x = clamp(pos.x, bounds.minX + radius, bounds.maxX - radius)
      pos.z = clamp(pos.z, bounds.minZ + radius, bounds.maxZ - radius)
    }
    if (!moved) break
  }
  return pos
}

export const isFree = (x, z, radius, obstacles) =>
  obstacles.every((o) => {
    const [lx, lz] = toLocal(o, x, z)
    return Math.hypot(lx - clamp(lx, -o.hx, o.hx), lz - clamp(lz, -o.hz, o.hz)) >= radius
  })

// Does a ray from (px, pz) in direction (dx, dz) hit this rectangle?
function rayHits(px, pz, dx, dz, o) {
  const [lx, lz] = toLocal(o, px, pz)
  const c = Math.cos(o.angle)
  const s = Math.sin(o.angle)
  const ldx = dx * c + dz * s
  const ldz = -dx * s + dz * c
  let tmin = 0
  let tmax = Infinity
  for (const [p, d, h] of [[lx, ldx, o.hx], [lz, ldz, o.hz]]) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p) > h) return false
    } else {
      const t1 = (-h - p) / d
      const t2 = (h - p) / d
      tmin = Math.max(tmin, Math.min(t1, t2))
      tmax = Math.min(tmax, Math.max(t1, t2))
      if (tmin > tmax) return false
    }
  }
  return true
}

// Where to start the walkthrough: a free spot that is enclosed by walls (most of 8 directions
// hit a wall), closest to the middle of the floor. Works for L/U shaped and multi-room layouts.
export function findSpawn(obstacles, bounds, radius = PLAYER_RADIUS) {
  const walls = obstacles.filter((o) => o.kind === 'wall')
  const dirs = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)])
  const midX = (bounds.minX + bounds.maxX) / 2
  const midZ = (bounds.minZ + bounds.maxZ) / 2
  let best = null
  for (let x = bounds.minX + 0.5; x <= bounds.maxX - 0.5; x += 0.5) {
    for (let z = bounds.minZ + 0.5; z <= bounds.maxZ - 0.5; z += 0.5) {
      if (!isFree(x, z, radius + 0.15, obstacles)) continue
      const enclosed = dirs.filter(([dx, dz]) => walls.some((o) => rayHits(x, z, dx, dz, o))).length
      const dist = Math.hypot(x - midX, z - midZ)
      const score = enclosed * 100 - dist
      if (!best || score > best.score) best = { x, z, score }
    }
  }
  return best ? { x: best.x, z: best.z } : { x: midX, z: midZ }
}

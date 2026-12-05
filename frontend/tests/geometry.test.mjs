import assert from 'node:assert/strict'
import * as W from '../src/walls.js'
import * as C from '../src/collision.js'
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} !~ ${b}`)

// legacy rectangles -> segments (old projects keep their layout)
const h = W.legacyToSegment({ x: 0, z: -2.5, w: 6.15, d: 0.15 })
near(h.ax, -3.075); near(h.bx, 3.075); near(h.az, -2.5); near(h.thickness, 0.15); assert.equal(h.join, false)
const v = W.legacyToSegment({ x: -3, z: 0, w: 0.15, d: 5.15 })
near(v.az, -2.575); near(v.bz, 2.575); near(v.ax, -3)

// normalizeScene: mixed old/new data, missing ids and fields
const sc = W.normalizeScene({ width: 4, walls: [{ x: 0, z: 0, w: 2, d: 0.1 }, { id: 'a', ax: 0, az: 0, bx: 1, bz: 0 }], items: [{ id: 7, url: '/m.glb' }] })
assert.equal(sc.walls.length, 2); assert.ok(sc.walls.every((w) => w.id)); assert.equal(sc.items[0].scale, 1); assert.equal(sc.depth, 5)
assert.deepEqual(W.normalizeScene(null).walls, [])

// perimeter walls: corners are filled (each wall extended by half thickness) -> outer size = width + t
const scene = W.newScene('manual', 6, 5)
const res = W.resolveWalls(scene.walls, scene)
near(res[0].length, 6.15); near(res[1].length, 5.15); near(res[0].cx, 0); near(res[1].cx, 3)
assert.equal(res[0].height, 2.8)

// T junction: B starts in the middle of A -> neither is extended there; A and C meet end to end -> both extended
const tj = W.resolveWalls([
  { id: 'a', ax: -3, az: 0, bx: 3, bz: 0, thickness: 0.2, join: true },
  { id: 'b', ax: 0, az: 0, bx: 0, bz: 3, thickness: 0.1, join: true },
  { id: 'c', ax: 3, az: 0, bx: 3, bz: 4, thickness: 0.3, join: true }], scene)
near(tj[1].length, 3)                 // no extension at the T
near(tj[0].length, 6 + 0.15)          // A extended at B end by half of C's thickness (0.15)
near(tj[2].length, 4 + 0.1)           // C extended at its start by half of A's thickness (0.1)

// angled wall: geometry matches the segment direction
const diag = W.resolveWalls([{ id: 'd', ax: 0, az: 0, bx: 3, bz: 4, thickness: 0.1, join: false }], scene)[0]
near(diag.length, 5); near(diag.angle, Math.atan2(4, 3)); near(diag.cx, 1.5); near(diag.cz, 2)
// and the three.js box (rotation.y = -angle) puts local +x on the segment direction
const ry = -diag.angle
near(Math.cos(ry), 3 / 5); near(-Math.sin(ry), 4 / 5)   // rotated x axis = (cos ry, 0, -sin ry)

// withGeom round trip
const w0 = { id: 'x', ax: 1, az: 1, bx: 4, bz: 1, thickness: 0.2 }
const g = W.wallGeom(w0); near(g.length, 3); near(g.cx, 2.5)
const w1 = W.withGeom(w0, { length: 5 }); near(W.wallGeom(w1).length, 5); near(W.wallGeom(w1).cx, 2.5)
const w2 = W.withGeom(w0, { angleDeg: 90 }); near(w2.bx - w2.ax, 0); near(Math.abs(w2.bz - w2.az), 3)
const w3 = W.withGeom(w0, { cx: 0, cz: 0 }); near(w3.ax, -1.5); near(w3.bx, 1.5)
const w4 = W.withGeom(w0, { length: 0 }); assert.ok(W.wallGeom(w4).length > 0.0499)

// snapping: end points win over grid; grid rounds; free when grid is 0
const ws = [{ ax: 0, az: 0, bx: 2.13, bz: 0 }]
let sp = W.snapPoint({ x: 2.2, z: 0.1 }, ws, 0.5); assert.equal(sp.kind, 'point'); near(sp.x, 2.13); near(sp.z, 0)
sp = W.snapPoint({ x: 3.3, z: 1.1 }, ws, 0.5); assert.equal(sp.kind, 'grid'); near(sp.x, 3.5); near(sp.z, 1)
sp = W.snapPoint({ x: 3.3, z: 1.1 }, ws, 0); assert.equal(sp.kind, 'free'); near(sp.x, 3.3)
const la = W.lockAngle({ x: 0, z: 0 }, { x: 3, z: 0.3 }, 15, 0.5); near(la.z, 0); near(la.x, 3)   // locks to 0 degrees
const lb = W.lockAngle({ x: 0, z: 0 }, { x: 2, z: 2.1 }, 15, 0); near(Math.atan2(lb.z, lb.x), Math.PI / 4)

// ---------- collision
const room = W.newScene('manual', 6, 5)
const rw = W.resolveWalls(room.walls, room)
const obs = C.wallObstacles(rw)
const bounds = W.sceneBounds(room, rw)
// walking in sub-steps (like the real controller) into each wall never gets through
const walk = (start, dx, dz, dist, obstacles, b) => {
  const q = { ...start }
  const n = Math.ceil(dist / 0.05)
  for (let i = 0; i < n; i++) { q.x += (dx * dist) / n; q.z += (dz * dist) / n; C.resolveCollisions(q, C.PLAYER_RADIUS, obstacles, b) }
  return q
}
let p = walk({ x: 0, z: 0 }, 0, -1, 4, obs, bounds)
near(p.z, -2.5 + 0.075 + C.PLAYER_RADIUS, 1e-3)            // north
p = walk({ x: 0, z: 0 }, 0, 1, 4, obs, bounds); near(p.z, 2.5 - 0.075 - C.PLAYER_RADIUS, 1e-3)   // south
p = walk({ x: 0, z: 0 }, 1, 0, 5, obs, bounds); near(p.x, 3 - 0.075 - C.PLAYER_RADIUS, 1e-3)    // east
p = walk({ x: 0, z: 0 }, -1, 0, 5, obs, bounds); near(p.x, -3 + 0.075 + C.PLAYER_RADIUS, 1e-3)  // west
p = walk({ x: 0, z: 0 }, 0.7071, 0.7071, 9, obs, bounds)                                         // into the SE corner
assert.ok(p.x <= 3 - 0.075 - C.PLAYER_RADIUS + 1e-3 && p.z <= 2.5 - 0.075 - C.PLAYER_RADIUS + 1e-3)
// every position resolved from the outside ends up not inside any wall
for (let i = 0; i < 400; i++) {
  const q = { x: (Math.random() - 0.5) * 6.0, z: (Math.random() - 0.5) * 5.0 }
  C.resolveCollisions(q, C.PLAYER_RADIUS, obs, bounds)
  assert.ok(C.isFree(q.x, q.z, C.PLAYER_RADIUS - 1e-4, obs), 'inside wall ' + JSON.stringify(q))
}
// sliding: moving diagonally into a wall keeps the along-wall motion
p = { x: 0, z: -2.5 + 0.075 + C.PLAYER_RADIUS + 0.001 }
p.x += 0.05; p.z -= 0.05; C.resolveCollisions(p, C.PLAYER_RADIUS, obs, bounds)
near(p.x, 0.05); assert.ok(p.z > -2.5 + 0.075 + C.PLAYER_RADIUS - 1e-3)
// spawn is inside the room and free
const sp0 = C.findSpawn(obs, bounds)
assert.ok(Math.abs(sp0.x) < 2.9 && Math.abs(sp0.z) < 2.4 && C.isFree(sp0.x, sp0.z, C.PLAYER_RADIUS, obs))

// diagonal wall blocks too
const dw = W.resolveWalls([{ id: 'd', ax: -2, az: -2, bx: 2, bz: 2, thickness: 0.2, join: false }], room)
const dobs = C.wallObstacles(dw)
p = { x: 0.5, z: -0.5 }                     // 0.7 from the wall's centre-line
p.x -= 0.5; p.z += 0.5                       // push it onto the wall
C.resolveCollisions(p, C.PLAYER_RADIUS, dobs, null)
const distToLine = Math.abs(p.x - p.z) / Math.SQRT2
assert.ok(distToLine >= 0.1 + C.PLAYER_RADIUS - 1e-6, 'diag dist ' + distToLine)

// player inside a thick obstacle is pushed out the near side
const inside = { x: 0.1, z: 0 }
C.pushOut(inside, 0.3, { cx: 0, cz: 0, hx: 1, hz: 0.5, angle: 0 })
near(inside.x, 0.1); near(inside.z, 0.8)

// furniture: footprint rotated; rugs are skipped
const fp = new Map([[1, { hx: 1, hz: 0.4, height: 0.8 }], [2, { hx: 1, hz: 1, height: 0.02 }]])
const fo = C.furnitureObstacles([{ id: 1, x: 0, z: 0, rotation: 90, scale: 1 }, { id: 2, x: 0, z: 0, rotation: 0, scale: 1 }, { id: 3, x: 0, z: 0, rotation: 0, scale: 1 }], fp)
assert.equal(fo.length, 1)
p = { x: 0.5, z: 0.9 }; C.resolveCollisions(p, 0.28, fo, null)   // 90deg: long side is along z
assert.ok(C.isFree(p.x, p.z, 0.27, fo))
// L-shaped manual room: spawn lands inside it
const L = [[0,0,6,0],[6,0,6,2],[6,2,2,2],[2,2,2,6],[2,6,0,6],[0,6,0,0]].map(([ax,az,bx,bz]) => ({ id: W.uid(), ax, az, bx, bz, thickness: 0.15, join: true }))
const Lr = W.resolveWalls(L, room), Lo = C.wallObstacles(Lr), Lb = W.sceneBounds({ width: 0, depth: 0 }, Lr)
const ls = C.findSpawn(Lo, Lb)
const inL = (ls.x > 0 && ls.x < 6 && ls.z > 0 && ls.z < 2) || (ls.x > 0 && ls.x < 2 && ls.z > 0 && ls.z < 6)
assert.ok(inL, 'L spawn ' + JSON.stringify(ls))
console.log('ALL GEOMETRY + COLLISION TESTS PASSED')

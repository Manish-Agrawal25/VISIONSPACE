import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { PLAYER_RADIUS, findSpawn, furnitureObstacles, resolveCollisions, wallObstacles } from './collision.js'
import { footprints } from './Furniture.jsx'

export const EYE_HEIGHT = 1.65
const WALK = 1.7
const RUN = 3.2

// First-person controller: WASD / arrow keys to move, mouse (pointer lock) to look, Shift to run.
// Movement is applied in small steps and pushed out of walls and furniture after every step,
// so a fast frame can never carry the player through a wall.
export default function Walkthrough({ resolved, items, bounds }) {
  const { camera, gl } = useThree()
  const state = useRef(null)
  const keys = useRef(new Set())
  const obstacles = useMemo(
    () => [...wallObstacles(resolved), ...furnitureObstacles(items, footprints)],
    [resolved, items],
  )
  const live = useRef({ obstacles, bounds })
  live.current = { obstacles, bounds }

  useEffect(() => {
    const spawn = findSpawn(live.current.obstacles, live.current.bounds)
    state.current = { x: spawn.x, z: spawn.z, yaw: 0, pitch: 0, vx: 0, vz: 0 }
    camera.rotation.order = 'YXZ'

    const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']
    const down = (e) => {
      keys.current.add(e.code)
      if (GAME_KEYS.includes(e.code)) e.preventDefault()
    }
    const up = (e) => keys.current.delete(e.code)
    const look = (e) => {
      const s = state.current
      if (!s || document.pointerLockElement !== gl.domElement) return
      s.yaw -= e.movementX * 0.0022
      s.pitch = Math.max(-1.45, Math.min(1.45, s.pitch - e.movementY * 0.0022))
    }
    const clear = () => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    document.addEventListener('mousemove', look)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
      document.removeEventListener('mousemove', look)
      camera.rotation.order = 'XYZ'
    }
  }, [camera, gl])

  useFrame((_, delta) => {
    const s = state.current
    if (!s) return
    const dt = Math.min(delta, 0.05)
    const k = keys.current
    const locked = document.pointerLockElement === gl.domElement
    let forward = 0
    let strafe = 0
    if (locked) {
      forward = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0)
      strafe = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0)
    }
    const speed = k.has('ShiftLeft') || k.has('ShiftRight') ? RUN : WALK
    const sin = Math.sin(s.yaw)
    const cos = Math.cos(s.yaw)
    let dx = -sin * forward + cos * strafe
    let dz = -cos * forward - sin * strafe
    const len = Math.hypot(dx, dz)
    if (len > 1) { dx /= len; dz /= len }

    const ease = 1 - Math.exp(-14 * dt) // smooth start and stop
    s.vx += (dx * speed - s.vx) * ease
    s.vz += (dz * speed - s.vz) * ease

    const { obstacles: obs, bounds: box } = live.current
    const pos = { x: s.x, z: s.z }
    const steps = Math.max(1, Math.ceil((Math.hypot(s.vx, s.vz) * dt) / 0.08))
    for (let i = 0; i < steps; i++) {
      pos.x += (s.vx * dt) / steps
      pos.z += (s.vz * dt) / steps
      resolveCollisions(pos, PLAYER_RADIUS, obs, box)
    }
    if (dt > 1e-4) { // keep only the motion that actually happened, so walls slide instead of sticking
      s.vx = (pos.x - s.x) / dt
      s.vz = (pos.z - s.z) / dt
    }
    s.x = pos.x
    s.z = pos.z
    camera.position.set(s.x, EYE_HEIGHT, s.z)
    camera.rotation.set(s.pitch, s.yaw, 0)
  })

  return null
}

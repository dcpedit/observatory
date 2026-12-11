// Small math shared by the map's logic (main.js) and its scenery (scene.js).
export const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
export const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
export const gauss = r => { let u = 0, v = 0; while (!u) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2831853 * v) }
export const lerp = (a, b, t) => a + (b - a) * t
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const len = a => Math.hypot(a[0], a[1], a[2])
export const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export function hsl(h, s, l) { const f = n => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }; return [f(0), f(8), f(4)] }
// size while growing: a little past full, then it settles
export const swell = g => { const t = Math.min(1, g) - 1; return Math.max(0, 1 + 2.7 * t * t * t + 1.7 * t * t) }
// a galaxy lies in its own plane: a point in that plane, turned into the world
export function tilt(c, v) {
  const cz = Math.cos(c.tiltZ), sz = Math.sin(c.tiltZ), cx = Math.cos(c.tiltX), sx = Math.sin(c.tiltX)
  const x = v[0] * cz - v[1] * sz, y = v[0] * sz + v[1] * cz
  return [x, y * cx - v[2] * sx, y * sx + v[2] * cx]
}

// What kind of world a prompt is, from the work it set off. Nothing but an answer: a bare rock. A few
// calls: a small world (sea, desert or ice, by its name). A lot of work: a gas giant. A call that
// failed leaves it scorched. The more work, the bigger the world.
export function planetOf(p) {
  const work = (p.calls || 0) + 3 * (p.agents || 0)
  const type = p.failed ? 5 : work === 0 ? 0 : work >= 18 ? 4 : 1 + (hash(p.id) % 3)
  return { type, radius: .04 + .045 * Math.min(1, Math.log2(1 + work) / 6), moons: Math.min(4, p.agents || 0) }
}

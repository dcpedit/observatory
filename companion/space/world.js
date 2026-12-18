import { hash, rng, lerp, norm, sub, cross, dot, len, planetOf, swell } from './util.js'

// A prompt's spring displacement is its position relative to its star.
// At birth it can still be at the origin, so use its intended orbit then.
export function sunlight(p) {
  const offset = len(p.rel) > 1e-8 ? p.rel : p.home
  return norm([-offset[0], -offset[1], -offset[2]])
}

// Keep the cinematic sweep on the same side of the star-planet line.
// Its sideways travel goes to zero when looking directly along that line.
export function orbitSweep(p, yaw) {
  const [x, , z] = sunlight(p)
  return .48 * Math.abs(x * Math.cos(yaw) - z * Math.sin(yaw))
}

// Indices are shared with PLANET_FS. Each palette supplies lowlands, highlands,
// an accent and the atmosphere. Material colours are converted to linear light.
const families = [
  ['Barren', ['373643 959399 d3b896 b3c9ed', '39252a ac7356 e4bf97 ffb779', '283749 7b939e dae2ec a1daff']],
  ['Terrestrial', ['09488a 31825a c5a46e 69b4ff', '053e66 86a443 ddca91 59dcff', '142d61 147769 98cb77 818fff']],
  ['Desert', ['712e23 f39451 ffe1a0 ffa771', '844825 e3bd78 fff5da f8cc92', '482434 c96648 f3c099 ff927e']],
  ['Frozen', ['174b75 9edff3 f5ffff 70d6ff', '323065 b8bcff f7ecff b99cff', '11646c 80ddcd edffff 80ffed']],
  ['Gas giant', ['793525 f4cc91 fff0cb ffbe8c', '153380 68affd d4eeff 5c9bff', '471975 cc81ed ffbfdd cb89ff', '0e576a 70dcc8 e4ffe5 55f7ee']],
  ['Volcanic', ['140f19 54404a ff7329 ff6942', '131627 554257 ffb54a f49778', '17121b 674142 ff541d ff8475']],
  ['Oceanic', ['031752 08b3ca bce681 56caff', '151048 2562bc a3ffe7 7e98ff', '04244b 11c992 f8db96 6fffd4']],
  ['Exotic', ['251050 9c46cc 47ffdc b675ff', '092646 35ad97 ff7adc 58efd7', '43175b df6395 87edff f790e9']],
]

// No time, transcript content, activity counts or array index enter the seed.
// Keep independent streams so new weather features don't reshuffle the geology.
export function worldFor(sessionId, promptId) {
  const key = JSON.stringify([sessionId, promptId])
  const terrain = rng(hash('terrain:' + key)), weather = rng(hash('weather:' + key))
  const colour = rng(hash('colour:' + key)), orbit = rng(hash('orbit:' + key))
  const rotation = rng(hash('rotation:' + key))
  const type = Math.floor(terrain() * families.length)
  const [name, palettes] = families[type]
  const palette = palettes[Math.floor(colour() * palettes.length)]
  const tint = [colour(), colour(), colour()].map(v => .78 + .44 * v)
  const colors = palette.split(' ').map(hex => hex.match(/../g).map((v, i) =>
    Math.min(1, (parseInt(v, 16) / 255) ** 2.2 * tint[i])))
  const [low, high, accent, atmosphere] = colors
  const clouds = [0, .85, .16, .34, 0, .19, .95, .55][type]
  const density = [0, 1, .54, .58, 1.3, .48, 1, .95][type]
  return {
    spin: (rotation() < .5 ? -1 : 1) * (.003 + .004 * rotation()),
    key, name, type, low, high, accent, atmosphere,
    offset: [terrain() * 80, terrain() * 80, terrain() * 80],
    frequency: lerp(1.8, 4.8, terrain()),
    sea: lerp(.44, .56, terrain()) + (type === 6 ? .126 : 0),
    ice: lerp(.68, 1.07, weather()),
    cloud: clouds * lerp(.35, 1, weather()),
    drift: lerp(.004, .023, weather()),
    density: density * lerp(.64, 1.14, weather()),
    tilt: lerp(-.68, .68, orbit()),
    rings: orbit() < (type === 4 ? .92 : .16),
    ringWidth: lerp(.25, 1, orbit()),
    ringPhase: orbit() * 100,
    ringColor: high.map((v, i) => lerp(v, accent[i], .35)),
  }
}

export function fractureStrength(call, replayTime) {
  if (call.status !== 'error') return 0
  if (replayTime == null) return 1
  return Math.max(0, Math.min(1, (replayTime - call.finish) / .42))
}

export const PLANET_R = .5, S_STEP = .12, GROUND = PLANET_R * 1.006

// The globe, its rings and its cities use the same physical radius at all
// altitudes. Frame a newborn at its mature size while it grows into view.
export const orbitUnit = p => (p.rad ?? planetOf(p).radius) / PLANET_R
export const planetRadius = p => PLANET_R * orbitUnit(p) * swell(p.grow) * Math.min(1, p.grow * 2)

const LAT0 = .4, LAP_DROP = .24, LAT_MIN = -1.15 // the route starts in the north and drops a band lower with every lap
const onSphere = (r, th, lat) => [r * Math.cos(lat) * Math.cos(th), r * Math.sin(lat), r * Math.cos(lat) * Math.sin(th)]
// the stops along the route, first to last: [place, the way the route runs there, how far round the globe]
function route(n) {
  const out = []
  let th = 0, lat = LAT0
  for (let i = 0; i < n; i++) {
    const bend = .09 * Math.sin(th * 3.2) + .036 * Math.sin(th * 6.5)
    out.push([onSphere(GROUND, th, lat + bend), [-Math.sin(th), 0, Math.cos(th)], th])
    const d = S_STEP / (GROUND * Math.cos(lat))
    th += d
    if (lat > LAT_MIN) lat -= LAP_DROP * d / 6.2831853
  }
  return out
}
// One layout for ground lights, agent paths and fractures. A failed agent
// call projects straight down from the aurora onto the planet below.
export function callSites(events) {
  const sites = new Map(), main = []
  const ordered = events.slice().sort((a, b) => a.startedAt - b.startedAt)
  for (const call of ordered) sites.set(call.id, { call, kids: [] })
  for (const site of sites.values()) {
    site.parent = sites.get(site.call.parent)
    if (site.parent) site.parent.kids.push(site)
    else main.push(site)
  }
  const stops = route(main.length + 1)
  main.forEach((site, i) => {
    const [home, fly, longitude] = stops[i]
    Object.assign(site, { home, fly, longitude })
    site.index = i
    site.k = main.length - 1 - i
    site.prev = main[i - 1]?.call
    site.depth = 0
  })
  // Walk parents before children even if their transcript timestamps tie.
  const queue = main.slice()
  // Alternate sibling branches locally. A new agent on the main route
  // must never flip an older nested branch and its fractures to the other side.
  const sides = new Map()
  for (const site of queue) {
    if (!site.kids.length) continue
    const u = norm(site.home), r = len(site.home) + .085
    const side = sides.get(site.parent) ?? 0
    sides.set(site.parent, side + 1)
    const lean = (side % 2 ? -1 : 1) * (.62 + ((hash(site.call.id) % 100) / 100 - .5) * .3)
    const f = norm(sub(site.fly, u.map(v => v * dot(site.fly, u)))), w = cross(u, f)
    const d = f.map((v, i) => v * Math.cos(lean) + w[i] * Math.sin(lean))
    site.kids.forEach((child, j) => {
      child.k = site.kids.length - 1 - j
      child.prev = j ? site.kids[j - 1].call : site.call
      child.depth = site.depth + 1
      child.index = j
      const a = .23 + j * .145, ca = Math.cos(a), sa = Math.sin(a)
      const altitude = r + .045 * Math.sin(j * .48)
      child.home = u.map((v, i) => (v * ca + d[i] * sa) * altitude)
      child.fly = d.map((v, i) => v * ca - u[i] * sa)
      queue.push(child)
    })
  }
  const scars = ordered.filter(t => t.status === 'error').map(call => ({
    call, normal: norm(sites.get(call.id).home), seed: rng(hash(call.id))() * 100,
  }))
  return { ordered, scars, sites, nextIndex: main.length, next: stops[main.length], last: main.at(-1)?.longitude ?? 0 }
}

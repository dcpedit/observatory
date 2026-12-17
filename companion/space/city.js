import { cross, hash, len, norm, rng, sub } from './util.js'
import { GROUND } from './world.js'

// The next site is known before the tool ID exists. Seed by route position
// so the preview, recorded call and replay all have the same street plan.
export function cityAt(key, index, home, fly) {
  const random = rng(hash(key + ':' + index)), side = norm(cross(home, fly))
  const streets = []
  const blocks = rng(hash(key + ':blocks:' + index))
  const surface = (x, y) => norm(home.map((v, a) => v + x * fly[a] + y * side[a])).map(v => v * GROUND)
  function grow(from, x, y, angle, count, delay, phase, trunk) {
    for (let i = 0; i < count; i++) {
      angle += (random() - .5) * .76
      const step = (.007 + random() * .005) * (trunk ? 1 : .74)
      x += Math.cos(angle) * step
      y += Math.sin(angle) * step
      const to = surface(x, y)
      const arrival = delay + .21 + random() * .26
      streets.push({ from, to, delay, arrival, phase, brightness: .45 + random() * .55 })
      // Short side streets put clusters of windows around some junctions.
      // Use a separate stream so adding detail never moves the main roads.
      if (blocks() < .34) {
        const heading = angle + (blocks() < .5 ? 1.57 : -1.57)
        for (let j = 0; j < 3; j++) {
          const a = heading + (j - 1) * .84, r = .003 + blocks() * .003
          const end = surface(x + Math.cos(a) * r, y + Math.sin(a) * r)
          streets.push({ from: to, to: end, delay: arrival, arrival: arrival + .12 + blocks() * .34, phase, brightness: .18 + blocks() * .24 })
        }
      }
      from = to
      delay = arrival
      if (trunk && (i === 1 || i === 3)) {
        const fork = angle + (random() < .5 ? -1 : 1) * (.65 + random() * .78)
        grow(to, x, y, fork, 2 + Math.floor(random() * 3), arrival, phase, false)
      }
    }
  }
  const bearing = random() * Math.PI * 2, arms = 4 + Math.floor(random() * 3)
  for (let i = 0; i < arms; i++) {
    const angle = bearing + (i + random() * .45) * Math.PI * 2 / arms
    grow(home, 0, 0, angle, 4 + Math.floor(random() * 3), random() * .55, random() * 6.28, true)
  }
  return { index, home, streets }
}

// A few lanes and warm windows for a passing note. The capital keeps
// the preview's streets and adds a dense core and satellite neighborhoods.
export function settlement(key, index, home, fly, kind, preview) {
  const base = preview ?? cityAt(key, index, home, fly)
  if (kind === 'city') return { ...base, kind }
  if (kind === 'village') {
    const streets = base.streets.filter(s => len(sub(s.to, home)) < .022).slice(0, 15)
    return { index, home, streets, kind }
  }
  const streets = base.streets.slice(), side = norm(cross(home, fly))
  const random = rng(hash(key + ':capital:' + index))
  const surface = (x, y) => norm(home.map((v, a) => v + x * fly[a] + y * side[a])).map(v => v * GROUND)
  const lane = (from, to, delay, brightness) => {
    streets.push({ from, to, district: true, delay, arrival: delay + .16, phase: random() * 6.28, brightness })
    return to
  }
  // Staggered blocks of windows, with each district on its own bearing.
  function district(x, y, bearing, size, delay) {
    const c = Math.cos(bearing), s = Math.sin(bearing)
    for (let row = -size; row <= size; row++) {
      const w = size - Math.floor(Math.abs(row) * .5)
      const across = row * .005, shift = random() * .004
      let prev
      for (let j = -w; j <= w; j++) {
        const along = j * .005 + shift
        const point = surface(x + along*c - across*s, y + along*s + across*c)
        if (prev) lane(prev, point, delay + .08 * (j+w) + .04 * Math.abs(row), .25 + .45 * random())
        prev = point
      }
    }
  }
  district(0, 0, random() * Math.PI, 4, 0)
  const axis = random() * Math.PI
  for (let i = 0; i < 6; i++) {
    const a = axis + (i + .36 * random()) * Math.PI / 3
    const length = .058 + .022 * random()
    let prev = home, x, y
    for (let j = 1; j <= 9; j++) {
      const angle = a + .15 * Math.sin(j * .55 + i)
      x = Math.cos(angle) * length * j / 9
      y = Math.sin(angle) * length * j / 9
      prev = lane(prev, surface(x, y), j * .17, .55)
    }
    district(x, y, a, 2, 1.7 + .24 * i)
  }
  return { index, home, streets, kind }
}

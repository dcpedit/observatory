import { cross, hash, norm, rng } from './util.js'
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

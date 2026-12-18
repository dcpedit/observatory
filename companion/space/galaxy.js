// Radii are fractions of the luminous disk. The gas, field stars and selectable
// sessions share a profile in the project's local XZ plane.
import { rng, hash, cross, dot, len, sub, tilt } from './util.js'

export function galaxyFor(seed) {
  const random = rng(seed ^ 0x51ed77)
  const pick = random()
  const kind = pick < .12 ? 'elliptical' : pick < .33 ? 'spiral' : pick < .51 ? 'flocculent'
    : pick < .66 ? 'ringed' : pick < .86 ? 'grand-design' : 'spiral'
  const smooth = kind === 'elliptical' || kind === 'ringed'
  const arms = smooth ? 0 : kind === 'grand-design' ? 2 : kind === 'flocculent' ? 5 : 2 + Math.floor(random() * 3)
  const twist = (random() < .5 ? -1 : 1) * (1.65 + random() * 3.1) * Math.sqrt(2 / (arms || 2))
  const phase = random() * Math.PI * 2, offset = random() * 64
  // Only the last five percentage points of the grand-design range have a bar.
  const bar = kind === 'grand-design' && pick >= .81 ? .28 + .1 * random() : 0
  return { kind, arms, twist, bar, phase, offset }
}

export function armAngle(g, radius, arm) {
  if (!g.arms) return g.phase
  return g.phase + g.twist * Math.log(1 + 3 * Math.max(0, radius - g.bar)) + arm * Math.PI * 2 / g.arms
}

export function sessionSites(g, ids) {
  const sites = []
  for (const [rank, id] of ids.entries()) {
    const random = rng(hash(id))
    const radius = Math.sqrt(.045 + .54 * rank / Math.max(1, ids.length - 1))
    // Keep radial ordering while making room across the width of each arm.
    let best, clearance = -1
    for (let i = 0; i < 12; i++) {
      const angle = g.arms
        ? armAngle(g, radius, rank % g.arms) + (random() - .5) * .44 / (radius + .18)
        : random() * Math.PI * 2
      const candidate = [radius * Math.cos(angle), (random() - .5) * .05, radius * Math.sin(angle)]
      const gap = Math.min(.145, ...sites.map(p => len(sub(p, candidate))))
      if (gap > clearance) { best = candidate; clearance = gap }
      if (gap >= .145) break
    }
    sites.push(best)
  }
  return sites
}

// Look across the inclined disk, keeping the camera on the same bearing.
export function galaxyPitch(c, yaw) {
  const [x, y, z] = tilt(c, [0, 1, 0])
  const forward = x * Math.sin(yaw) + z * Math.cos(yaw)
  return Math.min(1.4, Math.asin(.69 / Math.hypot(y, forward)) - Math.atan2(forward, y))
}

export const overviewYaw = .6, overviewPitch = .54

// Projects can be far apart in depth but land on the same pixel. Separate
// the opening group in the camera plane, retaining its original depth.
export function frameProjects(clusters, aspect) {
  const hot = clusters.filter(c => c.hot)
  const frame = hot.length >= 5 ? hot : clusters.slice().sort((a, b) => len(a.home) - len(b.home)).slice(0, 6)
  const distance = Math.max(150, ...frame.map(c => (len(c.home) + c.gR) * 1.86))
  const right = [Math.cos(overviewYaw), 0, -Math.sin(overviewYaw)]
  const forward = [Math.sin(overviewYaw) * Math.cos(overviewPitch), Math.sin(overviewPitch), Math.cos(overviewYaw) * Math.cos(overviewPitch)]
  const up = cross(forward, right)
  const width = Math.min(1.85, Math.max(1, aspect * .67))
  const disks = frame.map(c => {
    const scale = distance / (distance - dot(c.home, forward))
    const x = dot(c.home, right) * scale, y = dot(c.home, up) * scale
    return { c, scale, x: x * width, y, startX: x, startY: y, radius: c.gR * scale }
  })
  for (let pass = 0; pass < 24; pass++) {
    for (let i = 0; i < disks.length; i++) for (let j = 0; j < i; j++) {
      const a = disks[i], b = disks[j]
      const dx = a.x - b.x || .001, dy = (a.y - b.y) * 1.12
      const d = Math.hypot(dx, dy), limit = (a.radius + b.radius) * 1.42
      if (d >= limit) continue
      const k = (limit / d - 1) / 2
      a.x += dx * k; b.x -= dx * k
      a.y += dy * k / 1.12; b.y -= dy * k / 1.12
    }
  }
  let fit = distance
  for (const { c, scale, x, y, startX, startY, radius } of disks) {
    for (let i = 0; i < 3; i++) c.home[i] += ((x - startX) * right[i] + (y - startY) * up[i]) / scale
    const extent = Math.max(Math.abs(y) + .83 * radius, (Math.abs(x) + radius) / aspect)
    fit = Math.max(fit, distance + (extent * 2.45 - distance) / scale)
  }
  // Older projects should not influence the zoom. Place them around the
  // opening group at the final perspective, moving only the older neighbour.
  const placed = []
  const primary = new Set(frame)
  for (const c of [...frame, ...clusters.filter(c => !primary.has(c))]) {
    c.inFrame = primary.has(c)
    const depth = fit - dot(c.home, forward)
    if (depth <= c.gR) continue
    const scale = fit / depth, radius = c.gR * scale
    const x = dot(c.home, right) * scale, y = dot(c.home, up) * scale
    let dx = 0, dy = 0
    if (!c.inFrame) {
      // Search outwards in a golden-angle spiral, including the original site.
      for (let i = 1; i <= 400; i++) {
        if (placed.every(p => Math.hypot(x + dx - p.x, y + dy - p.y) >= 1.28 * (radius + p.radius))) break
        if (i === 400) {
          // Even a tiny project surrounded by large ones can clear the outer edge.
          dx = Math.max(...placed.map(p => p.x + 1.28 * (radius + p.radius))) - x
          dy = 0
          break
        }
        const step = radius * (.45 * Math.sqrt(i) + .015 * i)
        dx = step * Math.cos(i * 2.39996)
        dy = step * Math.sin(i * 2.39996)
      }
      for (let i = 0; i < 3; i++) c.home[i] += (dx * right[i] + dy * up[i]) / scale
    }
    placed.push({ x: x + dx, y: y + dy, radius })
  }
  return fit
}

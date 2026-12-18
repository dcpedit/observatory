import test from 'node:test'
import assert from 'node:assert/strict'
import { galaxyFor, sessionSites, armAngle, frameProjects, galaxyPitch, overviewYaw, overviewPitch } from '../companion/space/galaxy.js'
import { dot, tilt, hash } from '../companion/space/util.js'

test('a project retains its profile and session positions across reloads', () => {
  const seed = hash('/projects/map'), g = galaxyFor(seed)
  const ids = Array.from({ length: 60 }, (_, i) => 'session-' + i)
  assert.notDeepEqual(g, galaxyFor(hash('/projects/editor')))
  assert.deepEqual(sessionSites(g, ids), sessionSites(galaxyFor(seed), ids))
  assert.deepEqual(sessionSites(g, []), [])
  assert.deepEqual(sessionSites(g, ids.slice(0, 1)), sessionSites(g, ids).slice(0, 1))
})

test('stars stay clear of the nucleus and follow arms where present', () => {
  const ids = Array.from({ length: 60 }, (_, i) => String(i))
  for (let seed = 1; seed <= 24; seed++) {
    const g = galaxyFor(seed)
    let previous = .2
    for (const [i, [x, y, z]] of sessionSites(g, ids).entries()) {
      const r = Math.hypot(x, z)
      assert.ok(r > previous && r < .8 && Math.abs(y) < .03)
      if (g.arms) {
        const a = armAngle(g, r, i % g.arms)
        assert.ok(Math.cos(Math.atan2(z, x) - a) >= Math.cos(.22 / (r + .18)))
      }
      previous = r
    }
  }
})

const eye = (yaw, pitch) => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]

test('entry camera accounts for project inclination and orbit bearing', () => {
  for (const tiltX of [-.45, 0, .45]) for (const tiltZ of [-.45, 0, .45]) {
    const c = { tiltX, tiltZ }
    for (let yaw = 0; yaw < 6.3; yaw += .3) {
      const dir = eye(yaw, galaxyPitch(c, yaw))
      assert.ok(Math.abs(dot(dir, tilt(c, [0, 1, 0])) - .69) < .001)
    }
  }
})

test('opening layout separates projects along the same sightline without changing depth', () => {
  const dir = eye(overviewYaw, overviewPitch)
  const disks = [-60, 60].map(depth => ({ hot: true, home: dir.map(v => v * depth), gR: 40 }))
  const distance = frameProjects(disks, 3)
  const projected = disks.map(({ home }, i) => {
    const depth = dot(home, dir)
    assert.ok(Math.abs(depth - (i ? 60 : -60)) < 1e-6)
    return dot(home, [Math.cos(overviewYaw), 0, -Math.sin(overviewYaw)]) * distance / (distance - depth)
  })
  assert.ok(Math.abs(projected[0] - projected[1]) > 70)
})

test('unbarred spirals curve into the core across seeded profiles', () => {
  const kinds = new Set()
  for (let seed = 0; seed < 128; seed++) {
    const g = galaxyFor(seed)
    kinds.add(g.kind)
    assert.equal(g.arms === 0, ['elliptical', 'ringed'].includes(g.kind))
    if (g.kind === 'grand-design') assert.equal(g.arms, 2)
    if (g.arms && !g.bar) assert.notEqual(armAngle(g, .05, 0), armAngle(g, .2, 0))
  }
  assert.equal(kinds.size, 5)
})

test('bars are rare and their two arms wind out from the tips', () => {
  let count = 0
  for (let i = 0; i < 10000; i++) {
    const g = galaxyFor(hash('/projects/' + i))
    if (!g.bar) continue
    count++
    assert.equal(g.arms, 2)
    assert.equal(armAngle(g, g.bar, 0), g.phase)
    assert.notEqual(armAngle(g, g.bar + .1, 0), g.phase)
  }
  assert.ok(count > 400 && count < 600)
})

test('older galaxies clear the opening group without changing its zoom', () => {
  const group = () => Array.from({ length: 5 }, (_, i) => ({ hot: true, home: [(i - 2) * 60, 0, 0], gR: 18 }))
  const dir = eye(overviewYaw, overviewPitch)
  const disks = group().concat([-80, -40, 40].map(depth => ({ home: dir.map(v => v * depth), gR: 20 })))
  const distance = frameProjects(disks, 2)
  assert.equal(distance, frameProjects(group(), 2))
  const projected = disks.map(({ home, gR }) => {
    const z = dot(home, dir), scale = distance / (distance - z)
    return { pos: home.map((v, i) => (v - dir[i] * z) * scale), radius: gR * scale }
  })
  for (const [i, a] of projected.entries()) for (const b of projected.slice(0, i)) {
    assert.ok(Math.hypot(...a.pos.map((v, k) => v - b.pos[k])) > a.radius + b.radius)
  }
})

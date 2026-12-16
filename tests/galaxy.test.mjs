import test from 'node:test'
import assert from 'node:assert/strict'
import { galaxyFor, sessionSites, armAngle, frameProjects, galaxyPitch, overviewYaw, overviewPitch } from '../companion/space/galaxy.js'
import { dot, tilt, hash } from '../companion/space/util.js'

test('a project retains its spiral and session positions across reloads', () => {
  const seed = hash('/projects/map'), g = galaxyFor(seed)
  const ids = Array.from({ length: 60 }, (_, i) => 'session-' + i)
  assert.notDeepEqual(g, galaxyFor(hash('/projects/editor')))
  assert.deepEqual(sessionSites(g, ids), sessionSites(galaxyFor(seed), ids))
  assert.deepEqual(sessionSites(g, []), [])
  assert.deepEqual(sessionSites(g, ids.slice(0, 1)), sessionSites(g, ids).slice(0, 1))
})

test('stars wind outward along the same arms as the gas, clear of the nucleus', () => {
  const ids = Array.from({ length: 60 }, (_, i) => String(i))
  for (let seed = 1; seed <= 24; seed++) {
    const g = galaxyFor(seed)
    let previous = .2
    for (const [i, [x, y, z]] of sessionSites(g, ids).entries()) {
      const r = Math.hypot(x, z), a = armAngle(g, r, i % g.arms)
      assert.ok(r > previous && r < .8 && Math.abs(y) < .03)
      assert.ok(Math.cos(Math.atan2(z, x) - a) >= Math.cos(.22 / (r + .18)))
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

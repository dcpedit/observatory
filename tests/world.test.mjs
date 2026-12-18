import test from 'node:test'
import assert from 'node:assert/strict'
import { sunlight, orbitSweep, worldFor, callSites, fractureStrength, PLANET_R } from '../companion/space/world.js'
import { planetOf, len, norm } from '../companion/space/util.js'

test('identity is reproducible independently of creation order and activity', () => {
  const world = worldFor('session', 'prompt')
  const another = worldFor('other', 'prompt')
  assert.notDeepEqual(another.offset, world.offset)
  assert.deepEqual(worldFor('session', 'prompt'), world)
  const p = { id: 'prompt', world, calls: 2 }
  const start = planetOf(p)
  p.failed = 1
  assert.deepEqual(planetOf(p), start)
  p.calls = 35
  p.agents = 2
  assert.ok(planetOf(p).radius > start.radius)
  assert.equal(planetOf(p).moons, 2)
  assert.deepEqual(p.world, worldFor('session', 'prompt'))
})

test('all eight families occur and terrain is not restricted to 1000 seeds', () => {
  const sample = Array.from({ length: 2048 }, (_, i) => worldFor('session', 'p' + i))
  assert.equal(new Set(sample.map(w => w.name)).size, 8)
  assert.equal(new Set(sample.map(w => w.offset.join(','))).size, sample.length)
  for (const w of sample) {
    assert.ok(w.ringWidth > 0 && w.ringWidth <= 1)
    assert.ok(w.cloud >= 0 && w.cloud <= 1)
    assert.ok(w.density >= 0)
    assert.ok([...w.low, ...w.high, ...w.accent, ...w.atmosphere].every(c => c >= 0 && c <= 1))
  }
})

test('only failures scar the surface, directly under the corresponding light or nested agent call', () => {
  const events = [
    { id: 'ground', startedAt: 1, status: 'error' },
    { id: 'child', parent: 'sub', startedAt: 2, status: 'error' },
    { id: 'agent', startedAt: 2, status: 'done' },
    { id: 'sub', parent: 'agent', startedAt: 2, status: 'done' },
  ]
  const { scars, sites } = callSites(events)
  assert.deepEqual(scars.map(s => s.call.id), ['ground', 'child'])
  assert.equal(sites.get('child').depth, 2)
  assert.ok(len(sites.get('child').home) > PLANET_R)
  for (const scar of scars) assert.deepEqual(scar.normal, norm(sites.get(scar.call.id).home))
  const more = [{ id: 'more', startedAt: 3 }, { id: 'later', parent: 'more', startedAt: 4 }]
  assert.deepEqual(callSites([...events, ...more]).scars, scars)
})

test('a fracture appears only after failure and disappears on rewind', () => {
  const t = { status: 'error', finish: 4 }
  assert.equal(fractureStrength(t, 3), 0)
  assert.ok(fractureStrength(t, 4.2) > 0 && fractureStrength(t, 4.2) < 1)
  assert.equal(fractureStrength(t, 5), 1)
  assert.equal(fractureStrength(t, 0), 0)
  assert.equal(fractureStrength(t), 1)
  assert.equal(fractureStrength({ ...t, status: 'done' }, 5), 0)
})

test('illumination follows the actual orbit, including a newborn prompt at its star', () => {
  const p = { rel: [0, 0, 0], home: [3, 0, -4] }
  const initial = sunlight(p)
  assert.ok(Math.abs(initial[0] + .6) < 1e-10 && Math.abs(initial[2] - .8) < 1e-10)
  p.rel = [-4, 0, 3]
  const direction = sunlight(p)
  assert.ok(Math.abs(direction[0] - .8) < 1e-10 && Math.abs(direction[2] + .6) < 1e-10)
})

test('the automatic camera sweep never carries the sun across the globe', () => {
  const p = { rel: [1, 0, 0] }
  for (let i = 0; i < 360; i++) {
    const yaw = i * Math.PI / 180
    const sweep = orbitSweep(p, yaw)
    assert.ok(sweep >= 0 && sweep <= .48)
    assert.ok(Math.cos(yaw) * Math.cos(yaw - sweep) >= -1e-12)
  }
})

test('worlds rotate slowly in both directions', () => {
  const speeds = Array.from({ length: 64 }, (_, i) => worldFor('session', i).spin)
  assert.ok(speeds.every(v => Math.abs(v) >= .003 && Math.abs(v) <= .007))
  assert.ok(Math.min(...speeds) < 0 && Math.max(...speeds) > 0)
})

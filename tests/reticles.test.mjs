import test from 'node:test'
import assert from 'node:assert/strict'
import { advance, signal } from '../companion/space/reticles.js'

test('one light per running session, including projects also awaiting input', () => {
  const body = { type: 'cluster' }
  const s = advance(body, 0, 3, true)
  assert.equal(s.waiting, true)
  assert.equal(s.lights.length, 3)
  assert.deepEqual(s.lights.map(l => l.offset), [0, 2 * Math.PI / 3, 4 * Math.PI / 3])
  advance(body, 100, 2, true)
  assert.ok(s.lights[2].alpha < 1 && s.lights[2].alpha > 0)
  for (let t = 200; t <= 700; t += 100) advance(body, t, 2, true)
  assert.equal(s.lights.length, 2)
})

test('only a transition out of activity creates a short completion effect', () => {
  const body = {}
  assert.equal(advance(body, 0, 0), null)
  advance(body, 50, 1)
  assert.equal(advance(body, 80, 0, false, true).failed, true)
  assert.equal(advance(body, 100, 0).finish, 100)
  assert.equal(advance(body, 700, 0), null)
  assert.equal(advance(body, 710, 0), null)
})

test('a tool burst accelerates the sweep without restarting a pulse in flight', () => {
  const body = {}
  advance(body, 0, 1)
  const slow = advance(body, 100, 1, false, false, true).angle
  const normal = advance(body, 200, 1).angle - slow
  signal(body, 210); signal(body, 270)
  assert.equal(body.signalAt, 210)
  const boosted = advance(body, 300, 1).angle - slow - normal
  assert.ok(boosted > normal && normal > slow)
  assert.equal(advance(body, 1700, 1).boost, 0)
})

test('reduced motion keeps a static status and skips the completion flash', () => {
  const body = {}
  signal(body, 20)
  const step = (t, count) => advance(body, t, count, false, false, false, true)
  assert.equal(step(100, 1).angle, step(200, 1).angle)
  assert.equal(body.tracker.boost, 0)
  assert.equal(step(300, 0), null)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { labelOrder, labelSide, clearSlot } from '../companion/space/labels.js'

const order = level => labelOrder(level, o => o.priority ?? 3, o => !!o.retained)

test('recent activity displaces older visible captions across map levels', () => {
  const old = { project: { lastAt: 1 }, scr: [0,0,1], session: { ranAt: 1 }, rank: 0, k: 9, retained: true }
  const fresh = { project: { lastAt: 9 }, scr: [0,0,8], session: { ranAt: 9 }, rank: 1, k: 0 }
  for (const level of [0, 1, 2]) {
    assert.ok(order(level)(fresh, old) < 0)
    assert.ok(order(level)(fresh, { ...old, priority: 2 }) > 0)
    assert.ok(order(level)(fresh, { ...fresh, retained: true }) > 0)
  }
})

test('surface pins still beat hover, and hover beats ordinary captions', () => {
  const items = [3, 0, -1, -2].map(priority => ({ priority }))
  assert.deepEqual(items.sort(order(3)).map(o => o.priority), [-2, -1, 0, 3])
})

test('only nearby objects can spill into a free opposite column', () => {
  assert.equal(labelSide(0, -100, 1000, [0, 2]), 1)
  assert.equal(labelSide(1, 100, 1000, [1, 0]), 0)
  assert.equal(labelSide(0, -200, 1000, [0, 2]), 0)
  assert.equal(labelSide(0, -100, 1000, [1, 2]), 0)
  assert.equal(labelSide(0, -100, 1000, [0, 0]), 0)
})

test('captions clear active reticles and yield when the column is full', () => {
  const reserved = [[40, 160], [200, 270]]
  assert.equal(clearSlot(125, 25, 300, reserved), 160)
  assert.equal(clearSlot(172, 25, 300, reserved), 172)
  assert.equal(clearSlot(125, 25, 300, [...reserved, [0, 70], [150, 310]]), null)
})

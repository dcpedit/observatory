import test from 'node:test'
import assert from 'node:assert/strict'
import { cityAt } from '../companion/space/city.js'
import { callSites, GROUND, PLANET_R } from '../companion/space/world.js'
import { len, sub } from '../companion/space/util.js'

test('the preview matches the next ground call even when an agent adds calls', () => {
  const events = [{ id: 'agent', startedAt: 1 }]
  const { nextIndex, next } = callSites(events)
  const preview = cityAt('world', nextIndex, ...next)
  events.push({ id: 'child', parent: 'agent', startedAt: 2 }, { id: 'tool', startedAt: 3 })
  const { index, home, fly } = callSites(events).sites.get('tool')
  assert.equal(index, nextIndex)
  assert.deepEqual(cityAt('world', index, home, fly), preview)
  assert.notDeepEqual(cityAt('other', index, home, fly), preview)
  assert.notDeepEqual(cityAt('world', index + 1, home, fly).streets, preview.streets)
})

test('roads stay above the globe and branch from junctions in growth order', () => {
  const events = Array.from({ length: 80 }, (_, i) => ({ id: String(i), startedAt: i }))
  for (const { index, home, fly } of callSites(events).sites.values()) {
    const { streets } = cityAt('world', index, home, fly)
    const reached = new Map([[home, 0]])
    for (const { from, to, delay, arrival } of streets) {
      assert.ok(reached.get(from) <= delay && delay < arrival)
      reached.set(to, arrival)
      assert.ok(Math.abs(len(to) - GROUND) < 1e-10)
      assert.ok(len(from.map((v, i) => (v + to[i]) / 2)) > PLANET_R)
      assert.ok(len(sub(from, to)) < .013)
      assert.ok(.205 * arrival + .64 < 1.6)
    }
    assert.ok(reached.size > 30)
  }
})

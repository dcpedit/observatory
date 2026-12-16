import test from 'node:test'
import assert from 'node:assert/strict'
import { timeline } from '../companion/space/replay.js'

test('preserves agent overlap and simultaneous events across long gaps', () => {
  const { events: [agent, a, b, reply], duration } = timeline([
    { startedAt: 100, endedAt: 10000 },
    { startedAt: 200, endedAt: 400 },
    { startedAt: 200, endedAt: 300 },
    { startedAt: 1000000, endedAt: 1000000 },
  ])
  assert.equal(agent.cue, 0)
  assert.equal(a.cue, b.cue)
  assert.ok(a.cue < b.finish && b.finish < a.finish && a.finish < agent.finish)
  assert.ok(agent.finish < reply.cue && reply.cue < duration)
  assert.equal(reply.cue, reply.finish)
})

test('reply-only and unfinished prompts have finite cue times', () => {
  for (const endedAt of [0, 20, undefined]) {
    const { events, duration } = timeline([{ startedAt: 20, endedAt }])
    assert.deepEqual(events, [{ cue: 0, finish: 0 }])
    assert.ok(duration > 0)
  }
})

test('a long replay leaves time for its final light to grow', () => {
  const calls = Array.from({ length: 500 }, (_, i) => ({ startedAt: i * 100, endedAt: i * 100 + 30 }))
  const { events, duration } = timeline(calls)
  assert.equal(duration, 15)
  assert.ok(events.at(-1).finish + .35 < duration)
  assert.ok(events.every((e, i) => !i || e.cue > events[i - 1].finish))
})

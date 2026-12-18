import test from 'node:test'
import assert from 'node:assert/strict'
import { approachRotation, entrySlope, flightFrame, flightProgress, nearestAngle, sunTransition, systemVisibility, wheelGuard, wheelTail, zoomPace, zoomWeight } from '../companion/space/camera.js'
import { orbitSweep, orbitUnit, planetRadius, PLANET_R } from '../companion/space/world.js'

const levels = [
  { dist: 520, yaw: .6, pitch: .54 },
  { dist: 95, yaw: .6, pitch: 1.12 },
  { dist: 3.9, yaw: .6, pitch: .72 },
  { dist: 1.55, yaw: .48, pitch: .34 },
]
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' != ' + b)

test('each zoom and shortcut follows a monotone, reversible route', () => {
  for (const [i, j] of [[0,1], [1,2], [2,3], [0,3], [1,3]]) {
    const from = levels[i], to = levels[j]
    let prev = flightFrame(from, to, 0)
    for (let n = 1; n <= 100; n++) {
      const pose = flightFrame(from, to, n / 100)
      const reverse = flightFrame(to, from, 1 - n / 100)
      for (const key of ['dist','yaw','pitch']) {
        close(pose[key], reverse[key])
        assert.ok((pose[key] - prev[key]) * (to[key] - from[key]) >= 0)
      }
      close(pose.pan, 1 - reverse.pan)
      assert.ok(pose.pan >= prev.pan)
      // In units of the current viewport the destination only gets closer.
      assert.ok((1 - pose.pan) / pose.dist <= (1 - prev.pan) / prev.dist)
      prev = pose
    }
    close(prev.pan, 1)
  }
})

test('a delayed shortcut holds still and a failed or timed-out shortcut commits to the system', () => {
  for (const missing of [true, false]) {
    const flight = { waitFor: 'session', start: 500, duration: 1150 }
    assert.equal(flightProgress(flight, 1300, false), 0)
    assert.equal(flight.waitFor, 'session')
    const fallback = missing ? 1400 : 3000
    assert.equal(flightProgress(flight, fallback, missing), 0)
    assert.equal(flight.waitFor, null)
    assert.equal(flightProgress(flight, fallback + 575, false), .5)
  }
})

test('a reversal starts at the displayed pose and uses the nearest globe orientation', () => {
  const pose = flightFrame(levels[2], levels[3], .41)
  const reversed = flightFrame(pose, levels[2], 0)
  for (const key of ['yaw','pitch','dist']) close(pose[key], reversed[key])
  close(nearestAngle(8 * Math.PI + .1, -.1), .1)
  close(nearestAngle(-Math.PI + .1, Math.PI - .1), Math.PI + .1)
})

test('planet approach and departure keep the same illuminated side', () => {
  for (let i = 0; i < 360; i++) {
    const yaw = i * Math.PI / 180
    const end = yaw - .28 * orbitSweep({ rel: [1,0,0] }, yaw)
    for (let j = 0; j <= 20; j++) {
      const pose = flightFrame({ ...levels[2], yaw }, { ...levels[3], yaw: end }, j / 20)
      assert.ok(Math.cos(yaw) * Math.cos(pose.yaw) >= -1e-12)
    }
  }
})

test('off-centre star framing depends on zoom distance, not trackpad event count', () => {
  for (const count of [1, 10, 100, 500]) {
    let goal = 100, dist = 100, offset = 0, target = 0
    for (let i = 0; i < count; i++) {
      const next = goal * Math.exp(-.6 / count)
      offset += (20 - offset) * zoomWeight(goal, next)
      goal = next
      const before = dist
      dist *= (goal / dist) ** .08
      target = offset + (target - offset) * zoomPace(before, dist, goal, .92)
      close(target, 20 * zoomWeight(100, dist))
    }
    close(offset, 20 * (1 - Math.exp(-.78)))
  }
  assert.ok(zoomWeight(100, 99.9) < .002)
})

test('continuous outward scrolling resumes after the planet flight without a pause', () => {
  const guard = wheelGuard({ start: 0, duration: 950 }, 20)
  let distance = 3.9
  for (let now = 10; now <= 1800; now += 10) {
    if (!wheelTail(guard, 20, now, now < 950)) distance *= Math.exp(20 * .0015)
    if (now <= 950) assert.equal(distance, 3.9)
  }
  assert.ok(distance > 16, 'reaches the galaxy threshold')
})

test('decaying momentum is filtered but new strokes and reversals are recognized', () => {
  for (const sign of [-1, 1]) {
    const start = () => wheelGuard({ start: 0, duration: 1150 }, sign * 100)
    const guard = start()
    for (let now = 10; now <= 1200; now += 10) {
      assert.ok(wheelTail(guard, sign * 100 * Math.exp(-now / 250), now, now < 1150))
    }
    assert.equal(wheelTail(guard, sign * 25, 1210, false), false)
    assert.equal(wheelTail(start(), -sign * 10, 50, true), false)
    assert.equal(wheelTail(start(), sign * 10, 1155, false), false)
    const next = start()
    assert.equal(wheelTail(next, sign * 10, 1100, true), true)
    assert.equal(wheelTail(next, sign * 10, 1160, false), false)
  }
})

test('wheel zoom carries its speed through system entry and settles without overshooting', () => {
  const from = { ...levels[1], dist: 80, duration: 1150, end: levels[2] }
  from.slope = entrySlope(from.dist, 45, from)
  const first = flightFrame(from, from.end, .000001)
  assert.ok(Math.abs(Math.log(first.dist / from.dist) / .000001 / 1.15 - 2.6 * Math.log(45 / 80)) < .0001)
  for (const slope of [from.slope, 1.5]) {
    let prev = from.dist
    for (let i = 1; i <= 100; i++) {
      const pose = flightFrame({ ...from, slope }, from.end, i / 100)
      assert.ok(pose.dist < prev)
      prev = pose.dist
    }
    close(prev, from.end.dist)
  }
})

test('the camera travels to the orbital radius and preserves close-up framing at every size', () => {
  for (const rad of [.04, .067, .085]) {
    const world = { rad, grow: 1 }
    const system = levels[2], surface = { ...levels[3], unit: orbitUnit(world) }
    let last = Infinity
    for (let i = 0; i <= 100; i++) {
      const pose = flightFrame(system, surface, i / 100)
      const back = flightFrame(surface, system, 1 - i / 100)
      const distance = pose.dist * pose.unit
      assert.ok(distance < last)
      close(distance, back.dist * back.unit)
      close(pose.pan, 1 - back.pan)
      close((1 - pose.pan) / distance, (1 - pose.glide) / system.dist)
      last = distance
    }
    close(planetRadius(world) / last, PLANET_R / surface.dist)
    close(planetRadius({ ...world, grow: 0 }), 0)
    close(orbitUnit({ ...world, grow: 0 }), surface.unit)
  }
})

test('turning back mid-dive keeps the current physical distance', () => {
  const system = levels[2], surface = { ...levels[3], unit: .09 }
  const mid = flightFrame(system, surface, .63)
  const returning = flightFrame(mid, system, 0)
  close(mid.dist * mid.unit, returning.dist * returning.unit)
  close(returning.pan, 0)
})

test('the system fades before surface captions appear and returns on departure', () => {
  const system = levels[2], surface = { ...levels[3], unit: .12 }
  let last = 1
  for (let i = 0; i <= 100; i++) {
    const depth = flightFrame(system, surface, i / 100).glide
    const reverse = 1 - flightFrame(surface, system, 1 - i / 100).glide
    const visibility = systemVisibility(depth)
    close(visibility, systemVisibility(reverse))
    assert.ok(visibility <= last)
    if (depth <= .04) close(visibility, 1)
    if (depth >= .78) close(visibility, 0)
    last = visibility
  }
  assert.ok(systemVisibility(.4) > .4 && systemVisibility(.4) < .6)
})

test('sunspots vanish before the disk dims and the halo outlasts the disk', () => {
  let previous = sunTransition(0)
  assert.deepEqual(previous, { detail: 1, disk: 1, halo: 1 })
  for (let i = 1; i <= 100; i++) {
    const next = sunTransition(i / 100)
    for (const key of ['detail', 'disk', 'halo']) {
      assert.ok(next[key] <= previous[key] && next[key] >= 0)
      assert.ok(previous[key] - next[key] < .07)
    }
    if (next.disk < 1) assert.equal(next.detail, 0)
    assert.ok(next.halo >= next.disk)
    previous = next
  }
  assert.ok(sunTransition(.66).halo > 0)
  assert.deepEqual(previous, { detail: 0, disk: 0, halo: 0 })
})

test('the approach settles early on the nearest lap and never forces a large turn', () => {
  const flight = { duration: 1450, depth: 0 }
  for (const delta of [-2, -.04, .04, 2]) {
    const rotate = approachRotation(.7, .7 + delta + 8 * Math.PI, .005, flight)
    const end = .7 + Math.sign(delta) * Math.min(Math.abs(delta), Math.PI / 15)
    assert.equal(rotate(0, 0), .7)
    assert.ok(Math.abs(rotate(.45, .42) - end) < 1e-10)
    assert.equal(rotate(.45, .42), rotate(1, 1))
  }
})

test('reversing near the surface preserves the visible longitude', () => {
  const rotate = approachRotation(.9, 3, -.006, { duration: 1450, depth: .65 })
  for (const t of [0, .2, .5, 1]) assert.equal(rotate(t, t), .9)
})

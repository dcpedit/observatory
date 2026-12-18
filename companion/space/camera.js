import { lerp } from './util.js'

// Use a single clock for framing, orbit and magnification. The pan closes
// in proportion to distance so the last part of a dive doesn't magnify
// residual sideways motion. Swapping endpoints traces the same path back.
export function flightFrame(from, to, progress) {
  const t = Math.max(0, Math.min(1, progress))
  const glide = t * t * (3 - 2 * t) + (from.slope ?? 0) * t * (1 - t) ** 2
  const dist = from.dist * (to.dist / from.dist) ** glide
  // Surface controls use a reference globe. Convert to orbital distances
  // before calculating the pan, including when reversing a partial dive.
  const unit = (from.unit ?? 1) * ((to.unit ?? 1) / (from.unit ?? 1)) ** glide
  const start = from.dist * (from.unit ?? 1), end = to.dist * (to.unit ?? 1)
  const distance = dist * unit
  const pan = start > end ? 1 - (1 - glide) * distance / start : glide * distance / end
  return {
    glide, dist, unit, pan,
    yaw: lerp(from.yaw, to.yaw, glide),
    pitch: lerp(from.pitch, to.pitch, glide),
  }
}

// Hide the orbital context before the surface captions take over.
// Keep this independent of magnification so both views share one camera.
export function systemVisibility(depth) {
  const t = Math.max(0, Math.min(1, (depth - .04) / .74))
  return 1 - t * t * (3 - 2 * t)
}

// Bloom falls away quickly below its brightness threshold. Soften the
// photosphere first, then let the halo outlast the disk in either direction.
export function sunTransition(depth) {
  const fade = (start, end) => {
    const t = Math.max(0, Math.min(1, (depth - start) / (end - start)))
    return 1 - t * t * (3 - 2 * t)
  }
  return { detail: fade(0, .22), disk: fade(.22, .66), halo: fade(.34, .84) }
}

// Choose the equivalent angle nearest the current globe orientation,
// including prompts whose route has already wrapped around several times.
export function nearestAngle(angle, current) {
  const delta = angle - current
  return current + Math.atan2(Math.sin(delta), Math.cos(delta))
}

// Correct at most 12 degrees while the globe is still small. Carry its
// orbital spin into the dive, easing that velocity to zero by the same point.
// Reversing a partial departure leaves less room for a correction.
export function approachRotation(start, ideal, speed, flight) {
  const room = Math.max(0, 1 - flight.depth / .36)
  const limit = room * Math.PI / 15
  const delta = nearestAngle(ideal, start) - start
  const drift = speed * flight.duration * .4 / 1000 * room
  const turn = Math.max(-limit, Math.min(limit, delta)) - drift / 2
  return (progress, glide) => {
    const t = Math.min(1, glide / .36)
    const u = Math.min(1, progress / .4)
    return start + turn * t * t * (3 - 2 * t) + drift * u * (1 - u / 2)
  }
}

// A shortcut waits at its starting pose until its session's snapshot
// supplies a destination. A late snapshot must not redirect a fallback.
export function flightProgress(flight, now, missing) {
  if (flight.waitFor) {
    if (!missing && now - flight.start < 2500) return 0
    flight.waitFor = null
    flight.start = now
  }
  return Math.max(0, (now - flight.start) / flight.duration)
}

// Move toward the subject in proportion to magnification. The extra .3
// draws it gently toward screen centre instead of just holding its pixel.
export function zoomWeight(start, end) {
  return 1 - Math.exp(-1.3 * Math.abs(Math.log(end / start)))
}

// Consume the same fraction of the remaining pan as the current frame's
// zoom. This holds for a single wheel notch and for many trackpad deltas.
export function zoomPace(start, current, end, fallback) {
  const total = zoomWeight(start, end)
  return total < 1e-8 ? fallback : 1 - zoomWeight(start, current) / total
}

// Suppress residual momentum only briefly after arrival. The deadline is
// fixed when the flight begins, so ignored events can never extend it.
export function wheelGuard(flight, delta) {
  return { delta, last: flight.start, until: flight.start + flight.duration + 140, renewed: false }
}

export function wheelTail(guard, delta, now, flying) {
  if (!guard || Math.sign(delta) !== Math.sign(guard.delta)) return false
  // A pause or renewed acceleration can start a new stroke just before
  // landing. Remember it so the first post-flight event is accepted.
  if (now - guard.last >= 140 || Math.abs(delta) > Math.abs(guard.delta) * 1.5 + 2) guard.renewed = true
  guard.last = now
  guard.delta = delta
  return flying || (!guard.renewed && now < guard.until)
}

// Match the logarithmic zoom speed already visible at the layer boundary.
// Limit the tangent so the cubic eases to rest without overshooting.
export function entrySlope(distance, previousGoal, flight) {
  const range = Math.log(flight.end.dist * (flight.end.unit ?? 1) / (distance * (flight.unit ?? 1)))
  if (Math.abs(range) < 1e-8) return 0
  return Math.max(0, Math.min(1.5, 2.6 * flight.duration / 1000 * Math.log(previousGoal / distance) / range))
}

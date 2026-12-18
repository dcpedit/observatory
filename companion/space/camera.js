import { lerp } from './util.js'

// Use a single clock for framing, orbit and magnification. The pan closes
// in proportion to distance so the last part of a dive doesn't magnify
// residual sideways motion. Swapping endpoints traces the same path back.
export function flightFrame(from, to, progress) {
  const t = Math.max(0, Math.min(1, progress))
  const glide = t * t * (3 - 2 * t)
  const dist = from.dist * (to.dist / from.dist) ** glide
  const pan = from.dist > to.dist ? 1 - (1 - glide) * dist / from.dist : glide * dist / to.dist
  return {
    glide, dist, pan,
    yaw: lerp(from.yaw, to.yaw, glide),
    pitch: lerp(from.pitch, to.pitch, glide),
  }
}

// Choose the equivalent angle nearest the current globe orientation,
// including prompts whose route has already wrapped around several times.
export function nearestAngle(angle, current) {
  const delta = angle - current
  return current + Math.atan2(Math.sin(delta), Math.cos(delta))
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

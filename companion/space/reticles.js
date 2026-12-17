// One small animation state per active body. No timers or frame-rate-dependent angles.
const tau = Math.PI * 2
const mint = '#51f4c4', amber = '#ffc457', coral = '#ff7975', ice = '#98e3ff'

export function signal(body, now) {
  if (!body) return
  // Let a pulse reach the label even during bursts of calls.
  if (now - (body.signalAt ?? -Infinity) >= 650) body.signalAt = now
  body.boostAt = now
}

export function advance(body, now, count, waiting, failed, thinking, reduced) {
  const old = body.tracker
  if (!count && !waiting && !failed && !old) return null
  const s = old || { angle: body.phase ?? (body.seed || 0) % tau, time: now, lights: [] }
  const dt = Math.min(.1, Math.max(0, now - s.time) / 1000)
  s.time = now
  const boost = reduced ? 0 : Math.max(0, 1 - (now - (body.boostAt ?? -Infinity)) / 1250)
  if (!reduced) s.angle = (s.angle + dt * ((thinking ? .42 : 1.05) + boost * 3.4)) % (tau * 10)
  s.boost = boost
  if (count || waiting || failed) {
    s.finish = null
    s.count = count
    s.waiting = waiting
    s.failed = failed
  } else {
    s.finish ??= now
    if (reduced || now - s.finish >= 600) return body.tracker = null
  }
  // Fade removed lights at their previous positions while the others redistribute.
  if (body.type === 'cluster') {
    for (let i = 0; i < Math.max(count, s.lights.length); i++) {
      const target = tau * i / Math.max(1, count)
      const l = s.lights[i] ??= { offset: target, alpha: 1 }
      if (i < count) l.offset += (target - l.offset) * (reduced ? 1 : 1 - Math.exp(-dt * 6))
      l.alpha = i < count ? 1 : reduced ? 0 : Math.max(0, l.alpha - dt * 2)
    }
    while (s.lights.at(-1)?.alpha === 0) s.lights.pop()
  }
  body.tracker = s
  return s
}

export function brackets(ctx, r, color, alpha) {
  const d = r * .8, length = Math.min(10, r * .36)
  ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = 1.4
  ctx.beginPath()
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    ctx.moveTo(x * (d - length), y * d)
    ctx.lineTo(x * d, y * d)
    ctx.lineTo(x * d, y * (d - length))
  }
  ctx.stroke()
}

export function track(ctx, body, level, now, count, waiting, failed, thinking, reduced, opacity = 1) {
  const s = advance(body, now, count, waiting, failed, thinking, reduced)
  if (!s || !body.scr || opacity <= 0) return
  const galaxy = level === 0, star = level === 1
  const base = galaxy ? Math.max(23, body.scrR * .96) : Math.max(star ? 15 : 7, (body.px || 4) + (star ? 6 : 4))
  const q = s.finish === null ? 0 : (now - s.finish) / 600
  const alpha = opacity * Math.min(1, body.grow ?? 1) * (1 - q * q)
  const r = base * (1 - .32 * q) + (thinking ? 3 : 0)
  const a = s.angle
  ctx.save()
  ctx.translate(body.scr[0], body.scr[1])
  const arc = (radius, start, span, intensity, width = 1, color = mint) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = intensity * alpha
    ctx.beginPath(); ctx.arc(0, 0, radius, start, start + span); ctx.stroke()
  }
  const light = (angle, strength, trail) => {
    for (let i = 0; i < 6; i++) arc(r, angle - (i + 1) * trail, trail + .012, strength * (.74 - i * .11), 1.8)
    ctx.globalAlpha = alpha * strength
    ctx.shadowBlur = 6; ctx.shadowColor = mint; ctx.fillStyle = '#d5fff4'
    ctx.beginPath(); ctx.arc(r * Math.cos(angle), r * Math.sin(angle), 1.9, 0, tau); ctx.fill()
    ctx.shadowBlur = 0
  }
  if (s.count) {
    if (galaxy) {
      if (!s.waiting) brackets(ctx, r + 4 + 1.7 * Math.sin(a * 2), mint, alpha * .66)
      ctx.beginPath()
      for (let i = 0; i < 24; i++) {
        const t = i * tau / 24, x = Math.cos(t), y = Math.sin(t)
        ctx.moveTo(x * (r + 2), y * (r + 2))
        const end = r + (i % 6 ? 4 : 7)
        ctx.lineTo(x * end, y * end)
      }
      ctx.strokeStyle = mint; ctx.globalAlpha = alpha * .47; ctx.lineWidth = 1; ctx.stroke()
      for (let i = 0; i < 3; i++) {
        const t = a * .6 + i * tau / 3
        arc(r, t, 1.42, .63, 1.2); arc(r, t + 1.51, .15, .95, 1.6)
      }
      arc(r - 5, -a, 2.3, .46); arc(r - 5, -a + 2.4, .28, .87)
      for (const l of s.lights) light(a * 1.6 + l.offset, l.alpha, Math.min(.105, .7 / s.lights.length))
    } else if (star) {
      arc(r, a, 2.32, .8, 1.3); arc(r, a + Math.PI, 2.32, .65)
      light(-a * 1.6, 1, .13)
    } else if (level === 2) {
      for (let i = 0; i < 3; i++) arc(r, a + i * tau / 3, 1.46, .85, 1.35)
    } else {
      arc(r, a * 2, thinking ? 3.8 : 2.5, .94, 1.5)
      arc(r, a * 2 + 4, .72, .55)
    }
    if (s.boost) arc(r + 1, a + (1 - s.boost) * tau, .68, s.boost, 2, '#edfffa')
  }
  if (s.waiting) {
    brackets(ctx, r + 5, amber, alpha)
    ctx.translate(0, -r - 6); ctx.rotate(Math.PI / 4)
    ctx.fillStyle = amber; ctx.globalAlpha = alpha * (reduced ? 1 : .68 + .32 * Math.cos(now / 240))
    ctx.fillRect(-2.6, -2.6, 5.2, 5.2)
    ctx.rotate(-Math.PI / 4); ctx.translate(0, r + 6)
  }
  if (s.failed) {
    for (let i = 0; i < 5; i++) arc(r - (i % 2 ? 2 : 0), i * tau / 5, i % 2 ? .49 : .95, .84, 1.3, coral)
  }
  if (q > 0) arc(r, 0, tau, .65 * Math.sin(q * Math.PI), 1.6, ice)
  ctx.restore()
}

;(() => {
  // Step the map's own animation loop once per exposure, regardless of GPU throughput.
  let now = 0,
    pending = [],
    step,
    shot
  performance.now = () => now
  window.requestAnimationFrame = (fn) => pending.push(fn)
  function tick() {
    now += step
    window.dispatchEvent(new PointerEvent('pointermove'))
    const batch = pending
    pending = []
    for (const fn of batch) fn(now)
  }
  const film = document.createElement('canvas')
  film.width = 1920
  film.height = 1080
  const ctx = film.getContext('2d', { alpha: false })
  const mix = (a, b, t) => a + (b - a) * t
  function pose(t) {
    const [, , a, b] = shot
    const { cam } = __map.state()
    cam.flight = null
    cam.yaw = cam.tYaw = mix(a[0], b[0], t)
    cam.pitch = cam.tPitch = mix(a[1], b[1], t)
    cam.dist = cam.tDist = a[2] * (b[2] / a[2]) ** t
  }
  window.advanceMap = tick
  window.prepare = async (s, fps, ui = false) => {
    shot = s
    const [, [project, session, prompt], a, b, , replay] = s
    if (!ui) document.getElementById('stage').style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh'
    await new Promise((r) => setTimeout(r, 60))
    step = 40
    tick()
    // Face the network midway through the flyby.
    __map.state().cam.yaw = __map.state().cam.tYaw = (a[0] + b[0]) / 2
    await __tour.goto({ project, session, prompt })
    for (let n = 0; session && !__map.state().prompts.length; n++) {
      if (n > 150) throw Error('Missing orbits for ' + session)
      await new Promise((r) => setTimeout(r, 25))
    }
    const { cam, level, chain } = __map.state()
    if (level < 2) {
      a[2] *= cam.tDist
      b[2] *= cam.tDist
    }
    if (replay) document.getElementById('play').click()
    for (let i = 0; i < 65; i++) {
      pose(0)
      tick()
    }
    step = 1000 / fps
    return [level, chain.length, a[2], document.getElementById('gl').width]
  }
  window.expose = (t, i) => {
    const [beats, , , , title, replay] = shot
    if (replay) {
      const seek = document.getElementById('seek')
      seek.value = t * seek.max
      seek.oninput()
    }
    pose(t + 0.045 * Math.sin(2 * Math.PI * t))
    tick()
    ctx.drawImage(document.getElementById('gl'), 0, 0, 1920, 1080)
    const end = title === 'OBSERVATORY'
    const clamp = (x) => Math.min(1, Math.max(0, x))
    ctx.save()
    const shade = ctx.createLinearGradient(0, 620, 0, 1080)
    shade.addColorStop(0, 'transparent')
    shade.addColorStop(1, title ? '#010513dd' : '#01051344')
    ctx.fillStyle = shade
    ctx.fillRect(0, 620, 1920, 460)
    if (title) {
      if (end) {
        ctx.fillStyle = 'rgba(1,5,18,' + 0.74 * clamp(t * 4) + ')'
        ctx.fillRect(0, 0, 1920, 1080)
      }
      ctx.globalAlpha = clamp((t - 0.04) * 6) * clamp((1 - t) * 6)
      ctx.translate(end ? 960 : 120, (end ? 554 : 952) + 28 * (1 - clamp(t * 4)) ** 2)
      ctx.textAlign = end ? 'center' : 'left'
      ctx.fillStyle = '#94e5ff'
      ctx.font = '500 24px Menlo, monospace'
      ctx.letterSpacing = '6px'
      ctx.fillText(
        end
          ? 'CLAUDE CODE  /  LIVE MAP'
          : ['01   PROJECTS', '02   SESSIONS', '03   PROMPTS', '04   ACTIVITY'][replay ? 3 : i - 3],
        0,
        end ? 84 : -79,
      )
      ctx.fillStyle = '#f4faff'
      ctx.font = end ? '600 100px Helvetica, sans-serif' : '500 62px Helvetica, sans-serif'
      ctx.letterSpacing = end ? 17 + t * 11 + 'px' : '0px'
      ctx.fillText(title, 0, 0)
    }
    ctx.restore()
    if (end && t > 0.84) {
      ctx.fillStyle = 'rgba(0,0,0,' + clamp((t - 0.84) * 6.5) + ')'
      ctx.fillRect(0, 0, 1920, 1080)
    }
    return film.toDataURL('image/jpeg', 0.97).split(',')[1]
  }
})()

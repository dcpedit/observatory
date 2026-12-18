;(() => {
  const $ = (id) => document.getElementById(id)
  const clamp = (t) => Math.max(0, Math.min(t, 1))
  const ease = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t))
  const targets = {
    project: { project: 'atlas-api' },
    session: { session: 'Observatory demo tour' },
    dive: { prompt: 'newest' },
    inspect: { call: { name: 'WebFetch', depth: 0 } },
    error: { call: { status: 'error' } },
    waiting: { el: '.chip.waiting' },
    play: { el: '#play' },
  }
  let shot, start, frame, rate, count, pressed, point, pulse, outgoing

  // In this recording tab only, hold the demo stream's incremental updates
  // during the live close-up. The initial tasks snapshot still loads normally.
  const calls = new Map()
  const wallTime = Date.now
  let deliver, scrubStart
  window.EventSource = class extends EventSource {
    addEventListener(type, listener, options) {
      if (!['task', 'prompt', 'busy'].includes(type)) return super.addEventListener(type, listener, options)
      super.addEventListener(
        type,
        (event) => {
          if (shot?.[3] !== 'live') return listener(event)
          if (type !== 'task') return
          const data = JSON.parse(event.data)
          const { item } = data
          if (
            data.appId !== __map.state().focusS?.id ||
            item.parent ||
            item.kind !== 'tool' ||
            item.name === 'Reply'
          )
            return
          if (item.status === 'running') calls.set(item.id, { start: data })
          else if (calls.has(item.id)) calls.get(item.id).end = data
          deliver = (update) => listener(new MessageEvent(type, { data: JSON.stringify(update) }))
        },
        options,
      )
    }
  }

  function liveStep() {
    // A formation settles in 1.35s. Give each call 1.5s, then leave
    // 0.3s for the next thinking site before lighting it.
    for (let i = 0; i < 3; i++) {
      const elapsed = frame - Math.round((i + 1) * 1.8 * rate)
      if (elapsed !== 0 && elapsed !== Math.round(1.5 * rate)) continue
      const call = [...calls.values()][i]
      const update = elapsed === 0 ? call.start : call.end
      if (!elapsed) call.at = Date.now()
      deliver({ ...update, item: { ...update.item, startedAt: call.at, endedAt: elapsed ? call.at + 1500 : 0 } })
    }
  }

  function init() {
    // Reserve the toolbar height to avoid clearing the canvases on layer changes.
    $('app').style.gridTemplateRows = '112px minmax(0,1fr) 36px 208px'
    $('panels').style.height = '208px'
    $('tour-band').style.display = $('tour-cursor').style.display = 'none'
    $('tour-card').style.transition = 'none'
    Object.assign($('tour-fade').style, { transition: 'none', background: '#000', zIndex: 9900 })
    __tour.card(false, '', '', '', 0)
    pulse = document.createElement('div')
    pulse.style.cssText =
      'position:fixed;pointer-events:none;z-index:9400;border:2px solid #dcfaff;box-shadow:0 0 10px #80e6ff99,inset 0 0 7px #80e6ff88;border-radius:50%;width:40px;height:40px'
    document.body.append(pulse)
  }

  window.setupUI = async (s, fps, bpm, cutAfter) => {
    if (!pulse) init()
    Date.now = wallTime
    calls.clear()
    shot = s
    const [beats, where, travel, action, pose] = shot
    frame = -1
    rate = fps
    count = Math.round((beats * fps * 60) / bpm)
    outgoing = cutAfter
    pressed = false
    point = null
    if (where) {
      const [pitch, distance] =
        pose ??
        [
          [0.54, 0.93],
          [0.44, 0.84],
          [0.7, 5.1],
          [0.27, 1.86],
        ][where.length]
      const a = [0.52 - travel / 2, pitch, distance]
      await prepare([0, where, a, [0.52 + travel / 2, pitch, distance]], fps, true)
    }
    if (action === 'live') {
      // Buffer complete pairs so wall-clock delivery cannot interrupt a formation.
      for (let n = 0; calls.size < 3 || ![...calls.values()].slice(0, 3).every((c) => c.end); n++) {
        if (n > 400) throw Error('Missing demo calls for surface pass: ' + calls.size)
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      // Keep the live duration counters in sync with the rendered frames.
      const epoch = wallTime()
      Date.now = () => epoch + Math.round(1000 * frame / rate)
    }
    if (action === 'scrub') {
      const seek = $('seek')
      scrubStart = seek.value / seek.max
      if (!(scrubStart > 0 && scrubStart < 1)) throw Error('Expected a partial replay')
    }
    start = __map.state().cam.tYaw
    return [action, where, __map.state().level]
  }

  function click(action) {
    const target = targets[action]
    if (!target) return
    point = __tour.find(target)
    if (!point) throw Error('Missing target for ' + action)
    if (action === 'waiting') {
      document.querySelector(target.el).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    } else if (action === 'play') {
      $('speed').value = '4'
      $('play').click()
    } else {
      const obj = __tour.object(target)
      if (['project', 'session', 'dive'].includes(action)) __map.go(__map.state().level + 1, obj)
      else __map.mark(obj)
    }
  }

  function draw(t) {
    const [, , travel, action] = shot
    const { cam } = __map.state()
    cam.tYaw = start + travel * t
    if (action === 'live') {
      liveStep()
      // The next site forms east of the last call. Track it as the globe rotates
      // beneath the camera, then widen to reveal the growing network.
      const approach = ease(t / 0.28)
      const depart = ease((t - 0.70) / 0.30)
      cam.tYaw = start + 0.08 * approach + (travel - 0.08) * depart * 0.52
      cam.tPitch = 0.42 + 0.02 * approach - 0.16 * depart
      cam.tDist = 1.72 - 0.99 * approach + 1.01 * depart
    }
    if (!pressed && t >= 0.25) {
      pressed = true
      click(action)
    }
    if (action === 'scrub') {
      const seek = $('seek')
      const stops = [scrubStart, 0.15, 0.67]
      const pass = Math.min(1, Math.floor(t * 2))
      const fraction = stops[pass] + (stops[pass + 1] - stops[pass]) * ease((t * 2 - pass) / 0.85)
      seek.value = fraction * seek.max
      seek.oninput()
      // Keep the moving thumb legible at full UI scale, without a pointer.
      const rect = seek.getBoundingClientRect()
      point = [rect.left + 8 + (rect.width - 16) * fraction, rect.top + rect.height / 2]
    }
    pulse.style.opacity = 0
    if (point) {
      const p =
        action === 'scrub' ? 0.23 + 0.09 * Math.sin(t * 4 * Math.PI) : clamp((frame - count / 4) / rate / 0.42)
      Object.assign(pulse.style, {
        left: point[0] - 20 + 'px',
        top: point[1] - 20 + 'px',
        opacity: (1 - p) ** 1.5,
        transform: 'scale(' + (0.24 + 1.9 * (1 - (1 - p) ** 2)) + ')',
      })
    }

    const remaining = (count - 1 - frame) / rate
    const end = action === 'outro'
    $('tour-fade').style.opacity = end ? 1 - ease(remaining / 0.54) : outgoing ? 1 - ease(remaining / 0.15) : 0
    if (end) {
      __tour.card(true, 'OBSERVATORY', 'Your Claude Code sessions, mapped.', '', 0)
      $('tour-card').style.opacity = ease((t - 0.28) * 2.7)
    }
    advanceMap()
  }
  window.frameUI = (t) => {
    while (frame < Math.round(t * count)) draw(++frame / count)
  }
})()

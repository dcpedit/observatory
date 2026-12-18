;(() => {
  const $ = (id) => document.getElementById(id)
  const clamp = (t) => Math.max(0, Math.min(t, 1))
  const ease = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t))
  const targets = {
    running: '.tabs',
    feed: '#term',
    project: { project: 'atlas-api' },
    session: { session: 'Observatory demo tour' },
    prompt: { prompt: -2 },
    dive: { prompt: 'newest' },
    inspect: { call: { name: 'WebFetch', depth: 0 } },
    error: { call: { status: 'error' } },
    agents: '#list',
    waiting: '.chip.waiting',
    resume: '#act',
    play: '#play',
    scrub: '#seek',
  }
  let shot, action, start, pressed, box, pulse, point, frame, rate
  function overlay(css) {
    const node = document.createElement('div')
    node.style.cssText = 'position:fixed;pointer-events:none;z-index:9400;' + css
    document.body.append(node)
    return node
  }
  window.setupUI = async (s, fps) => {
    shot = s
    const [, where, label, copy, , key] = shot
    action = key
    rate = fps
    frame = -1
    pressed = false
    if (!box) {
      // Reserve the replay toolbar height on every layer. Otherwise a resize
      // clears WebGL between drawing the map and capturing the composite.
      $('app').style.gridTemplateRows = '112px minmax(0,1fr) 36px 208px'
      $('panels').style.height = '208px'
      $('app').style.overflow = 'visible'
      $('app').style.position = 'relative'
      $('app').style.zIndex = '1'
      box = overlay(
        'border:1.5px solid #8eeaff;box-shadow:0 0 0 1800px #01071655,0 0 14px #61dfff55;border-radius:5px',
      )
      pulse = overlay('border:2px solid #aff4ff;border-radius:50%;width:36px;height:36px')
      // Keep the spotlight and pointer in the same coordinate system as the UI during zooms.
      $('app').append(box, pulse, $('tour-cursor'))
      $('tour-card').style.transition = 'none'
      $('tour-cursor').style.transition = 'none'
      $('tour-band').style.font = '500 18px Helvetica, sans-serif'
      $('tour-band').style.justifyContent = 'center'
      __tour.card(false, '', '', '', 0)
    }
    $('tour-kicker').textContent = label
    $('tour-text').textContent = copy
    if (where) {
      const d = [0.93, 0.84, 5.1, 1.86][where.length]
      const pitch = [0.54, 0.44, 0.7, 0.27][where.length]
      const a = [0.52 - s[4] / 2, pitch, d]
      await prepare([0, where, a, [0.52 + s[4] / 2, pitch, d]], fps, true)
    }
    start = __map.state().cam.tYaw
    return [label, __map.state().level, $('term').childElementCount]
  }
  function spotlight(node, opacity) {
    if (!node) return
    const { left, top, width, height } = node.getBoundingClientRect()
    Object.assign(box.style, {
      left: left + 'px',
      top: top + 'px',
      width: width + 'px',
      height: height + 'px',
      opacity,
    })
  }
  function draw(t) {
    $('app').style.transform = 'none'
    const { cam } = __map.state()
    cam.tYaw = start + shot[4] * t
    const target = targets[action]
    const node = typeof target === 'string' ? document.querySelector(target) : null
    const obj = target && !node && typeof target === 'object' ? __tour.object(target) : null
    const cursor = $('tour-cursor')
    box.style.opacity = pulse.style.opacity = cursor.style.opacity = 0
    const highlightEnd = action === 'waiting' ? 0.28 : 1
    if (node && ['running', 'feed', 'agents', 'resume', 'waiting'].includes(action))
      spotlight(node, ease(t * 6) * ease((highlightEnd - t) * 6))
    const show = target && !['running', 'feed', 'agents'].includes(action)
    if (show && (!pressed || action === 'scrub' || action === 'prompt')) {
      if (node || obj) point = __tour.find(node ? { el: target } : target)
    }
    const seek = $('seek')
    if (!pressed && t >= 0.25) {
      pressed = true
      if (['project', 'session', 'dive'].includes(action)) {
        if (!obj) throw Error('Missing ' + action)
        __map.go(__map.state().level + 1, obj)
      }
      if (['prompt', 'inspect', 'error'].includes(action)) {
        if (!obj) throw Error('Missing ' + action)
        __map.mark(obj)
      }
      if (action === 'waiting') node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      if (action === 'play') node.click()
    }
    if ((action === 'play' && pressed) || action === 'scrub' || action === 'finish') {
      const fraction =
        action === 'play'
          ? (0.56 * (t - 0.25)) / 0.75
          : action === 'scrub'
            ? 0.56 - 0.32 * ease((t - 0.25) * 4) + 0.52 * ease((t - 0.5) * 2)
            : 0.76 + 0.24 * ease(t * 1.42)
      seek.value = fraction * seek.max
      seek.oninput()
      if (action === 'scrub') {
        const r = seek.getBoundingClientRect()
        point = [r.left + 8 + (r.width - 16) * fraction, r.top + r.height / 2]
      }
    }
    if (show && point) {
      const [x, y] = point
      const move = 1 - ease(t * 4)
      cursor.style.opacity =
        ease(t * 14) * ease(((action === 'scrub' || action === 'resume' ? 0.97 : 0.42) - t) * 7)
      cursor.style.transform =
        'translate(' +
        (x - 2 + (x > 640 ? -150 : 150) * move) +
        'px,' +
        (y - 2 + (y > 360 ? -75 : 75) * move) +
        'px)'
      if (pressed && !['resume', 'scrub'].includes(action)) {
        const p = clamp((t - 0.25) * 8)
        Object.assign(pulse.style, {
          left: x - 18 + 'px',
          top: y - 18 + 'px',
          opacity: 1 - p,
          transform: 'scale(' + (0.35 + p * 1.4) + ')',
        })
      }
    }
    if (['inspect', 'error'].includes(action))
      spotlight($('term').parentElement, ease((t - 0.41) * 6) * ease((1 - t) * 6))
    if (action === 'outro') {
      __tour.card(true, 'OBSERVATORY', 'Your Claude Code sessions, mapped.', '', 0)
      $('tour-card').style.opacity = ease((t - 0.28) * 2.7)
      $('tour-fade').style.opacity = ease((t - 0.86) * 7.5)
      $('tour-fade').style.zIndex = 9900
    }
    const framing = {
      feed: 'left bottom',
      inspect: 'left bottom',
      error: 'left bottom',
      agents: 'right bottom',
      waiting: 'left top',
      resume: 'right 66%',
      scrub: 'right 65%',
    }[action]
    const zoom = framing ? 0.26 * ease(t * 3) * ease((1 - t) * 3) : 0
    $('app').style.transformOrigin = framing || 'center'
    $('app').style.transform = 'scale(' + (1 + zoom) + ')'
    advanceMap()
  }
  window.frameUI = (t) => {
    const total = (shot[0] * rate) / 2
    while (frame < Math.round(t * total)) draw(++frame / total)
  }
})()

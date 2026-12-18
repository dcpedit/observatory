// Runs inside the map's page, before the map's own code. It adds what a recording needs and a
// person at the map does not: a pointer that shows in the capture, a caption band under the app,
// a title card and a fade for cuts. It also finds things on the map by name, for the director.
// Nothing here changes the map itself. The band's height is set by record.mjs (__BAND__).

(() => {
  const BAND = __BAND__
  const css = `
    html { height: calc(100vh - ${BAND}px) !important; }
    #tour-band { position: fixed; left: 0; right: 0; bottom: 0; height: ${BAND}px; z-index: 9000; display: flex; align-items: center; gap: 16px;
      padding: 0 22px; background: linear-gradient(#071223, #02060e); border-top: 1px solid #385673; font: 600 15px/1.3 ui-monospace, "SF Mono", Menlo, monospace;
      color: #dbe8ff; white-space: nowrap; overflow: hidden; }
    #tour-band > * { transition: opacity .28s ease; }
    #tour-band.swap > * { opacity: 0; }
    #tour-kicker { flex: none; padding: 3px 14px 3px 10px; background: #83d7ff; color: #061423; font-size: 11px; letter-spacing: .16em; text-transform: uppercase;
      clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 100%, 0 100%); }
    #tour-kicker:empty { display: none; }
    #tour-text { overflow: hidden; text-overflow: ellipsis; letter-spacing: .01em; }
    #tour-text b { color: #83d7ff; font-weight: 700; }
    #tour-text .run { color: #4df0c0; } #tour-text .wait { color: #ffc457; } #tour-text .err { color: #ff6b6b; } #tour-text .gold { color: #ffe066; } #tour-text .agent { color: #ff6fb5; }
    #tour-cursor { position: fixed; left: 0; top: 0; z-index: 9500; width: 22px; height: 22px; pointer-events: none; opacity: 0; transition: opacity .3s;
      filter: drop-shadow(0 1px 3px #000c); will-change: transform; }
    #tour-cursor.on { opacity: 1; }
    .tour-ripple { position: fixed; z-index: 9400; width: 46px; height: 46px; margin: -23px 0 0 -23px; border: 2px solid #bfeaff; border-radius: 50%; pointer-events: none;
      animation: tour-ripple .5s ease-out forwards; }
    @keyframes tour-ripple { from { transform: scale(.15); opacity: .95; } to { transform: scale(1); opacity: 0; } }
    #tour-card, #tour-fade { position: fixed; inset: 0; z-index: 9800; pointer-events: none; opacity: 0; transition: opacity var(--tour-fade, .6s) ease; }
    #tour-fade { background: #01030a; z-index: 9700; }
    #tour-card { display: grid; place-content: center; justify-items: center; gap: 18px; text-align: center; color: #dbe8ff;
      background: radial-gradient(ellipse at 50% 42%, #0d2038 0%, #030812 62%, #01030a 100%); font: 600 16px/1.5 ui-monospace, "SF Mono", Menlo, monospace; }
    #tour-card.on, #tour-fade.on { opacity: 1; }
    #tour-card svg { width: 84px; height: 84px; color: #83d7ff; filter: drop-shadow(0 0 14px #47baff88); }
    #tour-card h1 { margin: 0; font-size: 44px; letter-spacing: .34em; margin-right: -.34em; color: #f4fbff; font-weight: 700; }
    #tour-card p { margin: 0; color: #9aafcd; letter-spacing: .06em; white-space: pre-line; }
    #tour-card code { display: inline-block; margin-top: 10px; padding: 6px 16px; border: 1px solid #385673; color: #4df0c0; background: #06101f; font: inherit; font-size: 14px; }
    #tour-card code:empty { display: none; }
  `
  const make = (tag, id, parent, html = '') => { const e = document.createElement(tag); e.id = id; e.innerHTML = html; parent.append(e); return e }
  let band, kicker, text, cursor, card, fade

  // The card is up from the first paint, so a recording never opens on a half-drawn map.
  const boot = () => {
    if (card || !document.body) return
    make('style', 'tour-style', document.head, css)
    band = make('div', 'tour-band', document.body, '<span id="tour-kicker"></span><span id="tour-text"></span>')
    kicker = band.firstChild; text = band.lastChild
    cursor = make('div', 'tour-cursor', document.body, '<svg viewBox="0 0 22 22" width="22" height="22"><path d="M2 1.5 L2 17.5 L6.4 13.6 L9.3 20 L12.2 18.7 L9.3 12.5 L15 12.2 Z" fill="#fff" stroke="#06101f" stroke-width="1.4" stroke-linejoin="round"/></svg>')
    fade = make('div', 'tour-fade', document.body)
    card = make('div', 'tour-card', document.body, '<span id="tour-logo"></span><h1></h1><p></p><code></code>')
    card.classList.add('on')
  }
  new MutationObserver((_, o) => { if (document.body) { boot(); o.disconnect() } }).observe(document, { childList: true, subtree: true })
  addEventListener('DOMContentLoaded', () => {
    boot()
    const logo = document.querySelector('.top svg')
    if (logo) card.querySelector('#tour-logo').append(logo.cloneNode(true))
  })

  addEventListener('mousemove', e => { if (cursor) { cursor.style.transform = `translate(${e.clientX - 2}px, ${e.clientY - 1.5}px)`; cursor.classList.add('on') } }, true)
  addEventListener('mousedown', e => {
    const r = document.createElement('div'); r.className = 'tour-ripple'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'
    document.body.append(r); setTimeout(() => r.remove(), 600)
  }, true)

  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const seconds = (el, s) => el.style.setProperty('--tour-fade', s + 's')
  // label matches loosely, everything else exactly: { name: 'Bash', status: 'error', label: 'auth tests' }
  const has = (o, want) => Object.entries(want).every(([k, v]) => (k === 'label' ? String(o[k] ?? '').toLowerCase().includes(v.toLowerCase()) : o[k] === v))

  window.__tour = {
    async caption(k = '', html = '') {
      if (kicker.textContent === k && text.innerHTML === html) return
      band.classList.add('swap'); await sleep(260)
      kicker.textContent = k; text.innerHTML = html
      band.classList.remove('swap')
    },
    card(on, title = '', sub = '', code = '', fadeS = .6) {
      seconds(card, fadeS)
      if (on) { card.querySelector('h1').textContent = title; card.querySelector('p').textContent = sub; card.querySelector('code').textContent = code }
      card.classList.toggle('on', on)
    },
    fade(on, fadeS = .4) { seconds(fade, fadeS); fade.classList.toggle('on', on) },
    cursor(on) { cursor.classList.toggle('on', on) },

    // Where something is, in page pixels, or null while it is out of sight. See storyboard.mjs for targets.
    find(target) {
      if (Array.isArray(target)) { const r = document.getElementById('stage').getBoundingClientRect(); return [r.left + r.width * target[0], r.top + r.height * target[1]] }
      if (target.el) {
        const els = [...document.querySelectorAll(target.el)].filter(e => !e.hidden && e.getClientRects().length && (!target.text || e.textContent.toLowerCase().includes(target.text.toLowerCase())))
        const e = els.at(target.nth ?? 0); if (!e) return null
        const r = e.getBoundingClientRect(), ax = target.at?.[0] ?? .5, ay = target.at?.[1] ?? .5
        return [r.left + Math.min(r.width, innerWidth - r.left) * ax, r.top + r.height * ay]
      }
      const o = this.object(target); if (!o?.scr) return null
      const r = document.getElementById('stage').getBoundingClientRect()
      return [r.left + o.scr[0], r.top + o.scr[1]]
    },
    // The map's own object for a target: a galaxy, star, planet or light.
    object(target) {
      const s = window.__map.state()
      if ('project' in target) return s.clusters.find(c => c.project.name === target.project)
      if ('session' in target) return s.sessions.find(n => n.session.title.toLowerCase().includes(target.session.toLowerCase()) && (!target.in || n.cluster.project.name === target.in))
      if ('prompt' in target) return target.prompt === 'newest' ? s.prompts.at(-1) : target.prompt === 'oldest' ? s.prompts[0] : s.prompts.at(target.prompt)
      if ('call' in target) {
        // the nearest match to the middle of the planet is the one facing the camera
        const mid = s.focusP?.scr, seen = s.chain.filter(t => t.scr && has(t, target.call))
        if (target.nth != null) return seen.at(target.nth)
        return seen.sort((a, b) => Math.hypot(a.scr[0] - mid[0], a.scr[1] - mid[1]) - Math.hypot(b.scr[0] - mid[0], b.scr[1] - mid[1]))[0]
      }
    },
    // Move without the pointer, for setting a scene up: { project, session, prompt }, each optional.
    async goto(where) {
      const m = window.__map, until = async (fn, ms = 8000) => { const t0 = performance.now(); while (!fn()) { if (performance.now() - t0 > ms) throw new Error('goto: timed out at ' + JSON.stringify(where)); await sleep(50) } }
      await until(() => m.state().clusters.length)
      if (!where.project) return m.go(0)
      const c = this.object({ project: where.project }); if (!c) throw new Error('No project named ' + where.project)
      if (!where.session) return m.go(1, c)
      const n = this.object({ session: where.session, in: where.project }); if (!n) throw new Error('No session matching ' + where.session)
      if (m.state().focusS !== n || m.state().level !== 2) m.go(2, n)
      if (where.prompt == null) return
      await until(() => m.state().prompts.length && m.state().prompts.every(p => p.world))
      await sleep(120)
      m.go(3, this.object({ prompt: where.prompt }))
    },
    // True once the camera has arrived where it was sent.
    settled() {
      const { cam } = window.__map.state()
      return !cam.flight && Math.abs(cam.dist - cam.tDist) < cam.tDist * .012 && Math.abs(cam.yaw - cam.tYaw) < .01 && Math.abs(cam.pitch - cam.tPitch) < .01
    },
  }
})()

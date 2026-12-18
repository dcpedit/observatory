// What a scene can do: the `t` every scene in storyboard.mjs is handed. It works the map the way
// a person does, with a pointer, clicks, drags, the wheel and keys, so the video shows the map's
// real behaviour. Times are in seconds.

const sleep = s => new Promise(r => setTimeout(r, s * 1000))
const ease = x => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)

export function director({ client, rec, size }) {
  let mouse = [size.width / 2, size.height * .45]
  const js = async (expression, ...args) => {
    const code = args.length ? `(${expression})(...${JSON.stringify(args)})` : expression
    const r = await client.send('Runtime.evaluate', { expression: code, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const mouseEvent = (type, extra = {}) => client.send('Input.dispatchMouseEvent', { type, x: mouse[0], y: mouse[1], button: 'none', ...extra })
  const find = target => js('t => window.__tour.find(t)', target)
  // a target can be out of sight for a moment (a light on the far side, a planet still growing)
  const locate = async (target, timeout = 6) => {
    for (const t0 = Date.now(); ;) {
      const at = await find(target)
      if (at) return at
      if (Date.now() - t0 > timeout * 1000) throw new Error(`Could not find ${JSON.stringify(target)} on screen`)
      await sleep(.1)
    }
  }
  const glide = async (to, s) => {
    const from = mouse.slice(), dist = Math.hypot(to[0] - from[0], to[1] - from[1])
    const dur = s ?? Math.min(1.1, .35 + dist / 1100), t0 = Date.now()
    for (;;) {
      const k = Math.min(1, (Date.now() - t0) / (dur * 1000)), e = ease(k)
      mouse = [from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]
      await mouseEvent('mouseMoved')
      if (k === 1) return
      await sleep(1 / 90)
    }
  }
  const press = async (count = 1) => {
    for (let i = 1; i <= count; i++) {
      await mouseEvent('mousePressed', { button: 'left', buttons: 1, clickCount: i })
      await sleep(.06)
      await mouseEvent('mouseReleased', { button: 'left', clickCount: i })
      if (i < count) await sleep(.09)
    }
  }

  const t = {
    /** Wait. */
    wait: sleep,
    /** Run code in the map's page. `window.__map` and `window.__tour` are there. */
    js,
    /** The caption band under the map: a short tag and a sentence. HTML is allowed in the sentence. No arguments clears it. */
    caption: (kicker = '', text = '') => js('(k, x) => window.__tour.caption(k, x)', kicker, text),
    /** A full-screen card for `seconds`, then back to the map. */
    async card({ title = 'OBSERVATORY', text = '', code = '', seconds = 3, fade = .6 }) {
      await js('(a, b, c, f) => window.__tour.card(true, a, b, c, f)', title, text, code, fade)
      await sleep(seconds + fade)
      await js('f => window.__tour.card(false, "", "", "", f)', fade)
      await sleep(fade)
    },
    /** Hold the card up without waiting, or take it down: for opening and closing a video. */
    cardOn: ({ title = 'OBSERVATORY', text = '', code = '', fade = .6 } = {}) => js('(a, b, c, f) => window.__tour.card(true, a, b, c, f)', title, text, code, fade),
    cardOff: (fade = .8) => js('f => window.__tour.card(false, "", "", "", f)', fade).then(() => sleep(fade)),

    /** Move the pointer to a target and rest there, which is how the map previews things. */
    async point(target, { seconds, hold = .5 } = {}) {
      await glide(await locate(target), seconds)
      // planets and lights drift: close the last few pixels onto where the target is now
      const now = await find(target); if (now && Math.hypot(now[0] - mouse[0], now[1] - mouse[1]) > 3) await glide(now, .15)
      await sleep(hold)
    },
    /** Click a target: marks a galaxy, star or planet; opens a light's call; presses a button. */
    async click(target, { hold = .6, seconds } = {}) {
      if (target) await t.point(target, { seconds, hold: .25 })
      await press(1); await sleep(hold)
    },
    /** Double-click a target: goes into it. */
    async dblclick(target, { hold = .4, seconds } = {}) {
      if (target) await t.point(target, { seconds, hold: .25 })
      await press(2); await sleep(hold)
    },
    /** Drag by (dx, dy) pixels to turn the view, from `from` or wherever the pointer is. */
    async drag(dx, dy, { seconds = 2, from, hold = .3 } = {}) {
      if (from) await glide(await locate(from))
      const start = mouse.slice(), t0 = Date.now()
      await mouseEvent('mousePressed', { button: 'left', buttons: 1, clickCount: 1 })
      for (;;) {
        const k = Math.min(1, (Date.now() - t0) / (seconds * 1000)), e = ease(k)
        mouse = [start[0] + dx * e, start[1] + dy * e]
        await mouseEvent('mouseMoved', { button: 'left', buttons: 1 })
        if (k === 1) break
        await sleep(1 / 90)
      }
      await mouseEvent('mouseReleased', { button: 'left', clickCount: 1 })
      await sleep(hold)
    },
    /** Scroll 'in' or 'out' until the map changes layer, like one trackpad gesture. `strength` is how fast; it gives up after `seconds`. */
    async scroll(direction, { seconds = 8, strength = 14, over } = {}) {
      if (over) await glide(await locate(over))
      const sign = direction === 'in' ? 1 : -1 // on a Mac, pushing away (positive) goes in
      const level = await js('window.__map.state().level'), t0 = Date.now()
      for (let sent = 0; ;) {
        // wheel events at a steady 60 a second, however long each round trip takes
        for (const due = (Date.now() - t0) * .06; sent < due; sent++) await mouseEvent('mouseWheel', { deltaX: 0, deltaY: sign * strength })
        if (await js('window.__map.state().level') !== level) break
        if (Date.now() - t0 > seconds * 1000) throw new Error(`Scrolling ${direction} did not change layer`)
        await sleep(1 / 120)
      }
      await sleep(.25) // let the gesture's tail die before the next one
    },
    /** Zoom 'in' or 'out' within a layer: `by` is the share of the distance to close (in) or to give back (out). */
    async zoom(direction, { by = .3, seconds = 2.5, over } = {}) {
      if (over) await glide(await locate(over))
      // the map scales its distance by e^(0.0015 × delta), so this much wheel covers `by`; the same `by` out undoes it
      const total = Math.log(1 / (1 - by)) / .0015 * (direction === 'in' ? 1 : -1), t0 = Date.now()
      for (let sent = 0; ;) {
        const k = Math.min(1, (Date.now() - t0) / (seconds * 1000)), due = total * ease(k)
        if (Math.abs(due - sent) >= 1 || k === 1) { await mouseEvent('mouseWheel', { deltaX: 0, deltaY: due - sent }); sent = due }
        if (k === 1) break
        await sleep(1 / 60)
      }
    },
    /** Press a key: 'Escape' or 'Enter'. Sent to the page itself: a real Escape makes headless Chrome stop drawing. */
    async key(key, { hold = .5 } = {}) {
      await js('k => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: k, code: k, bubbles: true, cancelable: true }))', key)
      await sleep(hold)
    },
    /** Choose a value in a <select>, pointing at it first (its menu is not part of the page, so it is not shown). */
    async choose(selector, value, { hold = .5 } = {}) {
      await t.point({ el: selector }, { hold: .3 })
      await js('(s, v) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })) }', selector, String(value))
      await sleep(hold)
    },
    /** Hide or show the pointer. */
    pointer: on => js('on => window.__tour.cursor(on)', on),

    /** Wait until the camera has arrived, then `hold` more. */
    async settle({ hold = .4, timeout = 12 } = {}) {
      await sleep(.25)
      await t.until('window.__tour.settled()', { timeout })
      await sleep(hold)
    },
    /** Wait until an expression in the page is true. */
    async until(expression, { timeout = 15 } = {}) {
      for (const t0 = Date.now(); !(await js(`!!(${expression})`));) {
        if (Date.now() - t0 > timeout * 1000) throw new Error(`Timed out waiting for: ${expression}`)
        await sleep(.1)
      }
    },
    /** Go somewhere without the pointer: { project, session, prompt }. For setup and cuts, not for showing off. */
    async goto(where = {}) {
      await js('w => window.__tour.goto(w)', where)
      await t.settle({ hold: .2 })
    },
    /** A cut: fade to black, do `fn` unrecorded, fade back. For jumping across the map. */
    async cut(fn, { fade = .35 } = {}) {
      await js('f => window.__tour.fade(true, f)', fade); await sleep(fade + .05)
      rec.pause()
      try { await fn() } finally { rec.resume() }
      await js('f => window.__tour.fade(false, f)', fade); await sleep(fade)
    },
    /** Replay controls on a planet. */
    replay: {
      /** Seconds along the replay, its length, and whether it is playing. */
      state: () => js('(() => { const s = document.getElementById("seek"); return { on: !s.hidden, time: Number(s.value), duration: Number(s.max), playing: document.getElementById("play").textContent.includes("PAUSE") } })()'),
      /** Drag the timeline to a fraction of its length. Dragging pauses the replay, as it does by hand. */
      async scrub(to, { seconds = 1.4, hold = .5 } = {}) {
        const r = await t.replay.state()
        const box = await js('(() => { const b = document.getElementById("seek").getBoundingClientRect(); return [b.left, b.top, b.width, b.height] })()')
        const x = f => box[0] + 8 + (box[2] - 16) * f // the thumb stops short of each end
        await glide([x(r.time / r.duration), box[1] + box[3] / 2])
        await t.drag(x(to) - mouse[0], 0, { seconds, hold })
      },
      /** Wait for the replay to reach a fraction of its length (1 is the end). */
      async until(fraction, { timeout = 60 } = {}) {
        for (const t0 = Date.now(); ;) {
          const r = await t.replay.state()
          if (!r.on || r.time >= r.duration * fraction - .01) return
          if (Date.now() - t0 > timeout * 1000) throw new Error(`The replay did not reach ${fraction}: ${JSON.stringify(r)}`)
          await sleep(.1)
        }
      },
    },
    /** Seconds of video recorded so far. */
    get time() { return rec.time },
  }
  return t
}

#!/usr/bin/env node
// Records the demo video: starts the map's server in demo mode, opens the map in headless Chrome,
// plays the scenes in storyboard.mjs and encodes what the page showed. See README.md beside this.
//
//   node video/record.mjs                    the whole video
//   node video/record.mjs --only planet      one scene (or several: --only galaxy,planet)
//   node video/record.mjs --stills           no video: a picture at the end of each scene
//   node video/record.mjs --list             the scenes, in order

import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch } from './lib/cdp.mjs'
import { director } from './lib/director.mjs'
import { recorder } from './lib/recorder.mjs'
import { scenes, video } from './storyboard.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const flag = name => args.includes(`--${name}`)
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : fallback }
const sleep = ms => new Promise(r => setTimeout(r, ms))

if (flag('list')) { for (const s of scenes) console.log(s.id.padEnd(14), s.about ?? ''); process.exit(0) }

const only = opt('only', '').split(',').filter(Boolean)
const unknown = only.filter(id => !scenes.some(s => s.id === id))
if (unknown.length) { console.error(`No scene named ${unknown.join(', ')}. Try --list.`); process.exit(1) }
const play = only.length ? scenes.filter(s => only.includes(s.id)) : scenes.filter(s => !s.skip)
const stills = flag('stills')
const port = Number(opt('port', 47617))
const fps = Number(opt('fps', video.fps))
const outDir = join(HERE, 'out')
const out = resolve(opt('out', join(outDir, only.length ? `${only.join('+')}.mp4` : 'observatory-demo.mp4')))
mkdirSync(dirname(out), { recursive: true })
if (stills) mkdirSync(join(outDir, 'stills'), { recursive: true })

// a fresh demo server each time, so every take starts from the same made-up work
const server = spawn(process.execPath, [join(HERE, '..', 'companion', 'server.mjs'), '--demo', '--port', String(port)], { stdio: ['ignore', 'ignore', 'inherit'] })
let client, rec
const cleanup = async () => { server.kill(); await client?.close().catch(() => {}) }
process.on('SIGINT', async () => { await rec?.abort(); await cleanup(); process.exit(130) })

try {
  const url = `http://127.0.0.1:${port}/`
  for (let i = 0; ; i++) {
    if (await fetch(url).then(r => r.ok, () => false)) break
    if (i > 50) throw new Error(`The demo server did not start on port ${port}. Is something else using it? Try --port.`)
    await sleep(100)
  }

  const { width, height, scale, band } = video
  client = await launch({ width, height, scale, headless: !flag('headed') })
  await client.send('Page.enable'); await client.send('Runtime.enable')
  await client.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: false })
  const overlay = readFileSync(join(HERE, 'lib', 'overlay.js'), 'utf8').replaceAll('__BAND__', String(band))
  await client.send('Page.addScriptToEvaluateOnNewDocument', { source: overlay })
  client.on('Runtime.exceptionThrown', e => console.error('  page error:', e.exceptionDetails.exception?.description ?? e.exceptionDetails.text))
  await client.send('Page.navigate', { url })

  rec = stills
    ? { resume() {}, pause() {}, time: 0, finish: async () => null, abort: async () => {} }
    : await recorder({ client, out, fps, quality: video.jpeg, crf: video.crf })
  const t = director({ client, rec, size: { width, height } })
  await t.until('window.__map && window.__map.state().clusters.length && window.__tour', { timeout: 20 })
  const gpu = await t.js(`(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'none' })()`)
  if (/swiftshader|none/i.test(gpu)) console.warn(`  Warning: Chrome is not drawing on the GPU (${gpu}), so the video may stutter. Try --headed.`)
  await sleep(1500) // the galaxies grow in behind the card

  let previous = null
  for (const scene of play) {
    const follows = previous && scenes.indexOf(scene) === scenes.indexOf(previous) + 1
    // a scene that does not follow the one before it is taken to where it starts, unrecorded
    if (!follows && scene.setup) { await t.caption(); await scene.setup(t) }
    if (!follows && scene !== scenes[0]) await t.cardOff(0)
    const at = rec.time
    rec.resume()
    process.stdout.write(`  ${scene.id.padEnd(14)}`)
    await scene.run(t)
    rec.pause()
    console.log(stills ? 'done' : `${at.toFixed(1).padStart(6)}s  +${(rec.time - at).toFixed(1)}s`)
    if (stills) {
      const shot = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 })
      writeFileSync(join(outDir, 'stills', `${scene.id}.jpg`), Buffer.from(shot.data, 'base64'))
    }
    previous = scene
  }

  const done = await rec.finish()
  if (done) console.log(`\n  ${out}\n  ${done.seconds.toFixed(1)}s at ${fps} fps (${width * scale | 0}×${height * scale | 0}); Chrome sent ${(done.captured / Math.max(1, done.seconds)).toFixed(0)} frames a second`)
  else console.log(`\n  Stills are in ${join(outDir, 'stills')}`)
} catch (e) {
  console.error(`\n  ${e.message}`)
  // what the page looked like when it went wrong
  const shot = await client?.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }).catch(() => null)
  if (shot) { writeFileSync(join(outDir, 'failed.jpg'), Buffer.from(shot.data, 'base64')); console.error(`  The page at that moment: ${join(outDir, 'failed.jpg')}`) }
  await rec?.abort()
  process.exitCode = 1
} finally {
  await cleanup()
}

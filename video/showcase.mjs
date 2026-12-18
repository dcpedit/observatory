import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { features } from './features.mjs'
import { launch } from './lib/cdp.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const preview = process.argv.includes('--proof')
const fps = 60,
  bpm = 120
const tour = ['atlas-api', 'Observatory demo tour']
const world = [...tour, 'newest']
const rings = ['harbor-web', 'dark theme', 'newest']
const agents = ['atlas-api', 'Rate-limit', 'newest']
const wide = ['field-notes', 'Sync notes']
// Beats, destination, start/end [yaw, pitch, distance], super, optional replay.
// Distance is relative to map framing for galaxies, absolute for orbits.
const ui = process.argv.includes('--ui')
const shots = ui
  ? features
  : [
      [4, agents, [-0.48, 0.08, 0.84], [0.36, 0.44, 1.84]],
      [2, rings, [0.55, 0.2, 1.95], [1, 0.06, 1.36]],
      [2, world, [-0.42, 0.32, 1.36], [0.1, 0.14, 0.92]],
      [8, [], [-0.36, 0.12, 0.54], [0.92, 0.75, 1.05], 'A galaxy for every project'],
      [8, ['atlas-api'], [-0.6, 0.08, 1.1], [0.84, 0.54, 0.32], 'A star for every session'],
      [8, wide, [-0.94, 0.12, 2.6], [0.74, 1.16, 9], 'A planet for every prompt'],
      [4, tour, [0.2, 0.8, 5.4], [1.56, 0.16, 1.76]],
      [4, world, [-1, 0.56, 2.5], [0, 0.19, 1.15]],
      [12, world, [0, 0.19, 1.15], [0.64, 0.46, 1.94], 'Tool calls light up the surface', true],
      [2, ['atlas-api', 'auth tests', 'newest'], [-0.5, 0.17, 1.64], [0.14, 0.38, 1.18]],
      [2, ['harbor-web', 'charting library', 'newest'], [-0.42, 0.4, 1.54], [0.32, 0.19, 1.12]],
      [4, rings, [-0.52, 0.09, 1.12], [0.74, 0.46, 2.66]],
      [4, agents, [-0.72, 0.52, 2.5], [0.32, 0.08, 1.3]],
      [2, wide, [0.4, 0.3, 3.6], [0.98, 0.57, 7.8]],
      [2, ['atlas-api'], [0.24, 0.36, 0.4], [0.81, 0.57, 0.93]],
      [8, [], [0.16, 0.28, 0.66], [0.94, 0.6, 1.28], 'OBSERVATORY'],
    ]
const out = here + 'out/'
mkdirSync(out, { recursive: true })
const temp = mkdtempSync(out + 'take-')
const port = ui ? 47620 : 47619
const server = spawn(process.execPath, [here + '../companion/server.mjs', '--demo', '--port', String(port)], {
  stdio: 'ignore',
})
let client, encoder
try {
  client = await launch({ width: 1920, height: 1080 })
  const url = 'http://127.0.0.1:' + port + '/'
  for (let i = 0; ; i++) {
    if (server.exitCode !== null || i > 60) throw Error('Demo server failed')
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      break
    await sleep(100)
  }
  const js = async (expression) => {
    const r = await client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }

  await client.send('Page.enable')
  await client.send('Runtime.enable')
  client.on('Runtime.exceptionThrown', (e) => console.error(e.exceptionDetails.exception?.description))
  if (ui)
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 1.5,
      mobile: false,
    })
  const source = ['overlay', 'cinema', ...(ui ? ['interface'] : [])]
    .map((n) => readFileSync(here + 'lib/' + n + '.js', 'utf8').replaceAll('__BAND__', '0'))
    .join('\n;\n')

  await client.send('Page.addScriptToEvaluateOnNewDocument', { source })
  await client.send('Page.navigate', { url })
  for (let i = 0; !(await js('!!window.__map?.state().clusters.length')); i++) {
    if (i > 150) throw Error('Map unavailable')
    await sleep(100)
  }
  await sleep(ui ? 4000 : 700)
  if (!preview) {
    encoder = spawn(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-framerate',
        String(fps),
        '-f',
        'image2pipe',
        '-vcodec',
        'mjpeg',
        '-i',
        '-',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '16',
        '-pix_fmt',
        'yuv420p',
        temp + '/film.mp4',
      ],
      { stdio: ['pipe', 'ignore', 'inherit'] },
    )
  }
  const done = encoder && once(encoder, 'exit')
  for (const [i, shot] of shots.entries()) {
    const args = ui ? [shot, fps, bpm, !!shots[i + 1]?.[1]] : [shot, fps]
    console.log(i, await js(`${ui ? 'setupUI' : 'prepare'}(...${JSON.stringify(args)})`))
    const count = ((shot[0] * 60) / bpm) * fps
    for (let f = 0; f < count; f += preview ? count / 3 : 1) {
      if (ui) await js(`frameUI(${f / count})`)
      const data = ui
        ? (await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 96, optimizeForSpeed: true }))
            .data
        : await js(`expose(${f / count},${i})`)
      const jpg = Buffer.from(data, 'base64')
      if (preview)
        writeFileSync(
          out + (ui ? 'ui-proof' : 'proof') + String(i * 3 + (3 * f) / count).padStart(2, '0') + '.jpg',
          jpg,
        )
      else if (!encoder.stdin.write(jpg)) await once(encoder.stdin, 'drain')
    }
    if (ui && preview) await js(`frameUI(${(count - 1) / count})`)
  }
  if (encoder) {
    encoder.stdin.end()
    if ((await done)[0]) throw Error('Encoding failed')
    const { score } = await import('./lib/score.mjs')
    writeFileSync(
      temp + '/music.raw',
      score(
        shots.map((s) => s[0]),
        bpm,
        ui ? features.map((s) => s[3]) : [],
      ),
    )
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      temp + '/film.mp4',
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-i',
      temp + '/music.raw',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '256k',
      '-movflags',
      '+faststart',
      out + (ui ? 'observatory-features.mp4' : 'observatory-showcase.mp4'),
    ])
  }
  rmSync(temp, { recursive: true })
} finally {
  encoder?.kill()
  server.kill()
  await client?.close()
}

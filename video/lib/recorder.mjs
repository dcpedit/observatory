// Turns Chrome's screencast into a constant-rate video. Chrome sends a frame whenever the page
// repaints; the latest one is written out as many times as the recording clock calls for, so the
// video keeps real time whatever rate the frames arrive at. The clock stops while paused.
//
// Two passes: while recording, the JPEG frames are only stored (no encoding, so nothing competes
// with Chrome for the machine); afterwards they are encoded to H.264.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { rmSync } from 'node:fs'

const run = async (args, stdio) => {
  const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio })
  p.on('error', e => { console.error(`\n  ffmpeg could not start (${e.message}). Is it installed?`); process.exit(1) })
  return p
}

/**
 * @param {{ client: any, out: string, fps: number, quality: number, crf: number }} o
 */
export async function recorder({ client, out, fps, quality, crf }) {
  const raw = out.replace(/\.[^.]+$/, '') + '.capture.mkv'
  const ff = await run(['-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-', '-c', 'copy', raw], ['pipe', 'inherit', 'inherit'])

  let latest = null, on = false, clock = 0, tick = performance.now(), written = 0, got = 0
  client.on('Page.screencastFrame', f => {
    latest = Buffer.from(f.data, 'base64'); got++
    client.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
  })
  await client.send('Page.startScreencast', { format: 'jpeg', quality, everyNthFrame: 1 })
  const timer = setInterval(() => {
    const now = performance.now()
    if (on && latest) {
      clock += now - tick
      for (const due = Math.floor(clock / 1000 * fps); written < due; written++) ff.stdin.write(latest)
    }
    tick = now
  }, 4)

  return {
    resume() { on = true; tick = performance.now() },
    pause() { on = false },
    /** Seconds of video so far. */
    get time() { return clock / 1000 },
    /** The newest frame, as a JPEG. */
    get frame() { return latest },
    /** Stop without making a video, after something went wrong. */
    async abort() {
      clearInterval(timer)
      ff.stdin.destroy(); ff.kill()
      rmSync(raw, { force: true })
    },
    async finish() {
      clearInterval(timer)
      await client.send('Page.stopScreencast').catch(() => {})
      ff.stdin.end()
      await once(ff, 'close')
      process.stdout.write(`\n  Encoding ${(written / fps).toFixed(0)}s of video…`)
      const enc = await run([
        '-i', raw,
        // JPEG frames are full-range BT.601; a player expects limited-range BT.709
        '-vf', 'scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-movflags', '+faststart', '-an', out,
      ], ['ignore', 'inherit', 'inherit'])
      const [code] = await once(enc, 'close')
      if (code) throw new Error(`ffmpeg failed while encoding; the capture is kept at ${raw}`)
      rmSync(raw, { force: true })
      process.stdout.write(' done\n')
      return { seconds: written / fps, frames: written, captured: got }
    },
  }
}

// A small Chrome DevTools Protocol client: starts Chrome with a throwaway profile and talks to
// one page over Node's built-in WebSocket. No dependencies.

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, platform, tmpdir } from 'node:os'
import { join } from 'node:path'

import { appWindowBrowsers } from '../../companion/platform.mjs'

const CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  ...(platform() === 'win32' ? appWindowBrowsers({ platform: 'win32', home: homedir(), localAppData: process.env.LOCALAPPDATA, programFiles: process.env.ProgramFiles, programFilesX86: process.env['ProgramFiles(x86)'] }) : []),
].filter(Boolean)

const sleep = ms => new Promise(r => setTimeout(r, ms))

/**
 * @param {{ width: number, height: number, scale?: number, headless?: boolean }} o the window's size in CSS pixels, and how many
 *   device pixels each one is drawn with
 * @returns {Promise<{ send: (method: string, params?: object) => Promise<any>, on: (event: string, fn: (p: any) => void) => void, close: () => Promise<void> }>}
 */
export async function launch({ width, height, scale = 1, headless = true }) {
  const bin = CHROME.find(p => existsSync(p))
  if (!bin) throw new Error('Chrome was not found. Set CHROME_PATH to a Chrome or Chromium binary.')
  const profile = mkdtempSync(join(tmpdir(), 'observatory-video-'))
  const proc = spawn(bin, [
    ...(headless ? ['--headless=new'] : []),
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    `--force-device-scale-factor=${scale}`,
    `--use-angle=${platform() === 'darwin' ? 'metal' : platform() === 'win32' ? 'd3d11' : 'default'}`, '--enable-gpu', '--ignore-gpu-blocklist', // the map needs a real GPU, headless or not
    '--hide-scrollbars', '--mute-audio', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    'about:blank',
  ], { stdio: 'ignore' })

  const portFile = join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100)
  if (!existsSync(portFile)) { proc.kill(); throw new Error('Chrome did not open its debugging port.') }
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl)
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = () => fail(new Error('Could not connect to Chrome.')) })

  let next = 1
  const waiting = new Map(), listeners = new Map()
  ws.onmessage = m => {
    const d = JSON.parse(m.data)
    if (d.id) {
      const w = waiting.get(d.id); waiting.delete(d.id)
      if (w) d.error ? w.fail(new Error(`${w.method}: ${d.error.message}`)) : w.ok(d.result)
    } else for (const fn of listeners.get(d.method) ?? []) fn(d.params)
  }
  return {
    send: (method, params = {}) => new Promise((ok, fail) => { const id = next++; waiting.set(id, { ok, fail, method }); ws.send(JSON.stringify({ id, method, params })) }),
    on: (event, fn) => { listeners.set(event, [...(listeners.get(event) ?? []), fn]) },
    close: async () => {
      try { ws.close() } catch {}
      proc.kill()
      await sleep(300)
      rmSync(profile, { recursive: true, force: true })
    },
  }
}

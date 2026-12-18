// Stereo synth score. The edit and arrangement share a quarter-note clock.
export function score(lengths, bpm, actions = []) {
  const reel = actions.length > 0
  const rate = 48000,
    beat = 60 / bpm,
    tau = 2 * Math.PI
  const { sin, exp, min } = Math
  const beats = lengths.reduce((a, b) => a + b)
  const mix = new Float32Array(Math.round(rate * beats * beat) * 2)
  let seed = 101
  const noise = () => (seed = Math.imul(seed, 16807) >>> 0) / 2147483648 - 1
  function voice(at, duration, gain, pan, sample) {
    const start = Math.round(rate * beat * at)
    const end = min(start + Math.round(duration * rate), mix.length / 2)
    for (let i = start; i < end; i++) {
      const t = (i - start) / rate
      const v = gain * sample(t) * min(1, (end - i) / 900, t * 600)
      mix[2 * i] += v * (1 - pan)
      mix[2 * i + 1] += v * (1 + pan)
    }
  }
  function tone(at, n, len, gain, pan = 0, pad = false) {
    const w = tau * 440 * 2 ** ((n - 69) / 12)
    voice(at, len, gain, pan, (t) => {
      const x = w * t
      if (pad)
        return (
          sin((Math.PI * t) / len) ** 1.5 * (sin(x) + 0.47 * sin(x * 1.005) + 0.23 * sin(2 * x - 0.7 * sin(t * 3)))
        )
      return exp((-4 * t) / len) * (sin(x + 1.3 * exp(-12 * t) * sin(x * 2)) + 0.24 * sin(2.003 * x))
    })
  }
  const chords = [
    [26, 53, 57, 60, 64],
    [22, 53, 57, 62, 65],
    [29, 53, 57, 60, 67],
    [24, 52, 55, 60, 62],
    [26, 53, 57, 60, 64],
    [22, 53, 57, 62, 65],
    [31, 55, 58, 62, 69],
    [24, 55, 60, 64, 67],
    [26, 53, 57, 62, 64],
  ]
  for (let bar = 0; bar < beats / 4; bar++) {
    const b = bar * 4
    const [bass, ...notes] = chords[Math.floor(bar / 2) % chords.length]
    notes.forEach((n, k) => tone(b, n, 3.1, 0.052, (k - 1.5) * 0.42, true))
    tone(b, bass, 2.8, 0.29)
    if (b >= beats - 8) continue
    // Pull the rhythm away for the broken tests and the start of replay.
    if (reel && ((b >= 64 && b < 72) || (b >= 104 && b < 112))) {
      for (const j of [0, 1.5, 3]) tone(b + j, notes[2] + 12, 1.5, 0.11, 0.45 - j * 0.3)
      continue
    }
    if (reel && b >= 72) {
      const path = b < 112 ? [2, 0, 1] : [1, 2, 3]
      for (const [k, index] of path.entries()) {
        tone(b + k * 1.5, notes[index] + 12, 1.1, 0.067, 0.4 - k * 0.4, true)
      }
    }
    if (b >= 8) {
      for (const off of [1.5, 2.5, 3.5]) tone(b + off, bass + (off === 2.5 ? 12 : 0), 0.52, 0.17)
      for (let j = 0; j < 16; j++) {
        if (j % 2 && (b < 24 || (b >= 40 && b < 48))) continue
        const n = notes[[0, 2, 1, 3, 2, 1, 3, 1][j % 8]] + 12
        tone(b + j / 4, n, 0.45, j % 4 ? 0.051 : 0.083, sin(j * 3.5) * 0.56)
      }
      for (let j = 0; j < 8; j++) {
        let last = 0
        voice(b + j * 0.5, 0.14, j % 2 ? 0.054 : 0.017, 0.32, (t) => {
          const u = noise(),
            v = u - last
          last = u
          return v * exp(-38 * t)
        })
      }
    }
    if (b >= 16 && b !== 40)
      for (const j of [1, 3]) {
        voice(b + j, 0.32, 0.13, -0.12, (t) => exp(-14 * t) * noise() + exp(-26 * t) * sin(1190 * t))
      }
    for (const j of b < 8 || b === 40 ? [0] : [0, 1, 2, 3]) {
      voice(b + j, 0.46, 0.52, 0, (t) => exp(-9 * t) * sin(tau * (49 * t + 2.1 * (1 - exp(-52 * t)))))
    }
  }
  let cut = 0
  for (const [i, len] of lengths.entries()) {
    const action = actions[i]
    // The cursor arrives two beats into each clip. Echo the clicks, then
    // sweep down through the scale on flights and back up on the rewind.
    const [, ...harmony] = chords[Math.floor(cut / 8) % chords.length]
    if (
      ['project', 'session', 'prompt', 'dive', 'inspect', 'error', 'waiting', 'play', 'scrub'].includes(action)
    ) {
      tone(cut + 2, harmony[2] + 24, 0.19, 0.09, -0.15)
      tone(cut + 2.125, harmony[3] + 24, 0.27, 0.065, 0.15)
    }
    if (['project', 'session', 'dive', 'waiting', 'scrub'].includes(action)) {
      for (let k = 0; k < 4; k++) {
        const note = harmony[action === 'scrub' ? k : 3 - k]
        tone(cut + 2.25 + k * 0.25, note + 12, 0.72, 0.085, k * 0.32 - 0.48)
      }
    }
    if (action === 'finish') {
      for (let k = 0; k < 4; k++) tone(cut + 4 + k * 0.25, harmony[k] + 12, 2.1, 0.115, k * 0.4 - 0.6)
    }
    const n = reel ? harmony[i % 4] + 24 : [74, 81, 84, 86, 81, 79, 76, 81, 86, 77, 81, 84, 86, 88, 91, 86][i % 16]
    tone(cut, n, 2.3, 0.115)
    tone(cut + 0.75, n, 1.6, 0.046, 0.65)
    tone(cut + 1.5, n, 1.4, 0.028, -0.65)
    if (cut) {
      let low = 0
      voice(cut - 1, beat + 0.7, 0.12, 0, (t) => {
        low += 0.17 * (noise() - low)
        return low * exp(-7 * Math.abs(t - beat))
      })
    }
    cut += len
  }
  for (let i = 0; i < mix.length; i++)
    mix[i] = 0.64 * Math.tanh(1.65 * mix[i]) * min(1, (mix.length - i) / (rate * 2.8))
  return Buffer.from(mix.buffer)
}

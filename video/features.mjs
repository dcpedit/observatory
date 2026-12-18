// Beats, destination, camera yaw travel, action, optional initial [pitch, distance].
// A destination starts a fresh shot. Null keeps an in-progress camera move intact.
const atlas = 'atlas-api'
const tour = [atlas, 'Observatory demo tour']
const planet = [...tour, 'newest']
const agents = [atlas, 'Rate-limit', 'newest']
const rings = ['harbor-web', 'dark theme', 'newest']
const wide = ['field-notes', 'Sync notes']
export const features = [
  [8, [], -0.76, 'project'],
  [6, null, 0.88, 'session'],
  [6, null, 0.43, 'dive'],
  [6, null, -0.72, 'inspect'],
  [8, [atlas, 'auth tests', 'newest'], -0.95, 'error'],
  [6, agents, 1.54, null, [0.44, 1.98]],
  [16, rings, 1.16, 'live', [0.42, 1.72]],
  [6, [], 0.48, 'waiting'],
  [6, planet, -0.4, 'play'],
  [8, null, 0.58, 'scrub'],
  [6, wide, 1.42, null, [0.22, 5.7]],
  [6, [], 0.92, 'outro'],
]

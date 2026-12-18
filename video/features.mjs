// Length in beats, destination (null continues the previous shot), heading,
// caption, yaw travel, optional interaction. Navigation lands on beat three.
const atlas = 'atlas-api'
const tour = [atlas, 'Observatory demo tour']
const planet = [...tour, 'newest']
const agents = [atlas, 'Rate-limit', 'newest']
const rings = ['harbor-web', 'dark theme', 'newest']
export const features = [
  [8, agents, 'Observatory', 'See what a single Claude Code prompt set in motion.', 1.25],
  [8, [], 'Live map', 'Every galaxy is a project. Green means work is underway.', -0.64, 'running'],
  [8, null, 'Activity', 'Follow tool calls as they arrive from across your projects.', -0.44, 'feed'],
  [8, null, 'Projects', 'Fly into atlas-api to see its sessions.', 0.36, 'project'],
  [8, null, 'Sessions', 'Each star is a session. Pick one to explore its history.', 0.65, 'session'],
  [8, null, 'Prompts', 'Each orbit holds a prompt. The newest circles closest to the sun.', 1.04, 'prompt'],
  [8, null, 'Low orbit', 'Dive into a prompt to see every tool call it triggered.', 0.52, 'dive'],
  [8, planet, 'Inspect', 'Select a light to see what the tool requested and returned.', 0.36, 'inspect'],
  [
    8,
    [atlas, 'auth tests', 'newest'],
    'Failures',
    'Red fractures mark failed calls. Open one to find out why.',
    -0.48,
    'error',
  ],
  [8, agents, 'Agents', 'Each agent gets a moon. Follow the ribbons to see where work branched.', 1.68, 'agents'],
  [8, [], 'Needs you', 'Jump straight to a session waiting for your input.', 0.34, 'waiting'],
  [8, null, 'Resume', 'Pick up the conversation in Claude.', -0.76, 'resume'],
  [8, rings, 'In progress', 'Watch a new world take shape while Claude works.', 1.22],
  [8, planet, 'Replay', 'Replay a prompt and watch the log rebuild alongside the map.', -0.24, 'play'],
  [8, null, 'Timeline', 'Scrub back to a call and follow what happened next.', 0.36, 'scrub'],
  [8, null, 'Completion', 'See the whole path from the first call to the final reply.', 0.44, 'finish'],
  [4, ['field-notes', 'Sync notes'], 'History', 'Fifteen prompts in orbit.', 0.96],
  [4, rings, 'Live map', 'Back to work in harbor-web.', -0.82],
  [8, [], 'Observatory', 'Explore your own Claude Code sessions.', 0.7, 'outro'],
]

// Made-up projects for demo mode: the pane's /observatory demo and the map's --demo both
// read this one seed, through demo.mjs. Edit it to change what a demo shows.
//
// ago: minutes before now that a session (or a project with nothing featured) last ran.
// profile: what the map draws inside a session (DEMO_PROFILES in server.mjs).
// current: the pane's own session. read: opened since it ran, so not marked unread.
// Sessions past the featured ones are filled in from fillerTitles, older each time.

export const seed = {
  fillerTitles: [
    "Fix the flaky date tests",
    "Bump dependencies",
    "Tidy the README",
    "Rename the config loader",
    "Add request logging",
    "Profile the cold start",
    "Split the settings page",
    "Remove the dead feature flag",
    "Cache the avatar lookups",
    "Explain the build warnings",
    "Port the scripts to TypeScript",
    "Review last week's changes",
  ],
  projects: [
    { name: "atlas-api", parent: "~/Developer", sessions: 24,
      featured: [
        { title: "Fix the login loop on expired tokens", status: "running", ago: 1, profile: "live" },
        { title: "Observatory demo tour", status: "done", ago: 4, profile: "tour", current: true },
        { title: "Rate-limit the public endpoints", status: "done", ago: 95, profile: "agents" },
        { title: "Why do the auth tests fail on CI?", status: "done", ago: 300, profile: "failing", read: true },
      ],
    },
    { name: "harbor-web", parent: "~/Developer", sessions: 41,
      featured: [
        { title: "Choose a charting library for the dashboard", status: "waiting", ago: 3, profile: "waiting" },
        { title: "Add a dark theme toggle to settings", status: "running", ago: 1, profile: "thinking" },
        { title: "Speed up the product search page", status: "done", ago: 140, profile: "complete" },
      ],
    },
    { name: "ledger", parent: "~/Developer", sessions: 12,
      featured: [
        { title: "Reconcile the March import", status: "done", ago: 35, profile: "complete" },
        { title: "Research double-entry libraries", status: "done", ago: 260, profile: "web" },
      ],
    },
    { name: "field-notes", parent: "~/Developer", sessions: 7,
      featured: [
        { title: "Sync notes to the phone app", status: "done", ago: 180, profile: "long" },
        { title: "What does the export format look like?", status: "done", ago: 520, profile: "quick", read: true },
      ],
    },
    { name: "signal-kit", parent: "~/work", sessions: 18,
      featured: [
        { title: "Audit the retry logic across services", status: "done", ago: 540, profile: "agents" },
        { title: "Migrate the CSV export to streams", status: "done", ago: 900, profile: "failing", read: true },
      ],
    },
    { name: "orchard", parent: "~/Developer", sessions: 5,
      featured: [
        { title: "Plan the garden planner MVP", status: "done", ago: 840, profile: "web", read: true },
      ],
    },
    { name: "tessera", parent: "~/work", sessions: 29,
      featured: [
        { title: "Tile renderer memory leak", status: "done", ago: 1200, profile: "complete", read: true },
      ],
    },
    { name: "night-shift", parent: "~/Developer", sessions: 3, ago: 1560 },
    { name: "lumen-docs", parent: "~/work", sessions: 9, ago: 1800 },
    { name: "pipeline", parent: "~/work", sessions: 15, ago: 2880 },
    { name: "cairn", parent: "~/sandbox", sessions: 2, ago: 4320 },
    { name: "quartz", parent: "~/Developer", sessions: 11, ago: 7200 },
    { name: "mosaic", parent: "~/sandbox", sessions: 6, ago: 11520 },
    { name: "relay", parent: "~/work", sessions: 4, ago: 17280 },
    { name: "ferry", parent: "~/sandbox", sessions: 1, ago: 28800 },
    { name: "compass", parent: "~/Developer", sessions: 8, ago: 33000 },
    { name: "beacon-cli", parent: "~/Developer", sessions: 3, ago: 40000 },
    { name: "drift", parent: "~/sandbox", sessions: 2, ago: 46000 },
    { name: "kiln", parent: "~/work", sessions: 14, ago: 52000 },
    { name: "meridian", parent: "~/work", sessions: 6, ago: 60000 },
    { name: "paper-trail", parent: "~/Developer", sessions: 3, ago: 70000 },
    { name: "sundial", parent: "~/sandbox", sessions: 1, ago: 80000 },
    { name: "thistle", parent: "~/Developer", sessions: 5, ago: 95000 },
    { name: "waypoint", parent: "~/work", sessions: 7, ago: 110000 },
    { name: "aurora-ui", parent: "~/Developer", sessions: 10, ago: 125000 },
    { name: "bellows", parent: "~/sandbox", sessions: 2, ago: 140000 },
    { name: "copperline", parent: "~/work", sessions: 4, ago: 160000 },
    { name: "new-idea", parent: "~/Developer", sessions: 0, pinned: true },
  ],
}

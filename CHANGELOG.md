# Islet changelog

## 0.3.0-alpha.1 · Local Windows preview · 2026-12-03

### Focus sessions

- Start from **Tasks → Focus** or the clock beside a task. Choose 25/5, 50/10 or custom focus and break lengths. Pause and resume directly from the island.
- Running focus holds routine notifications. Manual Focus mode remains independent. The timer pauses on Windows suspend and normal exit. Unexpected exits restore the last saved checkpoint in a paused state.
- Completed focus minutes count toward the daily goal, initially 120 minutes. A completed session earns 0 XP below 5 minutes, 2 XP at 5–24 minutes, 5 XP at 25–49 minutes and 10 XP at 50 minutes or more. Reaching the daily goal adds 15 XP once per local day.
- View completed minutes per task and sessions in Activity. Marking a task done remains a separate action. Breaks and stopped timers earn no XP, and focus sessions leave task streaks unchanged.
- Choose a break, another session or Finish at the end of a timer. Toggle water and stretch prompts in focus setup.

### Windows preview

- Reduced background animation work and delayed panel setup until first use. See the [roadmap](ROADMAP.md) for measurements and remaining performance targets.
- Build the unsigned setup ZIP and standalone demo with `npm run build:alpha`. This leaves the public download in place. Quit Islet and back up the shared profile before trying the alpha.

## 0.2.0-beta.1 · Local Windows candidate · 2026-12-03

### Fixed

- An unrelated repository’s PR with the same number could finish a task. Conflicting links are ignored and ambiguous matches require a decision.
- A calendar event ending can suggest a completion. It always requires confirmation.
- Failed task saves now show an unsaved indicator and retry. The desktop checks for unsaved work before quitting.

### Added

- Edit open tasks and restore dismissed ones. Preview note imports and choose what to keep.
- Name the companion and try an offline sample in a skippable, replayable tour.
- Build an isolated beta package with `npm run build:beta`. See the [Windows beta guide](docs/windows-beta.md).

### Compatibility

- Existing profiles keep their tasks, history, preferences, XP and streaks. The first-run tour stays closed for returning users.
- The local service adds note preview, confirm and cancel actions, task restore, save retry and tour completion. Existing direct note creation remains supported.
- Pending note reviews live in memory. Finish or cancel a review before restarting. Reopen the original file or paste the text again after a restart.

## 0.1.0 · Public MVP

- Desktop companion, local task history, note extraction, optional model connections, GitHub and Calendar integrations, rewards and notifications.
- Windows account-specific file permissions, an unsigned Windows x64 setup, a public landing page and a browser demo.

# Islet

A gamified, agentic work companion that lives in a pill at the top of your screen.

*Islet is a working name and the mascot is a placeholder, so swap in your own branding.*

<p align="center">
  <img src="docs/island-extracted.png" width="48%" alt="The island expanding to announce tasks found in uploaded notes" />
  <img src="docs/island-celebrate.png" width="48%" alt="The mascot celebrating a task completed by a merged pull request, with an XP badge and an Undo button" />
</p>

You give it notes and tasks. It watches your tools. When something finishes (a pull request merges, a meeting ends) the island expands, the mascot reacts, and it tells you what it did and why. Finishing work earns XP, levels, streaks, and new looks for the mascot.

This is the MVP described in *Agentic Gamified Companion App Ideas*: a desktop island with an animated mascot, note and task upload, an agent that extracts tasks and detects completion from Google Calendar and GitHub, and basic XP and streaks.

## Try it

You need Node.js 22.12 or newer.

```bash
npm install
```

| I want to... | Run | Then |
| --- | --- | --- |
| **See it right now**, with sample data and buttons that stage events. Nothing is saved. | `npm run dev` | open <http://localhost:5173/?demo> |
| **Use it as a desktop app**: a transparent, always-on-top island at the top of the screen | `npm run desktop` | `Ctrl/Cmd+Shift+Space` opens the panel |
| **Use it in a browser tab** with real data, tools and persistence | `npm start` | open <http://127.0.0.1:4317> |
| Develop the interface with the real service behind it | `npm run dev:server` and `npm run dev` in two terminals | open <http://localhost:5173> |

For a copy that needs no server and no install, run `npm run build:demo` and double-click `dist-demo/islet-demo.html`. It is one self-contained file with the whole interface and the engine inside it.

On macOS the island sits at the top centre of the primary display, where a notch would be. On Windows it floats just below the top edge. Everything outside the island is click-through.

## What it does

**An island that behaves.** It rests as a small black pill with the mascot tucked inside, next to level, XP and streak. When there is something to say, the mascot is pulled out of the pill inside a glass lens: the pill turns to frosted glass with a lit rim and stretches toward it, the lens bends the picture behind it (with a little colour fringing at the edge) as it travels out and grows, then pops, the pill settles back to black and wobbles, and then opens on spring physics for the message. The lens is an SVG displacement filter used as a `backdrop-filter`, which needs Chromium (the browser and Electron both are); elsewhere it falls back to a plain frosted bubble. In the transparent desktop window it can only bend what is drawn inside the window (the pill, the mascot, confetti), not the desktop behind it. When the message is done the mascot goes back in with one of three entrances, chosen at random: the pill reaches out and *sucks it in* through a neck of liquid, the mascot *slashes* the pill open and dives through the cut, or it *punches* the pill, which cracks, bursts and heals around it. Opening the panel docks the mascot in the header. Force one with `?enter=suck|slash|punch`; `node e2e/motion.mjs punch` records it and cuts contact sheets into `e2e/out`. Higher priority messages go first, hovering pauses the timer, and the buttons on a message do real work (Undo, Yes, done, Done).

**Six moods, four stages.** Idle, Thinking, Celebrating, Alert, Sleeping and Chatty, as in the animation spec. The mascot gains a scarf at level 3, a cape at level 5 and a crown at level 8. See [`docs/mascot-states.png`](docs/mascot-states.png), or open `?gallery`.

**Notes in, tasks out.** Paste text or drop a `.txt` / `.md` file. The agent pulls out the actionable items with due dates ("by Friday 3pm", "EOD", "next week"), effort, priority, owners ("Dana to send..."), and links. Repeats of tasks you already have are skipped. Only a 400-character preview of each note is kept, never the full text.

**Done, detected.** Every few minutes it checks GitHub (your merged pull requests and closed issues) and Google Calendar (meetings that ended), then decides which open tasks those events finish:

| Confidence | What happens |
| --- | --- |
| **85% and up** (a task links to the PR, or the event clearly is the task) | Completed automatically, with an **Undo** button. |
| **50% to 85%** | The island asks: *"PR #150 merged. Is "Review pricing page copy" done?"* |
| Below 50% | Ignored. |

Every decision is written to the **Activity** tab with its reason: *"PR #42 merged · The task links to this PR (98% sure)"*. The thresholds can be changed in Settings ("How bold should I be?").

**Game layer, kept optional.**

| | |
| --- | --- |
| XP per task | Quick 10, Medium 25, Big 50 |
| Bonuses | ×1.25 for high priority; +5% per streak day, up to +50% |
| Levels | Level *n* needs 50·n·(n−1) XP in total: 100, 300, 600, 1000... |
| Streak | Consecutive local days with a finished task. A nudge appears in the evening if one is about to end. |
| **Professional mode** | No confetti, calmer animation, plain wording |
| **Focus mode** | The mascot sleeps and updates wait. You get a digest afterwards. |

## Connect your tools

Without any of this, Islet still works: it uses a built-in parser for notes and matches events with simple rules. Connecting tools makes it smarter.

Open the panel, then **Settings > Connections**. Secrets are stored in a file only your user can read and are never sent back to the interface.

- **Claude.** Paste an Anthropic API key. Notes are read, and completions judged, by Claude using structured outputs. The default model is `claude-opus-5-5`; the Settings dropdown offers cheaper, faster ones. If Claude is unreachable it falls back to the built-in parser and tells you once.
- **GitHub.** Paste a fine-grained personal access token with read-only access to pull requests and issues.
- **Google Calendar.** In Google Calendar open *Settings > your calendar > Integrate calendar* and copy the **Secret address in iCal format**. Recurring meetings, cancelled instances and moved instances are handled.

Environment variables work too: `ANTHROPIC_API_KEY`, `ISLET_GITHUB_TOKEN`, `ISLET_ICAL_URL`, `ISLET_MODEL`. Values saved in the app win over the environment.

Data lives in `~/.islet` (browser service) or the app's user-data folder (desktop). Override with `ISLET_DATA_DIR`.

## How it fits together

```
  notes & tasks (you) ─────────────┐
                                   ▼
  GitHub  ──┐               ┌─────────────────────────────┐   messages    ┌────────┐
  Calendar ─┴─► pollers ───►│  engine (packages/core)     │ ────────────► │ island │
                            │  tasks · XP · streaks ·     │  mood + text  │ + panel│
                            │  suggestions · alerts       │               └────────┘
                            └──────────────▲──────────────┘
                                           │ reads notes, judges events
                            agent: Claude, or built-in rules when offline
```

| Package | Role |
| --- | --- |
| `packages/core` | The engine and everything with rules: tasks, XP/levels/streaks, date parsing, the offline agent, notification copy. Pure TypeScript with no I/O, so it also runs in the browser demo. |
| `packages/server` | Local service: JSON persistence, REST + server-sent events, the Claude agent, GitHub and calendar pollers, secrets. |
| `packages/ui` | Preact + Vite interface: island, mascot, panel. Talks to the service, or runs the engine in-page for the demo. |
| `packages/desktop` | Electron shell: transparent always-on-top window, click-through, tray menu, global shortcut. Hosts the service in-process. |

The agent is deliberately **event-driven with single structured calls**, not an open-ended tool loop. Reading a note and judging "does this event finish that task?" are small, fixed-shape decisions, so each is one request with a schema-validated answer. That keeps latency and cost predictable for something that runs all day. Model output is validated and clamped before it can change anything (unknown ids dropped, confidence clamped, invalid dates ignored).

## Security and privacy

- The service listens on `127.0.0.1` only, requires a per-launch token on every API call, rejects unknown `Host` and `Origin` headers (DNS-rebinding and cross-site requests), sends no CORS headers, and serves the interface with a strict Content Security Policy.
- The desktop window has no Node access, an allow-listed preload bridge, denied popups, permissions and outside navigation, and blocks requests to any other origin.
- Secrets sit in a `0600` file and never reach the interface; the settings screen only learns whether each is set.
- Notes are sent to Claude **only if you add an API key**. Note text is not stored.
- Not done yet: encrypting secrets with the OS keychain (Electron `safeStorage`).

## Development

```bash
npm test            # 200+ unit and integration tests (engine, parsers, agents, server, UI logic)
npm run typecheck   # all four packages
npm run build       # UI + service bundle + desktop bundle
```

End-to-end checks drive real browsers and a real Electron process. Install a browser once with `npx playwright install chromium`.

```bash
npm run e2e:demo      # walks the demo, writes screenshots to e2e/out
npm run e2e:server    # real service + fake GitHub/Calendar: note → tasks → PR merged → done
npm run e2e:desktop   # launches Electron (on Linux use: xvfb-run -a npm run e2e:desktop) and checks the window, bridge, click-through and lockdown
node e2e/docs.mjs     # regenerates the screenshots in docs/
```

## What was and was not verified

Verified in the build environment: all unit and integration tests; the service over real HTTP including its security checks, SSE and persistence across restarts; the full UI flow in Chromium against the real service with faked GitHub and Calendar HTTP; the Electron app launched under a virtual display (window geometry, always-on-top, preload isolation, click-through toggling, task flow, lockdown).

**Not** verified, because the environment could not:

- **A live call to the Claude API.** No API key was available. The request shape follows the SDK types and documentation and is checked against a stub, but treat the first real run as the real test. Watch the Activity tab and the Settings status for errors.
- **Real GitHub and Google Calendar accounts.** Both are covered by fixtures and mocked HTTP only.
- **macOS and Windows windowing.** Notch placement over the menu bar, always-on-top above full-screen apps, and click-through forwarding were only exercised on Linux with a virtual display.

## Known gaps and what comes next

Mapped to the roadmap in the ideas document:

- **Rive/Lottie mascot.** The mascot is an SVG state machine with the same six states, so a Rive file can replace it behind the same `mood` and `stage` inputs.
- **Google OAuth, Trello, Notion, Gmail.** Calendar uses the secret iCal address to avoid registering an OAuth app. Add real OAuth when you ship.
- **Retroactive matching.** Events are matched against the tasks that exist when they arrive. A task created after its PR merged will not complete itself.
- **More game.** Quests, boss battles, achievements and team leaderboards (the *Office Quest* and *DevPet* modes) are not built; the engine has room for them.
- **Other formats.** Upload handles text and Markdown. Word and PDF need a parser.
- **Packaging.** No installer, signing or auto-update yet (`electron-builder` is the usual next step).
- **Mobile.** iOS Live Activities and an Android overlay are the follow-on described in the ideas document; the `core` package is shareable with a mobile client.
- **Linux.** Works with limitations; behaviour varies by desktop environment and Wayland.

# Islet

A gamified, agentic work companion that lives in a pill at the top of your screen.

**[Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Windows beta guide](docs/windows-beta.md)**

The public download is v0.1.0. This branch contains the **v0.3.0-alpha.1 focus timer**. Run `npm run build:alpha` on Windows x64 to create `dist/alpha/downloads/islet-windows-x64.zip` and `dist/alpha/demo.html`. The unsigned installer shares the regular Islet profile and Start menu shortcut. Quit Islet and back up `%APPDATA%\Islet` before switching builds.

Open **Tasks → Focus**, or choose the clock on an open task. Pick 25/5, 50/10 or custom minutes. You can pause or resume from the island. Sleep and a normal quit pause the clock. After an unexpected exit Islet restores the last saved checkpoint, normally updated every 30 seconds.

When focus ends, choose **Start break**, **Focus again** or **Finish**. Use **Mark task done** separately. Only completed focus sessions contribute to today's minutes. Check **Activity** for completed sessions or change the daily goal and water reminders in the timer setup.

<p align="center">
  <img src="docs/island-extracted.png" width="48%" alt="The island expanding to announce tasks found in uploaded notes" />
  <img src="docs/island-celebrate.png" width="48%" alt="The mascot celebrating a task completed by a merged pull request, with an XP badge and an Undo button" />
</p>

Give Islet a note, then choose which tasks to keep. A uniquely linked GitHub pull request can finish a task automatically. Meeting endings and uncertain matches ask for confirmation. Finishing work earns XP, levels, streaks and new looks for the mascot.

This is the MVP described in *Agentic Gamified Companion App Ideas*: a desktop island with an animated mascot, note and task upload, an agent that extracts tasks and detects completion from Google Calendar and GitHub, and basic XP and streaks.

## Try it

**Windows x64 desktop download.** [Download the public Windows ZIP](https://github.com/alexisgrantuza/Islet/raw/refs/heads/main/landing/dist/downloads/islet-windows-x64.zip), extract it, and run **Islet Setup.exe**. Choose **Install Islet**, then **Open Islet**. The unsigned setup downloads and verifies Electron on first use and adds Islet to your Start menu. You can also [visit the landing page](https://islet-phi.vercel.app/) or [try the browser demo](https://islet-phi.vercel.app/demo.html).

**Run from source.** You need Node.js 22.12 or newer.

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

**First run.** Open the island to name your companion and try an offline sample. Complete the tour for one task reward or skip it. Replay it in Settings to rename your buddy. Existing profiles go straight to Tasks.

**Review and edit.** Notes lets you select and correct extracted tasks before saving. In Tasks, use the pencil to change a title, details, date, time, effort or priority. Open Dismissed to restore a task. If a write fails, keep Islet open and choose **Retry save**. The app also retries every 30 seconds.

**An island that behaves.** It rests as a small black pill with the mascot tucked inside, next to level, XP and streak. When there is something to say, the mascot is pulled out of the pill like liquid: the pill and a dark halo around the mascot are joined by a stretching neck, the neck lets go, the halo stays around the mascot until it is fully out and then dissolves, and the pill wobbles back and opens on spring physics for the message. The shape is an SVG blur-and-threshold filter, so the merged silhouette is plain black with no glass edge. When the message is done the mascot goes back in. **Settings > Animation** lets you pick how: *Surprise me* (a different one each time), *Pulled in*, *Slash*, *Punch*, or *Simple* (springs only, no effects). In *Pulled in* the pill reaches out and grabs it through a neck of liquid, in *Slash* the mascot cuts the pill open and dives through the cut, and in *Punch* it hits the pill, which cracks, bursts and heals around it. Opening the panel docks the mascot in the header. `?enter=suck|slash|punch` forces one while *Surprise me* is on; `node e2e/motion.mjs punch` records it and cuts contact sheets into `e2e/out`. Higher priority messages go first, hovering pauses the timer, and the buttons on a message do real work (Undo, Yes, done, Done).

**Six moods, four stages.** Idle, Thinking, Celebrating, Alert, Sleeping and Chatty, as in the animation spec. The mascot gains a scarf at level 3, a cape at level 5 and a crown at level 8. See [`docs/mascot-states.png`](docs/mascot-states.png), or open `?gallery`.

**Notes in, tasks out.** Paste text, choose a file, or drag a `.txt` / `.md` file onto the island (see below). The agent pulls out the actionable items with due dates ("by Friday 3pm", "EOD", "next week"), effort, priority, owners ("Dana to send..."), and links. Repeats of tasks you already have are skipped. Only a 400-character preview of each note is kept, never the full text.

**Drop a file on the island.** Drag a text file toward the island and it opens into a drop zone. The mascot comes out of the pill, slides along the card after your cursor, looks at the file, and opens its mouth wider the closer you get; the dashed outline wakes up when the file is over the card. Let go and the file arcs into its mouth, it gulps and chews twice, then a progress bar fills with the mascot riding its head while the note is really being read (by your model, or the offline parser). It ends on a check and "3 tasks found", then hands over to the usual message. A file it cannot use (an image, something over 1 MB) is refused with the reason, and the mascot looks away as you hold it over the card. Leaving without dropping closes the card, and each step has a small sound (open, gulp, a tick every 10 %, done) that follows the sound setting.

<p align="center"><img src="docs/drop-sequence.png" width="46%" alt="Dragging a file over the island, the progress bar with the mascot riding it, and the result" /></p>

**Islets at play.** A read that takes more than about a second (a hosted model, a local one that has to think) is not left to a bar sitting at 90 %. Three small islets slip out of the island's bottom edge, go round it, passing behind and in front of it, and every few seconds two of them meet at one end and have a little chat in speech bubbles (typing dots, a line of text, a small reaction) while the third watches from the other end. They squash, stretch and lean as they move, look at whoever they are talking to, and hop. When the reading is done they cheer together and slip back in. They are decoration only: they never take a click, they do not come out for a quick read, and they keep clear of the mascot when it waits beside a message. They play round the drop card, beside a busy message, or at the foot of the open panel when a note is read from the Notes tab. **Settings > Animation > Islets at play** turns them off; professional mode, focus mode, *Simple* motion and the system's reduced-motion setting turn them off too. `npm run e2e:islets` records them against a slow model on a dark and a light desktop and cuts contact sheets into `e2e/out`.

<p align="center"><img src="docs/islets.png" width="60%" alt="Islets circling the island and chatting while a slow model reads a note" /></p>

**Done, detected.** Every few minutes it checks GitHub (your merged pull requests and closed issues) and Google Calendar (meetings that ended), then decides which open tasks those events finish:

| Confidence | What happens |
| --- | --- |
| At least 85% with one matching GitHub reference on exactly one open task | Completed automatically, with an **Undo** button. |
| At least 50% for other plausible matches, including calendar events | Islet asks for confirmation. |
| Below 50% or a conflicting repository or item reference | Ignored. |

Every decision is written to the **Activity** tab with its reason: *"PR #42 merged · The task links to this PR (98% sure)"*. The thresholds can be changed in Settings ("How bold should I be?").

**Sound, banners, and getting out of the way.**

| | |
| --- | --- |
| Sound | Short chimes made in code (no audio files): a two-note rise for done, an arpeggio for a level-up, a soft question, two low taps for a warning, a quiet pluck for information. Volume and a Play button are in Settings. Focus mode keeps it quiet. |
| Unread count | A message that runs out without being answered adds a number to the pill until you open the panel. |
| Desktop banners | If you are not looking at the island (it is dozing or away, or the browser tab is in the background), urgent messages also appear as a system notification. |
| When idle | After 15 s to 5 min of nothing happening (your choice) the mascot dozes off in a smaller pill; with *Slide away* the island then tucks behind the top edge, leaving a small tab. Hovering the tab, or any message, brings it back. *Stay visible* turns this off. |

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

Open the panel, then **Settings > Connections**. Islet saves connection secrets in your account's private settings file. The interface shows whether a key is configured.

- **AI model: Claude or any other.** Under *AI model* pick **Claude** (paste an Anthropic API key; the default model is `claude-opus-5-5`) or **Any model**, which talks to anything that speaks the OpenAI chat API: OpenAI, OpenRouter, Groq, Together, **Ollama, LM Studio, llama.cpp, vLLM**. Pick a preset (it fills in the address), type the model name, add a key if the service wants one, press **Save**, then **Test connection**. If the model is unreachable or answers badly, Islet falls back to the built-in parser and tells you once. Smaller local models are handled with care: JSON mode is used when the server supports it and skipped when it does not, and replies wrapped in prose, code fences or reasoning blocks are still read. Models that think before they answer (Kimi K2, DeepSeek R1 and the like) are handled too: Islet waits up to three minutes for a reply, reads only the answer and not the reasoning that comes with it, sends no temperature or other sampling settings (some of these models fix them and refuse any other value), and if the server cuts a reply off before the answer because the reasoning used up its output allowance, it asks once more with a bigger one (`max_tokens` 16384) and remembers. The islets keep the island company while it waits.
- **GitHub.** Paste a fine-grained personal access token with read-only access to pull requests and issues.
- **Google Calendar.** In Google Calendar open *Settings > your calendar > Integrate calendar* and copy the **Secret address in iCal format**. Recurring meetings, cancelled instances and moved instances are handled.

Environment variables work too: `ANTHROPIC_API_KEY`, `ISLET_MODEL`, `ISLET_LLM_BASE_URL`, `ISLET_LLM_MODEL`, `ISLET_LLM_API_KEY`, `ISLET_GITHUB_TOKEN`, `ISLET_ICAL_URL`. Values saved in the app win over the environment.

### Try it with a local model

```bash
ollama pull llama3.1:8b        # any instruction-following model of about 7B or more
ollama serve                   # if it is not already running
```

In Islet: **Settings > AI model > Any model > Ollama**, model `llama3.1:8b`, **Save**, **Test connection**. Then open the **Notes** tab, press one of the **Try a sample** buttons (*Meeting notes*, *Messy brain dump*, *Email thread*) and **Extract tasks**. The line under the box says *Your model is reading* when it is your model doing the work, and *Offline parser* when it fell back. For LM Studio use `http://localhost:1234/v1` and the model name it shows.

The [`samples/`](samples/) folder has five files to try, each with an answer key: meeting notes, an email thread, a messy brain dump, a note with a prompt-injection line, and an image that should be refused. Drag one onto the island and compare what comes back with the key to see how well your model reads notes.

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
- Islet stores tasks and preferences in `state.json` and connection settings in `config.json`. On Windows, file access control lists (ACLs) restrict ordinary accounts' access to the account running Islet. Startup also repairs permissions on files from older builds, including interrupted saves and damaged-state backups. Unix saves use mode `0600`.
- These files contain plaintext JSON. Software running as your Windows account can read them, and a local administrator can take ownership. The settings interface reports whether a secret is configured.
- The offline parser runs locally. A connected AI provider receives note text during extraction, before review. Review drafts stay in memory. Saving stores up to 400 characters of preview text, task details and optional summaries.
- Not done yet: encrypting secrets with the OS keychain (Electron `safeStorage`).

## Development

```bash
npm test            # unit and integration tests (engine, parsers, agents, server, UI logic)
npm run e2e:beta    # onboarding, recovery, task editing, review and restart
npm run typecheck   # all four packages
npm run build       # UI + service bundle + desktop bundle
```

The landing page is a static site in `landing/dist/`. Open its `index.html` locally or serve that directory from a static host. Run `npm run build:landing-download` on Windows x64 to rebuild both the Windows setup ZIP and the standalone demo from the current app.

End-to-end checks drive real browsers and a real Electron process (`npm run e2e:idle` also checks the idle behaviour, which takes about 40 seconds). Install a browser once with `npx playwright install chromium`.

```bash
npm run e2e:demo      # walks the demo, writes screenshots to e2e/out
npm run e2e:server    # real service + fake GitHub/Calendar: note → tasks → PR merged → done
npm run e2e:desktop   # launches Electron (on Linux use: xvfb-run -a npm run e2e:desktop) and checks the window, bridge, click-through and lockdown
npm run e2e:drop      # drags a real file onto the island, checks every phase, and records the sequence
npm run e2e:islets    # a slow model reads a dropped note: the islets come out, circle, chat, cheer and go home (and stay away when they should)
node e2e/docs.mjs     # regenerates the screenshots in docs/ (DOCS=1 npx tsx e2e/drop.ts redoes the drop image)
```

## What was and was not verified

Verified in the build environment: all unit and integration tests; the service over real HTTP including its security checks, SSE and persistence across restarts; the full UI flow in Chromium against the real service with faked GitHub and Calendar HTTP; the Electron app launched under a virtual display (window geometry, always-on-top, preload isolation, click-through toggling, task flow, lockdown).

**Not** verified, because the environment could not:

- **A live call to any real model.** No API key and no local model server were available. Claude's request shape follows the SDK types and documentation and is checked against a stub; the any-model path is checked against a fake OpenAI-compatible server (request shape, JSON mode fallback, replies wrapped in prose, missing fields, error messages). No actual Ollama, LM Studio or OpenAI call has been made. The request shape follows the SDK types and documentation and is checked against a stub, but treat the first real run as the real test. Watch the Activity tab and the Settings status for errors.
- **Real GitHub and Google Calendar accounts.** Both are covered by fixtures and mocked HTTP only.
- **Dragging a real file from Finder or Explorer.** The whole sequence is tested with browser drag events carrying a real `File`, in Chromium and in the Electron window. A drag that starts in another app goes through the operating system, and a click-through window cannot normally receive one, so the desktop app watches the cursor and opens the window to the mouse near the island (this is tested with a faked cursor). Whether macOS and Windows then hand the drop to the window has not been tried on those systems.
- **How the islets feel on a real desktop.** Their motion is a small simulation with unit tests (positions stay finite and on screen for minutes, conversations never overlap, the cheer and the way home end cleanly), and the page was checked in Chromium and in the Electron window against a model that takes 6 to 16 seconds, on a dark and a light backdrop. How they look over your own wallpaper, and how smoothly they run on a slow machine, has not been tried.
- **Windowing.** The Windows Electron smoke test covered positioning, click-through, focus and the panel shortcut on one display. Multiple monitors, scaling, full-screen apps and macOS notch placement still need hands-on checks.

## Known gaps and what comes next

Mapped to the roadmap in the ideas document:

- **Rive/Lottie mascot.** The mascot is an SVG state machine with the same six states, so a Rive file can replace it behind the same `mood` and `stage` inputs.
- **Google OAuth, Trello, Notion, Gmail.** Calendar uses the secret iCal address to avoid registering an OAuth app. Add real OAuth when you ship.
- **Retroactive matching.** Events are matched against the tasks that exist when they arrive. A task created after its PR merged will not complete itself.
- **More game.** Quests, boss battles, achievements and team leaderboards (the *Office Quest* and *DevPet* modes) are not built; the engine has room for them.
- **Other formats.** Upload handles text and Markdown. Word and PDF need a parser.
- **Packaging.** The landing page includes a per-user Windows x64 setup. Code signing, auto-update, and native downloads for other platforms remain open.
- **Mobile.** iOS Live Activities and an Android overlay are the follow-on described in the ideas document; the `core` package is shareable with a mobile client.
- **Linux.** Works with limitations; behaviour varies by desktop environment and Wayland.

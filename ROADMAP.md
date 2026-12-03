# Islet roadmap

Islet helps Windows developers capture commitments from notes, follow work through GitHub, and celebrate finished tasks.

**Public release** · [v0.1.0](https://islet-phi.vercel.app/)

**Current build** · v0.3.0-alpha.1 for local Windows testing. The v0.2.0-beta.1 field trial is deferred.

**Next milestone** · Review the focus timer and performance results before starting the v0.3 dashboard. Collect the remaining beta evidence before changing the public download.

[Changes by version](CHANGELOG.md) · [Windows beta guide and test record](docs/windows-beta.md)

Use a checked box for verified work and an open box for planned work. Mark started work **In progress** and mark implemented work awaiting evidence **Testing**. Update this file and the changelog with each release. Include the check or feedback that supports each completed item.

## v0.1 · Foundation

- [x] Floating desktop island, global shortcut, notifications, sound, click-through and idle behavior.
- [x] Six mascot moods, mini companions, four evolution stages, XP, streaks and celebrations.
- [x] Manual tasks, completion and undo, activity history, focus and professional modes.
- [x] Text and Markdown paste, file picker, animated drag-and-drop and offline extraction of dates, priority and effort.
- [x] Optional AI providers, GitHub polling and Google Calendar feeds exercised with fixtures. Live checks are tracked below.
- [x] Per-account Windows permissions on saved data and settings. The files remain plaintext for processes running as that user.
- [x] Public GitHub source, Vercel landing page, interactive browser demo and unsigned x64 setup.
- [x] Baseline at `813d353` passed 310 automated tests and all four package type checks.

## v0.2 · Reliability and Windows beta

### A · Trustworthy automation

- [x] Ignore conflicting GitHub repositories, item numbers and item types even when a model is confident.
- [x] Limit automatic completion to a unique, directly linked GitHub item above the configured threshold. Ask about ambiguous matches and meeting endings.
- [x] Warn on failed saves, retain changes in memory, retry automatically and on demand, and prompt before quitting with unsaved changes.
- [x] Exercise the original cross-repository and failed-write regressions. Verify recovery without duplicate XP.

### B · Task management

- [x] Edit title, details, due date and time, priority and effort.
- [x] Review pasted, picked and dropped notes before creating tasks. Select, correct, cancel or save the note alone.
- [x] Check duplicates again at confirmation without a second model call.
- [x] Restore dismissed tasks without changing XP or streaks. Keep drafts after failed submissions and improve empty states.

### C · First run

- [x] Name a companion, extract an offline sample, finish a task and earn one reward.
- [x] Explain optional model connections, support skipping and replaying the tour, and preserve existing users’ data.

### D · Beta evidence · Remaining checks deferred

- [x] Build the separate Windows beta ZIP and verify its contents, leaving the public ZIP untouched.
- [x] Run automated checks, TypeScript, production builds, browser workflows and the Windows Electron smoke test.
- [x] Measure local startup, idle CPU and combined process memory. See the [test record](docs/windows-beta.md).
- [ ] Repeat on a clean Windows installation, including setup, restart, upgrade and removal.
- [ ] Verify real GitHub, Calendar, one local model and one cloud model with consenting testers and disposable data.
- [ ] Drag a file directly from Explorer. Check multiple monitors, display scaling and full-screen apps.
- [ ] Investigate idle resource usage on representative devices before broader promotion.
- [ ] Collect voluntary feedback from 10–20 Windows developers and review the results after seven days.

**Release criteria** · Keep all checks green. Resolve any confirmed data loss or incorrect automatic completion. Verify the complete real Windows workflow. Aim for a first successful task in under a minute, at least 50% of the original group using Islet on day seven, zero observed incorrect automatic completions and zero confirmed data-loss incidents. Record evidence before changing the public release.

## v0.3 · Daily productivity

### A · Focus timer · Windows alpha

- [x] **A1 · Timer** — Start, pause, resume and stop one timer. Choose 25/5, 50/10 or 1–180 minutes of focus and 1–60 minutes of rest. Restore paused after sleep or relaunch. Engine tests cover interrupted saves and duplicate actions.
- [x] **A2 · Island** — Display time, progress and pause or resume in the compact pill. Keep the timer visible, show the companion working or resting, respect sound and motion settings, and hold routine messages during focus. Browser checks exercise the collapsed controls.
- [x] **A3 · Tasks** — Start with or without an open task. Show completed minutes per task and a separate completion button. The service test verifies that reaching zero leaves the task open.
- [x] **A4 · Rewards** — Count completed focus sessions on the local day they end. Show progress toward a configurable 120-minute default goal. Test XP boundaries, midnight, restarts and task streak independence.
- [x] **A5 · Breaks** — Offer a break, another focus session or Finish. Water and stretch reminders are optional. The demo test covers a full break and another session.
- [x] **A6 · Performance** — Stop hidden animation loops, defer panel setup until first open and update only the visible countdown. Record the Windows measurements below.

#### Verification · 2026-12-03

All 363 tests in 25 files, the four TypeScript checks and the production build passed. The focus, beta, idle and desktop end-to-end checks passed. The Windows test simulated a suspend event and relaunched Electron with a temporary profile. Physical sleep and installation on a clean device remain unverified.

`npm run build:alpha` produced a separate ZIP containing `Islet Setup.exe` and `Read me.txt`. The standalone HTML demo completed a 25-minute session using a simulated clock and started a break from the island. The public ZIP remains unchanged.

#### Windows performance sample · 2026-12-03

Run `npm run e2e:performance` with the pointer away from the island. This run used a temporary Electron profile, default hardware rendering and a 1920 × 1080 display at 100%. Each state settled for ten seconds before 15 readings at two-second intervals. Working sets sum all Electron processes and can count shared pages twice. The timer started through the local service with the panel closed.

| Metric | v0.2 sample | v0.3 alpha | Target |
| --- | --- | --- | --- |
| Launch to visible pill | 3.05 s | 3.65 s | Under 3 s |
| Idle CPU | 6.4–10.8% | 1.79% mean, 0.13–4.01% range | Under 3% mean |
| Active focus CPU | Unmeasured | 2.70% mean, 2.07–2.89% range | Under 5% mean |
| Idle working sets | 394–442 MiB | 347.16 MiB mean, 343.6–349.6 MiB range | Under 350 MiB |
| Active focus working sets | Unmeasured | 351.03 MiB mean, 349.77–354.1 MiB range | Under 350 MiB |

- [ ] Profile startup and memory after opening the panel on additional Windows devices. This single launch exceeded the startup target, and active focus exceeded the memory target. Repeat with the installed app before wider distribution.

### B · Productivity dashboard

- [ ] Show daily and weekly focus time, sessions, completed tasks and XP from saved history.
- [ ] Add a calendar heatmap, level progression and personal records. Cover empty days, local dates and older profiles.

### C · Daily reports

- [ ] Draft an editable standup from completed work, focus time and linked GitHub activity. Let the user review blockers and copy the report.
- [ ] Offer an optional end-of-day reminder and a weekly summary.

### D · Connections

- [ ] Guide users through GitHub and Google OAuth, connection health, reconnect and disconnect. Improve local credential storage.

### E · Interface polish

- [ ] Refine the island, panel and onboarding together. Check keyboard navigation, reduced motion, professional mode and display scaling.

## v0.4 · Living island

- [ ] Bring the landing page’s pixel-art habitat into the app, with progress, day and night scenes.
- [ ] Companion customization, unlockable outfits, decorations, achievements and daily quests.
- [ ] Extend reduced-motion and professional modes to the habitat.

## v0.5 · Workflows

- [ ] PDF, document and image imports with the same review step.
- [ ] Improve natural-language tasks, projects and recurring tasks.
- [ ] Suggest retrospective GitHub matches for approval and prioritize new integrations from feedback.

## v0.6–0.9 · Release preparation

- [ ] Signed Windows installer, standard uninstall, automatic updates and Windows continuous integration.
- [ ] Export, backup, improved credential storage and migration tests.
- [ ] Accessibility and performance review, privacy policy, documentation, opt-in diagnostics and feedback.

## v1.0 · Public launch

- [ ] Verify production integrations, upgrade and rollback on real devices.
- [ ] Finalize the mascot and brand, record a product demo, and refresh the landing page with real workflows.
- [ ] Publish versioned downloads, release notes, a support channel and launch materials.

Revisit later milestones after the beta. Monetization, mobile apps and additional native platforms are outside this Windows release.

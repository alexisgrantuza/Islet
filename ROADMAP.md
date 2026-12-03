# Islet roadmap

Islet helps Windows developers capture commitments from notes, follow work through GitHub, and celebrate finished tasks.

**Public release** · [v0.1.0](https://islet-phi.vercel.app/)

**Candidate** · v0.2.0-beta.1 for 10–20 Windows developers

**Next decision** · Review beta evidence before promoting a new public download.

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

### D · Beta evidence

- [x] Build the separate Windows beta ZIP and verify its contents, leaving the public ZIP untouched.
- [x] Run automated checks, TypeScript, production builds, browser workflows and the Windows Electron smoke test.
- [x] Measure local startup, idle CPU and combined process memory. See the [test record](docs/windows-beta.md).
- [ ] **Testing** · Repeat on a clean Windows installation, including setup, restart, upgrade and removal.
- [ ] **Testing** · Verify real GitHub, Calendar, one local model and one cloud model with consenting testers and disposable data.
- [ ] **Testing** · Drag a file directly from Explorer. Check multiple monitors, display scaling and full-screen apps.
- [ ] Investigate idle resource usage on representative devices before broader promotion.
- [ ] Collect voluntary feedback from 10–20 Windows developers and review the results after seven days.

**Release criteria** · Keep all checks green. Resolve any confirmed data loss or incorrect automatic completion. Verify the complete real Windows workflow. Aim for a first successful task in under a minute, at least 50% of the original group using Islet on day seven, zero observed incorrect automatic completions and zero confirmed data-loss incidents. Record evidence before changing the public release.

## v0.3 · Daily productivity

- [ ] Pomodoro and custom timers, task-linked focus sessions and optional break reminders.
- [ ] Generate a daily summary with links to shipped work, editable standup text and clipboard copy.
- [ ] Weekly insights and guided GitHub and Google OAuth connections.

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

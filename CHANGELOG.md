# Islet changelog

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

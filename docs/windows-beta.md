# Windows developer beta · 0.2.0-beta.1

This is a small Windows x64 test build. [The public site](https://islet-phi.vercel.app/) still offers v0.1.0. We’re checking whether developers can trust automatic completions and get value from the first minute.

## Install and try it

1. Start with an empty Windows test profile if possible. If you already use Islet, quit it from the tray and back up your Islet data first. The beta shares your regular profile and replaces the Start menu shortcut.
2. Use the beta ZIP supplied by the maintainer. Maintainers can produce it on Windows x64 with `npm run build:beta` at `dist/beta/downloads/islet-windows-x64.zip`. The companion browser demo is at `dist/beta/demo.html`.
3. Extract the ZIP. The setup program is unsigned. Only use a build you trust and follow your organization’s installation policy. Open **Islet Setup.exe**, choose **Install Islet**, then **Open Islet**. Setup requires internet access and downloads and verifies the Electron runtime from GitHub.
4. Click the island or press **Ctrl+Shift+Space**. Try the sample note, then mark the tour complete. You can skip it and find **Replay tour** in Settings.
5. Paste two checklist items into Notes. Correct one, deselect the other and confirm. Edit the remaining task, dismiss and restore it, then restart Islet to check your work.
6. To leave the beta, quit Islet, remove its version folder under `%LOCALAPPDATA%\Programs\Islet` and remove its Start menu shortcut. Run the previous installer to restore its shortcut. Keep your separate profile and backup. Restore a backup only with Islet closed, taking care to preserve changes made since the backup.

## Limits and privacy

- No signing, automatic update or standard Windows uninstaller yet. Keep a backup while testing.
- Saved tasks and configuration are stored under the Windows account’s Islet profile. Account permissions restrict access. Applications running under the same account can still read the plaintext files.
- Start with synthetic data. Offline extraction runs on your machine. Enabling a model can send notes, open task information and integration events to the chosen provider. Cancelling the review cannot recall a request already sent.
- Reviews remain in memory until confirmed, cancelled, evicted or restarted. The service retains at most 20 previews. A confirmed note keeps up to 400 characters of preview text plus associated task data and optional summary.
- If **Unsaved** appears, keep Islet open, check available disk space and use **Retry save**. The app retries on its 30-second tick. A crash or forced quit can still lose unsaved work.

## Verification record · 2026-12-03

| Check | Result |
| --- | --- |
| Automated suite | 344 tests passed in 24 files, including Windows file permissions, legacy profiles, mismatched repositories, meeting confirmation and write recovery. |
| Build | All four TypeScript checks and the production build passed. The beta ZIP includes the setup executable and instructions. |
| Browser and local service | Verified tour and replay, failed-save warning and retry, editing, dismiss and restore, selective import, reload and service restart. GitHub, calendar and model responses used fixtures. |
| Native Windows Electron | Temporary profile on one 1920 × 1080 display at 100%. Topmost placement, focus, click-through, shortcut registration, task completion and file review passed. Drops were simulated inside the window. |
| Animation | The drop and slow-model companion sequences passed. Optional recording and contact sheets were omitted on this machine. |

### Performance sample

One local Electron launch under Playwright with a fresh profile took 3.05 seconds to show the pill. After ten seconds of settling, 15 samples at two-second intervals showed 6.4–10.8% summed Electron CPU and 394–442 MiB of combined process working sets. The working set rose, then leveled off near 442 MiB. An earlier run during other tests took 7.07 seconds to start. These measurements include automation overhead and can double-count shared pages. Profile the packaged app over longer idle periods on other devices before wider promotion.

## Checks still needed before wider release

Use disposable content and voluntary test accounts. Do not copy private notes, calendar links, API keys or tokens into feedback.

- **Installation** — On a clean Windows user profile, install, start from the shortcut, finish a task, quit and restart. Repeat over a backed-up v0.1 profile and verify settings, XP and streaks. Check removal.
- **Connections** — Link a test PR, merge it, verify completion and undo. A different repository’s same number must leave it open. Let a calendar event end and verify the task waits for confirmation. Check one local and one cloud model for extraction, cancellation and provider failure.
- **Desktop** — Drag a Markdown file from Explorer and verify nothing is created before confirmation. Try two displays, 125% and 150% scaling, full-screen apps and switching the primary display. Check pointer behavior outside the island.
- **Recovery** — On a disposable test profile, verify the unsaved prompt on quit, then recover a failed write and restart. Record any missing or duplicated tasks.

### Voluntary check-in

Ask 10–20 developers to time their first task from first open. At day seven, ask whether they used Islet that day, which actions felt useful, whether anything was incorrectly completed or lost, and what made them close it. Record aggregate counts, device context and reproduction steps with consent. No automatic telemetry is added.

Aim for a first task in under 60 seconds, at least half the cohort returning on day seven, zero incorrect automatic completions and zero confirmed data loss. Keep the [roadmap](../ROADMAP.md) open until results are available.

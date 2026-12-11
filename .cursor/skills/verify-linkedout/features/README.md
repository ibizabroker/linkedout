# LinkedOut verification map

This directory is the maintained source for verifying user-facing behavior of LinkedOut. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Build output exists at `.output/chrome-mv3` (launch builds unless `--no-build`).
- Start a disposable run with `bun run verify:control -- launch --run-id <id>`.
- Run `bun run verify:control -- doctor --run-id <id>` and require `ok: true`, `headingVisible: true`, and the expected `buildRevision`.
- Never drive a Chromium profile that was not started by this verification run.
- Headed Chromium only (extensions).

## Driving conventions

- Start every recipe from a fresh `open-popup` (or `open-options` for the settings page) unless its preconditions say otherwise.
- `viewport --width 352 --height 640` sizes the tab like the popup, and `scheme --scheme dark` (or `light`) switches the colour scheme. Capture both for UI proof.
- `ext-eval --expression "<js>"` runs a script on the open extension page, for seeding storage or sending a background message. Use it only on a disposable run.
- Prefer ARIA roles and accessible names (`getByRole`) over CSS selectors or coordinates.
- Treat every command as literal. Keep quoted names and flags unchanged.
- Restore disposable run state with `cleanup`. Do not remove proof artifacts.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes an ARIA snapshot and a screenshot in light and dark with the `LinkedOut` heading visible (popup) or the `Blocked companies` heading visible (settings page).
- Record the feature ID and entry point used with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with control-linkedout` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Hide menu](./hide-menu.md) covers the `Hide from results` switch rows: Applied, Viewed, Saved, and Reposted turning hiding on and off, and the readout and message line above them.
- [Applicant limit](./applicant-limit.md) covers the `Limit` switch, the slider, and the number box: default off, enabling at 100, sync between the two, and persistence.
- [Posted date](./posted-date.md) covers the `Posted limit` switch and the `Posted within` slider: default off, enabling at 1 week, moving the period, persistence and turning it off again.
- [Blocked companies](./blocked-companies.md) covers the settings page, opened from `Open settings`: the sidebar, search, the empty state, seeded rows newest first, unblocking, an unreadable list, and the `Blocked` figure in the popup readout.
- [Job tracker](./job-tracker.md) covers the `Job tracker` group and the settings page `Account` pane: Connect Google Sheets, the Connecting state, the Sheet and Status rows, Disconnect, the expired sign-in line, and the hidden group in a build without Google settings.
- [Settings job tracker](./settings-job-tracker.md) covers the settings page `Job tracker` pane: the sheet's rows with search, filters, sort and a count, editing only `Status` and `Notes` with pending, failed and conflict states, rows that moved or were removed in the sheet, and every load state. It is driven against a fake Sheets server, never a real account.
- [Extension identity](./extension-identity.md) covers confirming the built extension name and the popup and settings page titles.

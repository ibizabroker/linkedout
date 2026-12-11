# Settings job tracker

The settings page `Job tracker` pane lists the rows of the connected tracker sheet so a seeker can work through applications without opening Google Sheets. It supports search, filters, sorting and a result count, links each job out to LinkedIn and the sheet to Google, and lets the seeker change only `Status` (a dropdown of the seven statuses) and `Notes`. Every change is written to the sheet. It appears only in a build with Google settings, between `Blocked companies` and `Stats`.

## Sub-features

- `tracker-pane-populated` shows one entry per sheet row, newest applied first, with the count `N jobs`.
- `tracker-pane-search` filters by company, title, location or notes, every word in any order, and `Clear filters` restores the list.
- `tracker-pane-filter-sort` narrows by Status, Workplace and Applied, sorts by the Sort select, and shows `N of M jobs`.
- `tracker-pane-edit-status` changes a status and the sheet cell updates; `Last update` becomes today when it held a date.
- `tracker-pane-edit-note` saves a note on blur; a note starting with `=` lands as text.
- `tracker-pane-read-only` shows company, title, location and the other facts with no edit control.
- `tracker-pane-pending-failed` shows `Saving note…`, then on a failure `Note not saved.` with the typed text kept, `Try again` and `Undo`.
- `tracker-pane-conflict` shows `Note changed in the sheet to "…". Yours was not saved.` with `Keep mine` and `Use sheet's` when the cell changed after it was read.
- `tracker-pane-moved-rows` writes to the right row after rows were sorted, inserted or columns were reordered in the sheet, and refuses with `This row changed or was removed in the sheet.` when the row is gone.
- `tracker-pane-duplicate` marks two identical rows read only.
- `tracker-pane-states` covers not connected, `Reading your sheet…`, `No jobs in your sheet yet.`, `No jobs match these filters.`, `Couldn't read your sheet.`, `Google sign-in expired.` with `Reconnect`, and `Sheet not found.` with `New sheet`.
- `tracker-pane-refresh` re-reads on `Refresh from sheet` and when a row is added by LinkedOut.
- `tracker-pane-hidden` has no `Job tracker` item in a build without Google settings.

## How to get to it (user POV)

- Open the settings page (the gear in the popup, or `options.html`) and choose `Job tracker`, or go to `#tracker`.

## Driving it with control-linkedout

Preconditions:

- A build made with the three Google values in `.env`. Chrome's own sign-in cannot be faked, so use the Edge build, which signs in through a web flow and reads a cached token from storage: `bun run build:edge`, then launch with `LINKEDOUT_EXTENSION_DIR` pointing at `.output/edge-mv3`.
- A fake Sheets server: `FAKE_SHEETS_PORT=4599 bun .cursor/skills/verify-linkedout/bin/fake-sheets.ts` (set `FAKE_SHEETS_ROWS` for the row count). Launch with `LINKEDOUT_VERIFY_FAKE_GOOGLE=http://127.0.0.1:4599 bun run verify:control -- launch --no-build --run-id "$LINKEDOUT_VERIFY_RUN_ID"`. The daemon then answers every `sheets.googleapis.com` and `www.googleapis.com` request from the fake server, so no real Google account or sheet is touched.
- Seed storage with `ext-eval` on `options.html`: a `tracker` document for the sheet `seed_ID-1` and a `tracker-auth-token` of `{ token: 'fake-token', expiresAt: Date.now() + 3.6e6 }`, then set `location.hash = '#tracker'`. Seed the token again after a test that makes the fake answer 401, because the extension discards a token Google rejected.

- **Read.** `open-options`, seed, `snapshot`. The tree has a `searchbox` named `Search company, title, location or notes`, four comboboxes (`Status`, `Workplace`, `Applied`, `Sort`), a list named `Jobs`, and per row a combobox `Status for <Company>, <Title>` and a textbox `Notes for <Company>, <Title>`.
- **Edit a note.** `fill --role textbox --name "Notes for <Company>, <Title>" --value "=SUM(A1) call back"`, then `press --role textbox --name "Notes for <Company>, <Title>" --key Tab`. `GET /__state` on the fake server shows the cell holding that string and `Last update` changed. The log shows a single `updateCells` request with `fields: userEnteredValue`.
- **Edit a status.** Set the select's value and dispatch a bubbling `change` event with `ext-eval`, then read `/__state`.
- **Failed save.** `POST /__set` with `{"fault":{"status":503,"remaining":99,"writesOnly":true}}`, edit a status, and see `Status not saved. Couldn't reach Google.` with `Try again`. Clear the fault with `{"fault":null}` and click `Try saving status again for <Company>, <Title>`.
- **Conflict.** Change the cell in the fake sheet with `POST /__set` (send the whole `rows` array), then edit the same cell in the pane. Click `Keep my note for <Company>, <Title>` or `Use the sheet's note for <Company>, <Title>`.
- **Moved and gone rows.** Reverse `rows` or reverse `header` and `rows` together, edit, and read `/__state`: only the edited row changes. Remove the row, edit, and see `This row changed or was removed in the sheet.`.
- **Proof.** `viewport --width 1280 --height 900` and `viewport --width 390 --height 844`, each with `scheme --scheme light` and `scheme --scheme dark`, then `screenshot` into `.cursor/skills/verify-linkedout/artifacts/settings-job-tracker/`. The `Job tracker` heading is visible.

## Gotchas

- The extension service worker's network can only be routed when Playwright runs with `PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS=1`. The harness sets it itself when `LINKEDOUT_VERIFY_FAKE_GOOGLE` is present. Without the variable, requests go to real Google.
- With the fake server down, every Google call fails. The pane then shows `Couldn't read your sheet.` rather than a crash.
- A write takes three requests (tabs, values, update), so `POST /__set` with `delayMs` multiplies by three.
- Never print the client ID, the manifest key or the extension ID in notes or artifacts. Seed values such as `fake-token` and `seed_ID-1` are not real.

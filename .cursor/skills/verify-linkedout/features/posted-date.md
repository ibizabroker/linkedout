# Posted date

The popup's `Hide from results` group has a fifth switch row, `Older than`, after the four status rows. It is off by default and reads `Shown`. Turning it on starts the period at 1 week and shows radio group `Posted within` (1 day, 3 days, 5 days, 1 week, 2 weeks, 1 month). Choosing `1 day` adds radio group `Hours` (1 hour, 3 hours, 6 hours, 12 hours, 24 hours) with 24 hours chosen. The row value is the period (`1 week`, `6 hours`). A choice is saved at once.

## Sub-features

- `posted-default` shows switch `Older than` off with the value `Shown` and no radio groups.
- `posted-enable` turns the switch on, which reads `1 week`, with radio `1 week` checked and no `Hours` group.
- `posted-hours` chooses radio `1 day`, which adds group `Hours` with `24 hours` checked, then radio `6 hours`, which makes the row read `6 hours`.
- `posted-persist` keeps the switch on and `6 hours` after the popup document is opened again.
- `posted-days` chooses radio `2 weeks`, which reads `2 weeks` and removes group `Hours`.

## How to get to it (user POV)

- Open the LinkedOut toolbar action popup. Verification opens `popup.html` in the loaded extension, which is not a LinkedIn Jobs search.

## Driving it with control-linkedout

Preconditions:

- A healthy launch for `$LINKEDOUT_VERIFY_RUN_ID` (`doctor` reports `ok: true` and `headingVisible: true`).
- The extension storage for this profile has no saved posted limit.
- The tab is sized with `viewport --width 352 --height 640`.

- **Default.** Run `bun run verify:control -- open-popup --run-id "$LINKEDOUT_VERIFY_RUN_ID"`, then snapshot to `.cursor/skills/verify-linkedout/artifacts/posted-date/default.aria.txt`. Switch `Older than` is not checked and reads `Shown`, and there is no radio group.
- **Enable.** Run `bun run verify:control -- click --run-id "$LINKEDOUT_VERIFY_RUN_ID" --role switch --name "Older than"`, then snapshot to `.../posted-date/enabled.aria.txt`. The switch is checked and reads `1 week`, and radio `1 week` in group `Posted within` is checked.
- **Hours.** Click `--role radio --name "1 day"` and snapshot to `.../posted-date/one-day.aria.txt`: the switch reads `1 day` and group `Hours` shows `24 hours` checked. Click `--role radio --name "6 hours"` and snapshot to `.../posted-date/six-hours.aria.txt`: the switch reads `6 hours`.
- **Reopen.** Run `open-popup` again and snapshot to `.../posted-date/reopened.aria.txt`. The switch is checked and still reads `6 hours`.
- **Days.** Click `--role radio --name "2 weeks"` and snapshot to `.../posted-date/two-weeks.aria.txt`. The switch reads `2 weeks` and there is no `Hours` group.
- **Disable.** Click the switch again and snapshot to `.../posted-date/disabled.aria.txt`. It reads `Shown` and the radio groups are gone.
- **Proof.** Choose `1 day` and `6 hours` again, screenshot with `bun run verify:control -- screenshot --run-id "$LINKEDOUT_VERIFY_RUN_ID" --path .cursor/skills/verify-linkedout/artifacts/posted-date/six-hours-light.png`, then `scheme --scheme dark` and `six-hours-dark.png`. Both strips are visible under the `Older than` row.

## Gotchas

- This profile is not a Jobs search, so these steps prove the controls and the saved value only. Hiding itself needs a Jobs search at a linkedin.com URL. With the limit on, each page load sends one `voyagerJobsDashJobPostings` request per up to 25 listed cards, the same request Reposted and the applicant limit use, so a live check shows one request even with the other two off. A hidden card's job must have an `originalListedAt` older than the period (milliseconds since 1970), and no visible card with that field may. Changing the period sends no new request.
- A job counts by its original listing time, so a reposted job first posted long ago is hidden even if it was relisted yesterday. A job with no listing time stays visible.
- The page re-checks card ages every five minutes while the limit is on, so a card at the edge of the period hides without any other change.
- Every choice writes the `posted-limit` key at once as `{ version: 1, enabled, hours }`.
- The switch is named `Older than`. Day radios are named by their period (`1 day`, `1 week`); hour radios by hours (`6 hours`, `24 hours`), so `24 hours` and `1 day` are different handles for the same period.
- If the batch request fails, the fallback downloads `/jobs/view/<id>/` pages one at a time and reads a plain age such as `3 weeks ago`. A reposted job's page has only `Reposted N units ago`, so its listing time stays unknown and the card stays visible.

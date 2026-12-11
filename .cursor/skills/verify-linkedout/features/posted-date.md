# Posted date

The popup has a `Posted date (first listing)` group with a `Posted limit` switch row and a `Posted within` slider row. It is off by default, the slider row is dimmed and disabled while it is off, and turning it on starts the period at 1 week. The row value reads `Off` or `Hide older than 1 week`. The slider moves through 24 hours, 3 days, 1 week, 2 weeks and 1 month, and the choice is saved.

## Sub-features

- `posted-default` shows the switch `Posted limit` off with the value `Off`, a disabled slider and the value `1 week`.
- `posted-enable` turns the switch on, which reads `Hide older than 1 week` and enables the slider.
- `posted-slider` moves the slider one stop with the keyboard and the row value and the right-hand value follow (1 week to 3 days).
- `posted-persist` keeps the switch on and the last period after the popup document is opened again.

## How to get to it (user POV)

- Open the LinkedOut toolbar action popup. Verification opens `popup.html` in the loaded extension, which is not a LinkedIn Jobs search.

## Driving it with control-linkedout

Preconditions:

- A healthy launch for `$LINKEDOUT_VERIFY_RUN_ID` (`doctor` reports `ok: true` and `headingVisible: true`).
- The extension storage for this profile has no saved posted limit.
- The tab is sized with `viewport --width 352 --height 640`.

- **Default.** Run `bun run verify:control -- open-popup --run-id "$LINKEDOUT_VERIFY_RUN_ID"`, then snapshot to `.cursor/skills/verify-linkedout/artifacts/posted-date/default.aria.txt`. The switch `Posted limit` is not checked and reads `Off`, and the slider `Posted within` is disabled.
- **Enable.** Run `bun run verify:control -- click --run-id "$LINKEDOUT_VERIFY_RUN_ID" --role switch --name "Posted limit"`, then snapshot to `.../posted-date/enabled.aria.txt`. The switch is checked and reads `Hide older than 1 week`, and the slider is enabled.
- **Move the slider.** Run `bun run verify:control -- press --run-id "$LINKEDOUT_VERIFY_RUN_ID" --role slider --name "Posted within" --key ArrowLeft`, then snapshot to `.../posted-date/slider-left.aria.txt`. The switch reads `Hide older than 3 days`.
- **Reopen.** Run `open-popup` again and snapshot to `.../posted-date/reopened.aria.txt`. The switch is checked and still reads `Hide older than 3 days`.
- **Disable.** Click the switch again and snapshot to `.../posted-date/disabled.aria.txt`. It reads `Off` and the slider is disabled.
- **Proof.** Screenshot with `bun run verify:control -- screenshot --run-id "$LINKEDOUT_VERIFY_RUN_ID" --path .cursor/skills/verify-linkedout/artifacts/posted-date/enabled-3d-light.png`, then `scheme --scheme dark` and `enabled-3d-dark.png`. The `LinkedOut` heading is visible.

## Gotchas

- This profile is not a Jobs search, so these steps prove the controls and the saved value only. Hiding itself needs a Jobs search at a linkedin.com URL. With the limit on, each page load sends one `voyagerJobsDashJobPostings` request per up to 25 listed cards, the same request Reposted and the applicant limit use, so a live check shows one request even with the other two off. A hidden card's job must have an `originalListedAt` older than the period (milliseconds since 1970), and no visible card with that field may. Changing the period sends no new request.
- A job counts by its original listing time, so a reposted job first posted long ago is hidden even if it was relisted yesterday. A job with no listing time stays visible.
- The page re-checks card ages every five minutes while the limit is on, so a card at the edge of the period hides without any other change.
- A drag changes the cards before it is saved. Only release or a key press writes the `posted-limit` key.
- The switch is named `Posted limit` (the applicant switch is `Limit`); the slider's accessible name is `Posted within`. The thumb reports an index through `aria-valuenow`, so read the switch row for the period.
- If the batch request fails, the fallback downloads `/jobs/view/<id>/` pages one at a time and reads a plain age such as `3 weeks ago`. A reposted job's page has only `Reposted N units ago`, so its listing time stays unknown and the card stays visible.

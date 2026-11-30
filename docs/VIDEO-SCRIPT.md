# Video: corrections for the current cut (ResumeLens_LetTheAgentReviewYou.mp4, 2:44)

Every number below is checked against `docs/wa-review/before.md`, `docs/wa-review/after.md`,
`evidence/proof-before.md`, `evidence/proof-after.md` and `git show --stat 8d183fc`.

## 1. Replace three narration lines (they are not accurate)

| Time | Current line | Replace with | Why |
|---|---|---|---|
| 1:43 | "The fix is about ten lines." | "The fix is a small change in two files." | 8d183fc: 17 lines added, 5 removed across handler.py and the stack |
| 1:59 | "Every item expires in 30 days." | "Every item now has an expiry, and reviews are deleted after 30 days." | The 55 items include rate counters that expire in 1 hour or 2 days |
| 2:15 | "Gateway throttling alone barely helped ... the rest get a clean 429." | "Gateway throttling alone blocked just 1 of 20, so I added a hard spend guard. Now only 3 get through, and the rest are turned away before any model call." | Final burst: 3 x 201, 13 x 429, 4 x 503 (account Lambda concurrency limit) |

Optional: say "I" instead of "we" (solo entry).

## 2. Replace the app-demo shots (0:12 to 0:30)

The current shots show "[mock]" text and the label "MODEL TEXT MOCKED OFFLINE". Use the real
live-site screenshots (real Amazon Bedrock output) in `docs/screenshots/`:

- 0:12 drop PDF: `02-pdf-ready.png`
- 0:16 three reviewers: `03-result-desktop.png`
- 0:24 tick rewrites and re-score: `04-rewrites-selected.png`, then `05-journey-desktop.png` (70 > 72)

Remove the "MODEL TEXT MOCKED OFFLINE" label.

## 3. Add 5 to 8 seconds of real screen recording of the skill

The review and re-review scenes are rebuilt terminals. Add one real clip (or a real screenshot) of
Claude Code showing the `aws-core:aws-well-architected-review` skill running, with a small label
"real session". This proves the Agent Toolkit skill did the review, which is a pass/fail rule.

## 4. Check before export

- Length stays under 3:00 (now 2:44).
- No AWS account ID, keys or emails on screen.
- Upload to YouTube as Public, open the link in a private window.

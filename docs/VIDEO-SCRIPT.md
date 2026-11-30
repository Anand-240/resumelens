# Video script (target 2:45, hard limit 3:00)

Record at 1080p. Use QuickTime screen recording (File > New Screen Recording), or OBS if installed. Talk over it live, or record the voice separately. Zoom the terminal and browser to 125-150% so text is readable on a phone.

| Time | On screen | What you say |
|---|---|---|
| 0:00-0:15 | ResumeLens home page | "This is ResumeLens. It reviews your resume the way a recruiter would. Today it gets reviewed itself." |
| 0:15-0:40 | Upload sample PDF, type role, result page with score ring | "Drop a PDF, name the role, and in a few seconds you get a score, the fixes that matter most, and rewritten bullets. It's serverless: CloudFront, API Gateway, Lambda, DynamoDB and Bedrock, all in one CDK stack." (flash the architecture diagram for 3 seconds) |
| 0:40-1:05 | Claude Code: type the review prompt, scroll the findings | "I ran the Agent Toolkit Well-Architected Review skill on the repo. It found N issues across X pillars." Pause on the one you picked, and highlight it. |
| 1:05-1:25 | Findings list, zoom on the chosen one | "I picked this one because ..." (your one-line reason from WRITEUP). "Here's what it means for a real user." |
| 1:25-1:45 | BEFORE proof: run `./scripts/burst.sh 20` or show DynamoDB item with full resume text | Show the problem live. Numbers on screen. |
| 1:45-2:15 | `git diff` of the fix, then `npm run deploy` (cut the wait) | "The fix is N lines of CDK and Python." Walk through it fast. |
| 2:15-2:35 | AFTER proof: same command, different result; `diff evidence/before.md evidence/after.md` | "Same test after the fix: ..." Numbers on screen. |
| 2:35-2:50 | Re-run the review skill, the finding is gone or resolved | "I ran the review again, and that finding is resolved." |
| 2:50-3:00 | App home page | "One recommendation, one real fix, a measurably better app. Thanks." |

Tips
- Cut the dead time (deploy waits, model thinking). Nobody wants to watch a spinner.
- Keep numbers big and on screen: 20/20 -> 5/20, "forever" -> "30 days".
- Never show AWS account IDs, access keys or real personal resumes on screen. Use samples/sample-resume.txt (export it to PDF).
- Upload to YouTube as Unlisted, or attach directly if the form allows it.

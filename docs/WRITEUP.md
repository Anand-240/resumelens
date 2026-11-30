# ResumeLens: my resume reviewer was keeping every resume forever. An agent's review caught it.

## What I built

ResumeLens is an AI resume reviewer on AWS. You drop a PDF and name the role you want. Three reviewers on Amazon Bedrock (an ATS screener, a hiring manager and a senior engineer) score it in parallel. They list fixes, missing keywords and the interview questions your resume will get you asked. You tick the rewrites you like, ResumeLens swaps them in and scores the resume again, and you see the score journey.

Stack: CloudFront + S3 (OAC), an API Gateway HTTP API, one Python Lambda that fans out three Bedrock Converse calls (Amazon Nova Lite), and DynamoDB. It is one CDK stack.

- Live: https://d283cd9w96z0s.cloudfront.net
- Code: https://github.com/Anand-240/resumelens
- Video: https://youtu.be/hmQIRjFvt5U

## What the Well-Architected Review skill surfaced

I ran the Agent Toolkit `aws-well-architected-review` skill (aws-core plugin), with Claude as the agent, on the repo and the live stack. It read the live framework and evaluated all 307 best practices across 6 pillars, plus the Generative AI Lens (51 of 51). Result: 0 Critical, 3 High, 8 Medium, 8 Low. The three High findings were:

| ID | Finding | Best practice |
|---|---|---|
| WA-H1 | Resume personal data stored in full and kept forever | SEC07-BP04 |
| WA-H2 | Public API with no throttling, where every request triggers three paid model calls | REL05-BP02, COST09-BP02 |
| WA-H3 | PDF parser loaded from a CDN without an integrity check | SEC06-BP04 |

Full report: `docs/wa-review/before.md`.

## Why I chose WA-H1

A resume is a name, an email, a phone number and a work history. Students trust this tool with it. The app only needs the text for the few seconds of the Bedrock call, but it saved every resume in DynamoDB with no expiry. That is the kind of debt nobody notices until it leaks. It also has a clear, live before and after.

I also fixed WA-H2, because an open API in front of a paid model is a direct cost risk. WA-H3 is next.

## What I changed

1. `8d183fc` (SEC07-BP04): the Lambda no longer writes the resume or job description. Every saved review gets `expiresAt` = 30 days, the CDK stack enables DynamoDB TTL, and expired reviews return 404 before TTL deletes them. A one-time script removed the text from the 17 reviews saved earlier.
2. `72c4664` (REL05-BP02): API Gateway stage throttling (2 requests per second, burst 5). I measured it: a burst of 20 still got 10 accepted and only 1 throttled. Stage throttling is best effort.
3. `a4f068e` (REL05-BP02, COST09-BP02): so I added a hard spend guard in the app. Atomic DynamoDB counters allow 3 reviews per 10 seconds and 500 per day, checked before any model call. Excess requests get HTTP 429.

There are 9 new unit tests (27 in total), and 16 browser checks pass against the live site.

## Before and after (live AWS, same commands)

| Check | Before | After |
|---|---|---|
| Stored items holding the full resume text | 7 of 7 | 0 of 55 |
| Items with an expiry | 0 of 7 | 55 of 55 |
| DynamoDB TTL | DISABLED | ENABLED |
| 20 concurrent requests from one client: paid reviews | 10 (30 model calls) | 3 (9 model calls) |
| Same burst: turned away with 429 | 0 | 13 (4 more hit the Lambda concurrency limit, with no model call) |
| Daily review cap | none | 500 |

Evidence: `evidence/proof-before.md`, `evidence/proof-after.md`, `evidence/before.md` and `evidence/after.md`.

I then re-ran the skill. SEC07-BP04, REL05-BP02 and COST09-BP02 are all Resolved, and High findings went from 3 to 1 (`docs/wa-review/after.md`).

What is still open, from the same re-review: saved reviews can quote up to four resume lines word for word (inside the bullet rewrites, deleted with the review after 30 days), and Lambda logs have no retention period yet. WA-H3 (pdf.js integrity check) is also still open.

## What I learned

The review found a privacy problem I did not see, because I was thinking about features, not about data. And measuring the fix mattered: the throttle looked done in the console, but it blocked 1 request in 20 until I enforced a limit myself.

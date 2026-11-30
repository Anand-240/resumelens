# ResumeLens: my resume reviewer was keeping every resume forever. An agent's review caught it.

**Video (2:48):** https://youtu.be/hmQIRjFvt5U
**Live app:** https://d283cd9w96z0s.cloudfront.net
**Code, review reports and evidence:** https://github.com/Anand-240/resumelens

## The idea: a reviewer that got reviewed

Students send the same resume to every job and never learn why they were rejected. I built ResumeLens to give them the review they never get. Then, for this hackathon, I turned the same loop on my own app: **get reviewed, fix one thing, prove it got better.**

## What I built

You drop a PDF and name the role you want. Three AI reviewers on Amazon Bedrock read it at the same time:

- an **ATS screener** that checks the keywords recruiters filter on,
- a **hiring manager** who decides "shortlist or not" and rewrites weak bullets,
- a **senior engineer** who lists the interview questions your resume will get you asked.

You tick the rewrites you like. ResumeLens swaps them into your resume, the panel scores it again, and you see your score journey (for example 70 to 72). The rewrites never invent numbers: where a metric would help, they leave a placeholder like "[N] users" for the student to fill in with a real figure.

![ResumeLens result page on the live site](https://raw.githubusercontent.com/Anand-240/resumelens/main/docs/screenshots/05-journey-desktop.png)

**Architecture (one CDK stack):** CloudFront + S3 (Origin Access Control) for the site, an API Gateway HTTP API, one Python Lambda that fans out three parallel Bedrock Converse calls (Amazon Nova Lite), and DynamoDB for saved reviews and share links. The PDF is parsed in the browser.

## What the Well-Architected Review skill found

I ran the Agent Toolkit `aws-well-architected-review` skill (aws-core plugin), with Claude as the agent, on the repo and the live stack, in full review mode. It read the live framework and evaluated **all 307 best practices across 6 pillars, plus the Generative AI Lens (51 of 51)**.

Result: **0 Critical, 3 High, 8 Medium, 8 Low.** It also credited what was already right: encryption everywhere, a private bucket behind CloudFront, no secrets in code, prompt-injection-resistant prompts with tests, and graceful degradation when one reviewer fails.

The three High findings:

| ID | Finding | Best practice |
|---|---|---|
| WA-H1 | Resume personal data stored in full and kept forever | SEC07-BP04 |
| WA-H2 | Public API with no throttling, where every request triggers three paid model calls | REL05-BP02, COST09-BP02 |
| WA-H3 | PDF parser loaded from a CDN without an integrity check | SEC06-BP04 |

## Why I chose WA-H1

A resume is a name, an email, a phone number and a work history. Students trust this tool with it. The app needs that text for only the few seconds of the Bedrock call, but it saved every resume in DynamoDB with no expiry. Nobody would notice this until it leaked, and the people hurt would be the users, not me. That made it the fix that mattered most.

I also fixed WA-H2, because an open API in front of a paid model is a direct cost risk for any student project.

## What I changed

Each commit maps to one finding:

1. **`8d183fc` (SEC07-BP04).** The Lambda no longer writes the resume or job description to the database; they go only to Bedrock. Every saved review gets `expiresAt` = 30 days, and the CDK stack turns on DynamoDB TTL. Expired reviews return 404 at once, even before TTL deletes them. A one-time script removed the text from the 17 reviews saved earlier.
2. **`72c4664` (REL05-BP02).** API Gateway stage throttling (2 requests per second, burst 5). **Then I measured it: a burst of 20 still got 10 accepted and only 1 throttled.** Stage throttling is best effort.
3. **`a4f068e` (REL05-BP02, COST09-BP02).** So I added a hard spend guard in the app: atomic DynamoDB counters allow 3 reviews per 10 seconds and 500 per day, checked **before** any model call. Extra requests get HTTP 429 with Retry-After.

There are 9 new unit tests (27 in total), and 16 browser checks pass against the live site.

## Before and after, measured on live AWS

Same scripts, same commands, before and after (`evidence/` in the repo):

| Check | Before | After |
|---|---|---|
| Stored items holding the full resume text | **7 of 7** | **0 of 55** |
| Items with an expiry | 0 of 7 | 55 of 55 |
| DynamoDB TTL | DISABLED | ENABLED |
| 20 requests at once: paid reviews | **10 (30 model calls)** | **3 (9 model calls)** |
| 20 requests at once: turned away with 429 | 0 | 13 (4 more hit the Lambda concurrency limit, with no model call) |
| Daily review cap | none | 500 |

**Re-review:** I ran the skill again. SEC07-BP04, REL05-BP02 and COST09-BP02 are all **Resolved**, and High findings went from **3 to 1** (`docs/wa-review/after.md`).

## Who benefits

- **Students:** their resume is no longer stored. The saved review disappears after 30 days.
- **Anyone running an AI app on a student budget:** spend now has a hard ceiling, so one script cannot drain their credits.
- **Real users during a spike:** they get a clear "panel is busy, try again" message instead of a raw error.

## What is still open

From the same re-review: saved reviews can quote up to four resume lines word for word (inside the bullet rewrites, deleted with the review after 30 days), and Lambda logs have no retention period yet. WA-H3 (pdf.js integrity check) is next.

## What I learned

The review found a privacy problem I did not see, because I was thinking about features, not about data. And measuring the fix mattered: the throttle looked done in the console, but it blocked 1 request in 20 until I enforced a limit myself.

# ResumeLens

**See your resume the way a recruiter does.** Drop a PDF, name the role you want, and get a scored, line-by-line review with rewrites you can paste straight back in.

Built for the AWS Builder Center hackathon **"Let the Agent Review You"**: ResumeLens reviews your resume, and then the Agent Toolkit **Well-Architected Review** skill reviewed ResumeLens.

> Live demo: https://d283cd9w96z0s.cloudfront.net
> Video (2:48): https://youtu.be/hmQIRjFvt5U
> Write-up: [docs/WRITEUP.md](docs/WRITEUP.md)

![ResumeLens result page on the live site](docs/screenshots/05-journey-desktop.png)

## What it does

ResumeLens runs the same loop on your resume that this hackathon runs on code: **review, act on one recommendation, prove it improved.**

- **A three-reviewer panel, in parallel.** An ATS screener (keywords, parseability), a hiring manager (impact, shortlist or not) and a senior engineer (depth, red flags) each review independently on Amazon Bedrock. Lambda fans out the three calls concurrently and merges them into one weighted panel score. If one reviewer fails, the others still return.
- **Apply and re-score.** Tick the rewrites you like. They are swapped into your resume text (whitespace-tolerant matching, since PDF extraction mangles spacing) and the panel reviews it again. Every review links to its parent, so you get a **score journey** like `46 > 53 > 71`.
- **Interview questions you will actually get.** The senior engineer quotes specific lines and tells you what they will grill you on.
- **Job-description mode.** Paste a JD for a keyword match against that exact posting.
- **Privacy-minded parsing.** The PDF is parsed in the browser (pdf.js). Only the extracted text is sent.
- **Shareable.** Each review has a short link that shows the panel and the score journey.

Run it locally without AWS (real handler, mocked Bedrock and DynamoDB): `python3 scripts/local_server.py` and open http://localhost:5173.

## Architecture

```mermaid
flowchart LR
  U[Browser<br/>pdf.js parses PDF] -->|HTTPS| CF[CloudFront]
  CF -->|OAC| S3[(S3 static site)]
  U -->|POST /reviews<br/>GET /reviews/id| API[API Gateway<br/>HTTP API]
  API --> L[Lambda<br/>Python 3.12<br/>panel fan-out]
  L -->|3 parallel Converse calls<br/>ATS / HM / ENG| BR[Amazon Bedrock<br/>Nova Lite]
  L --> DDB[(DynamoDB<br/>reviews)]
```

Everything is defined in one AWS CDK (TypeScript) stack: [`lib/resumelens-stack.ts`](lib/resumelens-stack.ts).

| Layer | Service | Why |
|---|---|---|
| Frontend | S3 + CloudFront (Origin Access Control) | Private bucket, HTTPS, global edge cache |
| API | API Gateway HTTP API | Cheapest, lowest-latency API Gateway flavour |
| Compute | Lambda (Python 3.12) | Zero idle cost, scales per request |
| AI | Amazon Bedrock Converse API, Nova Lite | Fast, low-cost model, no model hosting |
| Data | DynamoDB on-demand | Single-key lookups for share links |

## Deploy

Prerequisites: an AWS account, AWS CLI v2 configured, Node.js 20+, and Bedrock model access for **Amazon Nova Lite** in `us-east-1` (Bedrock console, Model access).

```bash
npm install
npx cdk bootstrap        # once per account/region
npm run deploy           # writes outputs.json with SiteUrl and ApiUrl
./scripts/smoke.sh       # end-to-end check
```

Use a different model with `npx cdk deploy -c modelId=<bedrock-model-id>`.

Tear down with `npm run destroy`.

## The Well-Architected review

| | |
|---|---|
| Tool | Agent Toolkit for AWS, `aws-core` plugin, `aws-well-architected-review` skill |
| Agent | Claude (the agent), with the aws-core plugin installed |
| Prompt | `Use the Well-Architected Review skill of Agent Toolkit to review this project.` |
| Raw output | [`docs/wa-review/before.md`](docs/wa-review/) |
| Result | 307 of 307 best practices + Generative AI Lens. 0 Critical, 3 High, 8 Medium, 8 Low |
| Recommendation acted on | **WA-H1, SEC07-BP04**: resume personal data stored in full and kept forever. Also WA-H2, REL05-BP02 / COST09-BP02: no throttling in front of paid model calls |
| Change | [`8d183fc`](https://github.com/Anand-240/resumelens/commit/8d183fc) stop storing resume text + 30-day TTL. [`72c4664`](https://github.com/Anand-240/resumelens/commit/72c4664) stage throttling. [`a4f068e`](https://github.com/Anand-240/resumelens/commit/a4f068e) hard spend guard |
| Re-review after the fix | [`docs/wa-review/after.md`](docs/wa-review/after.md): all three BPs Resolved, High findings 3 to 1 |

| Live check (same commands) | Before | After |
|---|---|---|
| Stored items holding the full resume text | 7 of 7 | 0 of 55 |
| DynamoDB TTL | DISABLED | ENABLED |
| Paid reviews from a burst of 20 requests | 10 (30 model calls) | 3 (9 model calls) |

Full story: [docs/WRITEUP.md](docs/WRITEUP.md).

Live configuration snapshots taken before and after the change by [`scripts/evidence.sh`](scripts/evidence.sh) are in [`evidence/`](evidence/).

## Tests

```bash
npm test                       # 27 unit tests: panel merge, partial failure, history, validation, retention, spend guard, prompt-injection wrapping
npm run dev                    # local preview at http://localhost:5173 (mocked Bedrock + DynamoDB)
npm run test:e2e               # 16 real-browser checks: PDF upload, review, apply + re-score, share link, mobile, dark mode
npm run test:e2e -- <SiteUrl>  # same checks against the deployed CloudFront site
npx cdk synth                  # build the CloudFormation template (no AWS account needed)
```

## Repo layout

```
bin/app.ts                  CDK app entry
lib/resumelens-stack.ts     all infrastructure
lambda/review/handler.py    review API (Bedrock + DynamoDB)
web/                        static frontend (no build step)
scripts/                    smoke test, burst test, evidence snapshots
samples/                    a fictional resume for testing
docs/                       write-up, video script, review output
```

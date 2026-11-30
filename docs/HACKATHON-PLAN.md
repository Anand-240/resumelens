# Hackathon plan (deadline: 30 Nov 11:59 PM PST = 1 Dec 1:29 PM IST)

## Step 0: Setup (about 1 hour)
1. Disk: free at least 8-10 GB (abhi sirf ~1.3 GB free hai). `npm install` alone needs ~400 MB.
2. AWS account + budget alarm: Billing > Budgets > create a $5 monthly cost budget with an email alert.
3. Create an IAM user or SSO user with admin for this account (do not use root keys).
4. `brew install awscli` then `aws configure` (region `us-east-1`). Check with `aws sts get-caller-identity`.
5. Bedrock console (us-east-1) > Model access > enable **Amazon Nova Lite**.

## Step 1: Deploy v1 (about 30 min)
```bash
cd ~/resumelens
git init && git add -A && git commit -m "ResumeLens v1"
npm install
npx cdk bootstrap
npm run deploy
./scripts/smoke.sh
```
Open the SiteUrl from `outputs.json`, upload a PDF and check that the result page renders. Take screenshots.

Important: do NOT harden anything before the review. The point is to show what the agent caught in a real v1.

## Step 2: Run the review (about 30 min)
In Claude Code, inside `~/resumelens`:
```
/plugin install aws-core@claude-plugins-official
/reload-plugins
```
(If "Plugin not found": `/plugin marketplace update claude-plugins-official` and retry.)

Then start recording your screen and send:
```
Use the Well-Architected Review skill of Agent Toolkit to review this project.
```
Save the full output to `docs/wa-review/before.md`.

Snapshot the live config: `./scripts/evidence.sh before`

## Step 3: Pick ONE recommendation
Choose the finding that:
- matters to real users (tell it as a user story, not a framework id),
- can be shown live with a number before and after,
- is a clean, small change (one commit).

Two that a v1 like this tends to get flagged for. Use them only if the review actually raises them:

### A. Resume PII kept forever (Security / data protection)
v1 stores the full resume text in DynamoDB with no expiry. Example fix:
- `lambda/review/handler.py`: stop storing `resumeText` (store only the review), add `expiresAt = now + 30 days`.
- `lib/resumelens-stack.ts`: `timeToLiveAttribute: 'expiresAt'` on the table.
- Proof: before, open an item in the DynamoDB console and the whole resume is there. After, there is no resume text, and `evidence.sh` shows `TTL: ENABLED`.

### B. Anyone can run up the Bedrock bill (Cost / Security: denial-of-wallet)
v1 is a public, unauthenticated API with no throttling, and every request fans out to THREE paid model calls (the panel). The re-score loop makes it easy to fire many. Example fix:
- `lib/resumelens-stack.ts` after the api is created:
  ```ts
  const stage = api.defaultStage!.node.defaultChild as apigw.CfnStage;
  stage.defaultRouteSettings = { throttlingRateLimit: 2, throttlingBurstLimit: 5 };
  ```
- Proof: `./scripts/burst.sh 20` before is all 201s. After, most requests are 429s. Plus `evidence.sh` shows the limits.
- Note: Lambda reserved concurrency often fails on new accounts (the concurrency quota is 10), so rely on API throttling + the budget alarm.

Story-wise, A is the strongest one for a resume app ("my app was quietly hoarding everyone's resumes"). B is the most visual. If the review raises both, do A as the main fix and mention B as next.

## Step 4: Implement, prove, re-review (about 1-2 hours)
```bash
# make the change
git commit -am "Fix: <recommendation>"
npm run deploy
./scripts/smoke.sh
./scripts/evidence.sh after
diff evidence/before.md evidence/after.md
```
Re-run the same review prompt, save it to `docs/wa-review/after.md`, and show that the finding is resolved.

## Step 5: Submit (about 2 hours)
- Fill `docs/WRITEUP.md` (replace every `<...>`), and the README table.
- Record the video following `docs/VIDEO-SCRIPT.md` (under 3:00).
- Push to a public GitHub repo. Check that there are no keys, account IDs or `outputs.json` in it.
- Submit on Builder Center: write-up, video link, repo link.
- Keep the stack running until judging ends, then `npm run destroy`.

## Cost
Nova Lite is fractions of a cent per review. Everything else is free tier at hackathon traffic. Total cost should stay under $1. The budget alarm is your safety net.

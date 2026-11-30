# Well-Architected Review: ResumeLens — re-review after fixes (quick review)

> **Classification: CONFIDENTIAL** — This report contains sensitive infrastructure details and unremediated security findings. Restrict distribution to authorized personnel. Do not post to broadly visible channels or ticketing systems without explicit approval.

_Agent Toolkit for AWS `aws-core` plugin, `aws-well-architected-review` skill, **quick review mode**, run by Claude (agent) on 2026-11-30. Prompt: "Use the Well-Architected Review skill of Agent Toolkit to re-review this project in quick review mode. Focus on the findings fixed since docs/wa-review/before.md: WA-H1 (SEC07-BP04, commit 8d183fc) and WA-H2 (REL05-BP02, COST09-BP02, commits 72c4664 and a4f068e)." Baseline: `docs/wa-review/before.md` (full review, commit def345f). Repository state reviewed: commit 7d2f749. AWS account IDs are shown as `<account-id>`._

## Coverage Audit
- Review mode: quick (question level). Questions evaluated: 57 / 57, with BP-level re-checks for the BPs the fixes touch
- Framework version source: live documentation via ACQUIRE_CORPUS (re-read for this run, not reused)
- Corpus provenance: https://docs.aws.amazon.com/wellarchitected/latest/framework/toc-contents.json, re-read 2026-11-30 over HTTPS with the web-fetch tool. Manifest re-validated: 6 pillars, 57 questions, 307 best practices, the same set as the baseline run
- Evidence: `lib/resumelens-stack.ts`, `lambda/review/handler.py` at commit 7d2f749, the commits 8d183fc, 72c4664 and a4f068e, and live evidence captured from the deployed stack: `evidence/before.md`, `evidence/after.md` (scripts/evidence.sh), `evidence/proof-before.md` (14:59Z), `evidence/proof-after.md` (15:08Z and 15:14Z)
- BP-level status distribution after fixes (baseline in brackets): 83 Implemented [75], 66 Partially Implemented [66], 28 Not Implemented [36], 25 Not Applicable [25], 105 Cannot Determine [105]
- Gap risk after fixes (baseline in brackets): High 1 [6] · Medium 15 [20] · Low 78 [76]

## Verdicts on the fixed findings

| Finding | BP | Before | After | Verdict |
|---|---|---|---|---|
| WA-H1 Resume PII stored in full and kept forever | SEC07-BP04 Define scalable data lifecycle management | Not Implemented · High | Implemented | **Resolved** |
| | SEC07-BP02 Apply data protection controls based on data sensitivity | Partially Implemented · High | Partially Implemented · Low | **Partially resolved** (residual Low) |
| | COST04-BP05 Enforce data retention policies | Not Implemented · Medium | Partially Implemented · Low | **Partially resolved** (log retention still unset) |
| | SUS04-BP03 / SUS04-BP05 / COST04-BP04 / PERF03-BP02 | Not Implemented / Partially Implemented | Implemented | **Resolved** |
| WA-H2 No throttling in front of paid model calls | REL05-BP02 Throttle requests | Not Implemented · High | Implemented | **Resolved** |
| | COST09-BP02 Implement a buffer or throttle to manage demand | Not Implemented · High | Implemented | **Resolved** |
| | COST02-BP05 Implement cost controls | Partially Implemented · High | Partially Implemented · Low | **Partially resolved** (budget not in IaC) |
| | SUS02-BP06 / REL05-BP04 / lens GENOPS02-BP03 | Not Implemented / Partially Implemented | Implemented / Partially Implemented · Low / Implemented | **Resolved** / partially (503s) / **Resolved** |

### WA-H1 — SEC07-BP04: RESOLVED
- **Resume text is no longer written.** The `put_item` call stores only the review, score, history and metadata. `resumeText` and `jobDescription` are gone, and a boolean `usedJobDescription` replaces the JD (`lambda/review/handler.py:272-279`).
- **Every saved review expires.** It gets `expiresAt = now + RETENTION_DAYS * 86400` (`lambda/review/handler.py:277`), with `RETENTION_DAYS = 30` (`lambda/review/handler.py:33`; `lib/resumelens-stack.ts:47`). The table has `timeToLiveAttribute: 'expiresAt'` (`lib/resumelens-stack.ts:32-33`).
- **Expired reviews 404 straight away.** TTL deletes lazily, so `get_review` treats an item past `expiresAt` as gone (`lambda/review/handler.py:299`).
- **Live proof** (same commands before and after):

| Check | Before (14:59Z / 13:47Z) | After (15:08Z / 15:14Z) |
|---|---|---|
| Newest item attributes | include `resumeText` (927 chars: name, e-mail, GitHub, city) and `jobDescription` | no `resumeText`, no `jobDescription`; `expiresAt` present, 30.0 days out |
| DynamoDB TTL | DISABLED | ENABLED |
| Items holding full resume text | 7 of 7 | 0 of 55 |
| Items with an expiry | 0 of 7 | 55 of 55 |

- **Residual (Low, SEC07-BP02).** The hiring-manager reviewer's `rewrittenBullets.before` quotes resume lines word for word (`lambda/review/handler.py:77`, persona `hm`). So up to four resume lines stay inside a saved review for its 30-day life. The data classification is also still undocumented (SEC07-BP01, Medium, unchanged).

### WA-H2 — REL05-BP02 and COST09-BP02: RESOLVED
- **Edge throttling.** The HTTP API `$default` stage now has `throttlingRateLimit: 2` and `throttlingBurstLimit: 5` (`lib/resumelens-stack.ts:71-73`). The live config shows BurstLimit 5 and RateLimit 2.0 (`evidence/after.md`).
- **Hard spend guard in the app.** Atomic DynamoDB counters (`ADD hits` with `ConditionExpression hits < :limit`) allow 3 reviews per 10 s and 500 per day (`lambda/review/handler.py:38-40, 207-229`). The check runs before any Bedrock call and returns HTTP 429 with `retry-after` (`lambda/review/handler.py:260-262`). Spend is now bounded: at most 1,500 model calls a day.
- **Live proof** (`./scripts/burst.sh 20`, 20 concurrent POSTs from one client):

| Run | 201 (paid reviews) | 429 (throttled) | 503 | Bedrock calls |
|---|---|---|---|---|
| Before (14:59Z) | 10 | 0 | 10 | 30 |
| After stage throttling only, 72c4664 (15:08Z) | 10 | 1 | 9 | 30 |
| After spend guard, a4f068e (15:14Z) | 3 | 13 | 4 | 9 |

- **Reading the numbers honestly.** Stage throttling alone barely changed a 20-request burst: API Gateway throttling is best-effort and token-bucket based. The hard guard in a4f068e is what cut paid reviews from 10 to 3 (Bedrock calls from 30 to 9).
- **Residual (Low, REL05-BP04).** The remaining 503s are concurrency rejections before the guard runs. They are consistent with the low default Lambda concurrency quota on a new account, and they cost no Bedrock calls. Recommendation: raise or reserve concurrency, or add an AWS WAF per-IP rate rule (SEC05-BP03, Medium, unchanged). The counter is global, so one heavy client can use up the shared window (availability trade-off). Per-IP limits would address that too.

## Per-question status, before vs after (quick review)
| ID | Question | Before | Risk before | After | Risk after |
|----|----------|--------|-------------|-------|------------|
| OPS01 | OPS 1. How do you determine what your priorities are? | Partially Implemented | Low | Partially Implemented | Low |
| OPS02 | OPS 2. How do you structure your organization to support your business outcomes? | Cannot Determine | — | Cannot Determine | — |
| OPS03 | OPS 3. How does your organizational culture support your business outcomes? | Cannot Determine | — | Cannot Determine | — |
| OPS04 | OPS 4. How do you implement observability in your workload? | Partially Implemented | Low | Partially Implemented | Low |
| OPS05 | OPS 5. How do you reduce defects, ease remediation, and improve flow into production? | Partially Implemented | Medium | Partially Implemented | Medium |
| OPS06 | OPS 6. How do you mitigate deployment risks? | Partially Implemented | Low | Partially Implemented | Low |
| OPS07 | OPS 7. How do you know that you are ready to support a workload? | Partially Implemented | Low | Partially Implemented | Low |
| OPS08 | OPS 8. How do you utilize workload observability in your organization? | Partially Implemented | Medium | Partially Implemented | Medium |
| OPS09 | OPS 9. How do you understand the health of your operations? | Cannot Determine | — | Cannot Determine | — |
| OPS10 | OPS 10. How do you manage workload and operations events? | Not Implemented | Low | Not Implemented | Low |
| OPS11 | OPS 11. How do you evolve operations? | Implemented | — | Implemented | — |
| SEC01 | SEC 1. How do you securely operate your workload? | Partially Implemented | Medium | Partially Implemented | Medium |
| SEC02 | SEC 2. How do you manage authentication for people and machines? | Implemented | — | Implemented | — |
| SEC03 | SEC 3. How do you manage permissions for people and machines? | Partially Implemented | Medium | Partially Implemented | Medium |
| SEC04 | SEC 4. How do you detect and investigate security events? | Partially Implemented | Medium | Partially Implemented | Medium |
| SEC05 | SEC 5. How do you protect your network resources? | Not Implemented | Medium | Not Implemented | Medium |
| SEC06 | SEC 6. How do you protect your compute resources? | Partially Implemented | High | Partially Implemented | High |
| SEC07 | SEC 7. How do you classify your data? | Partially Implemented | High | Partially Implemented **(changed)** | Medium |
| SEC08 | SEC 8. How do you protect your data at rest? | Partially Implemented | Low | Partially Implemented | Low |
| SEC09 | SEC 9. How do you protect your data in transit? | Partially Implemented | Medium | Partially Implemented | Medium |
| SEC10 | SEC 10. How do you anticipate, respond to, and recover from incidents? | Cannot Determine | — | Cannot Determine | — |
| SEC11 | SEC 11. How do you incorporate and validate the security properties of applications throughout the design, development, and deployment lifecycle? | Partially Implemented | Low | Partially Implemented | Low |
| REL01 | REL 1. How do you manage Service Quotas and constraints? | Partially Implemented | Low | Partially Implemented | Low |
| REL02 | REL 2. How do you plan your network topology? | Implemented | — | Implemented | — |
| REL03 | REL 3. How do you design your workload service architecture? | Partially Implemented | Low | Partially Implemented | Low |
| REL04 | REL 4. How do you design interactions in a distributed system to prevent failures? | Partially Implemented | Low | Partially Implemented | Low |
| REL05 | REL 5. How do you design interactions in a distributed system to mitigate or withstand failures? | Partially Implemented | High | Partially Implemented **(changed)** | Medium |
| REL06 | REL 6. How do you monitor workload resources? | Partially Implemented | Medium | Partially Implemented | Medium |
| REL07 | REL 7. How do you design your workload to adapt to changes in demand? | Partially Implemented | Low | Partially Implemented | Low |
| REL08 | REL 8. How do you implement change? | Partially Implemented | Low | Partially Implemented | Low |
| REL09 | REL 9. How do you back up data? | Not Implemented | Medium | Not Implemented | Medium |
| REL10 | REL 10. How do you use fault isolation to protect your workload? | Partially Implemented | Low | Partially Implemented | Low |
| REL11 | REL 11. How do you design your workload to withstand component failures? | Partially Implemented | Medium | Partially Implemented | Medium |
| REL12 | REL 12. How do you test reliability? | Partially Implemented | Low | Partially Implemented | Low |
| REL13 | REL 13. How do you plan for disaster recovery (DR)? | Cannot Determine | — | Cannot Determine | — |
| PERF01 | PERF 1. How do you select appropriate cloud resources and architecture for your workload? | Partially Implemented | Low | Partially Implemented | Low |
| PERF02 | PERF 2. How do you select and use compute resources in your workload? | Partially Implemented | Low | Partially Implemented | Low |
| PERF03 | PERF 3. How do you store, manage, and access data in your workload? | Partially Implemented | Low | Partially Implemented | Low |
| PERF04 | PERF 4. How do you select and configure networking resources in your workload? | Implemented | — | Implemented | — |
| PERF05 | PERF 5. How do your organizational practices and culture contribute to performance efficiency in your workload? | Partially Implemented | Low | Partially Implemented | Low |
| COST01 | COST 1. How do you implement cloud financial management? | Partially Implemented | Low | Partially Implemented | Low |
| COST02 | COST 2. How do you govern usage? | Partially Implemented | High | Partially Implemented **(changed)** | Low |
| COST03 | COST 3. How do you monitor your cost and usage? | Partially Implemented | Low | Partially Implemented | Low |
| COST04 | COST 4. How do you decommission resources? | Partially Implemented | Medium | Partially Implemented **(changed)** | Low |
| COST05 | COST 5. How do you evaluate cost when you select services? | Partially Implemented | Low | Partially Implemented | Low |
| COST06 | COST 6. How do you meet cost targets when you select resource type, size and number? | Partially Implemented | Low | Partially Implemented | Low |
| COST07 | COST 7. How do you use pricing models to reduce cost? | Implemented | — | Implemented | — |
| COST08 | COST 8. How do you plan for data transfer charges? | Implemented | — | Implemented | — |
| COST09 | COST 9. How do you manage demand, and supply resources? | Partially Implemented | High | Partially Implemented **(changed)** | Low |
| COST10 | COST 10. How do you evaluate new services? | Cannot Determine | — | Cannot Determine | — |
| COST11 | COST 11. How do you evaluate the cost of effort? | Implemented | — | Implemented | — |
| SUS01 | SUS 1 How do you select Regions for your workload? | Partially Implemented | Low | Partially Implemented | Low |
| SUS02 | SUS 2 How do you align cloud resources to your demand? | Partially Implemented | Medium | Partially Implemented **(changed)** | Low |
| SUS03 | SUS 3 How do you take advantage of software and architecture patterns to support your sustainability goals? | Implemented | — | Implemented | — |
| SUS04 | SUS 4 How do you take advantage of data management policies and patterns to support your sustainability goals? | Partially Implemented | Medium | Partially Implemented **(changed)** | Low |
| SUS05 | SUS 5 How do you select and use cloud hardware and services in your architecture to support your sustainability goals? | Partially Implemented | Low | Partially Implemented | Low |
| SUS06 | SUS 6 How do your organizational processes support your sustainability goals? | Partially Implemented | Low | Partially Implemented | Low |

## Remaining top items (unchanged by these commits)
| ID | BP | Risk | Next step |
|---|---|---|---|
| WA-H3 | SEC06-BP04 pdf.js loaded from cdnjs without integrity (`web/index.html:143`) | High | Self-host pdf.js or add `integrity`/`crossorigin`; add a CSP response-headers policy |
| WA-M1 | OPS08-BP04, REL06-BP03 no alarms | Medium | Alarms on 5xx, 429 rate and Bedrock throttling with SNS e-mail |
| WA-M2 | SEC03-BP02 `bedrock:InvokeModel` on `*` (`lib/resumelens-stack.ts:54-55`) | Medium | Scope to the Nova Lite model ARN; GetItem/PutItem/UpdateItem only |
| WA-M3 | SEC04-BP01 / COST04-BP05 log retention never expires | Medium / Low | Set Lambda log retention to 30 days |
| — | SEC05-BP03 no per-IP rate rule | Medium | WAF rate-based rule |

## Summary
- **WA-H1 (SEC07-BP04): Resolved.** Resume text is no longer stored, and every review expires after 30 days (0 of 55 items hold resume text; TTL ENABLED).
- **WA-H2 (REL05-BP02, COST09-BP02): Resolved.** There are two layers of throttling. A 20-request burst now produces 3 paid reviews instead of 10, and daily spend is capped.
- **High findings: 3 → 1** (High gap rows: 6 → 1). Only WA-H3 (SEC06-BP04) remains High. Medium gap rows: 20 → 15.

Would you like me to:

- Deep-dive into a specific pillar with expanded analysis?
- Generate IaC templates to remediate a specific finding?
- Create a migration plan for a specific architectural change?
- Compare your workload against a specific WA Lens in detail?
- Generate automated checks (Config rules, custom metrics) for ongoing compliance?
- Produce a WA Tool import for tracking in the AWS console?

# After-proof (captured 2026-11-30T15:08Z, after commits 8d183fc and 72c4664)

## WA-H1: what one stored review item holds (newest item, same command as before)
attributes: createdAt, expiresAt, history, id, latencyMs, modelId, parentId, review, score, targetRole, tokens, usedJobDescription
resumeText present: False
expiresAt present: True | expires in 30.0 days
TTL on table: ENABLED
Items holding full resume text: 0 of 19
Items with an expiry: 19 of 19

## WA-H2: 20 concurrent POST /reviews from one client (same ./scripts/burst.sh 20)
Sending 20 concurrent POST /reviews ...
  10 201
   1 429
   9 503

## WA-H2 after the enforced spend guard (commit a4f068e), same ./scripts/burst.sh 20, captured 15:14Z
Sending 20 concurrent POST /reviews ...
   3 201
  13 429
   4 503

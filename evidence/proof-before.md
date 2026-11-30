# Before-proof (captured 2026-11-30T14:59Z, before any fix)

## WA-H1: what one stored review item holds (DynamoDB GetItem, newest item, attribute names + first 160 chars of resumeText)
attributes: createdAt, history, id, jobDescription, latencyMs, modelId, parentId, resumeText, review, score, targetRole, tokens
resumeText length: 927 chars
resumeText starts: 'Riya Sharma\nriya.sharma@example.com | github.com/example-riya | Pune, India\n\nEDUCATION\nB.Tech in Computer Science, Example Institute of Technology, 2023 - 2027\n'
expiresAt present: False
TTL on table: DISABLED
Items holding full resume text: 7 of 7

## WA-H2: 20 concurrent POST /reviews from one client (./scripts/burst.sh 20)
Sending 20 concurrent POST /reviews ...
  10 201
  10 503

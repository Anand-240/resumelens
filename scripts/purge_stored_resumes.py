"""One-time cleanup for SEC07-BP04: remove resume/job-description text from reviews
saved before the retention fix, and give them the same expiry as new reviews.

Idempotent: items that are already clean are skipped.
Usage: python3 scripts/purge_stored_resumes.py [--dry-run]
Needs AWS credentials in the environment and outputs.json from `npm run deploy`.
"""

import json
import os
import subprocess
import sys

RETENTION_DAYS = 30
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TABLE = json.load(open(os.path.join(ROOT, "outputs.json")))["ResumeLensStack"]["TableName"]
REGION = os.environ.get("AWS_REGION", "us-east-1")
DRY = "--dry-run" in sys.argv


def aws(*args):
    out = subprocess.run(["aws", "--region", REGION, "--output", "json", *args], check=True, capture_output=True, text=True).stdout
    return json.loads(out) if out.strip() else {}


items, start = [], None
while True:
    page = aws("dynamodb", "scan", "--table-name", TABLE,
               "--projection-expression", "id, createdAt, expiresAt, jobDescription, resumeText",
               *(["--exclusive-start-key", json.dumps(start)] if start else []))
    items += page.get("Items", [])
    start = page.get("LastEvaluatedKey")
    if not start:
        break

cleaned = 0
for it in items:
    has_text = "resumeText" in it or "jobDescription" in it
    if not has_text and "expiresAt" in it:
        continue
    created = int(it.get("createdAt", {}).get("N", "0"))
    used_jd = bool(it.get("jobDescription", {}).get("S", ""))
    expires = int(it["expiresAt"]["N"]) if "expiresAt" in it else created + RETENTION_DAYS * 86400
    cleaned += 1
    if DRY:
        continue
    aws("dynamodb", "update-item", "--table-name", TABLE,
        "--key", json.dumps({"id": it["id"]}),
        "--update-expression", "REMOVE resumeText, jobDescription SET expiresAt = :e, usedJobDescription = :j",
        "--expression-attribute-values", json.dumps({":e": {"N": str(expires)}, ":j": {"BOOL": used_jd}}))

print(f"{'Would clean' if DRY else 'Cleaned'} {cleaned} of {len(items)} items "
      f"(removed resume/job-description text, set expiresAt = createdAt + {RETENTION_DAYS} days).")

#!/usr/bin/env bash
# Fire N concurrent review requests and count status codes.
# Useful for showing cost/abuse behaviour before vs after a throttling or concurrency fix.
# Each 200/201 is a real (cheap) Bedrock call, so keep N small. Default 20.
set -euo pipefail
cd "$(dirname "$0")/.."
N="${1:-20}"

API="$(python3 -I -c "import json; print(json.load(open('outputs.json'))['ResumeLensStack']['ApiUrl'])")"
BODY_FILE="$(mktemp)"
python3 -I -c "import json; print(json.dumps({'targetRole':'Backend Engineer Intern','resumeText':open('samples/sample-resume.txt').read()}))" > "$BODY_FILE"

echo "Sending $N concurrent POST /reviews ..."
seq "$N" | xargs -P "$N" -I{} curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$API/reviews" \
  -H 'content-type: application/json' --data-binary "@$BODY_FILE" | sort | uniq -c
rm -f "$BODY_FILE"

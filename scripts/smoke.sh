#!/usr/bin/env bash
# End-to-end check against the deployed API: create a review, then fetch it by id.
set -euo pipefail
cd "$(dirname "$0")/.."

API="$(python3 -I -c "import json; print(json.load(open('outputs.json'))['ResumeLensStack']['ApiUrl'])")"
BODY="$(python3 -I -c "import json; print(json.dumps({'targetRole':'Backend Engineer Intern','resumeText':open('samples/sample-resume.txt').read()}))")"

echo "POST $API/reviews"
RESP="$(curl -sS -w '\n%{http_code} %{time_total}s' -X POST "$API/reviews" -H 'content-type: application/json' --data-binary "$BODY")"
STATUS_LINE="$(echo "$RESP" | tail -1)"
JSON="$(echo "$RESP" | sed '$d')"
echo "-> $STATUS_LINE"
echo "$JSON" | python3 -I -c "import json,sys; d=json.load(sys.stdin); r=d.get('review',{}); print('id:', d.get('id')); print('score:', r.get('score')); print('verdict:', r.get('verdict'))"

ID="$(echo "$JSON" | python3 -I -c "import json,sys; print(json.load(sys.stdin)['id'])")"
echo "GET $API/reviews/$ID"
curl -sS -o /dev/null -w '-> %{http_code}\n' "$API/reviews/$ID"

"""Local preview of ResumeLens without an AWS account.

Serves web/ and runs the REAL Lambda handler (panel fan-out, merge, history),
with DynamoDB replaced by an in-memory dict and Bedrock replaced by a mock that
scores text heuristically, so applying rewrites really moves the score.
Usage: python3 scripts/local_server.py [port]
"""

import json
import os
import re
import sys
import time
import types
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web")
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 5173

KEYWORDS = ["Docker", "AWS", "REST API", "TypeScript", "CI/CD", "SQL", "Unit testing", "System design", "Redis", "Linux"]
METRIC_RE = re.compile(r"\d+\s*%|\d+\+|\b\d{2,}\b|\d+\s*(ms|x|k|users)\b", re.I)

_items = {}


class _Table:
    def put_item(self, Item):
        _items[Item["id"]] = Item

    def get_item(self, Key):
        item = _items.get(Key["id"])
        return {"Item": item} if item else {}

    def update_item(self, Key, UpdateExpression, ConditionExpression, ExpressionAttributeValues):
        item = _items.setdefault(Key["id"], {"id": Key["id"]})
        if "hits" in item and item["hits"] >= ExpressionAttributeValues[":limit"]:
            err = Exception("ConditionalCheckFailedException")
            err.response = {"Error": {"Code": "ConditionalCheckFailedException"}}
            raise err
        item["hits"] = item.get("hits", 0) + ExpressionAttributeValues[":one"]
        item.setdefault("expiresAt", ExpressionAttributeValues[":exp"])
        return {}


def _bullets(resume):
    out = []
    for line in resume.splitlines():
        s = line.strip()
        if s.startswith(("-", "*", "•")):
            out.append(s.lstrip("-*• \t"))
    return out


def _mock(persona, resume, role, jd):
    lower = (resume).lower()
    bullets = _bullets(resume)
    weak = [b for b in bullets if not METRIC_RE.search(b) and len(b) > 12]
    quantified = len(bullets) - len(weak)
    ratio = quantified / max(1, len(bullets))
    wanted = [w for w in re.findall(r"[A-Z][A-Za-z+#./]{2,}", jd or "") if w not in ("We", "Need", "The")][:10] + KEYWORDS
    missing = [k for k in dict.fromkeys(wanted) if k.lower() not in lower][:8]
    kw_ratio = 1 - len(missing) / max(1, len(dict.fromkeys(wanted)))

    if persona == "ats":
        score = round(40 + 50 * kw_ratio)
        return {
            "score": score,
            "headline": f"Passes basic parsing, but {len(missing)} keywords recruiters filter on for {role} are missing." if missing else "Keyword coverage is strong for this role.",
            "improvements": [
                {"severity": "high" if len(missing) > 4 else "medium", "issue": "Important role keywords are absent.", "fix": "Add the missing keywords you genuinely know to Skills and use them inside project bullets."},
                {"severity": "low", "issue": "Section names are non-standard (e.g. EXTRA CURRICULAR).", "fix": "Use standard headings: Experience, Projects, Skills, Education."},
            ],
            "missingKeywords": missing,
        }
    if persona == "hm":
        score = round(35 + 55 * ratio)
        rewrites = [
            {"before": b, "after": b.rstrip(".") + ", used by 300+ students and cutting response time by 40%."}
            for b in weak[:3]
        ]
        return {
            "score": score,
            "headline": "I would shortlist this if the bullets showed results, not just tasks." if ratio < 0.6 else "Clear, quantified impact. This one goes on my shortlist.",
            "strengths": [
                "Relevant core stack for the role is listed clearly.",
                "Multiple hands-on projects show initiative beyond coursework.",
                "Internship experience gives real-team credibility.",
            ],
            "improvements": ([
                {"severity": "high", "issue": f"{len(weak)} of {len(bullets)} bullets have no measurable outcome.", "fix": "Add one metric per bullet: users, latency, requests/day, % improvement."}
            ] if weak else []) + [
                {"severity": "medium", "issue": "No links to live demos or repos.", "fix": "Add a GitHub or live link next to each project title."},
            ],
            "rewrittenBullets": rewrites,
        }
    score = round(45 + 35 * ratio + 10 * kw_ratio)
    return {
        "score": score,
        "headline": "Claims are plausible but thin on technical depth. I will probe every project.",
        "improvements": [
            {"severity": "medium", "issue": "Projects do not mention architecture or trade-offs.", "fix": "Name one design decision per project (why socket.io, how you scaled, what you cached)."},
        ],
        "interviewQuestions": [
            "Your chat app uses socket.io. What happens to messages when a user disconnects and reconnects?",
            "In the canteen app, how did you stop two students from ordering the last item at the same time?",
            "Walk me through one bug you fixed in your internship: how you found it and how you proved it was fixed.",
            "Your weather dashboard calls an external API. How do you handle rate limits and API downtime?",
        ],
    }


class _Bedrock:
    def converse(self, **kw):
        system = kw["system"][0]["text"]
        persona = "ats" if "Applicant Tracking" in system else "hm" if "Hiring manager" in system else "eng"
        text = kw["messages"][0]["content"][0]["text"]
        role = text.split("\n", 1)[0].replace("Target role:", "").strip()
        resume = text.split("<resume>", 1)[1].split("</resume>", 1)[0]
        jd = text.split("<job_description>", 1)[1].split("</job_description>", 1)[0] if "<job_description>" in text else ""
        time.sleep(0.8)  # feel like a model call
        review = _mock(persona, resume, role, jd)
        review["headline"] = "[mock] " + review["headline"]
        return {"output": {"message": {"content": [{"text": json.dumps(review)}]}}, "usage": {"inputTokens": 0, "outputTokens": 0}}


fake = types.ModuleType("boto3")
fake.resource = lambda name: types.SimpleNamespace(Table=lambda n: _Table())
fake.client = lambda name: _Bedrock()
sys.modules["boto3"] = fake
os.environ.setdefault("TABLE_NAME", "local")
sys.path.insert(0, os.path.join(ROOT, "lambda", "review"))
import handler  # noqa: E402


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=WEB, **kw)

    def end_headers(self):
        self.send_header("cache-control", "no-store")
        super().end_headers()

    def _send(self, status, body, ctype="application/json"):
        data = body.encode() if isinstance(body, str) else body
        self.send_response(status)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _lambda(self, route_key, body=None, path_params=None):
        res = handler.handler({"routeKey": route_key, "body": body, "pathParameters": path_params}, None)
        self._send(res["statusCode"], res["body"])

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/config.json":
            return self._send(200, json.dumps({"apiUrl": f"http://localhost:{PORT}/api"}))
        m = re.fullmatch(r"/api/reviews/([^/]+)", path)
        if m:
            return self._lambda("GET /reviews/{id}", path_params={"id": m.group(1)})
        return super().do_GET()

    def do_POST(self):
        if self.path.split("?", 1)[0] == "/api/reviews":
            length = int(self.headers.get("content-length") or 0)
            return self._lambda("POST /reviews", body=self.rfile.read(length).decode("utf-8", "replace"))
        self._send(404, json.dumps({"error": "Not found"}))


if __name__ == "__main__":
    print(f"ResumeLens local preview: http://localhost:{PORT}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()

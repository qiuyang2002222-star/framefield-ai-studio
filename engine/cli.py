"""Command-line client of the same ComfyUI / MCP / detector queue used by the UI."""

import argparse, json, urllib.request, time, sys
from pathlib import Path

base = "http://127.0.0.1:4188/engine"
parser = argparse.ArgumentParser()
parser.add_argument(
    "action",
    choices=[
        "health",
        "upload",
        "scene",
        "image",
        "video",
        "plan",
        "direct",
        "status",
        "shot-prompts",
        "conform",
        "remix",
    ],
)
parser.add_argument("input", nargs="?")
parser.add_argument("--wait", action="store_true")
args = parser.parse_args()
with urllib.request.urlopen(
    urllib.request.Request(base + "/session", headers={"X-Framefield-Session": "local"})
) as r:
    token = json.load(r)["token"]


def call(path, data=None, raw=False):
    b = data if raw else json.dumps(data).encode() if data is not None else None
    q = urllib.request.Request(
        base + path,
        data=b,
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/octet-stream" if raw else "application/json",
        },
    )
    with urllib.request.urlopen(q, timeout=100) as r:
        return json.load(r)


if args.action == "health":
    result = call("/health")
elif args.action == "upload":
    p = Path(args.input)
    result = call("/upload?ext=" + p.suffix[1:].lower(), p.read_bytes(), True)
elif args.action == "status":
    result = call("/jobs/" + args.input)
else:
    body = json.loads(
        Path(args.input).read_text()
        if args.input and args.input != "-"
        else sys.stdin.read()
    )
    result = call("/jobs/" + args.action, body)
    if args.wait:
        while result["status"] not in ("failed", "succeeded"):
            time.sleep(1)
            result = call("/jobs/" + result["id"])
print(json.dumps(result, ensure_ascii=False, indent=2))
if result.get("status") == "failed":
    sys.exit(1)

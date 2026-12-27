"""One adaptive job per process; release VLM, SAM and 3D memory at the end."""

import json, sys
from adaptive import execute


def event(**data):
    print(
        "FRAMEFIELD_EVENT "
        + json.dumps(data, ensure_ascii=False, separators=(",", ":")),
        flush=True,
    )


if __name__ == "__main__":
    try:
        result = execute(
            json.load(sys.stdin),
            lambda n, msg: event(progress=n, message=msg),
            lambda b: event(snapshot=b),
        )
        event(result=result)
    except Exception as exc:
        event(error=str(exc)[:550] or type(exc).__name__)
        sys.exit(1)

"""Loopback-only studio companion. Persistent job records never contain API keys."""

import hmac, secrets, time, threading, json, re, os, shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess, sys
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import JSONResponse, FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
import httpx
from common import ROOT, JOBS, asset, newfile, probe, uid
import comfy, director, scene, post, asyncio

PORT = int(os.environ.get("FRAMEFIELD_PORT", "4188"))
ORIGIN = f"http://127.0.0.1:{PORT}"
DOCS = Path(__file__).resolve().parent.parent / "docs"
TOKEN = secrets.token_urlsafe(28)
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
allowed = [
    ORIGIN,
    f"http://localhost:{PORT}",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "https://qiuyang2002222-star.github.io",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Framefield-Session"],
    expose_headers=["Content-Length", "Content-Range"],
)
pool = ThreadPoolExecutor(max_workers=1)
gate = threading.BoundedSemaphore(7)


@app.middleware("http")
async def protect(req, call):
    if req.headers.get("host", "") not in [f"127.0.0.1:{PORT}", f"localhost:{PORT}"]:
        return JSONResponse({"detail": "仅限本机"}, 403)
    origin = req.headers.get("origin")
    if req.url.path == "/pair" and origin and origin not in allowed[:2]:
        return JSONResponse({"detail": "请直接在本机窗口获取连接码"}, 403)
    if origin and origin not in allowed:
        return JSONResponse({"detail": "未允许此来源"}, 403)
    if (
        req.method == "OPTIONS"
        and origin in allowed
        and req.headers.get("access-control-request-private-network") == "true"
    ):
        return JSONResponse(
            {},
            headers={
                "Access-Control-Allow-Origin": origin,
                "Vary": "Origin",
                "Access-Control-Allow-Private-Network": "true",
                "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
                "Access-Control-Allow-Headers": "authorization,content-type,x-framefield-session",
            },
        )
    res = await call(req)
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["Referrer-Policy"] = "no-referrer"
    if req.url.path.startswith("/engine") or req.url.path == "/pair":
        res.headers["Cache-Control"] = "no-store"
    return res


def auth(r):
    if not hmac.compare_digest(r.headers.get("authorization", ""), "Bearer " + TOKEN):
        raise HTTPException(401, "请连接本机制作引擎")


@app.get("/engine/session")
def own(r: Request):
    if (
        r.headers.get("x-framefield-session") != "local"
        or r.headers.get("sec-fetch-site", "") not in ("", "same-origin")
        or r.headers.get("origin", ORIGIN) not in allowed[:2]
    ):
        raise HTTPException(403)
    return {"token": TOKEN}


@app.get("/pair")
def pair(to: str = "", nonce: str = ""):
    if to in allowed and re.fullmatch(r"[0-9a-f-]{36}", nonce):
        key = secrets.token_urlsafe(16)
        html = (
            '<meta charset="utf-8"><title>连接 Framefield 制作机</title><main style="background:#101b20;color:#cddfe1;padding:32px;font:16px system-ui"><h2>允许这次改编使用本机模型？</h2><p>此操作将原片交给你这台电脑上的制作引擎。连接后自动继续生成，无需粘贴密钥。</p><button id="ok">允许连接并继续</button></main><script nonce="'
            + key
            + '">document.querySelector("#ok").onclick=()=>{if(opener){opener.postMessage('
            + json.dumps({"type": "framefield-pair", "nonce": nonce, "code": TOKEN})
            + ","
            + json.dumps(to)
            + ");window.close()}}</script>"
        )
        return HTMLResponse(
            html,
            headers={
                "X-Frame-Options": "DENY",
                "Content-Security-Policy": "default-src 'none'; script-src 'nonce-"
                + key
                + "'; style-src 'unsafe-inline'; frame-ancestors 'none'",
            },
        )
    return HTMLResponse(
        '<meta charset=utf-8><meta name=viewport content="width=device-width"><title>Framefield 本机连接</title><main style="max-width:640px;margin:10vh auto;padding:24px;font:18px system-ui"><h1>本机制作引擎</h1><p>回到中台的「模型与运行」，粘贴本次连接码。仅授权这次会话访问本机生成与剪辑服务。</p><code style="overflow-wrap:anywhere">'
        + TOKEN
        + '</code><p>或 <a href="/studio/">直接使用本机中台</a>，无需粘贴连接码。</p></main>',
        headers={
            "X-Frame-Options": "DENY",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        },
    )


@app.get("/engine/ping")
def ping():
    # Public identity only. Capabilities, sessions, uploads and jobs keep their own access rules.
    return {"service": "framefield-companion", "protocol": 1}


@app.get("/engine/health")
def health(r: Request):
    auth(r)
    from adaptive import capabilities as model_options

    try:
        local = httpx.get(
            os.environ.get("DIRECTOR_LOCAL_URL", "http://127.0.0.1:8093/v1")
            + "/models",
            headers={"Authorization": "Bearer " + os.environ["LLAMA_API_KEY"]}
            if os.environ.get("LLAMA_API_KEY")
            else {},
            timeout=2,
        ).is_success
    except Exception:
        local = False
    return {
        "adaptive": model_options(),
        "comfy": comfy.capabilities(),
        "scene": (ROOT / "weights/transnetv2.onnx").is_file(),
        "mcp": True,
        "localPlanner": local,
        "remix": {
            "available": all(
                (ROOT / "weights" / x).is_file()
                for x in ["instance-coco.pth", "u2netp.onnx"]
            )
            and shutil.which("say") is not None,
            "segmenters": ["Mask R-CNN", "U²-NetP"],
            "voice": "Tingting",
        },
    }


@app.get("/engine/files/{name}")
def result(name):
    try:
        p = asset(name)
    except ValueError:
        raise HTTPException(404, "素材不存在")
    return FileResponse(p, filename=p.name if p.suffix == ".zip" else None)


@app.post("/engine/upload")
async def upload(r: Request, ext: str):
    auth(r)
    if ext not in ("mp4", "mov", "webm", "png", "jpg", "webp"):
        raise HTTPException(400, "不支持的素材格式")
    p = newfile(ext)
    n = 0
    try:
        with p.open("wb") as f:
            async for chunk in r.stream():
                n += len(chunk)
                if n > 80 * 1048576:
                    raise HTTPException(413, "单个素材限 80 MB")
                f.write(chunk)
        meta = probe(p)
        return {"asset": p.name, **meta}
    except Exception as e:
        p.unlink(missing_ok=True)
        if isinstance(e, HTTPException):
            raise
        raise HTTPException(400, "无法解码此素材")


@app.post("/engine/demo")
def demo_asset(r: Request):
    auth(r)
    p = newfile("mp4")
    shutil.copyfile(DOCS / "assets/zest-reel.mp4", p)
    return {"asset": p.name, "name": "工作室原创 ZEST 样片", **probe(p)}


def rec(j):
    if not re.fullmatch(r"[a-f0-9-]{36}", j):
        raise HTTPException(404)
    return JOBS / (j + ".json")


def run_adaptive(data, update, publish):
    log = ROOT / "logs/adaptive.log"
    log.parent.mkdir(exist_ok=True)
    result = None
    error = ""
    with (
        log.open("ab") as err,
        subprocess.Popen(
            [sys.executable, "-u", str(Path(__file__).with_name("adaptive_worker.py"))],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=err,
            text=True,
        ) as proc,
    ):
        proc.stdin.write(json.dumps(data, ensure_ascii=False))
        proc.stdin.close()
        for line in proc.stdout:
            if not line.startswith("FRAMEFIELD_EVENT "):
                continue
            item = json.loads(line[len("FRAMEFIELD_EVENT ") :])
            if "progress" in item:
                update(item["progress"], item["message"])
            elif "snapshot" in item:
                publish(item["snapshot"])
            elif "result" in item:
                result = item["result"]
            elif "error" in item:
                error = item["error"]
        status = proc.wait()
    if status != 0 or result is None:
        raise ValueError(error or "模型进程提前退出，已完成的环节会在下次复用。")
    return result


def write(j, data):
    p = rec(j)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False))
    tmp.replace(p)


async def small(r, limit=65536):
    b = bytearray()
    async for chunk in r.stream():
        b += chunk
        if len(b) > limit:
            raise HTTPException(413)
    try:
        return json.loads(b)
    except ValueError:
        raise HTTPException(400, "无效 JSON")


@app.post("/engine/jobs/{kind}")
async def submit(kind: str, r: Request):
    auth(r)
    d = await small(r, 1024 * 1024 if kind in ("conform", "remix") else 65536)
    if kind not in (
        "scene",
        "image",
        "video",
        "plan",
        "direct",
        "shot-prompts",
        "conform",
        "remix",
    ):
        raise HTTPException(404)
    if not isinstance(d, dict):
        raise HTTPException(400)
    if kind == "remix":
        from remix import request_signature as signature_for

        request_id = str(d.get("requestId", ""))
        request_signature = signature_for(d, request_id)
        project = str(d.get("project", ""))
        if not re.fullmatch(r"[a-f0-9-]{36}", request_id) or not re.fullmatch(
            r"[a-f0-9-]{36}", project
        ):
            raise HTTPException(400, "缺少有效的项目或任务编号")
        if rec(request_id).exists():
            prev = json.loads(rec(request_id).read_text())
            if (
                prev.get("kind") != "remix"
                or prev.get("project") != project
                or prev.get("requestSignature", request_signature) != request_signature
            ):
                raise HTTPException(409, "任务号冲突")
            return {"id": request_id, "status": prev["status"]}
    if not gate.acquire(blocking=False):
        raise HTTPException(429, "本机队列已满，请稍后再试")
    j = request_id if kind == "remix" else uid()
    state = {
        "id": j,
        "kind": kind,
        "status": "queued",
        "percent": 0,
        "message": "等待本机执行",
        "events": [],
        **(
            {"project": project, "requestSignature": request_signature}
            if kind == "remix"
            else {}
        ),
    }
    write(j, state)

    def work():
        def update(n, msg):
            state.update(
                status="running", percent=min(99, max(0, round(n))), message=str(msg)
            )
            if not state["events"] or state["events"][-1]["message"] != msg:
                state["events"] = (
                    state["events"] + [{"at": time.time(), "message": msg}]
                )[-30:]
            write(j, state)

        try:
            update(1, "已开始")
            if kind == "scene":
                out = scene.detect(
                    asset(d["asset"]),
                    update,
                    max(0.12, min(0.9, float(d.get("threshold", 0.5)))),
                )
            elif kind == "remix":
                from remix import execute, deliver, Cache, delivery_checkpoint

                def publish(board):
                    state["snapshot"] = board
                    write(j, state)

                board = delivery_checkpoint(d, JOBS)
                if board is None:
                    out = (
                        run_adaptive(d, update, publish)
                        if d.get("pipeline") == "adaptive-v2"
                        else execute(d, update, publish)
                    )
                else:
                    cache = Cache(project)
                    cache.stats["已完成镜头"] = {"new": 0, "reuse": len(board["shots"])}
                    publish(board)
                    out = deliver(board, cache, update, publish)
                state.pop("snapshot", None)
            elif kind == "shot-prompts":
                out = post.compile_shot(d, update)
            elif kind == "conform":
                try:
                    out = asyncio.run(
                        director.edit_tools(
                            d["rows"], d.get("ratio", "9:16"), update, conform=True
                        )
                    )["conform_reel"]
                except BaseExceptionGroup as group:
                    err = group
                    while isinstance(err, BaseExceptionGroup):
                        err = err.exceptions[0]
                    raise ValueError(str(err)[:500]) from None
            elif kind == "plan":
                out = director.plan(d, update)
            elif kind == "direct":
                out = director.execute(d, update)
            else:
                prompt = str(d.get("prompt", "")).strip()[:3000]
                if not prompt:
                    raise ValueError("提示词不能为空")
                out = comfy.generate(
                    kind,
                    prompt,
                    d.get("ratio", "9:16"),
                    min(15, max(1, float(d.get("seconds", 5)))),
                    int(d.get("seed", 2026)),
                    asset(d["image"]) if d.get("image") else None,
                    update,
                    bool(d.get("quick")),
                    str(d.get("negative", ""))[:1600],
                )
            state.update(status="succeeded", percent=100, message="已完成", result=out)
        except Exception as e:
            if kind == "remix" and state.get("percent", 0) >= 95:
                state["errorStage"] = "delivery"
            state.update(status="failed", message=str(e)[:600] or type(e).__name__)
        finally:
            write(j, state)
            gate.release()

    pool.submit(work)
    return {"id": j, "status": "queued"}


@app.get("/engine/jobs/{j}")
def status(j: str, r: Request):
    auth(r)
    p = rec(j)
    if not p.exists():
        raise HTTPException(404, "任务号不存在")
    return json.loads(p.read_text())


# A stopped server cannot silently claim that an old GPU job is still running.
for p in JOBS.glob("*.json"):
    try:
        row = json.loads(p.read_text())
        if row["status"] in ("running", "queued"):
            row.update(
                status="failed", message="制作引擎曾重启，请检查已有产物后再运行"
            )
            write(row["id"], row)
    except (OSError, ValueError, KeyError):
        pass
app.mount("/", StaticFiles(directory=DOCS, html=True), name="studio")
if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=PORT, access_log=False)

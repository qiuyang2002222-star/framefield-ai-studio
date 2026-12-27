"""Start only this workspace's local services; Ctrl+C closes processes started here."""

import sys, subprocess, socket, signal, time, os, secrets
from pathlib import Path
from common import ROOT

children = []


def alive(port):
    try:
        with socket.create_connection(("127.0.0.1", port), 0.5):
            return True
    except OSError:
        return False


def spawn(port, args, cwd):
    if alive(port):
        print(
            f"Port {port} already in use; using existing service, leaving it untouched.",
            flush=True,
        )
        return
    logs = ROOT / "logs"
    logs.mkdir(exist_ok=True)
    log = (logs / f"{port}.log").open("ab")
    child = subprocess.Popen(args, cwd=cwd, stdout=log, stderr=subprocess.STDOUT)
    children.append((port, child))
    log.close()


def link(path, target):
    if not path.exists() and not path.is_symlink() and target.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.symlink_to(target)


if __name__ == "__main__":
    code = Path(__file__).resolve().parent
    comfy = ROOT / "ComfyUI"
    weights = ROOT / "weights"
    py = sys.executable
    link(comfy / "models/checkpoints/sd15.safetensors", weights / "sd15.safetensors")
    link(
        comfy / "models/animatediff_models/mm_sd_v15_v2.ckpt",
        weights / "mm_sd_v15_v2.ckpt",
    )
    plugin = next((ROOT / "nodes").glob("ComfyUI-AnimateDiff-Evolved-*"), None)
    if plugin:
        link(comfy / "custom_nodes/framefield-animatediff", plugin)

    def quit(*_):
        raise SystemExit

    signal.signal(signal.SIGTERM, quit)
    try:
        if (comfy / "main.py").is_file():
            spawn(
                8188,
                [
                    py,
                    "main.py",
                    "--listen",
                    "127.0.0.1",
                    "--port",
                    "8188",
                    "--preview-method",
                    "none",
                    "--fp32-vae",
                ],
                comfy,
            )
        ll = next((ROOT / "llama").rglob("llama-server"), None)
        q3 = ROOT / "models-v2/writer/Qwen3-4B-Q4_K_M.gguf"
        writer = (
            q3
            if q3.is_file() and (q3.parent / ".installed").is_file()
            else weights / "director.gguf"
        )
        os.environ["FRAMEFIELD_WRITER_NAME"] = (
            "Qwen3-4B" if writer == q3 else "Qwen2.5-1.5B"
        )
        if ll and writer.is_file():
            if not alive(8093):
                os.environ.setdefault("LLAMA_API_KEY", secrets.token_urlsafe(32))
            spawn(
                8093,
                [
                    str(ll),
                    "-m",
                    str(writer),
                    *(["--reasoning", "off"] if writer == q3 else []),
                    "--alias",
                    "local-director",
                    "--cors-origins",
                    "localhost",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    "8093",
                    "-c",
                    "4096",
                    "-ngl",
                    "0",
                    "-t",
                    "4",
                ],
                ll.parent,
            )
        spawn(4188, [py, str(code / "service.py")], code)
        print(
            "Framefield: http://127.0.0.1:4188/studio/  |  logs: " + str(ROOT / "logs"),
            flush=True,
        )
        if not children:
            sys.exit(0)
        while True:
            for port, p in children:
                if p.poll() is not None:
                    raise SystemExit(
                        f"Service on {port} exited ({p.returncode}); see {ROOT}/logs/{port}.log"
                    )
            time.sleep(2)
    finally:
        for port, p in reversed(children):
            if p.poll() is None:
                p.terminate()
        for port, p in reversed(children):
            try:
                p.wait(8)
            except subprocess.TimeoutExpired:
                p.kill()

"""Fetch pinned, ungated weights with integrity checking and resumable byte ranges."""

import concurrent.futures, urllib.request, time, hashlib, shutil, sys
from common import ROOT

SPECS = {
    "sd15": (
        "Comfy-Org/stable-diffusion-v1-5-archive",
        "9cfd069101959ca3828bf9c04a4419870832b74f",
        "v1-5-pruned-emaonly-fp16.safetensors",
        "sd15.safetensors",
        2132696762,
        "e9476a13728cd75d8279f6ec8bad753a66a1957ca375a1464dc63b37db6e3916",
    ),
    "motion": (
        "guoyww/animatediff",
        "fdfe36afa161e51b3e9c24022b0e368d59e7345e",
        "mm_sd_v15_v2.ckpt",
        "mm_sd_v15_v2.ckpt",
        1817888431,
        "69ed0f5fef82b110aca51bcab73b21104242bc65d6ab4b8b2a2a94d31cad1bf0",
    ),
    "qwen": (
        "Qwen/Qwen2.5-1.5B-Instruct-GGUF",
        "91cad51170dc346986eccefdc2dd33a9da36ead9",
        "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        "director.gguf",
        1117320736,
        "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e",
    ),
    "transnet": (
        "elya5/transnetv2",
        "e1cfcb717af91e41ffb84b5fd851505682c576ee",
        "transnetv2.onnx",
        "transnetv2.onnx",
        31250929,
        "c4d54a682bace32f25136ef83ca2c9d403e8f8193775efeb995172a0d95a8e0c",
    ),
}


def fetch(k):
    repo, rev, filename, target, size, sha = SPECS[k]
    base = ROOT / "weights"
    base.mkdir(exist_ok=True)
    dest = base / target

    def check(p):
        digest = hashlib.sha256()
        with p.open("rb") as f:
            for b in iter(lambda: f.read(8 << 20), b""):
                digest.update(b)
        return p.stat().st_size == size and digest.hexdigest() == sha

    if dest.exists() and check(dest):
        return
    prefix = base / (k + ".part")
    start = prefix.stat().st_size if prefix.exists() else 0
    chunk = 12 << 20
    work = base / (k + ".chunks")
    work.mkdir(exist_ok=True)
    parts = []

    def read(off):
        end = min(size, off + chunk) - 1
        p = work / str(off)
        if p.exists() and p.stat().st_size == end - off + 1:
            return p
        for n in range(4):
            try:
                q = urllib.request.Request(
                    f"https://huggingface.co/{repo}/resolve/{rev}/{filename}?ffrange={off}-{end}",
                    headers={"Range": f"bytes={off}-{end}"},
                )
                with urllib.request.urlopen(q, timeout=90) as stream:
                    if (
                        stream.status != 206
                        or stream.headers.get("content-range")
                        != f"bytes {off}-{end}/{size}"
                    ):
                        raise ValueError("Range mismatch")
                    with p.open("wb") as out:
                        shutil.copyfileobj(stream, out, 1 << 20)
                if p.stat().st_size != end - off + 1:
                    raise ValueError("short read")
                return p
            except Exception:
                if n == 3:
                    raise
                time.sleep(2 + n)

    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        parts = list(ex.map(read, range(start, size, chunk)))
    tmp = base / (k + ".assembled")
    with tmp.open("wb") as out:
        for f in ([prefix] if start else []) + parts:
            with f.open("rb") as src:
                shutil.copyfileobj(src, out, 4 << 20)
    if not check(tmp):
        raise ValueError("权重校验失败：" + k)
    tmp.replace(dest)
    prefix.unlink(missing_ok=True)
    shutil.rmtree(work)
    print("Verified", dest, flush=True)


if __name__ == "__main__":
    with concurrent.futures.ThreadPoolExecutor(3) as e:
        list(e.map(fetch, sys.argv[1:] or SPECS))

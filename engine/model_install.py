"""Install curated, revision-pinned model files into the private workstation."""

import concurrent.futures as cf
import fnmatch, hashlib, json, shutil, sys, time, urllib.parse, subprocess, fcntl
from common import ROOT

BASE = ROOT / "models-v2"
MODELS = {
    "ltx23-joint": (
        "dgrauet/ltx-2.3-mlx-q4",
        "f306259444116d71927188af2fbbf7fdc1a8089a",
        "LICENSE config.json embedded_config.json split_model.json quantize_config.json transformer-distilled-1.1.safetensors connector.safetensors vae_encoder.safetensors vae_decoder.safetensors audio_vae.safetensors vocoder.safetensors spatial_upscaler_x2_v1_1.safetensors spatial_upscaler_x2_v1_1_config.json",
    ),
    "ltx23-text": (
        "mlx-community/gemma-3-12b-it-4bit",
        "86cc6a8dedbc456dd0e4af01a9d09f396f77e558",
        "*.json tokenizer.model model-*-of-*.safetensors",
    ),
    "face": (
        "opencv/face_detection_yunet",
        "3cc26e7f1014a5ee5d74a42acee58bafc9d0a310",
        "face_detection_yunet_2023mar.onnx",
    ),
    "illustration": (
        "akhaliq/AnimeGANv2-ONNX",
        "980ee341c8a3b45ae59bb10072a4f0383d96811a",
        "face_paint_512_v2_0.onnx",
    ),
    "depth": (
        "onnx-community/depth-anything-v2-small",
        "4472b7362082ad9968fee890ca0f1e5aca36b93d",
        "onnx/model_quantized.onnx",
    ),
    "judge": (
        "ByteDance/LatentSync-1.6",
        "c42c7e6c8e9c213626389fa7d9a3c444b8536353",
        "auxiliary/syncnet_v2.model",
    ),
    "cuts": (
        "backseollgi/AutoShot",
        "9dbc41acb14de0dc32509f7c7d0a9876a6f44105",
        "ckpt_0_200_0.pth",
    ),
    "lip": (
        "bluefoxcreation/Wav2lip-Onnx",
        "921db35c2c6acdeb4c21c773e4342c00e8985bae",
        "wav2lip_gan.onnx",
    ),
    "vlm": (
        "HuggingFaceTB/SmolVLM-256M-Instruct",
        "d039ab0d4b9311b617e8ffec1d06c8464364aeb3",
        "*.json merges.txt model.safetensors",
    ),
    "matte": (
        "briaai/RMBG-1.4",
        "da1d078376e6691105a5530a374a010627fc60b5",
        "onnx/model.onnx",
    ),
    "sam": (
        "facebook/sam2.1-hiera-tiny",
        "de431c4043854a71d8101e17995dfe596bf101a5",
        "*.json model.safetensors",
    ),
    "asr": (
        "Systran/faster-whisper-small",
        "536b0662742c02347bc0e980a01041f333bce120",
        "config.json model.bin tokenizer.json vocabulary.txt",
    ),
    "voice": (
        "csukuangfj/vits-melo-tts-zh_en",
        "a0d5c6a264c0ef92d70d8661d8cc502d79627cd6",
        "dict/*.utf8 lexicon.txt model.int8.onnx *.fst tokens.txt",
    ),
    "writer": (
        "Qwen/Qwen3-4B-GGUF",
        "bc640142c66e1fdd12af0bd68f40445458f3869b",
        "Qwen3-4B-Q4_K_M.gguf",
    ),
    "portrait": (
        "stabilityai/sdxl-turbo",
        "71153311d3dbb46851df1931d3ca6e939de83304",
        "sd_xl_turbo_1.0_fp16.safetensors",
    ),
    "shape": (
        "stabilityai/TripoSR",
        "5b521936b01fbe1890f6f9baed0254ab6351c04a",
        "config.yaml model.ckpt",
    ),
    "dino": (
        "facebook/dino-vitb16",
        "f205d5d8e640a89a2b8ef0369670dfc37cc07fc2",
        "config.json",
    ),
    "motion": (
        "stabilityai/stable-video-diffusion-img2vid-xt",
        "9e43909513c6714f1bc78bcb44d96e733cd242aa",
        "svd_xt.safetensors",
    ),
}


def install(name):
    repo, rev, patterns = MODELS[name]
    folder = BASE / name
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        _install(name, repo, rev, patterns, folder)


def _install(name, repo, rev, patterns, folder):
    curl = [
        "curl",
        "--fail",
        "--silent",
        "--show-error",
        "--location",
        "--connect-timeout",
        "8",
        "--max-time",
        "110",
    ]
    for attempt in range(5):
        try:
            domain = ["huggingface.co", "hf-mirror.com"][attempt % 2]
            meta = json.loads(
                subprocess.check_output(
                    curl
                    + [f"https://{domain}/api/models/{repo}/revision/{rev}?blobs=true"]
                )
            )
            break
        except (OSError, subprocess.CalledProcessError, ValueError):
            if attempt == 4:
                raise
            time.sleep(attempt + 1)
    assert meta["sha"] == rev
    items = [
        s
        for s in meta["siblings"]
        if any(fnmatch.fnmatch(s["rfilename"], p) for p in patterns.split())
    ]
    for item in items:
        filename = item["rfilename"]
        dest = folder / filename
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists() and dest.stat().st_size == item["size"]:
            sha = (
                hashlib.sha256()
                if "lfs" in item
                else hashlib.sha1(f"blob {item['size']}\0".encode())
            )
            with dest.open("rb") as f:
                while block := f.read(4 << 20):
                    sha.update(block)
            if sha.hexdigest() == (item.get("lfs", {}).get("sha256") or item["blobId"]):
                continue
        url = f"https://huggingface.co/{repo}/resolve/{rev}/" + urllib.parse.quote(
            filename
        )
        size = item["size"]
        chunks = dest.with_name(dest.name + ".parts")
        chunks.mkdir(exist_ok=True)
        chunk = 8 << 20
        offs = list(range(0, size, chunk))

        def part(off):
            end = min(off + chunk, size) - 1
            p = chunks / str(off)
            if p.exists() and p.stat().st_size == end - off + 1:
                return
            for n in range(30):
                try:
                    ms = {
                        "shape": "AI-ModelScope/TripoSR",
                        "portrait": "AI-ModelScope/sdxl-turbo",
                        "motion": "AI-ModelScope/stable-video-diffusion-img2vid-xt",
                        "writer": "Qwen/Qwen3-4B-GGUF",
                        "ltx23-text": "mlx-community/gemma-3-12b-it-4bit",
                    }
                    urls = [url, url.replace("huggingface.co", "hf-mirror.com")]
                    if name in ms:
                        urls.insert(
                            0,
                            "https://modelscope.cn/models/"
                            + ms[name]
                            + "/resolve/master/"
                            + urllib.parse.quote(filename),
                        )
                    have = p.stat().st_size if p.exists() else 0
                    begin = off + have
                    if begin > end + 1:
                        raise ValueError("分段大小异常")
                    ranged = len(offs) > 1 or have > 0
                    tail = chunks / (str(off) + ".tail")
                    headers = chunks / (str(off) + ".headers")
                    q = subprocess.run(
                        curl
                        + (["--range", f"{begin}-{end}"] if ranged else [])
                        + [
                            "-D",
                            str(headers),
                            "-o",
                            str(tail),
                            "-w",
                            "%{http_code}",
                            urls[n % len(urls)] + f"?ffpart={begin}&sz={size}",
                        ],
                        capture_output=True,
                    )
                    code = q.stdout.strip()
                    if ranged and (
                        code != b"206"
                        or f"content-range: bytes {begin}-{end}/{size}"
                        not in headers.read_text(errors="ignore").lower()
                    ):
                        raise ValueError("镜像未返回指定字节范围")
                    if (not ranged and code != b"200") or not tail.is_file():
                        raise ValueError("镜像未返回文件")
                    if tail.stat().st_size > end - begin + 1:
                        raise ValueError("镜像返回大小异常")
                    with p.open("ab") as w, tail.open("rb") as rd:
                        shutil.copyfileobj(rd, w)
                    tail.unlink()
                    headers.unlink(missing_ok=True)
                    if p.stat().st_size != end - off + 1:
                        raise ValueError("下载不完整")
                    return
                except Exception:
                    if n == 29:
                        raise
                    time.sleep(min(5, n + 1))

        with cf.ThreadPoolExecutor(12 if name.startswith("ltx23-") else 8) as pool:
            list(pool.map(part, offs))
        tmp = dest.with_name(dest.name + ".new")
        sha = (
            hashlib.sha256()
            if "lfs" in item
            else hashlib.sha1(f"blob {size}\0".encode())
        )
        with tmp.open("wb") as w:
            for off in offs:
                with (chunks / str(off)).open("rb") as rd:
                    while data := rd.read(1 << 20):
                        sha.update(data)
                        w.write(data)
        if sha.hexdigest() != (item.get("lfs", {}).get("sha256") or item["blobId"]):
            raise ValueError("下载校验失败：" + filename)
        tmp.replace(dest)
        shutil.rmtree(chunks)
    (folder / ".installed").write_text(rev)
    if name in ("portrait", "motion"):
        target = ROOT / "ComfyUI/models/checkpoints" / items[0]["rfilename"]
        if not target.exists():
            target.symlink_to(folder / items[0]["rfilename"])
    print("ready", name, repo, flush=True)


if __name__ == "__main__":
    for k in sys.argv[1:]:
        install(k)

"""Install only pinned source files for independent inference components, not example media."""

import concurrent.futures, hashlib, sys, subprocess
from common import ROOT


def install(name):
    repo, rev = (
        ("VAST-AI-Research/TripoSR", "107cefdc244c39106fa830359024f6a2f1c78871")
        if name == "triposr"
        else ("wentaozhu/AutoShot", "77c82ff826a9301bb173d9be786297a49d73d081")
        if name == "autoshot"
        else ("joonson/syncnet_python", "907c0b579c2e2d83f0eae1b2ac9e720cde4e5623")
    )
    dst = ROOT / "nodes" / ("ff-" + name if name != "syncnet" else "syncnet_python")
    source = ROOT / "nodes" / repo.split("/")[-1]
    if (
        not (source / ".git").exists()
        or subprocess.run(
            ["git", "-C", str(source), "cat-file", "-e", rev], capture_output=True
        ).returncode
    ):
        source = ROOT / "nodes" / ("source-" + name)
        source.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "init", "-q", str(source)], check=True)
        subprocess.run(
            [
                "git",
                "-C",
                str(source),
                "fetch",
                "-q",
                "--depth=1",
                "--filter=blob:none",
                "https://github.com/" + repo + ".git",
                rev,
            ],
            check=True,
        )
    rows = subprocess.check_output(
        ["git", "-C", str(source), "ls-tree", "-r", rev], text=True
    )
    tree = [
        {
            "type": line.split()[1],
            "sha": line.split()[2],
            "path": line.split("\t", 1)[1],
        }
        for line in rows.splitlines()
    ]
    items = [
        x
        for x in tree
        if x["type"] == "blob"
        and (
            x["path"].lower().startswith("license")
            or x["path"].endswith(".py")
            and (
                (name == "triposr" and x["path"].startswith("tsr/"))
                or name == "autoshot"
                and x["path"]
                in (
                    "supernet_flattransf_3_8_8_8_13_12_0_16_60.py",
                    "linear.py",
                    "utils.py",
                )
                or name == "syncnet"
                and x["path"] == "SyncNetModel.py"
            )
        )
    ]

    def one(it):
        path = it["path"]
        p = dst / path
        p.parent.mkdir(parents=True, exist_ok=True)
        data = subprocess.check_output(
            ["git", "-C", str(source), "show", rev + ":" + path]
        )
        assert (
            hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest() == it["sha"]
        )
        if path == "tsr/utils.py":
            data = data.replace(b"import rembg\n", b"").replace(
                b"image = rembg.remove", b"import rembg\n        image = rembg.remove"
            )
        if path == "tsr/system.py":
            data = data.replace(
                b"from .models.isosurface import MarchingCubeHelper",
                b"# CPU mesh extraction is provided by Framefield.",
            )
        if path == "tsr/models/tokenizers/image.py":
            data = data.replace(
                b"from huggingface_hub import hf_hub_download",
                b"from pathlib import Path\ndef hf_hub_download(repo_id, filename):\n    return str(Path(repo_id) / filename)",
            )
        p.write_bytes(data)

    with concurrent.futures.ThreadPoolExecutor(4) as ex:
        list(ex.map(one, items))
    print("ready", name, len(items), flush=True)


if __name__ == "__main__":
    for name in sys.argv[1:]:
        install(name)

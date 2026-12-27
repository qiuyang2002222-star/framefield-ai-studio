"""Start a per-user macOS LaunchAgent, independent of the checkout and terminal."""

import argparse
import os
from pathlib import Path
import plistlib
import shutil
import socket
import subprocess
import sys
import time


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["start", "stop", "status"])
    action = parser.parse_args().action
    if sys.platform != "darwin" or os.getuid() == 0:
        sys.exit("请在已登录的 Mac 用户下运行，无需 sudo。")
    root = Path(
        os.environ.get(
            "FRAMEFIELD_ENGINE_HOME",
            Path.home() / "Library/Application Support/Framefield/engine",
        )
    ).resolve()
    label = "com.framefield.studio.companion"
    domain = f"gui/{os.getuid()}"
    service = f"{domain}/{label}"
    plist = Path.home() / "Library/LaunchAgents" / (label + ".plist")
    ctl = "/bin/launchctl"
    loaded = (
        subprocess.run([ctl, "print", service], capture_output=True).returncode == 0
    )
    if action == "status":
        print("已加载登录服务" if loaded else "未加载登录服务")
        return
    if action == "stop":
        if loaded:
            subprocess.run([ctl, "bootout", service], check=True)
            # bootout can return while launchd is still removing the old label.
            # A following 'start' would otherwise mistake it for an active service.
            until = time.monotonic() + 20
            while (
                subprocess.run([ctl, "print", service], capture_output=True).returncode
                == 0
            ):
                if time.monotonic() > until:
                    sys.exit("制作机正在退出，请稍后再启动。")
                time.sleep(0.25)
        plist.unlink(missing_ok=True)
        print("已关闭制作机及登录启动。已保存的项目与模型保留。")
        return
    if loaded:
        print("制作机已由 macOS 托管，无需重复启动。")
        return
    source = Path(__file__).resolve().parent
    runtime = root / "runtime"
    py = root / "venv/bin/python"
    if not py.is_file():
        sys.exit("请先从项目目录运行 bash engine/install-macos.sh 安装制作机。")
    for port in (4188, 8188, 8093):
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                sys.exit(
                    f"端口 {port} 已有服务运行。请在原启动窗口停止前台服务，完成正在运行的任务后再启用登录启动。"
                )
    # LaunchAgents can't rely on permission to read a checkout in Documents.
    # Copy program assets only; the model, media, job and draft stores stay in place.
    (runtime / "engine").mkdir(parents=True, exist_ok=True)
    if source != runtime / "engine":
        for path in source.glob("*.py"):
            shutil.copy2(path, runtime / "engine" / path.name)
        if (source / "comfy_plugin").is_dir():
            shutil.copytree(
                source / "comfy_plugin",
                runtime / "engine/comfy_plugin",
                dirs_exist_ok=True,
                ignore=shutil.ignore_patterns("__pycache__"),
            )
        shutil.copytree(
            source.parent / "docs",
            runtime / "docs",
            dirs_exist_ok=True,
            ignore=shutil.ignore_patterns(".DS_Store"),
        )
    logs = root / "logs"
    node = runtime / "engine/comfy_plugin/__init__.py"
    if node.is_file() and (root / "ComfyUI/custom_nodes").is_dir():
        dst = root / "ComfyUI/custom_nodes/framefield_model_routes"
        dst.mkdir(exist_ok=True)
        shutil.copy2(node, dst / "__init__.py")
    logs.mkdir(exist_ok=True)
    plist.parent.mkdir(parents=True, exist_ok=True)
    config = {
        "Label": label,
        "ProgramArguments": [str(py), "-u", str(runtime / "engine/start.py")],
        "WorkingDirectory": str(runtime),
        "RunAtLoad": True,
        "KeepAlive": True,
        "ThrottleInterval": 15,
        "Umask": 0o077,
        "EnvironmentVariables": {
            "FRAMEFIELD_ENGINE_HOME": str(root),
            "PATH": f"{root}/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        },
        "StandardOutPath": str(logs / "companion.log"),
        "StandardErrorPath": str(logs / "companion.log"),
    }
    tmp = plist.with_suffix(".plist.tmp")
    tmp.write_bytes(plistlib.dumps(config))
    tmp.chmod(0o600)
    tmp.replace(plist)
    subprocess.run([ctl, "enable", service], check=True)
    subprocess.run([ctl, "bootstrap", domain, str(plist)], check=True)
    print("已启用制作机：登录后自动运行，关闭终端不影响生成。")


if __name__ == "__main__":
    main()

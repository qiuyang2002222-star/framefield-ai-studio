#!/bin/bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root_dir="${FRAMEFIELD_ENGINE_HOME:-$HOME/Library/Application Support/Framefield/engine}"
py="$root_dir/venv/bin/python"
if [[ ! -x "$py" ]]; then echo "请先运行 bash engine/install-macos.sh 安装基础制作机。" >&2; exit 1; fi
"$root_dir/bootstrap/bin/uv" pip install --python "$py" 'faster-whisper==1.2.1' 'sherpa-onnx==1.13.8' 'omegaconf==2.3.0' 'trimesh>=4,<5' 'scikit-image==0.25.2' 'diffusers==0.35.2' 'opencc-python-reimplemented==0.1.7'
"$py" "$here/open_code_install.py" syncnet triposr autoshot
"$root_dir/bootstrap/bin/uv" pip install --python "$py" 'pyobjc-framework-Vision>=10,<13; sys_platform == "darwin"'
"$py" "$here/model_install.py" face lip judge vlm sam matte illustration depth cuts asr voice shape dino writer
if [[ "${1:-}" == "--visual" ]]; then "$py" "$here/model_install.py" portrait motion; fi
printf '%s\n' '模型准备完成。待制作队列空闲后，从此目录运行 background-macos.py stop 和 start 以启用节点。'

#!/bin/bash
# Isolated, pinned production workstation for Apple Silicon macOS.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root_dir="${FRAMEFIELD_ENGINE_HOME:-$HOME/Library/Application Support/Framefield/engine}"
export FRAMEFIELD_ENGINE_HOME="$root_dir"
mkdir -p "$root_dir/bin" "$root_dir/nodes" "$root_dir/llama"
if [[ $(uname -m) != arm64 ]]; then echo 'This bootstrap targets Apple Silicon; see engine/README.md for other hosts.' >&2; exit 1; fi
if [[ ! -x "$root_dir/bootstrap/bin/uv" ]]; then python3 -m pip install --target "$root_dir/bootstrap" 'uv>=0.6,<1'; fi
uv="$root_dir/bootstrap/bin/uv"
"$uv" python install 3.12
[[ -x "$root_dir/venv/bin/python" ]] || "$uv" venv --python 3.12 "$root_dir/venv"
py="$root_dir/venv/bin/python"
[[ -d "$root_dir/ComfyUI/.git" ]] || git clone --depth=1 --branch v0.3.68 https://github.com/Comfy-Org/ComfyUI.git "$root_dir/ComfyUI"
ade=90fb1331201a4b29488089e4fbffc0d82cc6d0a9
if [[ ! -d "$root_dir/nodes/ComfyUI-AnimateDiff-Evolved-$ade" ]];then
 curl -fLsS "https://codeload.github.com/Kosinkadink/ComfyUI-AnimateDiff-Evolved/tar.gz/$ade" -o "$root_dir/nodes/ade.tgz"
 tar -xf "$root_dir/nodes/ade.tgz" -C "$root_dir/nodes"
fi
"$uv" pip install --python "$py" -r "$root_dir/ComfyUI/requirements.txt" 'torch==2.7.1' 'torchvision==0.22.1' 'torchaudio==2.7.1' 'numpy<2.3' 'transformers<5' 'mcp>=1.10,<2' 'pyJianYingDraft==0.3.1' onnxruntime fastapi uvicorn python-multipart 'opencv-python-headless==4.12.0.88'
for exe in ffmpeg ffprobe;do
 if [[ ! -x "$root_dir/bin/$exe" ]] && ! command -v "$exe" >/dev/null;then echo "Install FFmpeg (including ffprobe) before starting." >&2;exit 1;fi
done
"$py" "$here/weights.py"
"$py" "$here/asset_weights.py"
if [[ ! -x "$root_dir/llama/llama-b13721/llama-server" ]];then
 curl --retry 2 -fLsS https://github.com/ggml-org/llama.cpp/releases/download/b13721/llama-b13721-bin-macos-arm64.tar.gz -o "$root_dir/llama/release.tgz"
 (cd "$root_dir/llama" && printf '%s  %s\n' 0eda63d9a9d1753cde83c7441f32f4dab3d63b7834a1c58cfa5655a7eebfeb3b release.tgz | shasum -a 256 -c - && tar -xzf release.tgz)
fi
exec "$py" "$here/background-macos.py" start

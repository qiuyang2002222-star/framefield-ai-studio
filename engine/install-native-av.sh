#!/bin/bash
# Optional local model; no video, audio, keys or prompts are sent off the workstation.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root_dir="${FRAMEFIELD_ENGINE_HOME:-$HOME/Library/Application Support/Framefield/engine}"
uv="$root_dir/bootstrap/bin/uv"
py="$root_dir/venv/bin/python"
rev=09df30a36c42d67145067b93da53b24e5faf270c
src="$root_dir/nodes/ff-ltx-mlx"
if [[ "$(uname -ms)" != 'Darwin arm64' ]]; then echo '此安装器适用于 Apple Silicon macOS。' >&2; exit 1; fi
if [[ ! -x "$py" || ! -x "$uv" ]]; then echo '请先安装基础制作机。' >&2; exit 1; fi
if [[ ! -d "$src" ]]; then
  mkdir -p "$root_dir/nodes"
  tmp=$(mktemp -d "$root_dir/nodes/.ltx-source.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  curl --fail --location --retry 3 "https://codeload.github.com/dgrauet/ltx-2-mlx/tar.gz/$rev" --output "$tmp/src.tar.gz"
  tar -xzf "$tmp/src.tar.gz" -C "$tmp"
  printf '%s\n' "$rev" > "$tmp/ltx-2-mlx-$rev/.framefield-revision"
  mv "$tmp/ltx-2-mlx-$rev" "$src"
fi
if [[ "$(cat "$src/.framefield-revision" 2>/dev/null || true)" != "$rev" ]]; then echo "MLX 源码版本不匹配：$src" >&2; exit 1; fi
(cd "$src" && UV_PROJECT_ENVIRONMENT="$root_dir/ltx-env" "$uv" sync --frozen --no-dev --python "$py")
"$root_dir/ltx-env/bin/ltx-2-mlx" generate --help >/dev/null
"$py" "$here/model_install.py" ltx23-joint ltx23-text
printf '%s\n' 'LTX 原生声画就绪。在剪辑室选择「LTX-2.3 原生声画 · 无 TTS」。'

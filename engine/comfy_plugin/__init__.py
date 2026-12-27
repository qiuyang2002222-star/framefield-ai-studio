"""ComfyUI output nodes for Framefield's private workstation asset store."""

from pathlib import Path
import sys, os, json

root = Path(
    os.environ.get(
        "FRAMEFIELD_ENGINE_HOME",
        Path.home() / "Library/Application Support/Framefield/engine",
    )
)
code = root / "runtime/engine"


def setup_runtime():
    if str(code) not in sys.path:
        sys.path.insert(0, str(code))


class AudioTalk:
    CATEGORY = "Framefield/Video"
    FUNCTION = "render"
    RETURN_TYPES = ()
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "video_asset": ("STRING", {"default": ""}),
                "voice_asset": ("STRING", {"default": ""}),
                "frames": ("INT", {"default": 48, "min": 1, "max": 21600}),
                "clean_captions": ("BOOLEAN", {"default": True}),
            }
        }

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        return float("nan")  # result files can be removed independently

    def render(self, video_asset, voice_asset, frames, clean_captions):
        setup_runtime()
        from common import asset
        from speech_quality import synced
        from comfy.utils import ProgressBar

        p = ProgressBar(100)
        v = synced(
            asset(video_asset),
            asset(voice_asset),
            frames,
            lambda n, msg: p.update_absolute(n, 100),
            clean_captions,
        )
        return {"ui": {"framefield": [json.dumps(v, ensure_ascii=False)]}}


class DepthMove:
    CATEGORY = "Framefield/Video"
    FUNCTION = "render"
    RETURN_TYPES = ()
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image_asset": ("STRING", {"default": ""}),
                "frames": ("INT", {"default": 48, "min": 1, "max": 21600}),
                "ratio": (["16:9", "9:16", "1:1"],),
            }
        }

    @classmethod
    def IS_CHANGED(cls, **kwargs):
        return float("nan")

    def render(self, image_asset, frames, ratio):
        setup_runtime()
        # Import only the depth function. The ComfyUI package itself is named
        # 'comfy', so the engine's HTTP client must never replace sys.modules['comfy'].
        from model_depth import depth_motion

        return {
            "ui": {
                "framefield": [
                    json.dumps(
                        depth_motion(image_asset, frames, ratio), ensure_ascii=False
                    )
                ]
            }
        }


NODE_CLASS_MAPPINGS = {
    "FramefieldAudioTalk": AudioTalk,
    "FramefieldDepthMove": DepthMove,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "FramefieldAudioTalk": "Framefield · 音频驱动口型 + SyncNet",
    "FramefieldDepthMove": "Framefield · 深度商品运镜",
}

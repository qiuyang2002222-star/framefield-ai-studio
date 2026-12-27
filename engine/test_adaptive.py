import unittest
from unittest.mock import patch
import numpy as np
from speaker_model import mel80, audio_window, pick_face
from narration_v2 import valid_line, write_script
import adaptive


class AdaptiveChecks(unittest.TestCase):
    def test_bad_comfy_probe_is_recorded_and_excluded_from_automatic_routing(self):
        import json, tempfile
        from pathlib import Path
        import verify_visual

        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(adaptive, "BASE", Path(tmp)),
            patch.object(verify_visual, "BASE", Path(tmp)),
        ):
            (Path(tmp) / "motion").mkdir()
            (Path(tmp) / "motion/.installed").touch()
            with patch.object(
                verify_visual,
                "inference",
                side_effect=ValueError("试跑未得到可解码视频"),
            ):
                with self.assertRaises(ValueError):
                    verify_visual.verify("motion", "fixture")
            receipt = json.loads((Path(tmp) / "verified/motion.json").read_text())
            self.assertEqual(receipt["qc"]["status"], "failed")
            self.assertFalse(adaptive.visual_ready("motion"))
            verify_visual.record(
                "motion", "fixture", {"asset": "clip"}, {"status": "pass"}
            )
            self.assertTrue(adaptive.visual_ready("motion"))

    def test_audio_features_follow_speech_and_end_safely(self):
        t = np.arange(16000) / 16000
        pcm = np.r_[0.2 * np.sin(2 * np.pi * 360 * t), np.zeros(16000)]
        mel = mel80(pcm)
        self.assertEqual(audio_window(mel, 5).shape, (80, 16))
        self.assertGreater(
            audio_window(mel, 0.25).max(), audio_window(mel, 1.4).max() + 4
        )

    def test_tracking_prefers_existing_speaker_to_second_face(self):
        p = {"score": 0.89, "box": [25, 35, 42, 50]}
        q = {"score": 0.94, "box": [120, 8, 70, 95]}
        self.assertIs(pick_face([q, p], (200, 200, 3), [23, 34, 41, 51]), p)

    def test_paid_choice_requires_explicit_upload_consent(self):
        with (
            patch.object(adaptive, "asset"),
            patch.object(adaptive, "probe", return_value={"duration": 3}),
            patch.object(adaptive, "Cache"),
        ):
            for opts in ({"speech": "sync"}, {"picture": "runway"}):
                with self.assertRaisesRegex(ValueError, "明确选择"):
                    adaptive.execute(
                        {"project": "test", "source": "test", "modelOptions": opts},
                        None,
                        None,
                    )

    def test_rewrite_rejects_leaked_instructions_or_repeated_lines(self):
        self.assertFalse(valid_line("前镜已说：明天去公园。", [], [], 4))
        self.assertFalse(valid_line("明天咱们去公园。", ["明天咱们去公园。"], [], 4))
        self.assertTrue(valid_line("下班铃一响，我先举手。", ["回去太晚了。"], [], 4))
        with (
            patch("remix.ask", return_value={"R001": "本镜台词来自原话"}),
            patch(
                "remix.rewritten",
                return_value={"line": "打卡机今天也该下班了。", "method": "Qwen 原创"},
            ),
        ):
            got = write_script(
                [
                    {
                        "id": "R001",
                        "frames": 96,
                        "context": "",
                        "original": "今晚回去晚了。",
                    }
                ],
                "下班",
                {},
            )
            self.assertEqual(got["R001"]["line"], "打卡机今天也该下班了。")

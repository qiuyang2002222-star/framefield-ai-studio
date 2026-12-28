"""The waveform fixture below verifies routing/transport, not generative model quality."""

import json, tempfile, unittest, wave, zipfile
from pathlib import Path
from unittest.mock import patch
import numpy as np
from PIL import Image
import adaptive, native_av as av, common, conform, remix, vision_route


class NativeAVChecks(unittest.TestCase):
    def test_presenter_with_microphone_is_not_offscreen_narration(self):
        v = {
            "kind": "scene",
            "caption": "a woman holding a microphone",
            "samples": [{"faces": 1, "face": {"score": 0.92}} for _ in range(3)],
        }
        self.assertEqual(av.speaker_route(v, "我请你喝咖啡"), "speech")
        # No gate should be bypassed by weak VLM scores or a genuinely muted input clip.
        self.assertEqual(
            av.speaker_route(dict(v, caption=""), "我请你喝咖啡", "on-camera"), "speech"
        )
        self.assertEqual(av.speaker_route(v, "我请你喝咖啡", "voiceover"), "scene")
        self.assertEqual(
            av.speaker_route(dict(v, kind="product"), "产品介绍"), "product"
        )
        self.assertEqual(
            av.speaker_route(dict(v, kind="multi-speaker"), "开场", "on-camera"),
            "multi-speaker",
        )
        self.assertEqual(av.speaker_route(v, ""), "scene")

    def test_upstream_text_is_authoritative_including_intentional_silence(self):
        src = {
            "original": "旧识别",
            "dialogue": {"text": "我请你喝咖啡", "source": "已校订脚本"},
        }
        self.assertEqual(av.dialogue_input(src, {})["line"], "我请你喝咖啡")
        self.assertEqual(av.dialogue_input(src, {"line": ""})["line"], "")
        self.assertIsNone(av.dialogue_input({"context": "镜头推近"}, {}))
        self.assertEqual(
            av.dialogue_input({"transcribed": True, "original": ""}, {})["line"], ""
        )
        with self.assertRaises(ValueError):
            av.dialogue_input(
                {"dialogue": {"text": "要念的词", "source": "自动编剧"}}, {}
            )

    def test_generator_has_image_and_verbatim_line_but_no_audio_conditioning(self):
        with patch.object(av, "asset", return_value=Path("/fixture/frame.png")):
            cmd = av.command(
                "img", "今天是周五。", "speech", 64, "9:16", 71, True, "result.mp4"
            )
        self.assertEqual(cmd[1], "generate")
        self.assertEqual(cmd[cmd.index("--frames") + 1], "65")
        self.assertIn('"今天是周五。"', cmd[cmd.index("--prompt") + 1])
        self.assertTrue({"--audio", "--no-audio", "--enhance-prompt"}.isdisjoint(cmd))

    def test_absent_weights_fail_closed_before_any_old_generation(self):
        with (
            patch.object(
                av,
                "status",
                return_value={
                    "ready": False,
                    "runtime": True,
                    "modelWeights": False,
                    "textEncoder": True,
                },
            ),
            patch("narration_v2.voice_audition", side_effect=AssertionError("no TTS")),
        ):
            with self.assertRaisesRegex(ValueError, "不会切换到 TTS"):
                adaptive.execute({"modelOptions": {"speech": "ltx-native"}}, None, None)

    def test_wrong_words_do_not_pass_even_when_lips_are_in_sync(self):
        from types import SimpleNamespace as S

        with (
            patch.object(av, "asset", return_value=Path("/fixture/out.mp4")),
            patch("narration_v2.recognizer") as asr,
            patch("speaker_model.pcm16k", return_value=np.ones(100)),
            patch("adaptive.video_qc", return_value={"status": "pass"}),
            patch("av_judge.measure", return_value={"status": "pass", "lagMs": 0}),
        ):
            asr.return_value.transcribe.return_value = (
                [S(text="我要喝水", avg_logprob=-0.1, no_speech_prob=0.05)],
                None,
            )
            z = av.judge(
                {"video": {"asset": "unused"}, "voice": {"rms": 0.2}},
                "我请你喝咖啡",
                "speech",
            )
            self.assertEqual(z["qc"]["status"], "review")
            self.assertEqual(z["readback"]["transcript"], "我要喝水")

    def test_native_track_survives_editable_draft_and_final_mux_without_using_reference_sound(
        self,
    ):
        from contextlib import ExitStack

        with tempfile.TemporaryDirectory() as dd, ExitStack() as stack:
            d = Path(dd)
            media = d / "media"
            media.mkdir()
            drafts = d / "drafts"
            drafts.mkdir()
            for module, k, value in [
                (common, "ASSETS", media),
                (conform, "DRAFTS", drafts),
                (remix, "ROOT", d),
            ]:
                stack.enter_context(patch.object(module, k, value))
            source = common.newfile("mp4")
            generated = common.newfile("mp4")
            ref = common.newfile("png")
            Image.new("RGB", (96, 96), "tan").save(ref)
            for path, frequency in ((source, 240), (generated, 880)):
                common.run(
                    [
                        common.binary("ffmpeg"),
                        "-v",
                        "error",
                        "-f",
                        "lavfi",
                        "-i",
                        "testsrc2=size=160x96:rate=24",
                        "-f",
                        "lavfi",
                        "-i",
                        f"sine=frequency={frequency}:sample_rate=48000",
                        "-t",
                        str(49 / 24),
                        "-c:v",
                        "libx264",
                        "-pix_fmt",
                        "yuv420p",
                        "-c:a",
                        "aac",
                        str(path),
                    ]
                )
            from uuid import uuid4

            rid = str(uuid4())
            probe = {
                "raw": generated.name,
                "runId": rid,
                "generatedFrames": 49,
                "sourceAudioUsed": False,
            }
            stack.enter_context(patch.object(av, "ensure_ready"))
            stack.enter_context(patch.object(av, "generate", return_value=probe))
            stack.enter_context(
                patch.object(
                    vision_route,
                    "observe",
                    return_value={"kind": "speech", "reference": ref.name},
                )
            )
            stack.enter_context(
                patch.object(
                    av,
                    "judge",
                    return_value={
                        "qc": {"status": "review", "reason": "测试音仅验证线路"},
                        "readback": {"transcript": "", "cer": 1},
                    },
                )
            )
            for target in (
                "narration_v2.write_script",
                "narration_v2.voice_audition",
                "narration_v2.voice",
                "lines.dub",
                "narration_v2.transcript",
                "visual_models.native_job",
            ):
                stack.enter_context(
                    patch(target, side_effect=AssertionError("unexpected " + target))
                )

            async def edit(rows, ratio, progress, conform=True):
                from conform import finish

                return {"conform_reel": finish(rows, ratio)}

            stack.enter_context(patch.object(remix, "edit_tools", side_effect=edit))
            request = {
                "project": str(uuid4()),
                "source": source.name,
                "modelOptions": {"speech": "ltx-native"},
                "shots": [
                    {
                        "id": "R001",
                        "start": 0,
                        "end": 49 / 24,
                        "dialogue": {"text": "我请你喝咖啡", "source": "前置解析"},
                    }
                ],
            }
            b = adaptive.execute(request, lambda *a: None, lambda *a: None)
            s = b["shots"][0]
            self.assertEqual(s["line"], "我请你喝咖啡")
            self.assertEqual(s["voice"]["parent"], generated.name)
            self.assertEqual(b["qualityReview"]["review"], ["R001"])
            for f in (
                common.asset(b["out"]["video"]),
                common.asset(s["voice"]["asset"]),
            ):
                raw = common.run(
                    [
                        common.binary("ffmpeg"),
                        "-v",
                        "error",
                        "-i",
                        str(f),
                        "-vn",
                        "-ar",
                        "16000",
                        "-ac",
                        "1",
                        "-f",
                        "f32le",
                        "-",
                    ]
                )
                x = np.frombuffer(raw, np.float32)[1000:17000]
                dominant = np.argmax(np.abs(np.fft.rfft(x))) * 16000 / len(x)
                self.assertLess(abs(dominant - 880), 2)
            with zipfile.ZipFile(common.asset(b["out"]["draft"])) as z:
                data = json.loads(
                    z.read(
                        next(
                            k for k in z.namelist() if k.endswith("draft_content.json")
                        )
                    )
                )
                self.assertEqual(
                    {t["type"] for t in data["tracks"]}, {"video", "text", "audio"}
                )
                self.assertEqual(
                    next(t for t in data["tracks"] if t["type"] == "video")["segments"][
                        0
                    ]["volume"],
                    0,
                )
            for target in (48,):
                aligned = av.align(probe, target)
                self.assertEqual(
                    common.frames24(common.asset(aligned["video"]["asset"])), target
                )
                with wave.open(str(common.asset(aligned["voice"]["asset"]))) as w:
                    self.assertEqual(w.getnframes(), target * 2000)

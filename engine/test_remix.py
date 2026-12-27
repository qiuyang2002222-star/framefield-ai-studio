"""Small dependency-graph and editorial regressions. Run inside the engine venv."""

import asyncio, json, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import remix
import comfy, director
from common import frames24, run, binary
from conform import source_span
from asset_design import clause, grounded
from lines import similar


class Checks(unittest.TestCase):
    def test_sparse_motion_covers_long_shot_and_keeps_endpoints(self):
        from PIL import Image

        with tempfile.TemporaryDirectory() as folder:
            td = Path(folder)
            for i, color in enumerate(("red", "green", "yellow", "blue")):
                Image.new("RGB", (80, 80), color).save(td / f"{i:04}.png")
            v = td / "long.mp4"
            comfy.encode_frames(td, 4, 256 / 24, v)
            self.assertEqual(frames24(v), 256)
            pixels = run(
                [
                    binary("ffmpeg"),
                    "-v",
                    "error",
                    "-i",
                    str(v),
                    "-vf",
                    "scale=1:1",
                    "-f",
                    "rawvideo",
                    "-pix_fmt",
                    "rgb24",
                    "-",
                ]
            )
            self.assertGreater(pixels[0], 200)
            self.assertGreater(pixels[-1], 200)
            # A restarted model server may no longer have the original PNG history.
            with (
                patch.object(comfy, "asset", return_value=v),
                patch.object(comfy, "newfile", return_value=td / "retimed.mp4"),
                patch.object(comfy, "cached_pngs", return_value=False),
            ):
                info = {"asset": v.name}
                self.assertIs(
                    comfy.align_cached_motion(info, "original.png", 256), info
                )
                corrected = comfy.align_cached_motion(info, "original.png", 300)
                self.assertEqual(frames24(td / corrected["asset"]), 300)

    def test_sdk_rounding_is_bounded_on_source_only(self):
        self.assertEqual(source_span(6458000, 0, 6458334, "R004"), 6458000)
        with self.assertRaisesRegex(ValueError, "R001"):
            source_span(8042000, 0, 10666667, "R001")

    def test_actual_mcp_leaf_not_generic_taskgroup(self):
        group = ExceptionGroup(
            "outer",
            [
                ExceptionGroup(
                    "inner",
                    [
                        ValueError(
                            "Error executing tool conform_reel: R004 配音超出时长"
                        )
                    ],
                )
            ],
        )
        with (
            patch.object(director, "_edit_tools", side_effect=group),
            self.assertRaisesRegex(ValueError, "剪辑交付失败：R004 配音"),
        ):
            asyncio.run(director.edit_tools([], "9:16", lambda *args: None, True))

    def test_delivery_retry_requires_matching_inputs_and_complete_media(self):
        with tempfile.TemporaryDirectory() as folder:
            td = Path(folder)
            j, project = (
                "00000000-0000-4000-8000-000000000010",
                "00000000-0000-4000-8000-000000000011",
            )
            d = {
                "requestId": j,
                "project": project,
                "brief": "原设置",
                "source": "original",
            }
            board = {
                "shots": [
                    {
                        "first": "still",
                        "video": {"asset": "clip"},
                        "voice": {"asset": "voice"},
                    }
                ]
            }
            old = {
                "id": j,
                "kind": "remix",
                "project": project,
                "percent": 96,
                "status": "failed",
                "snapshot": board,
                "requestSignature": remix.request_signature(d, j),
            }
            (td / (j + ".json")).write_text(json.dumps(old))
            for hint in (j, True):
                retry = {**d, "retryDelivery": hint, "requestId": "different"}
                self.assertEqual(remix.delivery_checkpoint(retry, td), board)
                self.assertIsNone(
                    remix.delivery_checkpoint({**retry, "brief": "新设置"}, td)
                )
                self.assertIsNone(
                    remix.delivery_checkpoint({**retry, "project": "other"}, td)
                )
            del board["shots"][0]["video"]
            (td / (j + ".json")).write_text(json.dumps(old))
            self.assertIsNone(remix.delivery_checkpoint(retry, td))

    def test_native_and_restored_shots_have_same_cache_inputs(self):
        class Stub:
            def use(self, stage, args, fn):
                return {"cuts": [1.2, 3]}

        raw = remix.read_shots({"source": "v"}, None, {"duration": 5.0}, Stub())
        given = remix.read_shots(
            {
                "source": "v",
                "shots": [
                    {"id": r["id"], "start": float(r["start"]), "end": r["end"]}
                    for r in raw
                ],
            },
            None,
            {"duration": 5.0},
            Stub(),
        )
        self.assertEqual(remix.digest(raw), remix.digest(given))

    def test_appearance_brief_does_not_illustrate_the_narrative(self):
        target = clause("下班后约朋友去公园，产品换成矮圆橙色罐，第二镜用一句回答。")
        d = grounded(target, "bottle")
        self.assertEqual(d["family"], "can")
        self.assertIn("short wide", d["prompt"])
        self.assertIn("orange", d["prompt"])
        self.assertNotIn("person", d["prompt"])
        self.assertNotIn("park", d["prompt"])
        self.assertIsNone(grounded(target, "person"))

    def test_copy_fallback_never_reuses_the_spoken_original_in_this_case(self):
        old = "我们今天下班去散步。"
        s = {"id": "R002", "role": "收尾", "context": "", "frames": 72}
        with patch.object(remix, "ask", return_value={"a": old, "b": "橙色的"}):
            out = remix.rewritten("到公园走走", s, old, [], [old], ["走，出门！"])
        self.assertFalse(similar(out["line"], old))
        self.assertEqual(out["method"], "本地短句备选")

    def test_checkpoint_written_before_failure_and_reused(self):
        with tempfile.TemporaryDirectory() as d, patch.object(remix, "ROOT", Path(d)):
            c = remix.Cache("11111111-1111-1111-1111-111111111111")
            self.assertEqual(
                c.use("frame", ["R002"], lambda: {"valid": 1}), {"valid": 1}
            )
            with self.assertRaises(RuntimeError):
                c.use(
                    "motion",
                    1,
                    lambda: (_ for _ in ()).throw(RuntimeError("interrupted")),
                )
            q = remix.Cache("11111111-1111-1111-1111-111111111111")
            self.assertEqual(
                q.use(
                    "frame", ["R002"], lambda: self.fail("unexpected duplicate work")
                ),
                {"valid": 1},
            )
            self.assertEqual(q.stats["frame"]["new"], 0)


if __name__ == "__main__":
    unittest.main()

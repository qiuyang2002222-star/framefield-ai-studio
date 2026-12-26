"""Small dependency-graph and editorial regressions. Run inside the engine venv."""

import tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import remix
from asset_design import clause, grounded
from lines import similar


class Checks(unittest.TestCase):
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

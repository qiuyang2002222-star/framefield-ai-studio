"""Reconstruct one image-conditioned mesh and render orthographic references from it."""

import json, sys, zipfile
import numpy as np, cv2
from PIL import Image, ImageDraw
from model_install import BASE
from common import ROOT, newfile, asset
from vision_route import store


def reconstruct(handle):
    import torch, trimesh
    from skimage.measure import marching_cubes
    from omegaconf import OmegaConf

    sys.path.insert(0, str(ROOT / "nodes/ff-triposr"))
    from tsr.system import TSR

    torch.set_num_threads(3)
    cfg = OmegaConf.load(BASE / "shape/config.yaml")
    OmegaConf.resolve(cfg)
    cfg.image_tokenizer.pretrained_model_name_or_path = str(BASE / "dino")
    model = TSR(cfg).eval()
    weights = torch.load(
        BASE / "shape/model.ckpt", map_location="cpu", weights_only=True, mmap=True
    )
    model.load_state_dict(weights)
    del weights
    model.renderer.set_chunk_size(8192)
    rgba = Image.open(asset(handle)).convert("RGBA")
    box = rgba.getchannel("A").getbbox()
    if not box:
        raise ValueError("人物参考图没有可见区域")
    crop = rgba.crop(box)
    crop.thumbnail((435, 435))
    canvas = Image.new("RGB", (512, 512), (128, 128, 128))
    canvas.paste(crop, ((512 - crop.width) // 2, (512 - crop.height) // 2), crop)
    with torch.inference_mode():
        code = model(canvas, "cpu")[0]
        res = 144
        r = float(model.renderer.cfg.radius)
        ax = torch.linspace(-r, r, res)
        grid = torch.stack(torch.meshgrid(ax, ax, ax, indexing="ij"), dim=-1).reshape(
            -1, 3
        )
        density = (
            model.renderer.query_triplane(model.decoder, grid, code)["density_act"]
            .reshape(res, res, res)
            .numpy()
        )
        if not np.isfinite(density).all() or not density.min() < 25 < density.max():
            raise ValueError("角色三维密度场无有效表面")
        vs, fs, _, _ = marching_cubes(density, 25)
        vs = np.ascontiguousarray(vs / (res - 1) * 2 * r - r).astype(np.float32)
        fs = np.ascontiguousarray(fs)
        colors = np.clip(
            model.renderer.query_triplane(model.decoder, torch.from_numpy(vs), code)[
                "color"
            ].numpy()
            * 255,
            0,
            255,
        ).astype(np.uint8)
    if len(vs) < 300:
        raise ValueError("三维重建没有得到足够的有效顶点")
    # Project only the observed, front-visible surface onto the design image.
    # Keep the inferred colour field on the back; don't mirror a face onto it.
    tex = np.asarray(rgba.crop(box))
    uv = np.stack(
        (
            (vs[:, 1] - vs[:, 1].min()) / np.ptp(vs[:, 1]),
            (vs[:, 2].max() - vs[:, 2]) / np.ptp(vs[:, 2]),
        ),
        axis=1,
    )
    uf = np.clip(np.rint(uv * 319).astype(int), 0, 319)
    zbuf = np.full((320, 320), -10.0, np.float32)
    np.maximum.at(zbuf, (uf[:, 1], uf[:, 0]), vs[:, 0])
    zbuf = cv2.dilate(zbuf, np.ones((7, 7), np.uint8))
    seen = np.clip(1 - (zbuf[uf[:, 1], uf[:, 0]] - vs[:, 0]) / 0.045, 0, 1)
    ux = np.clip(
        np.rint(uv[:, 0] * (tex.shape[1] - 1)).astype(int), 0, tex.shape[1] - 1
    )
    uy = np.clip(
        np.rint(uv[:, 1] * (tex.shape[0] - 1)).astype(int), 0, tex.shape[0] - 1
    )
    blend = (seen * tex[uy, ux, 3] / 255 * 0.90)[:, None]
    colors = np.clip(colors * (1 - blend) + tex[uy, ux, :3] * blend, 0, 255).astype(
        np.uint8
    )

    def render(az, el=0):
        a, e = np.deg2rad([az, el])
        cam = np.array([np.cos(e) * np.cos(a), np.cos(e) * np.sin(a), np.sin(e)])
        right = np.array([-np.sin(a), np.cos(a), 0])
        up = np.cross(cam, right)
        p = np.stack((vs @ right, -vs @ up), 1)
        mid = (p.max(0) + p.min(0)) / 2
        xy = np.rint((p - mid) * (360 / max(np.ptp(vs, axis=0))) + 208).astype(np.int32)
        bg = np.full((416, 416, 3), (220, 221, 218), np.uint8)
        tri = np.full((416, 416), -1, np.int32)
        for i in np.argsort((vs @ cam)[fs].mean(axis=1)):
            cv2.fillConvexPoly(tri, xy[fs[i]], int(i))
        iy, ix = np.nonzero(tri >= 0)
        ids = fs[tri[iy, ix]]
        a, b, c = xy[ids].astype(float).transpose(1, 0, 2)
        point = np.stack((ix, iy), axis=1)
        cross = lambda v, w: v[:, 0] * w[:, 1] - v[:, 1] * w[:, 0]
        den = cross(b - a, c - a)
        good = abs(den) > 0.01
        den = np.where(good, den, 1)
        v = cross(point - a, c - a) / den
        w = cross(b - a, point - a) / den
        weights = np.clip(np.stack((1 - v - w, v, w), 1), 0, 1)
        weights /= np.maximum(1e-8, weights.sum(1, keepdims=True))
        col = np.einsum("ij,ijk->ik", weights, colors[ids])
        bg[iy, ix] = np.clip(col, 0, 255).astype(np.uint8)
        return Image.fromarray(bg)

    angles = [
        ("front", 0, 0),
        ("side", 90, 0),
        ("back", 180, 0),
        ("perspective", 38, 12),
    ]
    views = {}
    sheet = Image.new("RGB", (832, 884), "#142124")
    draw = ImageDraw.Draw(sheet)
    for i, (k, a, e) in enumerate(angles):
        im = render(a, e)
        views[k] = store(im)
        x = i % 2 * 416
        y = i // 2 * 442
        sheet.paste(im, (x, y))
        draw.text(
            (x + 10, y + 420), k.upper() + "  /  " + str(a) + " deg", fill="white"
        )
    pack = newfile("zip")
    mesh = trimesh.Trimesh(
        vertices=vs[:, [1, 2, 0]], faces=fs, vertex_colors=colors, process=False
    )
    with zipfile.ZipFile(pack, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("character.glb", mesh.export(file_type="glb"))
        for k, v in views.items():
            z.write(asset(v), k + ".png")
        z.writestr(
            "about.json",
            json.dumps(
                {
                    "method": "TripoSR single-image reconstruction",
                    "units": "relative",
                    "views": angles,
                    "unseenSurfaces": "inferred; not observed",
                },
                ensure_ascii=False,
            ),
        )
    return {
        "sheet": store(sheet),
        "pack": pack.name,
        "views": views,
        "vertices": len(vs),
        "triangles": len(fs),
        "model": "TripoSR · 单图重建",
        "note": "侧面和背面是模型推断；不是实拍或服装结构真值。",
    }

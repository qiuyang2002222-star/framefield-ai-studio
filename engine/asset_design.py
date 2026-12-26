"""Resolve explicit art direction before the text planner sees story or dialogue."""

import re


def clause(brief):
    parts = [p.strip() for p in re.split(r"[。！？，;；,\n]", brief) if p.strip()]
    for p in reversed(parts):
        m = re.search(
            r"(?:此资产要换成|主体换成|换成|替换成|替换为|换为|变为|改为)[：:\s]*(.+)",
            p,
        )
        if m:
            return m[1][:150]
    return next(
        (
            p[:150]
            for p in parts
            if re.search("人物|主体|造型|产品|道具|罐|杯|瓶|服装", p)
        ),
        brief[:160],
    )


def grounded(target, source_class):
    if source_class in ("person", "scene / environment"):
        return None
    choices = [
        (
            "罐|易拉罐|\\bcan\\b",
            "can",
            "aluminum beverage can with a silver pull-tab top",
            ["bottle", "cup"],
            "饮料罐",
        ),
        (
            "瓶|\\bbottle\\b",
            "bottle",
            "glass beverage bottle with a simple cap",
            ["bottle"],
            "饮料瓶",
        ),
        (
            "杯|\\bmug\\b",
            "cup",
            "ceramic cup with a smooth curved rim",
            ["cup"],
            "杯子",
        ),
        (
            "背包|书包|backpack",
            "bag",
            "well-made canvas backpack",
            ["backpack", "handbag"],
            "背包",
        ),
        (
            "手提包|handbag",
            "bag",
            "leather handbag with short handles",
            ["handbag"],
            "手提包",
        ),
    ]
    colors = [
        ("橙|橘|orange", "tangerine orange", 27, "橙色"),
        ("蓝|blue", "cobalt blue", 218, "蓝色"),
        ("红|red", "cherry red", 4, "红色"),
        ("紫|purple", "violet", 274, "紫色"),
        ("绿|green", "jade green", 126, "绿色"),
        ("黄|yellow", "golden yellow", 49, "黄色"),
    ]
    for pat, fam, obj, compatible, title in choices:
        if not re.search(pat, target, re.I):
            continue
        en, hue, zh = next(
            ((en, h, zh) for reg, en, h, zh in colors if re.search(reg, target, re.I)),
            ("satin silver", None, "银色"),
        )
        form = "short wide" if re.search("矮|短|圆胖|squat", target) else "classic"
        return {
            "family": fam,
            "compatible": compatible,
            "hue": hue,
            "name": zh + title,
            "prompt": f"Studio catalog photograph of one {form} {en} {obj}. Entire single object in frame, upright and centered, solid unlabelled surface, realistic material, softbox edge light, neutral plain gray backdrop",
        }
    return None

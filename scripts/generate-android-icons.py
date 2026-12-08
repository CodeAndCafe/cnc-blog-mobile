#!/usr/bin/env python3
"""Deterministic Android adaptive launcher icon generator for Code & Cafe.

Reads the canonical Code & Cafe brand artwork from cnc-blog-frontend/public/brand/
and generates all Android adaptive icon assets inside android/app/src/main/res/:
  - values/ic_launcher_background.xml (#090D1F)
  - drawable/ic_launcher_monochrome.xml (Android 13+ themed icon VectorDrawable)
  - mipmap-anydpi-v26/ic_launcher.xml & ic_launcher_round.xml
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher_foreground.png (108..432px)
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png (48..192px)
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher_round.png (48..192px)
"""

from __future__ import annotations

import pathlib
import sys
import xml.etree.ElementTree as ET
from PIL import Image, ImageDraw

BG_HEX = "#090D1F"
BG_RGBA = (9, 13, 31, 255)

DENSITIES = (
    ("mdpi", 108, 48),
    ("hdpi", 162, 72),
    ("xhdpi", 216, 96),
    ("xxhdpi", 324, 144),
    ("xxxhdpi", 432, 192),
)

FOREGROUND_LOGO_SCALE = 0.60
LEGACY_LOGO_SCALE = 0.78
ROUND_LOGO_SCALE = 0.74
MONOCHROME_VIEWPORT = 108.0
MONOCHROME_SCALE = 0.85


def save_deterministic_png(image: Image.Image, target: pathlib.Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    image.save(target, format="PNG", optimize=True)


def render_foreground(logo: Image.Image, size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    target_dim = max(1, round(size * FOREGROUND_LOGO_SCALE))
    resized = logo.resize((target_dim, target_dim), Image.Resampling.LANCZOS)
    offset = (size - target_dim) // 2
    canvas.alpha_composite(resized, dest=(offset, offset))
    return canvas


def render_legacy_square(logo: Image.Image, size: int) -> Image.Image:
    ss = 4
    hi = size * ss
    bg = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    mask = Image.new("L", (hi, hi), 0)
    draw = ImageDraw.Draw(mask)
    radius = round(hi * 0.22)
    draw.rounded_rectangle((0, 0, hi - 1, hi - 1), radius=radius, fill=255)

    solid = Image.new("RGBA", (hi, hi), BG_RGBA)
    bg.paste(solid, (0, 0), mask)

    logo_dim = max(1, round(hi * LEGACY_LOGO_SCALE))
    resized_logo = logo.resize((logo_dim, logo_dim), Image.Resampling.LANCZOS)
    offset = (hi - logo_dim) // 2
    bg.alpha_composite(resized_logo, dest=(offset, offset))

    # Re-apply rounded mask to guarantee crisp alpha edges
    out_hi = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    out_hi.paste(bg, (0, 0), mask)
    return out_hi.resize((size, size), Image.Resampling.LANCZOS)


def render_legacy_round(logo: Image.Image, size: int) -> Image.Image:
    ss = 4
    hi = size * ss
    bg = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    mask = Image.new("L", (hi, hi), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, hi - 1, hi - 1), fill=255)

    solid = Image.new("RGBA", (hi, hi), BG_RGBA)
    bg.paste(solid, (0, 0), mask)

    logo_dim = max(1, round(hi * ROUND_LOGO_SCALE))
    resized_logo = logo.resize((logo_dim, logo_dim), Image.Resampling.LANCZOS)
    offset = (hi - logo_dim) // 2
    bg.alpha_composite(resized_logo, dest=(offset, offset))

    out_hi = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    out_hi.paste(bg, (0, 0), mask)
    return out_hi.resize((size, size), Image.Resampling.LANCZOS)


def rect_to_path(x: float, y: float, w: float, h: float, rx: float) -> str:
    r = min(rx, w / 2.0, h / 2.0)
    if r <= 0:
        return f"M {x:g} {y:g} H {x + w:g} V {y + h:g} H {x:g} Z"
    x1 = x + r
    x2 = x + w - r
    y1 = y + r
    y2 = y + h - r
    return (
        f"M {x1:g} {y:g} "
        f"H {x2:g} "
        f"A {r:g} {r:g} 0 0 1 {x + w:g} {y1:g} "
        f"V {y2:g} "
        f"A {r:g} {r:g} 0 0 1 {x2:g} {y + h:g} "
        f"H {x1:g} "
        f"A {r:g} {r:g} 0 0 1 {x:g} {y2:g} "
        f"V {y1:g} "
        f"A {r:g} {r:g} 0 0 1 {x1:g} {y:g} Z"
    )


def build_monochrome_vector_xml(svg_path: pathlib.Path) -> str:
    tree = ET.parse(svg_path)
    root = tree.getroot()
    view_box = root.attrib.get("viewBox", "0 0 64 64").split()
    vb_w = float(view_box[2]) if len(view_box) >= 4 else 64.0
    vb_h = float(view_box[3]) if len(view_box) >= 4 else 64.0

    scale = MONOCHROME_SCALE
    tx = (MONOCHROME_VIEWPORT - vb_w * scale) / 2.0
    ty = (MONOCHROME_VIEWPORT - vb_h * scale) / 2.0

    path_lines: list[str] = []

    for elem in root.iter():
        tag = elem.tag.split("}")[-1]
        if tag == "path":
            d = elem.attrib.get("d", "").strip()
            if not d:
                continue
            attrs = [f'android:pathData="{d}"']
            fill = elem.attrib.get("fill", "none")
            if fill and fill != "none":
                attrs.append('android:fillColor="#FFFFFFFF"')
            if elem.attrib.get("fill-rule", "").lower() == "evenodd":
                attrs.append('android:fillType="evenOdd"')
            stroke = elem.attrib.get("stroke", "none")
            if stroke and stroke != "none":
                attrs.append('android:strokeColor="#FFFFFFFF"')
                stroke_width = elem.attrib.get("stroke-width", "1")
                attrs.append(f'android:strokeWidth="{stroke_width}"')
                line_cap = elem.attrib.get("stroke-linecap", "")
                if line_cap in ("butt", "round", "square"):
                    attrs.append(f'android:strokeLineCap="{line_cap}"')
                line_join = elem.attrib.get("stroke-linejoin", "")
                if line_join in ("miter", "round", "bevel"):
                    attrs.append(f'android:strokeLineJoin="{line_join}"')
            joined = "\n            ".join(attrs)
            path_lines.append(f"        <path\n            {joined} />")
        elif tag == "rect":
            x = float(elem.attrib.get("x", "0"))
            y = float(elem.attrib.get("y", "0"))
            w = float(elem.attrib.get("width", "0"))
            h = float(elem.attrib.get("height", "0"))
            rx = float(elem.attrib.get("rx", elem.attrib.get("ry", "0")))
            d = rect_to_path(x, y, w, h, rx)
            path_lines.append(
                "        <path\n"
                f'            android:pathData="{d}"\n'
                '            android:fillColor="#FFFFFFFF" />'
            )

    if not path_lines:
        raise ValueError(f"No drawable paths parsed from {svg_path}")

    paths_xml = "\n".join(path_lines)
    return (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="108dp"\n'
        '    android:height="108dp"\n'
        f'    android:viewportWidth="{MONOCHROME_VIEWPORT:g}"\n'
        f'    android:viewportHeight="{MONOCHROME_VIEWPORT:g}">\n'
        "    <group\n"
        f'        android:scaleX="{scale:g}"\n'
        f'        android:scaleY="{scale:g}"\n'
        f'        android:translateX="{tx:.2f}"\n'
        f'        android:translateY="{ty:.2f}">\n'
        f"{paths_xml}\n"
        "    </group>\n"
        "</vector>\n"
    )


def write_text(path: pathlib.Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def main() -> int:
    script_dir = pathlib.Path(__file__).resolve().parent
    mobile_root = script_dir.parent
    brand_dir = mobile_root.parent / "cnc-blog-frontend" / "public" / "brand"
    logo_dark_png = brand_dir / "logo-mark-dark-1024.png"
    logo_png = logo_dark_png if logo_dark_png.is_file() else (brand_dir / "logo-mark-1024.png")
    logo_mono_svg = brand_dir / "logo-monochrome.svg"
    res_dir = mobile_root / "android" / "app" / "src" / "main" / "res"

    if not logo_png.is_file():
        print(f"ERROR: Missing source logo PNG: {logo_png}", file=sys.stderr)
        return 1
    if not logo_mono_svg.is_file():
        print(f"ERROR: Missing source monochrome SVG: {logo_mono_svg}", file=sys.stderr)
        return 1

    with Image.open(logo_png) as raw_logo:
        logo = raw_logo.convert("RGBA")

    # 1. Background color XML
    write_text(
        res_dir / "values" / "ic_launcher_background.xml",
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        f'    <color name="ic_launcher_background">{BG_HEX}</color>\n'
        "</resources>\n",
    )

    # 2. Monochrome VectorDrawable XML
    monochrome_xml = build_monochrome_vector_xml(logo_mono_svg)
    write_text(res_dir / "drawable" / "ic_launcher_monochrome.xml", monochrome_xml)

    # 3. Adaptive icon descriptors (API 26+)
    adaptive_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background" />\n'
        '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
        '    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />\n'
        "</adaptive-icon>\n"
    )
    write_text(res_dir / "mipmap-anydpi-v26" / "ic_launcher.xml", adaptive_xml)
    write_text(res_dir / "mipmap-anydpi-v26" / "ic_launcher_round.xml", adaptive_xml)

    # 4. Density PNGs
    generated_count = 4
    for density, fg_px, legacy_px in DENSITIES:
        mip_dir = res_dir / f"mipmap-{density}"
        save_deterministic_png(render_foreground(logo, fg_px), mip_dir / "ic_launcher_foreground.png")
        save_deterministic_png(render_legacy_square(logo, legacy_px), mip_dir / "ic_launcher.png")
        save_deterministic_png(render_legacy_round(logo, legacy_px), mip_dir / "ic_launcher_round.png")
        generated_count += 3

    print(f"Generated {generated_count} Code & Cafe Android icon resources in {res_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

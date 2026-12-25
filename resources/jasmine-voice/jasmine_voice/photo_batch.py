"""Trusted Pillow adapter. Only bytes and a bounded JPEG plan cross stdin."""
import base64
import io
import json
import os
from pathlib import Path
import sys
import warnings


def run():
    # -I -S disables site hooks, env overrides and the caller's working directory.
    if not sys.flags.isolated or not sys.flags.no_site:
        raise RuntimeError("isolated interpreter required")
    sys.path.append(str(Path(sys.executable).parent.parent / "Lib" / "site-packages"))
    from PIL import Image, ImageDraw, ImageOps, JpegImagePlugin, PngImagePlugin, __version__
    if __version__ != "12.3.0":
        raise RuntimeError("unexpected library")
    Image.MAX_IMAGE_PIXELS = 16_000_000
    warnings.simplefilter("error", Image.DecompressionBombWarning)
    Image.preinit()
    Image.init()

    def restrict(event, args):
        if event == "open" or event.startswith(("socket.", "subprocess.", "os.", "ctypes.")):
            raise PermissionError("no file or network access")

    sys.addaudithook(restrict)
    header = json.loads(sys.stdin.buffer.readline(1024))
    limit = header["maxBytes"]
    qualities = header["qualities"]
    if not 16384 <= limit <= 4194304 or not qualities or qualities != list(range(95, qualities[-1] - 1, -5)) or qualities[-1] < 60:
        raise ValueError()
    demo = header["demo"] is True
    if demo:
        sample = Image.new("RGB", (360, 208))
        draw = ImageDraw.Draw(sample)
        for y in range(208):
            draw.line((0, y, 360, y), fill=(45 + y, 79 + y // 2, 151 - y // 4))
        draw.ellipse((232, 36, 288, 92), fill=(255, 220, 145))
        draw.polygon([(0, 135), (93, 52), (160, 130), (210, 93), (340, 182), (0, 208)], fill=(46, 88, 118))
        draw.polygon([(0, 166), (143, 110), (199, 153), (329, 96), (360, 123), (360, 208), (0, 208)], fill=(20, 56, 74))
        draw.polygon([(0, 197), (80, 154), (275, 202), (360, 170), (360, 208), (0, 208)], fill=(10, 35, 43))
        data = io.BytesIO()
        sample.save(data, "PNG", compress_level=0)
        raw = data.getvalue()
    else:
        raw = sys.stdin.buffer.read(20 * 1024 * 1024 + 1)
    if not 0 < len(raw) <= 20 * 1024 * 1024:
        raise ValueError()
    with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG"]) as src:
        if getattr(src, "n_frames", 1) != 1 or max(src.size) > 12000:
            raise ValueError()
        picture = ImageOps.exif_transpose(src)
        if "A" in picture.getbands() or "transparency" in picture.info:
            rgba = picture.convert("RGBA")
            image = Image.new("RGB", picture.size, "white")
            image.paste(rgba, mask=rgba.getchannel("A"))
        else:
            image = picture.convert("RGB")
        image.info.clear()
    for q in qualities:
        output = io.BytesIO()
        image.save(output, "JPEG", quality=q)
        if output.tell() > limit:
            continue
        with Image.open(io.BytesIO(output.getvalue()), formats=["JPEG"]) as check:
            check.load()
            if check.size != image.size or check.getexif():
                raise ValueError()
            if demo and any(abs(a-b) > 12 for a,b in zip(check.getpixel((260, 60)), (255, 220, 145))):
                raise ValueError()
        return {"jpeg": base64.b64encode(output.getvalue()).decode("ascii"), "quality": q,
                "dimensions": image.size, "inputBytes": len(raw)}
    return {"error": "Cannot meet both size and quality at original dimensions"}


if __name__ == "__main__":
    try:
        print(json.dumps(run()))
    except Exception:
        print(json.dumps({"error": "Invalid, oversized or unsupported photo"}))

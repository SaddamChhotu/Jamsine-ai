"""Raster regression: real PIL / BGRA buffer, simulated scale and window only."""
import __future__
import ast
import math
from pathlib import Path
import sys
from unittest import TestCase
from unittest.mock import Mock

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]


def marker(scale):
    # Same renderer as the desktop. Do not import Win32, arm hooks or draw a window.
    src = ROOT / "resources/jasmine-computer/overlay_hud.py"
    nodes = [n for n in ast.parse(src.read_text("utf8")).body
             if isinstance(n, (ast.FunctionDef, ast.ClassDef))
             and n.name in {"Comet", "ease_out", "premul"}]
    scope = dict(np=np, math=math, Image=Image, ImageDraw=ImageDraw, LayeredWindow=Mock())
    exec(compile(ast.Module(nodes, []), str(src), "exec",
                 flags=__future__.annotations.compiler_flag), scope)
    result = scope["Comet"](scale)
    assert scope["LayeredWindow"].call_args.kwargs == {"click_through":True}
    result.point = (62, 57)
    result.expires = 2
    return result


def render(m, now=1):
    m.frame(now, (999, 888), True, True)
    data = m.win.set_array.call_args.args[0]
    params = m.win.flush.call_args.kwargs
    return data, params


def composite(data, params, background=32):
    # Reproduce source-over from the actual premultiplied BGRA window format.
    canvas = Image.new("RGB", (181,166), (background,)*3)
    rgba = data.astype(np.uint16)
    rgb = rgba[...,2::-1] + ((255-rgba[...,3:])*background+127)//255
    canvas.paste(Image.fromarray(rgb.astype(np.uint8)),(params["x"],params["y"]))
    return canvas


class PointerRaster(TestCase):
    def test_reference_outline_and_silhouette(self):
        # Manually read landmarks from the supplied 181 x 166 crop.
        # Tolerance of one pixel allows for coverage at curved edges.
        data, params = render(marker(1.25))
        self.assertEqual(params["alpha"],255)
        self.assertTrue(np.array_equal(data[...,0],data[...,1]))
        self.assertTrue(np.array_equal(data[...,0],data[...,2]))
        y,x = np.where(data[...,3] > 32)
        x += params["x"]
        y += params["y"]
        self.assertEqual((x.min(), y.min(), x.max(), y.max()), (60,55,81,77))
        for row, left, right in [(56,62,68),(59,60,77),(64,62,81),(67,63,80),
                                 (70,64,74),(74,65,73),(76,66,72)]:
            span = x[y==row]
            self.assertLessEqual(abs(span.min()-left),1)
            self.assertLessEqual(abs(span.max()-right),1)
        # The two lobes are solid black. The inner elbow cuts back to background.
        for bg in (32, 247):
            im = composite(data,params,bg)
            for pt in [(65,60),(69,72),(76,64),(71,65)]:
                self.assertLess(im.getpixel(pt)[0],10)
            for pt in [(60,55),(79,70),(74,74),(71,80),(84,65)]:
                self.assertEqual(im.getpixel(pt)[0],bg)
            self.assertGreater(im.getpixel((69,77))[0],210)
            self.assertGreater(im.getpixel((81,64))[0],210)
        self.assertLess(np.count_nonzero(data[...,3]),385)

    def test_physical_hotspot_and_click_centre_at_simulated_scales(self):
        for scale in (1,1.25,1.5,1.75,2,2.5,3):
            with self.subTest(scale=scale):
                m = marker(scale)
                m.point=(0,0) if scale==1 else (1919,1079)
                base,p = render(m)
                mid = m.size//2
                self.assertEqual((p["x"]+mid,p["y"]+mid),m.point)
                self.assertGreaterEqual(base[mid,mid,3],220)
                self.assertGreaterEqual(base[mid,mid,0],180)
                ys,xs=np.where(base[...,3]>32)
                unit=max(1,scale/1.25)
                self.assertAlmostEqual(xs.max()-xs.min()+1,22*unit,delta=1.5)
                self.assertAlmostEqual(ys.max()-ys.min()+1,23*unit,delta=1.5)
                self.assertAlmostEqual(mid-xs.min(),2*unit,delta=1)
                self.assertAlmostEqual(mid-ys.min(),2*unit,delta=1)
                m.ripple_t0=1
                click,q=render(m,1.22)
                self.assertEqual(p,q)
                self.assertTrue(np.array_equal(click[base[...,3]==255],base[base[...,3]==255]))
                ys,xs=np.where(click[...,3]>0)
                for axis in (xs,ys):
                    self.assertAlmostEqual((axis.min()+axis.max())/2,mid,delta=.5)
                    self.assertGreater(axis.min(),0)
                    self.assertLess(axis.max(),m.size-1)
                self.assertGreater(np.count_nonzero(click[...,3]),np.count_nonzero(base[...,3]))
                self.assertTrue(np.array_equal(base,render(m,1.63)[0]))
                m.frame(2,(500,500),True,True)
                self.assertIsNone(m.point)
                m.win.hide.assert_called_once()

    def test_idle_marker_never_pulses_and_ring_contrasts_on_both_backgrounds(self):
        m=marker(1.25)
        first,p=render(m)
        later,q=render(m,1.55)
        self.assertEqual(p,q)
        self.assertTrue(np.array_equal(first,later))
        m.ripple_t0=1.55
        click,q=render(m,1.65)
        for bg in (32,255):
            line=np.array(composite(click,q,bg))[57,:59,0].astype(int)
            self.assertGreater(np.abs(line-bg).max(),55)


def preview():
    out = ROOT / "output"
    m = marker(1.25)
    still = composite(*render(m))
    still.save(out / "rounded-pointer.png")
    print("alpha bbox", m.base.getbbox(), "half", m.size//2)
    print("   01234567890123456789012")
    for y in range(24):
        print("%2d"%y, "".join(" " if a<40 else "+" if a<150 else "#" if r>190
                                else "." if r>50 else "X" for r,g,b,a in
                                [m.base.getpixel((m.size//2+x-2,m.size//2+y-2)) for x in range(23)]))
    m.ripple_t0 = .90
    clicked = composite(*render(m))
    clicked.save(out / "rounded-click.png")
    detail = Image.new("RGB",(560,280))
    for i,src in enumerate([still,clicked]):
        detail.paste(src.crop((34,29,104,99)).resize((280,280),Image.Resampling.NEAREST),(280*i,0))
    detail.save(out / "rounded-inspect.png")


if __name__ == "__main__" and sys.argv[1:] == ["--preview"]:
    preview()

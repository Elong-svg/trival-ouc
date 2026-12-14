"""Check the portable color guide against the product's actual theme tokens."""
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]


def contrast(a, b):
    def luminance(rgb):
        values = [int(rgb[n:n+2],16)/255 for n in (1,3,5)]
        return sum((v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4)*w
                   for v,w in zip(values,(.2126,.7152,.0722)))
    low, high = sorted((luminance(a),luminance(b)))
    return (high+.05)/(low+.05)


class PaletteTests(unittest.TestCase):
    def test_preview_matches_themes_and_text_contrast(self):
        css = (ROOT/'static/css/tokens.css').read_text(encoding='utf8')
        guide = (ROOT/'static/palette.html').read_text(encoding='utf8')
        def colors(data):
            return dict(re.findall(r'--([a-z0-9-]+): (#[A-F0-9]{6});', data))
        light, dark = map(colors, css.split('@media (prefers-color-scheme: dark)'))
        pairs = re.findall(r"'([a-z0-9-]+)':\['(#[A-F0-9]{6})','(#[A-F0-9]{6})'\]", guide)
        self.assertEqual({k:(a,b) for k,a,b in pairs}, {k:(light[k],v) for k,v in dark.items()})
        for scheme in (light, dark):
            for fg,bg in [('gray-900','gray-50'), ('gray-600','gray-50'), ('blue-600','gray-0'),
                          ('blue-600','blue-50'), ('success','success-bg'), ('warning','warning-bg'),
                          ('danger','danger-bg'), ('violet','violet-bg')]:
                self.assertGreaterEqual(contrast(scheme[fg],scheme[bg]),4.5,(fg,bg))
        for base in ('action','action-hover'):
            self.assertGreaterEqual(contrast('#FFFFFF',light[base]),4.5)

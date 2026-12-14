import re
import unittest
from pathlib import Path
from xml.etree import ElementTree

from app import create_app
from scripts.package_release import include


STATIC = Path(__file__).resolve().parents[1] / 'static'
SVG = '{http://www.w3.org/2000/svg}'
SPRITE = STATIC / 'images' / 'icons' / 'lucide.svg'


class IconTests(unittest.TestCase):
    def test_sprite_is_served_as_an_svg_document(self):
        response = create_app({'TESTING': True}).test_client().get('/images/icons/lucide.svg')
        with response:
            self.assertEqual(response.mimetype, 'image/svg+xml')

    def test_sprite_and_attribution_are_packaged(self):
        for name in ('lucide.svg', 'LICENSE', 'SOURCES.md'):
            with self.subTest(name=name):
                self.assertTrue(SPRITE.with_name(name).is_file())
                self.assertTrue(include(Path('static/images/icons') / name))

    def test_page_icon_references_resolve_to_consistently_styled_symbols(self):
        elements = ElementTree.parse(SPRITE).getroot().findall(f'{SVG}symbol')
        symbols = {element.attrib['id']: element for element in elements}
        self.assertEqual(len(symbols), len(elements))
        for symbol in symbols.values():
            self.assertEqual(symbol.attrib['viewBox'], '0 0 24 24')
            self.assertEqual(symbol.attrib['fill'], 'none')
            self.assertEqual(symbol.attrib['stroke'], 'currentColor')
            self.assertGreater(len(symbol), 0)
        for page in STATIC.glob('*.html'):
            with self.subTest(page=page.name):
                names = re.findall(r'/images/icons/lucide\.svg#([\w-]+)', page.read_text(encoding='utf-8'))
                self.assertLessEqual(set(names), symbols.keys())
        aliases = dict(re.findall(r"(\w+): '([\w-]+)'", (STATIC/'js/portal/icons.js').read_text(encoding='utf8')))
        self.assertLessEqual(set(aliases.values()), symbols.keys())
        for script in (STATIC/'js').rglob('*.js'):
            if 'vendor' in script.parts:
                continue
            with self.subTest(script=script.name):
                names = re.findall(r"\b(?:icon|bubble)\('([\w-]+)'", script.read_text(encoding='utf8'))
                if script.parent.name == 'portal':
                    names = [aliases.get(name, name) for name in names]
                self.assertLessEqual(set(names), symbols.keys())

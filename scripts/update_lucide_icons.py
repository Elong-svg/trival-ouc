"""Rebuild the local SVG sprite from the pinned official Lucide source."""
import io
from pathlib import Path
import tarfile
from urllib.request import urlopen
from xml.etree import ElementTree


REVISION = 'bc3f40176b3c9a1a1a926652a1c4de414d8d6356'
DESTINATION = Path(__file__).resolve().parents[1] / 'static' / 'images' / 'icons'
SVG = 'http://www.w3.org/2000/svg'
ICONS = '''
arrow-left-right arrow-right arrow-up arrow-up-right audio-lines backpack book-open brain
calendar-clock calendar-days camera car chart-column check chevron-down chevron-left
chevron-right circle-check circle-help circle-play clipboard-list clock compass copy
corner-down-left credit-card eye eye-off file-text flag folder-open footprints graduation-cap
house image landmark leaf library-big lightbulb locate-fixed lock mail map map-pin menu
message-circle message-square mic microscope minus moon navigation package panel-left-close
panel-left-open paperclip plus refresh-cw route search send share shield-check shopping-bag
sliders-horizontal sparkles square square-check square-pen star sun thumbs-down thumbs-up
timer trash triangle-exclamation-point trophy university user utensils volume-2 waves x
'''.split()
ALIASES = {'circle-help': 'circle-question-mark', 'waves': 'waves-horizontal'}


def main():
    url = f'https://codeload.github.com/lucide-icons/lucide/tar.gz/{REVISION}'
    with urlopen(url, timeout=60) as response:
        source = io.BytesIO(response.read())

    ElementTree.register_namespace('', SVG)
    sprite = ElementTree.Element(f'{{{SVG}}}svg')
    prefix = f'lucide-{REVISION}'
    with tarfile.open(fileobj=source, mode='r:gz') as archive:
        license_text = archive.extractfile(f'{prefix}/LICENSE').read()
        for name in sorted(ICONS):
            source_name = ALIASES.get(name, name)
            upstream = ElementTree.fromstring(archive.extractfile(f'{prefix}/icons/{source_name}.svg').read())
            attributes = {key: value for key, value in upstream.attrib.items() if key not in {'width', 'height'}}
            symbol = ElementTree.SubElement(sprite, f'{{{SVG}}}symbol', {'id': name, **attributes})
            symbol.extend(upstream)

    ElementTree.indent(sprite)
    DESTINATION.mkdir(parents=True, exist_ok=True)
    DESTINATION.joinpath('lucide.svg').write_bytes(ElementTree.tostring(sprite, encoding='utf-8') + b'\n')
    DESTINATION.joinpath('LICENSE').write_bytes(license_text)


if __name__ == '__main__':
    main()

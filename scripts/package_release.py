"""Build a deployable archive from the checked-in application. Never export the DB or .env."""
import hashlib
import re
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'temp' / 'releases'
RUNTIME = {
    'app': {'.py', '.sql'},
    'static': {'.html', '.js', '.css', '.jpg', '.png', '.webp', '.pdf', '.mp4'},
    'knowledge_base': {'.md'},
}


def include(path):
    if any(part.startswith('.') for part in path.parts):
        return False
    return (path.as_posix() == 'requirements.txt'
            or path.suffix in RUNTIME.get(path.parts[0], ())
            or path.as_posix() == 'static/images/spots/SOURCES.md'
            or path.is_relative_to('static/images/icons') and path.name in {'lucide.svg', 'LICENSE', 'SOURCES.md'}
            or path.is_relative_to('static/js/vendor') and (
                path.name.lower().startswith('license') or path.name == 'README.md'))


def bundle(static):
    npx = shutil.which('npx')
    if not npx:
        raise RuntimeError('Install Node.js with npm on the packaging host')
    scripts = ['js/main.js', 'js/map-page.js', 'js/portal/index.js']
    subprocess.run([npx, '--yes', 'esbuild@0.25.12', *scripts, '--bundle', '--format=esm',
                    '--minify', '--charset=utf8', '--target=es2020', '--outdir=js',
                    '--entry-names=yx-[name]-[hash]'], cwd=static, check=True)
    for page in static.glob('*.html'):
        html = page.read_text(encoding='utf8')
        for script in scripts:
            if script in html:
                output, = (static / 'js').glob(f'yx-{Path(script).stem}-*.js')
                html = re.sub(r'\s*<link rel="modulepreload" [^>]*>', '', html)
                html = html.replace(script, 'js/' + output.name)
        links = re.findall(r'<link rel="stylesheet" href="/?(css/[^"]+)">', html)
        if links:
            css = b'\n'.join((static / name).read_bytes() for name in links)
            key = hashlib.sha256(css).hexdigest()[:12]
            (static / 'css' / f'yx-{key}.css').write_bytes(css)
            html = re.sub(r'(<link rel="stylesheet" href="/?css/[^"]+">\s*)+',
                          f'<link rel="stylesheet" href="/css/yx-{key}.css">\n  ', html)
        page.write_text(html, encoding='utf8', newline='\n')


def optimize_images(images):
    # Resize only the release copies. Reuse the existing URLs and browser formats.
    for photo in images.rglob('*'):
        if photo.suffix not in ('.jpg', '.webp') or photo.stat().st_size < 95000:
            continue
        width = 936 if photo.parent.name == 'campus' else 800
        if photo.name in ('hero-banner.jpg', 'panorama.webp'):
            width = 1280
        height = 560 if photo.parent.name == 'spots' else width
        codec = ['-c:v', 'libwebp', '-quality', '70', '-compression_level', '5'] if photo.suffix == '.webp' else ['-q:v', '5']
        smaller = photo.with_stem('compressed-' + photo.stem)
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-nostdin', '-i', photo, '-vf',
                        f"scale='min({width},iw)':'min({height},ih)':force_original_aspect_ratio=decrease:flags=lanczos",
                        *codec, '-frames:v', '1', smaller],
                       check=True)
        if smaller.stat().st_size < photo.stat().st_size:
            smaller.replace(photo)
        else:
            smaller.unlink()


def main():
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT).decode().strip()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    archive = OUTPUT / f'yexplorer-{revision[:12]}.tar.gz'
    with tempfile.TemporaryDirectory(dir=OUTPUT) as folder:
        work = Path(folder)
        source = work / 'git.tar'
        subprocess.run(['git', 'archive', '--format=tar', '-o', source, revision,
                        *RUNTIME, 'requirements.txt'], cwd=ROOT, check=True)
        with tarfile.open(source) as tar:
            for item in tar:
                if item.isfile() and include(Path(item.name)):
                    tar.extract(item, work, filter='data')
        source.unlink()
        bundle(work / 'static')
        optimize_images(work / 'static' / 'images')
        (work / 'REVISION').write_text(revision + '\n', encoding='ascii', newline='\n')
        with tarfile.open(archive, 'w:gz', compresslevel=3) as tar:
            for path in sorted(work.rglob('*')):
                if path.is_file():
                    tar.add(path, arcname=path.relative_to(work).as_posix())
    print(archive, archive.stat().st_size, hashlib.sha256(archive.read_bytes()).hexdigest())


if __name__ == '__main__':
    main()

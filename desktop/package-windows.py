#!/usr/bin/env python3
"""Build a Windows x64 ZIP and per-user installer from verified local tools."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parent
version = json.loads((root / 'version.json').read_text())['version']
lock = json.loads((root / 'tools.windows.lock.json').read_text())
if sys.platform != 'win32':
    raise SystemExit('Run Windows packaging on a native Windows x64 machine or GitHub Actions runner.')
subprocess.run([sys.executable, str(root / 'prepare-tools.py'), '--target', 'windows'], check=True)
cache = root / 'cache' / 'windows'
release = root / 'release' / 'windows'
app = root / 'windows-build' / 'Qanaaty'
if app.exists():
    shutil.rmtree(app)
app.parent.mkdir(parents=True, exist_ok=True)
release.mkdir(parents=True, exist_ok=True)
shutil.copytree(cache / 'electron', app)
(app / 'electron.exe').rename(app / 'Qanaaty.exe')
if (app / 'electron_wer.dll').exists():
    (app / 'electron_wer.dll').rename(app / 'Qanaaty_wer.dll')
(app / 'resources' / 'default_app.asar').unlink(missing_ok=True)
destination = app / 'resources' / 'app'
destination.mkdir()
shutil.copytree(root / 'dist', destination / 'dist')
(destination / 'package.json').write_text(json.dumps({
    'name': 'qanaaty-local', 'productName': 'Qanaaty', 'version': version,
    'main': 'dist/main.mjs', 'type': 'module'
}), encoding='utf-8')
tools = destination / 'dist' / 'tools'
shutil.copytree(cache / 'tools', tools)
ffmpeg = next((cache / 'ffmpeg').glob('ffmpeg-*-essentials_build'))
for name in ('ffmpeg.exe', 'ffprobe.exe'):
    shutil.copy2(ffmpeg / 'bin' / name, tools / name)
licenses = app / 'licenses'
licenses.mkdir()
for name in ('LICENSE', 'LICENSES.chromium.html'):
    shutil.copy2(app / name, licenses / ('electron-' + name))
shutil.copytree(cache / 'licenses', licenses / 'tools')
for name in ('LICENSE', 'README.txt'):
    shutil.copy2(ffmpeg / name, licenses / ('ffmpeg-' + name))
shutil.copy2(root.parent / 'public' / 'fonts' / 'OFL.txt', licenses / 'readex-pro-OFL.txt')
shutil.copy2(root / 'WINDOWS.md', app / 'README.txt')
shutil.copy2(root / 'qanaaty.ico', app / 'qanaaty.ico')
info = {
    'version': version, 'target': lock['target'], 'electron': lock['electron'],
    'artifacts': lock['artifacts'],
    'tools': {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in tools.iterdir() if p.is_file()},
    'ffmpeg_source': 'https://github.com/FFmpeg/FFmpeg/commit/74e4393595',
    'ffmpeg_build': 'https://www.gyan.dev/ffmpeg/builds/',
    'signed': False,
}
(app / 'build-info.json').write_text(json.dumps(info, indent=2) + '\n', encoding='utf-8')
subprocess.run([
    str(cache / 'rcedit.exe'), str(app / 'Qanaaty.exe'), '--set-icon', str(root / 'qanaaty.ico'),
    '--set-version-string', 'ProductName', 'Qanaaty',
    '--set-version-string', 'FileDescription', 'Qanaaty local video library',
    '--set-version-string', 'CompanyName', 'Qanaaty',
    '--set-file-version', version, '--set-product-version', version,
], check=True)
archive = release / f'Qanaaty-{version}-windows-x64-portable.zip'
with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as output:
    for path in sorted(app.rglob('*')):
        if path.is_file():
            output.write(path, path.relative_to(app.parent))
compiler = cache / 'inno' / 'ISCC.exe'
if not compiler.exists():
    subprocess.run([
        str(cache / 'innosetup.exe'), '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART',
        '/SP-', '/CURRENTUSER', '/DIR=' + str(compiler.parent),
    ], check=True)
subprocess.run([
    str(compiler), '/DAppVersion=' + version, '/DAppSource=' + str(app),
    '/DReleaseDir=' + str(release), str(root / 'windows-installer.iss'),
], check=True)
for path in (archive, release / f'Qanaaty-{version}-windows-x64-setup.exe'):
    checksum = hashlib.sha256(path.read_bytes()).hexdigest()
    path.with_name(path.name + '.sha256').write_text(checksum + '  ' + path.name + '\n', encoding='ascii')
    print(f'Built {path.name}: {path.stat().st_size / 1048576:.1f} MiB, SHA-256 {checksum}')

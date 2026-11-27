#!/usr/bin/env python3
"""Exercise the exact release ZIP, installer and bundled runtime on Windows."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

if sys.platform != 'win32':
    raise SystemExit('This verification must run natively on Windows.')
root = Path(__file__).resolve().parent
version = json.loads((root / 'version.json').read_text())['version']
release = root / 'release' / 'windows'
archive = release / f'Qanaaty-{version}-windows-x64-portable.zip'
installer = release / f'Qanaaty-{version}-windows-x64-setup.exe'

def run(args, **options):
    result = subprocess.run([str(a) for a in args], timeout=120, check=True, **options)
    return result

def verify_app(app, profile):
    executable = app / 'Qanaaty.exe'
    env = dict(os.environ, ELECTRON_RUN_AS_NODE='1')
    run([executable, app / 'resources/app/dist/self-test.mjs'], env=env)
    env = dict(os.environ)
    env.pop('ELECTRON_RUN_AS_NODE', None)
    env['QANAATY_TEST_APPDATA'] = str(profile)
    run([executable, '--smoke-test'], env=env)
    assert (profile / 'Qanaaty/library/library.sqlite').is_file()
    assert (app / 'licenses/readex-pro-OFL.txt').is_file()
    assert json.loads((app / 'build-info.json').read_text(encoding='utf-8'))['version'] == version

for file in (archive, installer):
    expected, name = file.with_name(file.name + '.sha256').read_text().strip().split('  ')
    assert name == file.name
    assert hashlib.sha256(file.read_bytes()).hexdigest() == expected

with tempfile.TemporaryDirectory(prefix='Qanaaty اختبار ') as temporary:
    work = Path(temporary)
    profile = work / 'AppData/Roaming'
    library = profile / 'Qanaaty/library'
    library.mkdir(parents=True)
    preserved = library / 'transfer.qanaaty'
    preserved.write_bytes(b'user library outside application')
    with zipfile.ZipFile(archive) as source:
        assert not any('library.sqlite' in name or '/test-data/' in name or '/.openai/' in name for name in source.namelist())
        source.extractall(work / 'Portable نسخة')
    verify_app(work / 'Portable نسخة' / 'Qanaaty', profile)
    installed = work / 'Installed نسخة'
    run([installer, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/CURRENTUSER', '/DIR=' + str(installed)])
    verify_app(installed, profile)
    database = (library / 'library.sqlite').read_bytes()
    run([installed / 'unins000.exe', '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'])
    assert not (installed / 'Qanaaty.exe').exists(), 'Uninstall did not remove the application'
    assert preserved.read_bytes() == b'user library outside application'
    assert (library / 'library.sqlite').read_bytes() == database, 'Uninstall changed the library database'
print('PASS: ZIP and installer checksums, Unicode/space paths, packaged SQLite/media transfer/tools, native Electron startup, install/uninstall')

#!/usr/bin/env python3
"""Bundle Qanaaty and its local tools for Ubuntu 24.04 / Mint 22 x86_64."""
import hashlib,json,os,re,shutil,subprocess
from pathlib import Path
root=Path(__file__).resolve().parent
version=json.loads((root/'version.json').read_text())['version']
lock=json.loads((root/'tools.lock.json').read_text())
subprocess.run(['python3',str(root/'prepare-tools.py')],check=True)
app=root/'Qanaaty.AppDir'
release=root/'release'
def copy(source,target):
 source,target=Path(source),Path(target);target.parent.mkdir(parents=True,exist_ok=True)
 if source.is_dir():shutil.copytree(source,target,dirs_exist_ok=True,symlinks=False)
 else:shutil.copy2(source,target,follow_symlinks=True)
def run(*args):subprocess.run(args,check=True)
if app.exists():shutil.rmtree(app)
app.mkdir();release.mkdir(exist_ok=True)
electron=root/'cache/electron'
want=next(item['sha256'] for item in lock['artifacts'] if item['name']=='electron.zip')
assert hashlib.sha256((root/'cache/electron.zip').read_bytes()).hexdigest()==want
copy(electron,app/'usr/lib/electron')
for name in ['electron','chrome-sandbox','chrome_crashpad_handler']:(app/'usr/lib/electron'/name).chmod(0o755)
destination=app/'usr/lib/qanaaty'
copy(root/'dist',destination/'dist')
(destination/'package.json').write_text(json.dumps({'name':'qanaaty-local','version':version,'main':'dist/main.mjs','type':'module'}))
tools=destination/'dist/tools';raw=tools/'.bin';libs=tools/'.libs'
raw.mkdir(parents=True,exist_ok=True);libs.mkdir(exist_ok=True)
for name in ['yt-dlp','deno']:copy(root/'cache/tools'/name,raw/name)
copy('/usr/bin/ffmpeg',raw/'ffmpeg')
excluded=re.compile(r'^(ld-linux.*|lib(c|m|dl|rt|pthread|resolv|util|nss_[^.]+)\.so\..*)$')
seen=set();seeds=list(raw.iterdir());origins=[]
while seeds:
 path=seeds.pop()
 if str(path) in seen:continue
 seen.add(str(path))
 result=subprocess.run(['/lib64/ld-linux-x86-64.so.2','--list',str(path)],capture_output=True,text=True)
 if result.returncode:raise RuntimeError(f'Cannot resolve dependencies for {path}: {result.stderr}')
 for value in re.findall(r'=> (/\S+)',result.stdout):
  dep=Path(value)
  if excluded.match(dep.name):continue
  target=libs/dep.name
  if not target.exists():copy(dep,target);seeds.append(target);origins.append(str(dep))
for name in ['yt-dlp','deno','ffmpeg']:
 (raw/name).chmod(0o755)
 (tools/name).write_text('#!/bin/sh\nset -eu\nqanaaty_tools=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexport LD_LIBRARY_PATH="$qanaaty_tools/.libs${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"\nexec "$qanaaty_tools/.bin/'+name+'" "$@"\n')
 (tools/name).chmod(0o755)
copy(electron/'LICENSE',app/'usr/share/doc/electron/LICENSE')
copy(electron/'LICENSES.chromium.html',app/'usr/share/doc/electron/LICENSES.chromium.html')
for file in Path('/usr/share/doc').glob('*/copyright'):
 if file.is_file():copy(file,app/'usr/share/doc/distribution'/file.parent.name/'copyright')
copy(root.parent/'public/fonts/OFL.txt',app/'usr/share/doc/readex-pro/OFL.txt')
for name in ['yt-dlp','deno','appimage']:copy(root/'cache'/f'{name}-LICENSE',app/'usr/share/doc'/name/'LICENSE')
copy(root/'README.md',app/'usr/share/doc/qanaaty/README.md')
(app/'qanaaty.desktop').write_text('[Desktop Entry]\nType=Application\nName=Qanaaty\nName[ar]=قنواتي\nComment=Local video library and optional downloads\nExec=AppRun\nIcon=qanaaty\nCategories=AudioVideo;Video;\nTerminal=false\n')
(app/'qanaaty.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="8" y="8" width="240" height="240" rx="40" fill="#1b1e25"/><path d="M100 65 184 128 100 191Z" fill="#e34b55"/><path d="M58 65V191" stroke="#fff" stroke-width="14" stroke-linecap="round"/></svg>')
(app/'AppRun').write_text('#!/bin/sh\nset -eu\nqanaaty_appdir=${APPDIR:-$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)}\ncase "${1:-}" in\n --self-test) shift; exec env ELECTRON_RUN_AS_NODE=1 "$qanaaty_appdir/usr/lib/electron/electron" "$qanaaty_appdir/usr/lib/qanaaty/dist/self-test.mjs" "$@" ;;\n --server) shift; exec env ELECTRON_RUN_AS_NODE=1 "$qanaaty_appdir/usr/lib/electron/electron" "$qanaaty_appdir/usr/lib/qanaaty/dist/serve.mjs" "$@" ;;\nesac\nexec "$qanaaty_appdir/usr/lib/electron/electron" "$qanaaty_appdir/usr/lib/qanaaty" "$@"\n')
(app/'AppRun').chmod(0o755)
info={'version':version,'electron':'45.5.0','target':'Ubuntu 24.04 / Mint 22 x86_64','electron_sha256':want,'tools':{name:hashlib.sha256((raw/name).read_bytes()).hexdigest() for name in ['yt-dlp','deno','ffmpeg']},'libraries':sorted(origins)}
(app/'build-info.json').write_text(json.dumps(info,indent=2)+'\n')
runtime=root/'cache/runtime-x86_64'
squash=release/'payload.squashfs';run('mksquashfs',str(app),str(squash),'-noappend','-comp','zstd','-all-root','-no-progress','-processors','2')
image=release/f'Qanaaty-{version}-x86_64.AppImage'
with image.open('wb') as output:
 output.write(runtime.read_bytes())
 with squash.open('rb') as data:shutil.copyfileobj(data,output)
image.chmod(0o755)
(release/(image.name+'.sha256')).write_text(hashlib.sha256(image.read_bytes()).hexdigest()+'  '+image.name+'\n')
print(f'Built {image} ({image.stat().st_size/1048576:.1f} MiB)')

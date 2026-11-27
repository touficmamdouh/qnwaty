#!/usr/bin/env python3
"""Fetch only locked official artifacts; reject corrupt caches before packaging."""
import argparse,hashlib,json,shutil,sys,tarfile,urllib.request,zipfile
from pathlib import Path
root=Path(__file__).resolve().parent
cache=root/'cache';cache.mkdir(exist_ok=True)
parser=argparse.ArgumentParser()
parser.add_argument('--target',choices=['linux','windows'],default='windows' if sys.platform=='win32' else 'linux')
target=parser.parse_args().target
lock=json.loads((root/('tools.windows.lock.json' if target=='windows' else 'tools.lock.json')).read_text())
for item in lock['artifacts']:
    path=cache/item['name']
    if not path.exists():
        temporary=path.with_suffix(path.suffix+'.download')
        try:
            print('Downloading',item['name'],flush=True)
            request=urllib.request.Request(item['url'],headers={'User-Agent':'Qanaaty-build'})
            with urllib.request.urlopen(request,timeout=120) as source,temporary.open('wb') as output:
                shutil.copyfileobj(source,output)
            if hashlib.sha256(temporary.read_bytes()).hexdigest()!=item['sha256']:
                raise RuntimeError('Checksum mismatch: '+item['name'])
            temporary.replace(path)
        finally:temporary.unlink(missing_ok=True)
    if hashlib.sha256(path.read_bytes()).hexdigest()!=item['sha256']:
        raise RuntimeError('Corrupt cached artifact: '+str(path))
    destination=cache/item['destination']
    if item['kind']=='zip':
        destination.mkdir(parents=True,exist_ok=True)
        with zipfile.ZipFile(path) as archive:archive.extractall(destination)
    elif item['kind']=='tgz':
        destination.mkdir(parents=True,exist_ok=True)
        with tarfile.open(path) as archive:archive.extractall(destination,filter='data')
    elif path!=destination:
        destination.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(path,destination)
if target=='linux':
    for path in [cache/'tools/yt-dlp',cache/'tools/deno',cache/'runtime-x86_64',cache/'electron/electron',cache/'electron/chrome-sandbox',cache/'electron/chrome_crashpad_handler']:
        path.chmod(0o755)
print('Verified locked '+target+' tools and licenses.')

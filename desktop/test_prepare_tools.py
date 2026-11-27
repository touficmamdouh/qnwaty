import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

class ToolPreparation(unittest.TestCase):
    def test_fresh_linux_downloads_retain_executable_permissions(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copy2(Path(__file__).with_name('prepare-tools.py'), root / 'prepare-tools.py')
            source = root / 'sources'
            source.mkdir()
            artifacts = []
            for name, destination in [('downloader', 'tools/yt-dlp'), ('deno', 'tools/deno'), ('runtime', 'runtime-x86_64')]:
                file = source / name
                file.write_bytes(b'fixture binary')
                artifacts.append(dict(name=name, url=file.as_uri(), sha256=hashlib.sha256(file.read_bytes()).hexdigest(), kind='binary', destination=destination))
            archive = source / 'electron.zip'
            with zipfile.ZipFile(archive, 'w') as output:
                for name in ['electron', 'chrome-sandbox', 'chrome_crashpad_handler']:
                    output.writestr(name, b'fixture binary')
            artifacts.append(dict(name='electron.zip', url=archive.as_uri(), sha256=hashlib.sha256(archive.read_bytes()).hexdigest(), kind='zip', destination='electron'))
            (root / 'tools.lock.json').write_text(json.dumps(dict(artifacts=artifacts)))
            result = subprocess.run([sys.executable, str(root / 'prepare-tools.py'), '--target', 'linux'], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            if sys.platform != 'win32':
                for name in ['tools/yt-dlp','tools/deno','runtime-x86_64','electron/electron','electron/chrome-sandbox','electron/chrome_crashpad_handler']:
                    self.assertEqual((root / 'cache' / name).stat().st_mode & 0o777, 0o755, name)

if __name__ == '__main__':
    unittest.main()

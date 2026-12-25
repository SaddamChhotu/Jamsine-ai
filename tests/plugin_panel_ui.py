"""Exercise the packed panel with an isolated Electron host, no real Jasmine startup/profile."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def run():
    with tempfile.TemporaryDirectory(prefix='jasmine-panel-test-') as d:
        folder = Path(d)
        for pattern in ('*.dll', '*.pak', '*.bin', 'icudtl.dat', 'Jasmine AI.exe'):
            for src in ROOT.glob(pattern):
                shutil.copyfile(src, folder / src.name)
        (folder / 'locales').mkdir()
        shutil.copyfile(ROOT / 'locales/en-US.pak', folder / 'locales/en-US.pak')
        app = folder / 'resources/app'
        app.mkdir(parents=True)
        (app / 'package.json').write_text(json.dumps({'name': 'synthetic-plugin-test', 'main': 'index.js'}))
        shutil.copyfile(ROOT / 'tests/plugin-panel-host.cjs', app / 'index.js')
        env = {k: os.environ[k] for k in ('SystemRoot', 'WINDIR', 'PATH', 'TEMP', 'TMP') if k in os.environ}
        env.update(APPDATA=d, LOCALAPPDATA=d, USERPROFILE=d, TEST_ROOT=str(ROOT))
        if os.environ.get('PLUGIN_SCREENSHOT'):
            env['PLUGIN_SCREENSHOT'] = str(ROOT / 'output')
        result = subprocess.run([str(folder / 'Jasmine AI.exe'), '--disable-gpu', '--lang=en-US',
                                 '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
                                 '--user-data-dir=' + str(folder / 'profile')],
                                cwd=folder, env=env, creationflags=subprocess.CREATE_NO_WINDOW, timeout=35)
        status = (folder / 'status.txt').read_text('utf-8')
        print(status)
        assert result.returncode == 0 and status.startswith('PASS')


if __name__ == '__main__':
    run()

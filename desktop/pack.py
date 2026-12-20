"""Assemble the offline x64 portable edition from a pinned Electron distribution."""
import hashlib, shutil, subprocess, tempfile, urllib.request, zipfile
from pathlib import Path

version='45.8.2'
asset=f'electron-v{version}-win32-x64.zip'
archive=Path('build')/asset
archive.parent.mkdir(exist_ok=True)
if not archive.exists():
    urllib.request.urlretrieve(f'https://github.com/electron/electron/releases/download/v{version}/{asset}',archive)
with archive.open('rb') as f:
    if hashlib.file_digest(f,'sha256').hexdigest()!='995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3':
        raise ValueError('Electron archive checksum mismatch')
staging=tempfile.TemporaryDirectory(dir='build')
root=Path(staging.name)/'EasyFinancial'
root.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(archive) as src:
    for name in src.namelist():
        if name!='resources/default_app.asar' and (not name.startswith('locales/') or name in ['locales/zh-CN.pak','locales/en-US.pak','locales/zh-TW.pak']):
            src.extract(name,root)
exe=root/'EasyFinancial.exe'
(root/'electron.exe').replace(exe)
subprocess.run(['node','desktop/brand.mjs',str(exe)],check=True)
app=root/'resources/app'
app.mkdir(exist_ok=True,parents=True)
for name in ['desktop/main.cjs','desktop/preload.cjs','desktop/package.json','dist/EasyFinancial.html']:
    shutil.copyfile(name,app/Path(name).name)
shutil.copyfile('LICENSE',root/'LICENSE-EasyFinancial.txt')
shutil.copyfile('README.md',root/'使用说明.md')
out=Path('dist/EasyFinancial-Windows-x64.zip')
with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=5) as dst:
    for name in sorted(root.rglob('*')):
        if name.is_file():
            dst.write(name,name.relative_to(root.parent))
with zipfile.ZipFile(out) as dst:
    assert dst.testzip() is None
    assert dst.read('EasyFinancial/resources/app/EasyFinancial.html')==Path('dist/EasyFinancial.html').read_bytes()
staging.cleanup()
print(out,out.stat().st_size)

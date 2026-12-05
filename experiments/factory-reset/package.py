"""生成用户本机的离线常备包；不上传，不写 SD 或 USB，不提交黄金字节。"""
from pathlib import Path
import hashlib
import json
import shutil
import zipfile

here = Path(__file__).resolve().parent
repo = here.parents[1]
workspace = repo.parents[1]
out = here / 'output'
package = out / 'offline-package'
package.mkdir(exist_ok=True)
sha = lambda data: hashlib.sha256(data).hexdigest()
tools = [
    ('return-menu', 'ELinkMappingCheck-Mits512M.nds', 'MAPPING-SHA256SUMS.txt'),
    ('factory-reset-EXPERIMENTAL', 'ELinkFactoryReset-Mits512M.nds', 'SHA256SUMS.txt'),
]
manifest = {'profile': 'Mits512M V3.39C / model 3 / this ELink 1 only',
            'mapping_return_physical_verified': 'v0.1 mapcheck0000; v0.2 only fixes log wording',
            'factory_reset_physical_verified': False, 'tools': []}
for directory, name, checksum in tools:
    target = package / directory
    target.mkdir(exist_ok=True)
    data = (out / name).read_bytes()
    expected = (out / checksum).read_text().split()[0]
    assert sha(data) == expected
    shutil.copy2(out / name, target / name)
    shutil.copy2(out / checksum, target / 'SHA256SUMS.txt')
    manifest['tools'].append({'directory': directory, 'file': name, 'sha256': expected})
shutil.copy2(here / 'OFFLINE-KIT.md', package / '使用说明.md')
shutil.copy2(repo / 'LICENSE', package / 'LICENSE')
shutil.copy2(repo / 'experiments/recovery-write/LICENSE-recovery-tool.txt', package / 'LICENSE-recovery-tool.txt')
shutil.copytree(repo / 'experiments/mapping-probe/output/package/LICENSES', package / 'LICENSES', dirs_exist_ok=True)
shutil.copytree(here / 'private', package / 'golden', dirs_exist_ok=True)
source = package / 'source'
source.mkdir(exist_ok=True)
for origin in (here, repo / 'experiments/recovery-write'):
    target = source / origin.name
    target.mkdir(exist_ok=True)
    for file in origin.iterdir():
        if file.is_file() and file.suffix in ('.py', '.c', '.h', '.mjs', '.md', '.txt', '.json'):
            shutil.copy2(file, target / file.name)
shutil.copytree(here / 'private', source / 'factory-reset/private', dirs_exist_ok=True)
(package / 'MANIFEST.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
archive = out / 'ELink-Mits512M-Offline-Recovery-Kit.zip'
with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as zip_file:
    for file in sorted(package.rglob('*')):
        if file.is_file():
            zip_file.write(file, file.relative_to(package))
destination = workspace / 'recovery/mits512m-offline-kit'
destination.mkdir(exist_ok=True)
shutil.copy2(archive, destination / archive.name)
shutil.copy2(here / 'OFFLINE-KIT.md', destination / '使用说明.md')
(destination / 'SHA256SUMS.txt').write_text(sha(archive.read_bytes()) + '  ' + archive.name + '\n', encoding='utf-8')
print(json.dumps(manifest, ensure_ascii=True))
print(str(destination / archive.name))
print('archive bytes', archive.stat().st_size)

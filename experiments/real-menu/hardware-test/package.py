"""整理当前用户本地实机测试包；不发布原厂资源，也不操作设备。"""
from pathlib import Path
import hashlib
import json
import shutil
import zipfile
import zlib

here = Path(__file__).resolve().parent
repo = here.parents[2]
workspace = repo.parents[1]
output = here.parent / 'output/hardware-test'
destination = workspace / 'recovery/rts-test-v5'
destination.mkdir(parents=True, exist_ok=True)
build = json.loads((output / 'build.json').read_text(encoding='utf8'))
replay = json.loads((output / 'replay.json').read_text(encoding='utf8'))
rom = (output / 'ELinkRTSTest-v5.gba').read_bytes()
digest = hashlib.sha256(rom).hexdigest()
assert digest == build['patchedSha256'] == replay['patchedSha256']
assert len(rom) == 0x100000 and build['version'] == 5
shutil.copy2(output / 'ELinkRTSTest-v5.gba', destination)
shutil.copy2(output / 'build.json', destination)
shutil.copy2(output / 'replay.json', destination)
shutil.copy2(here / 'README-v5.md', destination / 'README.md')
shutil.copy2(here / 'start-local.cmd', destination)
(destination / 'SHA256SUMS.txt').write_text(f'{digest}  ELinkRTSTest-v5.gba\n', encoding='ascii')

# 已有旧窗口快照中包含整个第 01 槽；另存一份便于测试后还原，不加入轻量测试 ZIP。
old = (workspace / 'recovery/run0006/window-16MiB.bin').read_bytes()
assert hashlib.sha256(old).hexdigest() == '6e1f771a71ff59938320e05dc622ac7ccc1b76668b961ea21077ddb3e480e8e0'
back = old[0x40000:0x880000]
assert len(back) == 0x840000
for offset, expected in ((0, 0x40aa462f), (0x200, 0x6d1080d4),
                         (0x420000, 0x92cf03b6), (0x83ff00, 0x0d968558)):
    assert zlib.crc32(back[offset:offset + 256]) == expected
backup_path = destination / 'slot01-Wario-from-run0006.gba'
backup_path.write_bytes(back)
backup_info = {'source': 'recovery/run0006/window-16MiB.bin',
               'romLength': len(back), 'romSha256': hashlib.sha256(back).hexdigest(),
               'preTestMap0000Slot0FourCrcsMatch': True, 'freshFullRead': False,
               'note': '测试前旧快照，取样与写 v3 前的 map0000 相符；不是当前测试槽的新读取。保留测试前另行导出的普通 SAV。'}
(destination / 'slot01-backup-info.json').write_text(json.dumps(backup_info, ensure_ascii=False, indent=2) + '\n', encoding='utf8')

archive = destination / 'ELinkRTSTest-v5-local.zip'
with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as bundle:
    for name in ('ELinkRTSTest-v5.gba', 'build.json', 'replay.json', 'README.md', 'SHA256SUMS.txt', 'start-local.cmd'):
        bundle.write(destination / name, name)
    for name in ('start.S', 'main.c', 'link.ld', 'build.mjs', 'replay.py', 'package.py', 'start-local.cmd'):
        bundle.write(here / name, 'source/' + name)
    for name in ('LICENSE', 'LICENSE-MIT', 'NOTICE', 'NOTICE.md', 'COPYING'):
        if (repo / name).is_file():
            bundle.write(repo / name, name)
with zipfile.ZipFile(archive) as bundle:
    assert bundle.testzip() is None
    assert hashlib.sha256(bundle.read('ELinkRTSTest-v5.gba')).hexdigest() == digest
print(json.dumps({'archive': str(archive), 'romSha256': digest,
                  'oldSlot01Backup': str(backup_path), 'hardwareTested': False}))

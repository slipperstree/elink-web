"""只读核对本次断电前后快照；不访问设备、不生成恢复镜像。"""
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parents[3]
recovery = root / "recovery"
before_folder = next(p.parent for p in recovery.glob("*/elink-boot128.bin"))
before = (before_folder / "elink-boot128.bin").read_bytes()
good = (root.parent / "13_GBA-ELinkRecoveryTool-By-NDSL/backups/2026-12-03/04-G-restore0000-success/recovered-boot128.bin").read_bytes()

def digest(data):
    return hashlib.sha256(data).hexdigest()

result = {"before_sha256": digest(before), "good_sha256": digest(good), "snapshots": []}
for relative in ["run0004/boot-pass1.bin", "run0004/boot-pass2.bin", "run0004/boot-pass3.bin", "restore0002/before128.bin", "restore0002/before128-repeat.bin"]:
    data = (recovery / relative).read_bytes()
    if len(data) != 0x20000 or len(before) != len(data) or len(good) != len(data):
        raise ValueError("快照长度异常，停止比较")
    changed = [i for i, (old, new) in enumerate(zip(good, data)) if old != new]
    result["snapshots"].append({
        "file": relative, "length": len(data), "sha256": digest(data),
        "equal_before_power_cycle": data == before,
        "equal_good_upper64k": data[0x10000:] == good[0x10000:],
        "changed_bytes_vs_good": len(changed),
        "first_changed": min(changed) if changed else None,
        "last_changed": max(changed) if changed else None,
        # NOR 直接编程只能清零；恢复目标中需要置一的位必须先擦除。
        "restore_bits_0_to_1": sum((~a & b & 255).bit_count() for a, b in zip(data, good)),
    })
header = (recovery / "run0004/header.bin").read_bytes()
result["header_equal_before"] = header == before[:192]
result["restore_log"] = (recovery / "restore0002/restore.txt").read_text()
print(json.dumps(result, indent=2, ensure_ascii=True))

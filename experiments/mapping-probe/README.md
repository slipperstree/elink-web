> 2026-12-06：当前卡带已出现引导损坏，暂停运行本映射探针。先使用旧版 ELinkRecovery.nds 的 A 诊断采集纯读取快照；参见 docs/INCIDENT-2026-12-06.md。

# ELink NDSL 映射检测 v0.1

这是继续实现 Real 菜单前使用的本地实验工具，面向用户的 **Mits512M V3.39C、NDSL、Slot-1 R4/Pico**。当前不发布到线上，也没有由 agent 在实卡运行。

## 它会做什么

- 通过已追踪的原厂序列切换 0x08E12728 游戏映射与 0x08E1272A 控制模式（0x8002 / 0x8000），并发送读阵列复位命令。
- 在零映射下读取启动区和游戏目录；只接受 Mits512M 启动头及合理、连续的目录布局。
- 对每个现有游戏读取 4 个位置，各读两次。前 32 MiB 有零映射下的独立读取基线；更高位置只能检查两种模式之间一致，明确标记 `high_window_unproven`。
- 操作结束时恢复零映射与只读 MPU 保护，逐字节检查完整 128 KiB 启动区及 16 KiB 目录前后是否相同。
- 在 R4/Pico 的 SD 卡上创建新的 `ELINK/map0000.txt`（已有同名文件时递增），不覆盖旧记录。

## 它不会做什么

程序的唯一 Slot-2 半字写入口受地址和数值双重白名单限制：

| 地址 | 允许的值 | 用途 |
| --- | --- | --- |
| 0x0930ECA8 | 0x5354 | 原厂控制序列 |
| 0x0802468A | 0x9413 | 原厂控制序列 |
| 0x08E12728 | 0..0xFFF | 映射选择 |
| 0x08E1272A | 0x8002、0x8000 | 原厂控制模式 |
| 0x08000000 | 0xFFFF、0xF0F0、0x00FF | 读阵列复位 |

**没有 Flash 擦除、编程、ID 或 CFI 命令，也不写 SRAM 数据。** 仍然会对卡带控制寄存器发送上述半字写入，不能把“读取检测”理解为完全没有总线写操作。它只在内存模型中测试过，尚未实机验证。

## 实机操作

1. 先关闭 NDSL，断开 ELink 的 USB。把 `ELinkMappingProbe.nds` 复制到 R4/Pico 的 SD 卡。
2. 插好 Slot-1 R4/Pico 与 Slot-2 ELink，从 R4/Pico 菜单启动这个 `.nds` 文件。不要启动 Restore64 或任何烧录程序。
3. 界面应显示 `ELink Mapping Probe v0.1` 和 `NO FLASH ERASE / PROGRAM`。按 **A** 运行一次；运行前按 B 可取消且不发送卡带控制命令。
4. 等待显示 `READ CHECK COMPLETE` 或 `STOP: CHECK LOG`。程序不自动启动 GBA 游戏。
5. 关机，取出 SD 卡，把新生成的 `ELINK/mapXXXX.txt` 提供给 agent 分析。**先不要烧录 RTS ROM。**

如果界面停住，不要热拔卡，直接关机并保留已有日志。下次重新上电，不从中断处继续操作。

`samples_match=1` 只是读取样本匹配；CRC32 是指纹，不是完整镜像的密码学证明。`boot_menu_restored=1` 表示本次读取的完整启动区与目录逐字节一致。即使全部匹配，也不自动授权 RTS 烧录，更不等于验证了 Flash 擦除几何或保存恢复。

## 本地构建和检查

```powershell
node experiments/mapping-probe/build.mjs
python experiments/mapping-probe/test-core.py --pydeps "你的 Unicorn 包目录"
python experiments/mapping-probe/audit-hardware.py --pydeps "你的 Unicorn 包目录"
```

使用本机 Wonderful ARM GCC 16.2.0 与 BlocksDS。可通过 `BLOCKSDS`、`WONDERFUL_TOOLCHAIN` 指定安装目录。输出在被 Git 忽略的 `build/` 和 `output/` 中；不包含任何原厂 EXE、RTS 资源或游戏 ROM。

已验证：实际编译 ARM 白名单的 144 个输入、9 个目录有效/无效场景、CRC32 已知向量、NDS 文件段边界；实际链接硬件函数的 14 个输入重放中，合法输入各发出 16 次白名单控制写，非法输入零次；读取采用半字且越界拒绝；中断使能状态恢复。详情见 `test-result.json`、`hardware-audit.json`。ARM946 重放不等于真实 MPU、SDK/DLDI 和卡带硬件审计。

源码遵循仓库 GPL-3.0-or-later；编译产物链接 BlocksDS/libnds/FatFs/picolibc 及 GCC runtime，其声明随本地测试包保留。不要把它与禁止公开再分发的原厂二进制资源混淆。

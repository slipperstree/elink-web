# 当前“开机直接进入游戏”检查

文件：`ELinkMappingCheck-Mits512M.nds`。这个程序不执行 Flash 擦除或编程；会切换零地址映射、复位读取模式并查询芯片 ID。不要与名称带 `FactoryReset`、`IncidentRecovery`、`Restore64` 的擦写程序混用。

1. 断开 USB，NDSL 关机，安装好 ELink 和 R4/DS Pico。
2. 从 Slot-1 菜单启动 `ELinkMappingCheck-Mits512M.nds`。
3. 按 A 一次，等到 `CHECK SAVED. Keep files.` 或明确停止提示。没有长按写入步骤。
4. 关机，把 SD 卡新建的 `ELINK/mapcheckNNNN/` 整个目录复制回项目 `recovery`。

它会保存切换前和零映射后的两份 384 KiB 双读副本，以及日志 `repair.txt`。`target256.bin` 仅用于审计内置恢复候选，不会写入卡带。

先看日志中的：

- `array_unchanged=0`：切换前后窗口不同，可能切换前映射到了游戏；不是 Flash 改写证明。
- `ZERO_MAPPED_BOOT ... known_good=1`：零映射下仍是已经验证的正常引导。
- `ID maker=001c device=00fa`：读到适配芯片；其他值会停止。

只有切换前数据、零映射下数据及正常引导三者对比，才能区分窗口映射与实际内容变化。这个程序不证明断电后映射是否保持、不验证完整启动链；读完文件后再决定是否需要重置。

如果还没有运行前面提到的旧版 A 诊断，可以直接做这一次检查，不必先补做旧版 A 或 16 MiB 备份。

# Real 菜单 / RTS：Mits 运行时保护阶段

## 实机地址检查回传（2026-12-06）

用户运行 `ELinkRTSAddressCheck.nds` v0.2 后提供 `recovery/map0000.txt`；此前只在实验页面生成 RTS ROM，尚未烧录该 ROM。

- 9 个游戏，每个 4 个位置，共 36 个取样点；两种模式共 72 条记录全部匹配，`mismatches=0`。
- 19 个取样点具有零映射窗口下的独立地址基线，均与游戏映射窗口匹配。
- 其余 17 个高地址点只有两种模式之间的一致性；日志按模式计数，因此 `high_window_unproven=34`，不是 34 个不匹配。
- 程序结束时已返回零映射；引导 128 KiB 和菜单前 16 KiB 与开始时逐字节一致。这里没有覆盖整个菜单 128 KiB，也不代表整个 Flash 均已比对。
- 本次没有执行 Flash 擦除/编程，没有测试 RTS 保存、载入或 CPU/画面最终恢复；`hardware_write_authorized=0`，`hardwareReady` 继续保持 false。

日志 SHA-256：`2fd1fdc3cd7e3c2e38b0b20df63d9e072d89dc535327d7ca43a5abcd6435600a`。原日志与解析报告分别保存为 `experiments/mapping-probe/physical-map0000.txt`、`physical-result-2026-12-06.json`，复核脚本为同目录 `verify-physical-result.py`。

这个结果支持已抽样位置的读取映射一致性，不证明高地址对应关系、擦除几何或 RTS 写入安全。下一阶段继续完善完整恢复路径验证和可观察的小型测试 ROM；当前不要求用户烧录刚生成的 RTS ROM，不部署。

日期：2026-12-06（Asia/Tokyo）。按用户要求回到即时存档开发，停止供电分析；继续只做本地阶段提交，不推送、不部署。

## 本阶段完成

原厂 REALMENU_LITE 的擦除函数 0xCA8 只在窗口标题匹配 Lite 时进入停写循环，Mits512M 引导不受保护。之前错映射案例由 Python 模拟器拦截，不是 ROM 自己拒绝。

新增 boot-guard.js，在生成 ROM 时就地替换 0xCC0..0xCD0 的五条 ARM 指令。保留原厂 0xCD8 停写路径，保护 Lit/Mit 三字节前缀，覆盖 Lite 与 Mits。其余菜单资源逐字节保留，空间规划及快照大小不变；不把扩展代码塞进菜单尾部的 IWRAM 全局区（已知运行时使用 0x03006B04 等位置），不新增 RAM 占用。

- 补丁前校验全部旧指令及分支，版本不匹配或重复补丁均拒绝，失败不修改输入。
- 保守前缀可能拦截标题以 Lit/Mit 开头的游戏，因此生成前明确拒绝这些 ROM，避免用户上卡后才发现无法保存。
- 报告版本升为 2，记录 runtimeBootGuard；旧下载的实验 ROM 不会自动获得保护，必须从原始 ROM 重新生成。
- 遇到受保护引导时沿用原厂自旋停写，可能需要关机重启；没有实现错误画面或继续游戏。不能描述为已完成优雅恢复。

## 验证结果

- Node 完整测试 89/89 通过；构建通过，生产入口未引入实验代码或原厂私有文件。
- 启动、普通 IRQ、L+R+Start 进入 RAM 菜单重放通过；新增检查确认五条保护指令实际随菜单复制进 IWRAM。
- 上层保存/载入的 384 KiB EWRAM + 两个 SRAM 窗口往返仍通过。这层的 Flash helper 仍是有界 RAM 替身，未执行最终 CPU/图像恢复。
- 实际擦除/编程 ARM helper 重放共 21 例：8 个正常案例完整写入 384 KiB，范围外数据不变。
- 4 个游戏基址错映射到 Mits 引导、Lite 对照及两个保守前缀对照，共 7 例由 ROM 自己进入停写路径，擦除 0 次、编程 0 页。
- 256 KiB 错误几何及不支持的其他引导头仍由模型围栏拦截，不是 ROM 内的通用保护；不把这一部分写成已解决。

报告：experiments/real-menu/replay-result.json、replay-save-result.json、replay-flash-result.json。hardwareReady 保持 false，网页业务写入没有开放实验绕过开关。

## 下一项实机验证

使用 ELinkRTSAddressCheck.nds v0.2（原 mapping-probe 的检查逻辑，明确为 RTS 地址验证）。只切换窗口、数组读模式并采样，不执行 Flash 擦除或编程。输出 SD 的 ELINK/mapNNNN.txt。

它比较现有游戏在零映射和按目录选择游戏后的数据，并比较 0x8002/0x8000 两种模式。高于直接可见 32 MiB 的部分只能做交叉一致性检查，日志明确标记未独立证明，不能凭全部样本相同就直接宣布所有高地址 RTS 写入安全。

运行条件：两张卡的 USB 均断开；只按 A 运行一次，等待完成并保存日志。此项用于判断 RTS 读写位置，不继续供电排查。地址结果返回前，不安排实际保存快照的擦写实验。

之后继续完成 CPU/图像最终恢复验证，再选择空间足够的小型测试游戏进行一次受控上卡验证。原厂金手指、攻略等功能仍未启用。

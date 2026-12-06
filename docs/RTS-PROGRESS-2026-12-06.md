# Real 菜单 / RTS：恢复验证与实机测试准备

## v3：完整恢复路径回放与显示修正

本节是地址日志回传之后的新结果；下文较早阶段的“未执行最终恢复”仅描述当时的验证范围。

- 新增 `experiments/real-menu/replay-restore.py`，从热键之前植入游戏状态，执行真实捕获、压缩、保存包装、恢复尾段，并通过等价 BIOS IRQ 协议回到游戏。没有读取宿主 BIOS，没有连接设备。
- 两组分别覆盖 ARM + 单片 SRAM、Thumb + 两片 SRAM；都先“保存并返回”，然后让 CPU、内存和显示参数变化、再次进入菜单，载入旧快照。两组均通过。
- 比较 R0..R14、返回 PC、CPSR 的模式/Thumb/条件标志、原厂保存的 FIQ R8..R13、SVC/ABT/UND SP，以及游戏 System SP/LR；其他异常模式的 LR/SPSR 不在原厂保存范围，不能宣称所有异常上下文均完整还原。
- 比较 EWRAM 256 KiB、IWRAM 32 KiB、VRAM 96 KiB、调色板 1 KiB、OAM 1 KiB。精确例外是原厂 EWRAM 工作区 `0x0203E2A0..0x0203E2D3` 共 **52 字节**，以及本次模拟 IRQ 栈的 `0x03007CC4..0x03007CFF` 共 60 字节。回调槽也参与比较，没有宽泛排除 IWRAM 尾部。
- 原厂先写 52 字节上下文，再压缩 EWRAM，因此这 52 字节里的原游戏数据实际丢失。游戏若使用该区域，仍可能不兼容；本次不擅自重写整套原厂内存布局。
- 完整路径比对发现原厂未恢复 `BLDALPHA/BLDY`。新增 `display-restore.js`：在 ROM IRQ 的 `+0x63C` 原地改一条分支，转到菜单复制范围之外、快照之前的 **24 字节 ROM** 辅助代码，恢复两个可读寄存器后返回原指令流；不新增 RAM，不移动 IRQ/菜单/快照。
- 生成报告版本升为 **3**，包括 `runtimeDisplayRestore`；旧实验 ROM 需要从原始 ROM 重新生成。原 Mits/Lite 引导保护继续有效。
- 11 项可读显示设置，包括 BLDCNT/BLDALPHA/BLDY，通过旧快照恢复比对。只写的滚动/仿射参数、音频 FIFO、DMA 和定时器相位、扫描线时序未获得通用无损恢复保证。

Flash helper 仍由有边界的 RAM 替身处理；最终 CPU/画面恢复指令实际执行。另行运行原生 Flash helper 的 21 个假设用例，原保护/边界结论保持不变。Node 测试 **90/90**、生产构建通过，实验资源仍不进入 dist。

报告：`experiments/real-menu/replay-restore-arm-result.json`、`replay-restore-thumb-result.json`。原先 `replay-save-result.json` 仍只描述上层保存/载入的局部测试，不能与新增的完整路径报告混淆。

## v3：受控实机测试包

新增 `experiments/real-menu/hardware-test/`：自制 ARM/VBlank 测试 ROM，显示帧计数、颜色和 RAM OK/FAIL，按 A 切换颜色/亮度；检查大部分 EWRAM、安全 IWRAM 区、全部调色板/OAM，以及三个混合/亮度寄存器。显示参数不按帧自动重写，以免掩盖恢复遗漏。代码带中文注释。

已经完成构建、ROM 头校验、补丁安装、普通 VBlank 回调、内存哨兵与位图绘制的 Unicorn 冒烟检查；**尚未实机运行**。测试包位于工作目录 `recovery/rts-test-v3/ELinkRTSTest-v3-local.zip`，含已补丁的 1 MiB ROM、说明、源码和报告；不提交原厂私有二进制到 Git。

首次试验只替换第 01 槽瓦里奥：起点 `0x40000`，旧长度 `0x840000`；测试镜像末尾 `0x140000`，快照范围 `0xE0000..0x13FFFF`，均在旧槽范围内，不接近下个游戏。用户先导出该槽 SAV 和引导/菜单，保留原 ROM。另从已校验的 run0006 旧窗口快照提取完整旧槽备份，四个取样与本次 map0000 相符，但不冒称刚进行全槽读取。

步骤见 `experiments/real-menu/hardware-test/README.md`：先验证返回游戏，再保存、改变帧数/颜色、载入并确认回退及 RAM OK；首轮不做断电载入或商业游戏扩展。站点通用 RTS 开关及 `hardwareReady` 均保持关闭；用户授权的这一次手动替换试验不等于已具备公开发布条件。本地服务端口 5176，不推送、不部署。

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

# 本次事故专用 NDSL 擦除恢复程序 v0.1

日期：2026-12-06（Asia/Tokyo）。用户明确授权尝试恢复。仅本地提交，不推送、不部署。

**本次恢复已成功，勿重复运行。** 用户报告“GBA 卡带已经复活”；回传 `repair0000` 日志及前后文件独立逐字节核对通过。此结果只验证这张卡、本次快照和实际经过的恢复路径，不代表其他型号、其他扇区或 RTS 功能已验证。下面保留当时操作说明用于追溯。

## 使用范围与前提

仅接受本次 `run0006` 前 384 KiB 的精确 SHA256，以及已经核对的目标前 256 KiB 哈希。没有通用 ROM 选择、任意地址写入或跳过校验选项。

- 目标：已知良好的 Mits512M 引导，加上隐藏槽 9 的规范存档地址 `0x03F60000`。该槽依然标记删除，不改变活动日志，不把 SRAM 缓存改归其他保留游戏。
- 数据编程白名单：`0..0xFFFF` 与 `0x20000..0x3FFFF`。后 64 KiB 引导只验证，不主动擦写。
- 擦除白名单：菜单 `0x20000`，以及引导 `0`、`0x4000`、`0x8000`、`0xC000`。菜单按完整 128 KiB 擦除后恢复。
- 芯片 ID 必须稳定为厂家 `001C`、器件 `00FA`，否则停止，不能强制继续。
- ID 对应的扇区配置依据是本地存档的 FlashGBX M5M29HD528 配置：`13_GBA-ELinkRecoveryTool-By-NDSL/docs/M5M29HD528-FlashGBX-reference.txt`。它支持选择布局，**不等于在用户卡上测量了擦除边界**。
- 原厂隐藏活动槽的完整缓存路径仍未重放，最小指针修复仍是实验性候选。

## 实机步骤

1. 把 `output/ELinkIncidentRecovery.nds` 复制到 R4/DS Pico 的 SD 卡。无需手动复制任何 bin 目标文件。
2. 断开 ELink USB。NDSL 关机，安装好 Slot-1 卡及 ELink；电量充足或接原装充电器。开机从 Slot-1 菜单启动这个 NDS。
3. 按 A：先读取前 384 KiB 两遍，核对精确哈希，备份并从 SD 读回验证；然后发送零地址映射、复位、读取芯片 ID 命令，退出识别模式，确认数据未变。A 阶段不会擦除或编程，但包含卡带控制命令。
4. **只有出现 `PRECHECK READY` 才能继续。** 松开全部按键，然后同时按住 L+R+START 两秒，执行一次恢复。按 B 可以在写入前解除准备状态。
5. 出现 `WRITING - KEEP POWER ON` 后不要关机、拔卡或操作 USB；开始擦除后没有取消按钮。最多处理五个块，逐页验证，最后两遍核对前 384 KiB。
6. 成功必须显示 `SUCCESS: matched. Power off.`。若出现 `STOPPED`、`CHECK STOPPED` 或 SD 日志失败，停止，不再试别的恢复程序；关机后把新建的整个 `ELINK/repairNNNN/` 目录交回分析。
7. 成功后关机，保留同一目录；可以开机查看 ELink 是否重新识别、菜单能否打开。暂时不要通过仍含旧删除逻辑的线上版本写入游戏。恢复不自动启动 GBA 引导。

每次 A 创建新的 `ELINK/repairNNNN/`，包含 `repair.txt`、`before384.bin`、`before384-repeat.bin`、`target256.bin`；恢复后另存 `after384.bin`。一个程序启动周期只允许一次写入尝试，不自动重试。保留所有文件，包括失败的 `.part` 文件。

## 事务与限制

菜单先恢复、引导后恢复，避免主动制造“引导已好、危险菜单尚未修复”的中间状态。每次擦除后扫描完整前 384 KiB：预期块必须全 FF，范围外数据必须等于当时预期；任何异常都会停止。**这是擦除后的检测，不能撤销已经超出预期范围的擦除。**

只在确定块大小与地址映射正确时才有保留邻接数据的保证。ID、精确快照门槛、白名单及备份降低错误操作风险，不能代替真实芯片行为验证。当前对照保护区是第一个游戏的前 128 KiB；其他地址没有被主动编程，但这不证明所有高地址物理映射安全。

程序不访问主机 USB、不启动原厂 EXE、不把数据上传网络。刷写事务内无 SD 操作；写入意图先持久化，结束后才导出结果。遇到错误不自动重启、重试或更换算法。

## 构建与验证

`node experiments/recovery-write/build.mjs`：读取本地已确认快照生成被 Git 忽略的编译输入，以 BlocksDS 构建 NDS。原厂数据只进入本地 build/output，不提交 Git。

`test-engine.c` 配合主机 GCC 执行真实 C 事务引擎：37 个场景，包括正常恢复、输入篡改、准备后数据变化、ID 不匹配、擦除失败/范围异常、邻接区变化、编程/读回失败与空指针拒绝。

`python experiments/recovery-write/audit-hardware.py --pydeps <unicorn目录>`：从实际链接的 ARM ELF 重放硬件函数，逐条核对半字命令、地址边界、无效参数拒绝和中断使能恢复。仅模拟 RAM，不是实机擦除验证。报告见 `hardware-audit.json`。

`python experiments/recovery-write/verify-physical-result.py`：独立核对实机 `repair0000` 的 before/target/after、菜单仅两字节变化、保留引导半区及游戏保护区；结果见 `physical-result-2026-12-06.json`。构建时生成的 `validation-result.json` 保留构建时尚未实测的历史状态，不覆盖成模拟即可代表实机的结论。

## 许可与来源

新编写的实验恢复源文件遵循项目 GPL-3.0-or-later。`core.c`、`core.h`、`slot2.c` 复制自本地 ELink Recovery Tool（MIT），保留其完整声明于 `LICENSE-recovery-tool.txt`；`arm7.c` 复用本项目映射探针。BlocksDS/libnds 等运行库的许可随交付包提供。原厂引导字节的权利仍属于原作者，不包含在 Git 源文件中。

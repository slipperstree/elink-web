# 即时存档补丁的 ELink 适配评估

评估日期：2026-12-05（Asia/Tokyo）。仅静态阅读源码，没有运行补丁、执行第三方 EXE 或操作真实卡带。

## 当前结论

ArcheyChen/GBA-RTS-PATCH 实现了通过 ROM 注入代码保存和恢复 GBA 运行状态的方案，但不能作为已经兼容 ELink 的通用补丁直接上线。本次不增加可开启的即时存档选项；默认关闭和实验性标识不能解决未确认的 NOR 擦写范围及许可问题。

研究版本：默认分支 `on_stack`，提交 `731f32f2332e95282068edaa4d2d82a01aaa8aaf`。

## 源码确认的机制

- `patcher.c` 修改 IRQ 地址引用和入口跳转，注入 payload，并预留 448 KiB 状态空间、原存档副本和扇区对齐空间。空白不足时尝试扩大 ROM；替换操作因此需要重新检查原游戏空间。
- `payload.c` 的 `rts_save` 在运行时调用 Flash 识别、擦除与编程函数，将 RAM、VRAM、寄存器及 SRAM 副本存入 NOR。它不只是普通 SRAM 存档读写转换，也不经过网页的 USB 会话保护、写入范围校验和浏览器备份流程。
- Flash 识别表有四种通用实现，识别依据主要是命令后读取值变化，而非 ELink 型号及对应物理扇区的白名单。代码没有 ELink/Mits512M 专用的地址门控流程，不能据此确认现有任一种实现可用于用户卡带。
- payload 假定 SRAM bank 控制位于 `0x09000000`，并使用 64 KiB 数据分块。ELink 的游戏映射、命令地址映射、SRAM bank 切换和 NOR 擦除边界需要独立适配。既有原厂研究显示地址门控不能直接等同于线性 ROM 偏移。
- 状态分块以 64 KiB 为单位，部分擦除函数按 128 KiB 扇区扩展擦除终点。因此，仅在文件中预留若干全 FF 字节不足以证明运行时擦除不会碰到 payload、游戏、相邻游戏或其他卡带区域；必须按实际物理映射验证完整擦除块。

## 浏览器版本尚有实现缺口

`payload_header.h` 定义六个 32 位字段，头部为 24 字节；C patcher 从编译生成的头部读取 `patched_entrypoint_addr`。但网页 `updateRomEntrypoint` 使用固定的 `payloadBase + 16` 作为入口，落在头部范围内，不能直接沿用。`build-web.sh` 需要先编译 payload 并生成未随该版本源码树提供的 `payload-data.js`。需要修正入口计算并核验生成物，而非只复制 JavaScript 页面。

此外，RTS 补丁与 SRAM 转换的组合顺序、已有补丁识别、保存空间估计及 IRQ 冲突都需验证；不能假定当前 SRAM 补丁产物可直接再套用 RTS。

## 许可边界

上游 README 与 patcher.c 使用自定义条款：未经授权禁止商业使用、衍生项目保持开源、注明原仓库，并保留两个识别字符串。本项目当前集成的 SRAM 补丁代码按 GPL-3.0-or-later 发行，不能直接给组合发行版增加非商业限制。公开免费托管并不自动消除这一兼容问题。直接集成前需要权利人提供适用的 GPL 兼容授权，或采用独立实现；本次没有变更任何上游许可或复制其运行代码到发行版。

## 进入实验功能前的条件

1. 明确许可兼容性。
2. 实现 ELink 专用 NOR 访问和 SRAM 映射，验证不同游戏映射位置及全部真实擦除边界。
3. 修正、可重现构建并校验 payload；使用纯内存模型验证跳转、保留区边界和与 SRAM 补丁的组合。
4. 为运行时可改写区域提供完整可恢复备份，再在明确隔离的硬件测试中验证断电、恢复及相邻区域不变。
5. 上述成立后才提供默认关闭的“即时存档（实验功能）”选项，并在修改后重新分配空间、保存在本地、提供补丁 ROM 下载。

用户本轮反馈：几个实测游戏会拒绝其他游戏的旧存档，因此继续保留替换 ROM 时不清空旧存档的行为。该反馈不作为所有游戏均有相同检查逻辑的结论。

## 来源

后续实验：同日开始在独立分支 `experiment/rts-layout-2026-12-05` 实现[离线布局模型](../experiments/rts/README.md)，验证扩大 ROM 后的空间分配和独占扇区范围。该实验没有访问真实硬件，不能替代运行时地址映射与擦写验证。用户允许尝试游戏数据损坏，但其“清空菜单等于清洗游戏区”的假设已明确纠正，不将其作为引导损坏可通过清菜单恢复的依据。

- [README 与许可](https://github.com/ArcheyChen/GBA-RTS-PATCH/blob/731f32f2332e95282068edaa4d2d82a01aaa8aaf/README.md)
- [C 补丁器](https://github.com/ArcheyChen/GBA-RTS-PATCH/blob/731f32f2332e95282068edaa4d2d82a01aaa8aaf/patcher.c)
- [运行时 payload](https://github.com/ArcheyChen/GBA-RTS-PATCH/blob/731f32f2332e95282068edaa4d2d82a01aaa8aaf/payload.c)
- [payload 头部](https://github.com/ArcheyChen/GBA-RTS-PATCH/blob/731f32f2332e95282068edaa4d2d82a01aaa8aaf/payload_header.h)
- [浏览器补丁器](https://github.com/ArcheyChen/GBA-RTS-PATCH/blob/731f32f2332e95282068edaa4d2d82a01aaa8aaf/web-patcher/patcher.js)
- [浏览器构建脚本](https://github.com/ArcheyChen/GBA-RTS-PATCH/blob/731f32f2332e95282068edaa4d2d82a01aaa8aaf/build-web.sh)
- [GNU GPL FAQ：商业用途限制](https://www.gnu.org/licenses/gpl-faq.html#NoMilitary)

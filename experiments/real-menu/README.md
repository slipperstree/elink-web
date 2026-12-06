# 原厂 Real 菜单本地实验

本地阶段开发，禁止直接推送或部署。用户于 2026-12-06 明确要求：阶段性本地 commit，确认后才能发布；关键代码使用中文注释。

## 阶段一：资源校验与空间规划

- 仅支持 Mits512M V3.39C（model 3）。使用原厂 REALIRQ / REALMENU_LITE，原厂文件不纳入 Git。
- `assets.js` 只接受 SHA-256 完全匹配的解包 ELINK.EXE；复制后校验，资源保存在不可伪造句柄的私有内存中。
- `layout.js` 保留全部 ROM，按 128 KiB 对齐后追加原厂资源。运行时从恢复入口算出的快照起点与计划一致。
- 快照包含两个 128 KiB EWRAM 块与两个各 64 KiB SRAM 窗口，共 384 KiB。
- 原始 ROM 为 8 MiB 时，完整生成镜像为 8.5 MiB。接近 32 MiB 上限时拒绝；不能越过映射窗口。
- `allocateRealMenu` 复用现有合卡分配器，按完整镜像长度检查追加与替换空间。
- `hardwareReady` 始终为 false；`assertRealMenuWritable` 始终拒绝。该标记不是可由用户缓存或 URL 解锁的开关。

本阶段没有接入生产页面、USB 写入或云端部署。空间测试不证明真实 Flash 映射和运行时擦除安全。

原厂资源的公开再分发许可尚未解决，不能把原厂 EXE、提取资源或生成 ROM 加入公开发行版。独立编写的实验代码遵循仓库许可；这不改变原厂二进制的版权归属。

## 阶段二：ROM 生成器与独立实验页面

本地 commit `e615450` 为阶段一检查点。第二阶段只在本目录新增入口，不修改 `src/main.js`、USB 协议、普通写入或线上页面。

```powershell
npm run prepare:real-menu
npm run dev -- --port 5176 --strictPort
```

打开 `http://127.0.0.1:5176/experiments/real-menu/index.html`。

- 默认关闭 Real 菜单；勾选仅表示生成 ROM，不授予硬件写入权限。
- 支持在需要时先应用现有 SRAM 补丁，再追加 Real 菜单；不识别的 IRQ、非标准入口、超过 32 MiB、特殊游戏修正不匹配均拒绝。
- 界面显示扩容后的所需空间，可下载实验 ROM 和诊断 JSON。原始文件不修改，Blob URL 在重新选择文件或离开时释放。
- 补丁参考原厂 `0x40D8BC / 0x40D42C / 0x41488C / 0x4152F8 / 0x415398`。资源与兼容性修正表从校验后的本地 EXE 提取；不把原厂字节写成源码常量。
- 不裁剪 ROM，按 128 KiB 对齐放置代码，修复原厂两套地址计算可能出现的边界差异。没有声称逐字节复制原厂全部输出。
- 原厂运行时菜单保留在资源中，但本阶段没有配置金手指和攻略内容，不能称为已实现这些附加功能。
- `private/` 和 `output/` 已被 Git 忽略；它们不在 `public/` 中。默认 Vite 构建只使用站点主入口，实验 HTML 和原厂 EXE 不进入 `dist/`；已实际检查构建产物。

## 验证与可复现操作

```powershell
node --test test/real-menu*.test.js
npm run real-menu:fixture
python experiments/real-menu/replay.py --pydeps "你的 Unicorn 包目录"
npm test
npm run build
```

`fixture.mjs` 生成自制最小循环 ROM，不读取用户此前误发的游戏文件。`replay.py` 在 Unicorn 的 RAM 中验证三件事：启动返回游戏、空闲 IRQ 转发、热键进入原厂菜单 IWRAM 入口并匹配菜单字节。它没有调用真实 USB，也在保存/载入前停止，禁止出现 Flash 擦除和编程指令。

重放的限制写在 `replay-result.json`：BIOS 显示复位为空操作；DMA 为立即半字复制模型；SRAM 窗口使用两个 RAM 数组；EWRAM 前瞻读取按镜像建模。此结果不能证明真实 Flash 分区、断电恢复、菜单渲染、保存/载入和音视频恢复正确。

本地首次验证：84 项 Node 测试全部通过；7 项为新增 Real 菜单测试（4 项真实资源集成测试需要本地原厂 EXE，缺失时明确跳过）；启动/热键重放通过；生产构建通过。浏览器已实际验证选择自制 ROM、默认关闭、空间预览、勾选后生成以及两个下载按钮。

## 阶段三：保存／载入的受控往返验证

```powershell
python experiments/real-menu/replay-save.py --pydeps "你的 Unicorn 包目录"
```

在已经加载到 IWRAM 的原厂菜单上，直接执行 `0xF80` 保存和 `0x10C4` 载入的上层 ARM 流程。绘制函数被跳过，Flash helper `0xCA8 / 0xE48` 由严格限界的 RAM 替身接管；真实 NOR 擦除和编程函数没有执行。

测试使用非全零数据：256 KiB EWRAM、两个各 64 KiB SRAM 窗口。保存后破坏工作 RAM，再载入，对全部 384 KiB 逐字节比较；同时检查快照前后的 ROM 代码保持原样，并记录原厂上层实际发出的三组擦除／编程意图。

结果记录于 `replay-save-result.json`，往返与范围检查通过。需要特别保留的模拟假设：原厂载入第二个窗口会访问 `0x0E010000`，重放显式把它按当前 64 KiB SRAM 窗口的镜像处理。该模型不能代替 ELink 实机验证。

## 阶段四：实际 Flash helper 与合卡偏移矩阵

```powershell
python experiments/real-menu/replay-flash.py --pydeps "你的 Unicorn 包目录"
```

本次真正执行原厂 `0xCA8 / 0xE48` ARM 指令，用模型接收其命令、状态读取和 DMA 页数据，不再把 helper 整体替换。测试 4 个游戏起点（0x40000、0x60000、16 MiB、48 MiB），分别假设 16 KiB、128 KiB、256 KiB 擦除几何，并加入错误的零映射与 Lite 启动头对照，共 17 个场景。

- 在线性映射假设下，16 KiB 与 128 KiB 几何都能正确写入三块快照，8 个成功场景均逐字节匹配 384 KiB，预留区外的整个 64 MiB 数组保持不变。
- 16 KiB 模型观察到原厂先试擦除，再按 16 KiB 回退；每组三块共 27 次擦除命令。128 KiB 模型为 3 次。每场成功编程 1536 个 256 字节页。
- 256 KiB 几何和错误映射被**模拟器的范围围栏**截停。这不是已注入 ROM 的运行时保护，不能据此声称真实 ROM 会安全拒绝越界。
- `0xCA8` 的启动头保护比较的是 `Lite`：零映射且启动头为 Lite 时观察到原厂死循环；Mits 启动头不触发该检查。用户已恢复启动文件的头为 `Mits512M V3.39C`，不能依赖这一检查保护它。

结果在 `replay-flash-result.json`。真实控制寄存器语义、Flash 状态时序、保护位及断电行为仍未验证；`hardwareReady` 继续为 false。

因此下一步采用独立的 `../mapping-probe/` NDSL 工具，只切换映射和读阵列模式、读取已有数据；不通过烧录 RTS ROM 来猜测映射。

## 下一阶段仍需完成

1. 扩展到不同游戏 IRQ 与最终 CPU、图像、音频恢复。现有保存／载入验证只覆盖上层流程与 RAM 快照，不覆盖真实 Flash helper。
2. 核对菜单启动后的视图映射与卡带全局逻辑地址，尤其是合卡和替换边界。
3. 具备上述证据后再接入本地主页面的写入流程；不能通过勾选实验选项绕过缺失验证。
4. 用户确认后才考虑推送、部署和原厂资源再分发处理。当前不推送、不部署。


## 当前阶段补充

Mits 运行时保护、最新验证结果与下一项实机步骤见 [RTS-PROGRESS-2026-12-06](../../docs/RTS-PROGRESS-2026-12-06.md)。上文阶段四的 Mits 保护缺失已由新阶段部分修正；错误几何的运行时保护仍未完成。


## 2026-12-06 主页面本地集成

v4 已获用户实机确认通过，v5 修正攻略禁用行文字。默认关闭的 RTS 已接入主页面，仅 Mits512M 低 32 MiB；旧离线写入断言仍保持拒绝。详见 [当前集成记录](../../docs/RTS-MAIN-INTEGRATION-2026-12-06.md) 与 [下一次实机步骤](hardware-test/README-v5.md)。尚未发布。

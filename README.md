# elink-web

> RTS 为默认关闭的实验功能。主页面生成、写入及实机保存/载入已由用户确认通过；高地址 RTS 尚未实机验证。适用范围见 [RTS 集成记录](docs/RTS-MAIN-INTEGRATION-2026-12-06.md) 和 [地址策略](docs/RTS-ADDRESS-POLICY-2026-12-06.md)。

### 即时存档（实验）

新增或替换 ROM 后，可勾选默认关闭的“开启即时存档（实验）”。预览会将菜单、384 KiB 快照和对齐空间计入“所需空间”；空间不足时禁止写入。当前只开放明确识别的 **ELink1 Mits512M V3.39C 的整个可分配游戏区（高地址 RTS 尚未实机验证）**，其他型号及特殊入口 ROM 暂不支持。

点“写入游戏”后，按所选设置先转换 SRAM 存档，再安装 RTS，接着自动写入。补丁后的 ROM 先保存在浏览器并核对缓存内容，烧录后强制读回校验；完成后可点击按钮下载 ROM。启用 RTS 不会替代原 ROM、普通 SAV、引导和菜单备份。

游戏中按 **L+R+Start** 打开即时菜单。暂不支持金手指和攻略，两行保留原始标题并禁用。首次使用先即时保存，再即时载入；不要跨补丁版本载入旧快照。

RTS 依赖原厂资源，首次使用需选择自己持有的原版 `ELINK.EXE`（2,932,224 字节，SHA-256 `ee9e47844348448774abc2817651019354ceb12df910f6c3a44e171ff4cf4e7d`）。文件仅在浏览器本地校验、缓存和提取资源，不运行、不上传；站点不随包分发该 EXE。开发模式可复用已有的本地实验文件。原厂方案的 52 字节 EWRAM 工作区及显示、音频等兼容性限制仍存在，不能视为所有商业游戏均已验证。

在线使用：**[https://gbaelink.com](https://gbaelink.com)**

项目仓库：[slipperstree/elink-web](https://github.com/slipperstree/elink-web) · 问题反馈：[Issues](https://github.com/slipperstree/elink-web/issues)

本仓库由 MangoLoveCarrot（slipperstree）独立维护，基于 knktc 的 [elink2-web](https://github.com/knktc/elink2-web) 继续开发，保留原有 Git 历史和版权声明。原来的 [贡献 fork](https://github.com/slipperstree/elink2-web) 和 [上游 PR #2](https://github.com/knktc/elink2-web/pull/2) 继续用于向原项目贡献；本站发布不依赖上游合并。

> 基于 2026-12-03 加固版独立维护：普通业务禁止写引导区；非法计划在 USB 写入前被拒绝；菜单和完整引导强制校验。详见 [保护与备份说明](docs/SAFETY.md)。构建标识 `2026-12-05-independent-1`。


*[English](README.en.md) | [简体中文](README.md)*

让老 elink / elink2 烧录卡继续用起来，在浏览器里烧录 GBA 游戏。

## 项目来源与独立维护

原作者 knktc 为了在 macOS 上继续使用自己的 Game Boy Micro（GBM）和 elink2 烧录卡，借助 Codex 分析原版 Windows 程序，开发了最初的 WebUSB 工具。

本维护版本在此基础上增加 elink 1 代型号配置、写入边界保护、完整引导与菜单校验、浏览器自动备份以及 USB 会话恢复。

当前维护者持有 elink 1 代卡；Windows + Chrome 下的 Mits512M V3.39C 已实机验证。下文 macOS / elink2 的测试结果来自原项目，不代表当前维护者重新完成了二代实测。

![原项目展示的 elink2 烧录卡](assets/images/elink2-cart.webp)

elink 1 代与 elink2 使用相同的 USB 协议帧，但型号、ROM 结束地址和 SHOW 初始化资源有所不同，因此工具按型号选择对应配置。

![elink1（1 代）烧录卡](assets/images/elink1-cart.webp)

## 支持的卡带

连接卡带时，卡带会在 USB 会话开始时上报型号字节，工具据此选择地址布局和对应的 SHOW 初始化传输文件：

| 型号 | 名称 | 容量 | ROM 结束地址 | 存档基址 | 初始化镜像 |
| --- | --- | --- | --- | --- | --- |
| 1 | Fire512M F3.38 | 512 Mbit | `0x03FC0000` | `0x03FF0000` | `show1.bin` |
| 2 | Lite--1G-V3.39C | 1 Gbit | `0x07FC0000` | `0x07FF0000` | `show2.bin` |
| 3 | Mits512M V3.39C | 512 Mbit | `0x03FC0000` | `0x03FF0000` | `show3-mits512m.bin` |
| 4 | Mits1024 V3.39C / elink2 | 1 Gbit | `0x07E00000` | `0x07FF0000` | `show3.bin` |

其他差异：

- 每款游戏还会从存档基址向下占用一个 64 KiB 存档槽，可追加空间随游戏数量减少。
- 菜单记录以开头的状态字判断是否占用；「删除到末尾」留下的旧地址/长度字段可能互相重叠，不会被当作游戏。
- 直接读取时可根据现有菜单推断容量档位，但推断结果只读；写入还需要确认型号，并保存同一设备的完整引导和菜单基线。已有完整引导参考的卡可直接识别。
- 1 代菜单的标题可能是纯文本：仅当现有记录里已有合法的 12px 位图标题头时，才额外写入位图标题；elink2 则会始终写入位图标题。

## 使用说明

一个基于 WebUSB、在浏览器本地运行的 elink / elink2 烧录工具。把烧录卡插入 GBA，将 USB 线的 Mini-USB 一端接到**卡带上的接口**，另一端接电脑，再打开 GBA 电源。点击「连接卡带」，在 Chrome 弹出的设备选择器中选中刚接入的设备并确认连接。如果 GBA 已显示 `USB ONLINE`，可以使用「直接读取」。

目前支持展示卡带存储分布图、查看游戏列表、新增游戏、替换游戏，以及删除选中游戏及其后的全部游戏（删除到末尾）。

### Windows：WebUSB 中没有烧录卡设备

如果浏览器的 USB 设备选择器中没有你的烧录卡，请先使用 **Zadig 安装 WinUSB 驱动**。仅 Windows 需要这一步；macOS 和 Linux 不使用 Zadig。

1. 从 [Zadig 官网](https://zadig.akeo.ie/) 下载并运行 `.exe`，允许管理员权限。Zadig 无需另外安装。
2. 将烧录卡插入 GBA、打开电源，并把卡带的 Mini-USB 接口连接电脑。在 Zadig 中选择 **Options → List All Devices**。
3. 从列表中选择烧录卡，核对 **USB ID：VID `3998`、PID `5893`（十六进制）**。名称可能是 `Unknown device`。**编号不符就停止，不要选择键盘、鼠标、USB Hub 或其他设备。**
4. 将右侧目标驱动选择为 **WinUSB**，点击 **Install Driver** 或 **Replace Driver**，等待安装成功。
5. 关闭 Zadig，断开 USB，关闭并重新打开 GBA 电源，再连接 USB。在桌面版 Chrome 中刷新本页，重新选择烧录卡。

这一步更换的是 Windows 驱动，不会烧写卡带 ROM；原厂 Windows 工具可能需要恢复原驱动后才能使用。如果 Zadig 也看不到烧录卡，请先检查供电及 USB 数据线，不要给其他设备替换驱动。另见 [Zadig 官方使用说明](https://github.com/pbatard/libwdi/wiki/Zadig)。

### 浏览器兼容性与测试情况

以下环境已进行实机测试，工作正常：

| 设备 | 操作系统 | 浏览器 | 测试结果 |
| --- | --- | --- | --- |
| MacBook Pro 14 英寸（M5） | macOS | Google Chrome | 工作正常 |
| MacBook Pro 13 英寸（2018，Intel Core i5） | macOS | Google Chrome | 工作正常 |
| 台式机 | Windows | Google Chrome | elink1（Mits512M V3.39C）读写正常 |

其他操作系统和浏览器组合等待后续测试。

### 界面预览

**连接卡带**

![连接卡带与 USB 设备选择引导](assets/images/first-page.webp)

**存储分布图与游戏列表**

![卡带存储分布图和游戏列表](assets/images/game-list.webp)

**写入游戏与自定义菜单名称**

![新增游戏、编辑菜单名称和写入预览](assets/images/write-game.webp)

### 待实现

- 金手指功能

### 存档导入与导出

在游戏内保存，返回卡带菜单并等待 `SMS saving` 完成后连接。在游戏列表中点击「存档管理」，选择该游戏的存档文件、确认覆盖并导入，无需先手动导出。工具会先自动将当前存档备份到本地浏览器，备份成功后才写入。完成后重新读取卡带。手动导出仍可随时使用。

导出固定为 64 KiB；导入支持 512 字节、8 KiB、32 KiB 和 64 KiB，较小文件以 FF 补齐。不支持 128 KiB、模拟器即时存档或格式转换。自动备份还会保留相邻存档所在的完整擦除块。可在「存档管理」或「导出与诊断」打开「存档备份历史」，按时间、游戏名、型号查看历史版本，下载 `.sav` 或选择恢复。直接恢复要求当前卡带型号、游戏序号及游戏名称匹配，仍需确认覆盖，恢复前同样会自动备份。清除网站数据会删除本地历史。写入后强制校验整个擦除块、菜单和引导区。

用户已在一代卡上反馈存档导出、模拟器读取及新版导入流程可用；其他型号和二代卡仍待实机验证。协议依据与限制见 [存档技术说明](docs/SAVES.md)。

### 本地开发

需要 Node.js 22.12 或更高版本，推荐 Node.js 24 LTS。

```sh
npm ci
npm run dev
```

在桌面版 Chrome 中打开终端给出的本地地址。WebUSB 需要 HTTPS 或 localhost 安全上下文；请关闭其他正在使用卡带的程序。页面加载时不会自动执行 USB 操作，连接初始化会按卡带上报的型号，向卡带发送固定且经过校验的 SHOW 引导数据。

```sh
npm test
npm run build
npm run preview
```

### 自动部署与上游贡献

Cloudflare Pages 项目 `elink-tool` 从本仓库的 `main` 分支部署，运行 `npm test && npm run build`，输出目录为 `dist`。正式地址为 [https://gbaelink.com](https://gbaelink.com)，备用地址为 [https://elink-tool.pages.dev](https://elink-tool.pages.dev)。

日常开发、问题反馈和发布在本仓库进行。需要贡献给上游的通用改动，再单独挑选到 `slipperstree/elink2-web` 的贡献分支提交 PR，避免将本站域名和维护者信息带入上游。

### 当前写入范围与限制

- 检查 USB VID/PID `3998:5893`、配置 1、接口 0、备用设置 0，以及完整 GBA 头部的 EA 分支、logo、固定字节与校验和。通用 GBA 头不能单独证明 ELink 身份；仅由容量或旧 192 字节前缀推断的型号只读，写入需要已确认型号及同设备完整基线。
- 存储图按型号展示 **512 Mbit 卡为 64 MiB、1 Gbit 卡为 128 MiB** 的地址窗口，并非检测得到的物理容量。前 256 KiB 为启动和菜单区域，末尾为存档槽。内部空隙与末尾可追加空间分别展示，未知或异常布局会禁用写入。
- 「删除到末尾」会从选中的游戏开始，移除它及后续全部菜单项（整行清零），腾出连续空间供新增游戏使用。操作仅更新菜单，旧 ROM 和存档数据保留到后续覆盖时；确认窗口会列出受影响的游戏和可腾出空间。
- 新增游戏使用连续的空闲菜单槽和省尾空间，并复用卡带已有记录的字段样式；替换游戏必须能放入原游戏所在的空间。写入时会规范化 ROM 头部并按型号生成菜单标题，支持表内存档库的 SRAM 补丁，尚未实现存档格式转换。
- 点击「写入游戏」后会检查菜单快照是否仍为当前版本、卡带身份是否匹配，再写入 ROM 和菜单。
- ROM 写后读回校验默认开启；即使明确关闭 ROM 校验，菜单与完整 128KiB 引导仍强制校验，删除也必须校验。写入必须来自同一设备已保存的读取基线，完成校验后才发送结束命令。
- 写入部分失败后会停止，不会自动重试或回滚。请保留操作日志并检查卡带。
- elink2 的 macOS/WebUSB 前身原型在一张卡带上建立了实机证据；1 代卡的读写已在 Mits512M V3.39C 上实机验证。其余型号仍建议先做好备份，自动化测试使用模拟 USB 设备。

### 实现来源

USB 协议帧、ROM 头部规范化、菜单布局和 SHOW 初始化流程基于原厂工具的逆向分析实现。1 代卡型号、地址布局与 `show1.bin`、`show2.bin`、`show3-mits512m.bin` 来自原厂 `ELINK.EXE`；`public/show3.bin` 是从 elink2 原厂工具提取并补零的既有 SHOW 初始化文件。这些镜像均不是本项目新编写的固件。

### 卡带菜单文字

新增或替换游戏时可以自定义卡带菜单名称。名称使用卡带原有的中文编码，最多 29 字节并以 NUL 结尾，通常相当于 29 个英文字符或 14 个汉字，同时受实际显示宽度限制。

字形使用随项目提供的固定 12 像素点阵，来自 [Fusion Pixel](https://github.com/TakWolf/fusion-pixel-font) 的 2026.10.25 版本；字体及其组成部分的授权声明保存在 `public/menu-font-licenses`。可以运行 `python3 scripts/subset-menu-font.py /path/to/release.zip` 重新生成 GBK 字符子集，不依赖操作系统字体，也不会从第三方加载字体。

字模按高位在前排列，笔画为 1、背景为 0。预览和写入共用同一份位图数据。

笔画横向加粗 1 像素，并保留字间空隙。网页预览使用白底黑字，这一预览配色不改变字模位值或卡带菜单的颜色。

### ROM 存档兼容与 SRAM 补丁

新增或替换 ROM 时会识别 SRAM、EEPROM、FLASH 存档库。检测到可转换的非 SRAM 类型时，默认选中「打 SRAM 存档补丁(推荐)」，也可切换为「保持原 ROM 继续」。选择只更新状态；点击写入时才生成、保存并校验补丁 ROM，随后继续烧录，完成后提供下载按钮。未知或不支持的类型仍需明确选择原 ROM。原生 SRAM 以及能确认已完成 SRAM 转换的 ROM 不会重复提示或重复打补丁。

补丁基于 [Lesserkuma/GBA_Save_Type_Patcher](https://github.com/Lesserkuma/GBA_Save_Type_Patcher) 的识别逻辑和补丁表，固定来源提交 `34c375cae7dbfcf9369610b688d3a17ce7a1049a`。只有完整函数组匹配且所有写入范围合法才使用结果；原文件不变。当前支持 EEPROM 和不超过 64 KiB 的标准 FLASH 转换；FLASH1M 的 128 KiB 存档超过现有存档槽，不自动转换。未知库、自定义引擎、Classic NES 特殊预处理、无电池方案、RTC 和等待周期补丁不在本次范围内。识别是静态分析，仍需实机验证具体游戏的存档。

补丁 ROM 会先保存在浏览器并校验，成功后提供下载链接，确认烧录使用的是同一份已保存数据。「导出与诊断」也可下载最近保存的补丁 ROM。小于等于 512 KiB 的文件优先保存到 localStorage，超出容量或较大的 ROM 使用 IndexedDB，localStorage 保留索引。文件不上传服务器；清除当前网站数据会删除本地文件。

## 许可证

包含 SRAM 补丁器的集成发行版遵循 [GPL-3.0-or-later](public/patcher-licenses/GPL-3.0.txt)。原项目的 MIT 文件保留其原有 [MIT 许可证](LICENSE-MIT) 和版权声明。补丁器的来源、修改范围和全部第三方声明见 [NOTICE](public/patcher-licenses/NOTICE.txt) 及 [第三方许可](public/patcher-licenses/THIRD_PARTY_NOTICES.md)。完整源码与修改在本仓库公开。以下资源继续适用各自的独立条款：

- Fusion Pixel 字模数据（`src/menu-font.json`）：SIL OFL 1.1，字体及其组成部分的声明保存在 [`public/menu-font-licenses`](public/menu-font-licenses)。
- Lucide USB 图标：[ISC 许可证](public/lucide-license.txt)。
- GitHub Octicons 图标：[MIT 许可证](public/octicons-license.txt)，保留其原始版权声明。
- `public/show1.bin`、`public/show2.bin`、`public/show3.bin`、`public/show3-mits512m.bin` 及其构建副本：来自原厂程序的初始化资源，不纳入本项目 MIT 授权，目前尚未确认其再分发许可；本项目不授予这些文件的再分发权利。

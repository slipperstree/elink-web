# RTS v4 实机复测

适用：用户当前的 ELink1 / Mits512M 和 NDSL。v3 已由用户确认打开菜单、返回游戏、返回 ELink 系统菜单、即时保存/载入可运行；但开机即 RAM FAIL。v4 尚未实测，不部署。

## 修正与范围

- v3 错把 `BLDY (04000054)` 当成可读寄存器。它实际只写，读回比较会产生误报。撤回 v3 的“亮度恢复已验证”结论；v4 不读取 BLDY，也不把开放总线读值写回亮度。
- 保留可读 `BLDALPHA` 的恢复和检查；测试画面不再使用亮度效果。失败时显示首次失败的 `ADDR`、`EXP`、`GOT`，实际内存检查仍保留。
- 改为 Mode 4 双缓冲，后台绘完再于 VBlank 切页，避免整屏清除造成闪烁。调色板/OAM 在 VBlank 分段检查。
- 未生成金手指/攻略数据，禁用其原厂解析入口及快捷键；左右键不能重新启用。条目可能仍可见，但不会再进入无数据页面。

依据：[GBATEK](https://problemkaputt.de/gbatek.htm)：BLDALPHA 为 R/W，BLDY 为 W。只写亮度、滚动/仿射参数等不能靠寄存器读回捕获，仍属兼容性限制。

## 烧录

如果本地页面打不开，双击包内 `start-local.cmd`，保留终端窗口，再访问 `http://127.0.0.1:5176/`。脚本使用当前项目的固定本地路径，不安装服务、不设置开机任务；按 Ctrl+C 可停止。本次工具环境启动的后台进程未能保持运行，不能只凭启动提示认为服务会一直存在。

1. 保留测试之前瓦里奥 ROM/SAV 的备份，并在本地页再次下载当前引导/菜单备份。
2. 使用 `http://127.0.0.1:5176/`，替换**第 01 槽现有 ELINKRTSTEST**（若未装 v3，才是原瓦里奥）。起点应为 `0x40000`；旧长度为 v3 的 `0x100000` 或原瓦里奥的 `0x840000`。
3. 选择包内 **`ELinkRTSTest-v4.gba`，1 MiB，已打好 RTS 补丁**。选择“保持原 ROM 继续”，保留写后校验，不再打 SRAM/RTS 补丁。只读/地址/存档保护错误即停止，不绕过。
4. 不追加到高地址末尾，不修改黄金太阳，不删除条目或清空菜单。本次范围仍是 `0x40000..0x13FFFF`；快照为 `0xE0000..0x13FFFF` 三个 128 KiB 扇区，没有扩大布局。
5. 写入完成后按正常流程断开 USB、重启，进入测试 ROM。

测试目录另有 `slot01-Wario-from-run0006.gba` 和来源报告：它来自测试前旧窗口快照，四个取样与写 v3 前的 map0000 相符，不是当前卡带的新读取；不放入轻量 ZIP。保留原先另外导出的普通 SAV。

## 顺序

1. 先观察 `ELINK RTS TEST V4`、增长的 FRAME、COLOR 和绿色 RAM OK。帧号跳数属于整区检查耗时。
2. **若开机仍是 RAM FAIL，先拍下 ADDR、EXP、GOT 三行并停止，不必保存/载入。**
3. RAM OK 时，用 L+R+Start 打开菜单，先返回游戏，确认仍然 RAM OK。
4. 再打开菜单即时保存，等待完成；记住帧号/颜色。按 A 换颜色，等帧号明显增长，再打开菜单即时载入。
5. 应回到旧颜色/旧帧号附近，继续计数并保持 RAM OK。
6. 可确认金手指/攻略条目无法进入；先不做睡眠、断电旧快照载入或商业游戏扩展。请回报本次结果。

检查范围：EWRAM `0x1000..0x3FFFF`（排除原厂占用的 52 字节）、IWRAM `0x1000..0x5FFF`、全部调色板/OAM、BLDCNT/BLDALPHA。回放故意破坏哨兵时，必须报告准确地址，不能仅为显示绿色而移除检查。

## 构建

```powershell
node experiments/real-menu/hardware-test/build.mjs
python experiments/real-menu/hardware-test/replay.py --pydeps <Unicorn目录>
python experiments/real-menu/hardware-test/package.py
```

Wonderful 根目录默认 `C:/msys64/opt/wonderful`，可设 `WONDERFUL_TOOLCHAIN`。构建只读取已校验的原厂 EXE 和已恢复引导的 GBA 启动标志，不运行 EXE、连接 USB 或读取商业游戏。输出在 `../output/hardware-test/`，不入 Git。已打补丁 ROM 含原厂私有资源，仅供当前用户本地实验，不公开发布。

源码遵循仓库 GPL-3.0-or-later。模拟 IRQ/VBlank、SRAM 和 Flash 不代替真实硬件时序验证。

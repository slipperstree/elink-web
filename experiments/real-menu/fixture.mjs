// SPDX-License-Identifier: GPL-3.0-or-later
// 生成自制的最小循环 ROM，仅供模拟器验证跳转；不读取任何商业游戏文件。
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { loadFactoryRealMenu } from './assets.js';
import { patchRealMenu } from './patch.js';
const factory = await loadFactoryRealMenu(new Uint8Array(await readFile(new URL('./private/ELINK.EXE', import.meta.url))));
const input = new Uint8Array(0x80000).fill(255);
const view = new DataView(input.buffer);
view.setUint32(0, 0xea00002e, true);
view.setUint32(0xc0, 0xeafffffe, true);
view.setUint32(0x100, 0x03007ffc, true);
input.fill(0, 0xa0, 0xc0);
input.set(new TextEncoder().encode('RTS TEST'), 0xa0);
const result = patchRealMenu(input, factory);
const directory = new URL('./output/', import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL('fixture-source.gba', directory), input);
await writeFile(new URL('fixture.gba', directory), result.bytes);
await writeFile(new URL('fixture.json', directory), JSON.stringify({ ...result.report, layout: result.layout }, null, 2));
console.log('已生成自制循环 ROM 与布局报告；没有连接或写入设备。');

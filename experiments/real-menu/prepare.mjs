// SPDX-License-Identifier: GPL-3.0-or-later
// 原厂文件只复制到被 Git 忽略的本地目录；不会访问网络或启动目标程序。
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadFactoryRealMenu } from './assets.js';
const source = process.argv[2] ?? fileURLToPath(new URL('../../../analysis/unpacked/ELINK.EXE', import.meta.url));
const bytes = new Uint8Array(await readFile(source));
const factory = await loadFactoryRealMenu(bytes);
const directory = new URL('./private/', import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL('ELINK.EXE', directory), bytes);
console.log(`本地原厂资源已校验：${factory.sourceHash}；未执行 EXE，未上传文件。`);

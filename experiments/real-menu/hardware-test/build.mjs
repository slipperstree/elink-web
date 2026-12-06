// SPDX-License-Identifier: GPL-3.0-or-later
import { spawnSync } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { loadFactoryRealMenu } from '../assets.js';
import { patchRealMenu } from '../patch.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = resolve(here, '../../..');
const out = resolve(here, '../output/hardware-test');
await mkdir(out, { recursive: true });
const wonderful = process.env.WONDERFUL_TOOLCHAIN ?? 'C:/msys64/opt/wonderful';
const toolchain = join(wonderful, 'toolchain/gcc-arm-none-eabi');
const env = { ...process.env, PATH: `${wonderful}/bin;C:/msys64/usr/bin;${process.env.PATH}` };
const run = (name, args) => {
  const result = spawnSync(join(toolchain, 'bin', name + '.exe'), args, { encoding: 'utf8', windowsHide: true, env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`compiler status=${result.status}\n${result.stdout}${result.stderr}`);
  return result.stdout;
};
run('arm-none-eabi-gcc', ['-mcpu=arm7tdmi', '-marm', '-mthumb-interwork', '-Os', '-ffreestanding',
  '-fno-builtin', '-fno-unwind-tables', '-fno-asynchronous-unwind-tables', '-nostdlib',
  '-Wall', '-Wextra', '-Werror', '-Wl,-T,' + join(here, 'link.ld'),
  '-Wl,-Map,' + join(out, 'hardware-test.map'), '-o', join(out, 'hardware-test.elf'),
  join(here, 'start.S'), join(here, 'main.c'), '-lgcc']);
run('arm-none-eabi-objcopy', ['-O', 'binary', '-j', '.text', join(out, 'hardware-test.elf'), join(out, 'code.bin')]);
await writeFile(join(out, 'symbols.txt'), run('arm-none-eabi-nm', ['-n', join(out, 'hardware-test.elf')]));
const code = await readFile(join(out, 'code.bin'));
if (code.length > 0x80000 - 0xc0) throw new Error('test ROM code too large');
// 仅从用户已恢复的引导备份提取 GBA 必需的启动标志；不读取任何商业游戏。
const headerPath = process.argv[2] ?? resolve(repo, '../../recovery/repair0000/after384.bin');
const known = await readFile(headerPath);
if (known.length < 192 || known[0xb2] !== 0x96) throw new Error('invalid GBA boot header');
const source = new Uint8Array(0x80000).fill(255);
source.set(known.subarray(4, 0xa0), 4);
source.fill(0, 0xa0, 0xc0);
new DataView(source.buffer).setUint32(0, 0xea00002e, true);
source.set(new TextEncoder().encode('ELINKRTSTEST'), 0xa0);
source.set(new TextEncoder().encode('ZRTS00'), 0xac);
source[0xb2] = 0x96;
source[0xbd] = (-source.subarray(0xa0, 0xbd).reduce((sum, value) => sum + value, 0) - 0x19) & 255;
source.set(code, 0xc0);
const factory = await loadFactoryRealMenu(new Uint8Array(await readFile(resolve(here, '../private/ELINK.EXE'))));
const patched = patchRealMenu(source, factory);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
await writeFile(join(out, 'ELinkRTSTest-source.gba'), source);
// 文件版本跟随补丁报告；保留旧 v4 实机包，避免新生成结果冒用旧版本名。
await writeFile(join(out, `ELinkRTSTest-v${patched.report.version}.gba`), patched.bytes);
await writeFile(join(out, 'build.json'), JSON.stringify({ ...patched.report, layout: patched.layout,
  codeLength: code.length, sourceSha256: hash(source), patchedSha256: hash(patched.bytes),
  sourceDescription: 'Self-written ARM VBlank counter, color selector and RAM sentinels',
  physicalTested: false }, null, 2) + '\n');
console.log(JSON.stringify({ sourceLength: source.length, patchedLength: patched.bytes.length,
  sourceSha256: hash(source), patchedSha256: hash(patched.bytes), physicalTested: false }));

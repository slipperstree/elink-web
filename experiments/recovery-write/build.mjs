// SPDX-License-Identifier: GPL-3.0-or-later
// 只构建，不访问 USB、SD 卡或实际卡带。编译输入由 prepare.py 精确校验。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const root = import.meta.dirname;
const sdk = (process.env.BLOCKSDS ?? 'C:/msys64/opt/wonderful/thirdparty/blocksds/core').replaceAll('\\', '/');
const wonderful = (process.env.WONDERFUL_TOOLCHAIN ?? 'C:/msys64/opt/wonderful').replaceAll('\\', '/');
const bin = `${wonderful}/toolchain/gcc-arm-none-eabi/bin`;
const build = path.join(root, 'build'), output = path.join(root, 'output');
fs.mkdirSync(build, { recursive: true }); fs.mkdirSync(output, { recursive: true });
const env = { ...process.env, BLOCKSDS: sdk, WONDERFUL_TOOLCHAIN: wonderful,
  PATH: `${wonderful}/bin;C:/msys64/usr/bin;${process.env.PATH}` };
let log = '';
function run(tool, args) {
 const result = spawnSync(tool, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
 log += `${tool} ${args.join(' ')}\n${result.stdout ?? ''}${result.stderr ?? ''}`;
 fs.writeFileSync(path.join(build, 'build.log'), log);
 if (result.status !== 0) throw new Error(result.stderr || result.error?.message || `build failed ${result.status}`);
 return result.stdout;
}
run('python', ['prepare.py']);
const gcc = `${bin}/arm-none-eabi-gcc.exe`;
for (const cpu of [7, 9]) {
 const specs = `${sdk}/sys/crts/ds_arm${cpu}.specs`;
 const files = cpu === 9 ? ['main.c', 'engine.c', 'hardware.c', 'core.c', 'slot2.c', 'build/assets.c'] : ['arm7.c'];
 const objects = files.map((source, index) => {
  const object = `${build}/arm${cpu}-${index}.o`;
  run(gcc, [`-specs=${specs}`, `-I${sdk}/libs/libnds/include`, '-I.', '-Ibuild', '-Os', '-g', '-Wall', '-Wextra', '-Werror',
   '-ffunction-sections', '-fdata-sections', '-std=gnu11', ['hardware.c', 'slot2.c'].includes(source) ? '-marm' : '-mthumb', '-c', source, '-o', object]);
  return object;
 });
 run(gcc, [`-specs=${specs}`, '-mthumb', `-L${sdk}/libs/libnds/lib`, `-Wl,-Map=${build}/arm${cpu}.map`,
  '-o', `${build}/arm${cpu}.elf`, ...objects, '-Wl,--start-group', `-lnds${cpu}`, '-lc', '-Wl,--end-group']);
}
fs.writeFileSync(`${build}/arm9.asm`, run(`${bin}/arm-none-eabi-objdump.exe`, ['-d', `${build}/arm9.elf`]));
fs.writeFileSync(`${build}/arm9.symbols`, run(`${bin}/arm-none-eabi-nm.exe`, ['-n', `${build}/arm9.elf`]));
run(`${sdk}/tools/ndstool/ndstool.exe`, ['-c', `${output}/ELinkIncidentRecovery.nds`, '-9', `${build}/arm9.elf`,
 '-7', `${build}/arm7.elf`, '-uc', '0', '-b', `${sdk}/sys/icon.bmp`, 'ELink Repair;ERASE EXPERIMENT;2026-12-06 only']);
const nds = fs.readFileSync(`${output}/ELinkIncidentRecovery.nds`);
const digest = crypto.createHash('sha256').update(nds).digest('hex');
fs.writeFileSync(`${output}/SHA256SUMS.txt`, `${digest}  ELinkIncidentRecovery.nds\n`);
console.log(`Built ${nds.length} bytes, SHA256 ${digest}. Not executed on hardware.`);

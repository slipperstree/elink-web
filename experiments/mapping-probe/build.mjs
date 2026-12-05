// SPDX-License-Identifier: GPL-3.0-or-later
// 只编译本目录源码，不运行 NDS 文件，不读取或写入任何卡带。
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
  if (result.status !== 0) throw new Error(result.stderr || result.error?.message || `编译失败 ${result.status}`);
  return result.stdout;
}
const gcc = `${bin}/arm-none-eabi-gcc.exe`;
console.log(run(gcc, ['--version']).split('\n')[0]);
for (const cpu of [7, 9]) {
  const specs = `${sdk}/sys/crts/ds_arm${cpu}.specs`;
  const files = cpu === 9 ? ['main.c', 'core.c', 'hardware.c'] : ['arm7.c'];
  const objects = files.map((source, i) => {
    const object = path.join(build, `arm${cpu}-${i}.o`);
    run(gcc, [`-specs=${specs}`, `-I${sdk}/libs/libnds/include`, '-I.', '-Os', '-g', '-Wall', '-Wextra', '-Werror',
      '-ffunction-sections', '-fdata-sections', '-std=gnu11', source === 'hardware.c' ? '-marm' : '-mthumb', '-c', source, '-o', object]);
    return object;
  });
  run(gcc, [`-specs=${specs}`, '-mthumb', `-L${sdk}/libs/libnds/lib`, `-Wl,-Map=${build}/arm${cpu}.map`,
    '-o', `${build}/arm${cpu}.elf`, ...objects, '-Wl,--start-group', `-lnds${cpu}`, '-lc', '-Wl,--end-group']);
}
// 核心白名单和目录检查另编译为无 SDK 的纯 ARM ELF，供 Unicorn 重放。
run(gcc, ['-marm', '-mcpu=arm946e-s', '-Os', '-g', '-ffreestanding', '-fno-builtin', '-nostdlib',
  '-Wl,-e,probe_allowed_control', 'core.c', '-o', `${build}/core-test.elf`]);
const symbols = run(`${bin}/arm-none-eabi-nm.exe`, ['-n', `${build}/core-test.elf`]);
fs.writeFileSync(`${build}/core-test.symbols`, symbols);
const assembly = run(`${bin}/arm-none-eabi-objdump.exe`, ['-d', `${build}/arm9.elf`]);
fs.writeFileSync(`${build}/arm9.asm`, assembly);
fs.writeFileSync(`${build}/arm9.symbols`, run(`${bin}/arm-none-eabi-nm.exe`, ['-n', `${build}/arm9.elf`]));
run(`${sdk}/tools/ndstool/ndstool.exe`, ['-c', `${output}/ELinkRTSAddressCheck.nds`, '-9', `${build}/arm9.elf`,
  '-7', `${build}/arm7.elf`, '-uc', '0', '-b', `${sdk}/sys/icon.bmp`, 'ELink RTS Check;v0.2 NO FLASH WRITE;NDSL + Slot-1']);
const nds = fs.readFileSync(`${output}/ELinkRTSAddressCheck.nds`);
const digest = crypto.createHash('sha256').update(nds).digest('hex');
fs.writeFileSync(`${output}/SHA256SUMS.txt`, `${digest}  ELinkRTSAddressCheck.nds\n`);
console.log(`已编译 ${nds.length} 字节；SHA256 ${digest}。未执行或传输 NDS 文件。`);

// SPDX-License-Identifier: GPL-3.0-or-later
// 与事故版共用经过验证的事务/硬件源文件；编译宏仅启用完整引导及空菜单重置。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const root = import.meta.dirname;
const sdk = (process.env.BLOCKSDS ?? 'C:/msys64/opt/wonderful/thirdparty/blocksds/core').replaceAll('\\', '/');
const wonderful = (process.env.WONDERFUL_TOOLCHAIN ?? 'C:/msys64/opt/wonderful').replaceAll('\\', '/');
const bin = `${wonderful}/toolchain/gcc-arm-none-eabi/bin`;
const diagnostic = process.argv.includes('--diagnostic');
const build = path.join(root, diagnostic ? 'build/diagnostic' : 'build'), output = path.join(root, 'output');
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
 const files = (cpu === 9 ? ['main.c', 'engine.c', 'hardware.c', 'core.c', 'slot2.c'] : ['arm7.c']).map(f => `../recovery-write/${f}`);
 if (cpu === 9) files.push('build/assets.c');
 const objects = files.map((source, index) => {
  const object = `${build}/arm${cpu}-${index}.o`;
  run(gcc, [`-specs=${specs}`, `-I${sdk}/libs/libnds/include`, '-I../recovery-write', '-Ibuild', '-DREC_FACTORY_RESET=1', ...(diagnostic ? ['-DREC_DIAGNOSTIC_ONLY=1'] : []), '-Os', '-g', '-Wall', '-Wextra', '-Werror',
   '-ffunction-sections', '-fdata-sections', '-std=gnu11', /(?:hardware|slot2)\.c$/.test(source) ? '-marm' : '-mthumb', '-c', source, '-o', object]);
  return object;
 });
 run(gcc, [`-specs=${specs}`, '-mthumb', `-L${sdk}/libs/libnds/lib`, `-Wl,-Map=${build}/arm${cpu}.map`,
  '-o', `${build}/arm${cpu}.elf`, ...objects, '-Wl,--start-group', `-lnds${cpu}`, '-lc', '-Wl,--end-group']);
}
fs.writeFileSync(`${build}/arm9.asm`, run(`${bin}/arm-none-eabi-objdump.exe`, ['-d', `${build}/arm9.elf`]));
fs.writeFileSync(`${build}/arm9.symbols`, run(`${bin}/arm-none-eabi-nm.exe`, ['-n', `${build}/arm9.elf`]));
const name = diagnostic ? 'ELinkMappingCheck-Mits512M.nds' : 'ELinkFactoryReset-Mits512M.nds';
if (diagnostic) {
 const symbols = fs.readFileSync(`${build}/arm9.symbols`, 'utf8');
 if (/\b(?:rec_run|rec_hw_erase|rec_hw_page)\b/.test(symbols)) throw new Error('Diagnostic must not contain erase/program functions');
}
run(`${sdk}/tools/ndstool/ndstool.exe`, ['-c', `${output}/${name}`, '-9', `${build}/arm9.elf`, '-7', `${build}/arm7.elf`, '-uc', '0', '-b', `${sdk}/sys/icon.bmp`, diagnostic ? 'ELink Map Check;NO ERASE PROGRAM;Mits512M ONLY' : 'ELink Reset;Mits512M ONLY;Clears game list']);
const nds = fs.readFileSync(`${output}/${name}`);
const digest = crypto.createHash('sha256').update(nds).digest('hex');
fs.writeFileSync(`${output}/${diagnostic ? 'MAPPING-' : ''}SHA256SUMS.txt`, `${digest}  ${name}\n`);
console.log(`Built ${nds.length} bytes, SHA256 ${digest}. Reusable reset not executed on hardware.`);

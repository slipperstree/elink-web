// SPDX-License-Identifier: GPL-3.0-or-later
import { loadFactoryRealMenu } from './assets.js';
import { planRealMenu } from './layout.js';
import { patchRealMenu } from './patch.js';
import { inspectRomSave, patchRomToSram } from '../../src/rom-save.js';

const $ = id => document.getElementById(id);
let factory, input, filename, busy = false, revision = 0;
const errors = {
  realMenuCapabilities: '禁用未实现菜单时原厂模板不匹配，已拒绝生成',
  realMenuDisplayRestore: '显示状态恢复补丁的原厂模板或布局不匹配，已拒绝生成',
  realMenuBootGuard: '即时存档写入保护与原厂菜单版本不匹配，已拒绝生成',
  realMenuProtectedTitle: '该 ROM 标题会触发引导区写入保护，暂不支持为它启用即时存档',
  realMenuEntry: '暂不支持这个 ROM 的入口，或它已经打过即时存档补丁',
  realMenuIrqUnsupported: '未识别到可安全改写的游戏中断回调',
  realMenuCompatibility: '该游戏所需的原厂兼容性修正未完整匹配',
  realMenuSize: '加入菜单与快照后超过空间或 32 MiB 映射上限',
  realMenuFactoryHash: '本地原厂程序版本或内容不匹配',
  realMenuFactoryFile: '本地原厂文件不存在或大小不匹配，请先准备资源',
  sramTooLarge: '该存档超过 ELink 支持的 64 KiB，暂不支持',
  sramUnsupported: '暂不支持自动转换这个 ROM 的存档类型',
  sramPatchFailed: 'SRAM 存档补丁未完整匹配',
};
const message = error => errors[error.message] ?? error.message;
const urls = [];
function clearDownloads() {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.length = 0; $('downloads').replaceChildren(); $('report').textContent = '尚未生成';
}
function update() {
  clearDownloads(); $('error').textContent = ''; $('preview').replaceChildren();
  $('generate').disabled = busy || !factory || !input || !$('enabled').checked;
  if (!input) return;
  try {
    const info = inspectRomSave(input);
    $('save').textContent = `ROM 存档类型：${info.library ?? info.medium ?? '未知'}${info.compatible ? '（已兼容 SRAM）' : '（需要检查）'}`;
    const plan = planRealMenu(input.length);
    for (const [label, value] of [['新游戏', filename], ['原始大小', input.length], ['扩容后所需空间', plan.imageLength], ['即时存档预留', plan.stateLength], ['硬件状态', '尚未验证，不提供写入按钮']]) {
      const row = document.createElement('tr');
      for (const text of [label, value]) { const cell = document.createElement('td'); cell.textContent = String(text); row.append(cell); }
      $('preview').append(row);
    }
  } catch (error) { $('error').textContent = message(error); $('generate').disabled = true; }
}
function download(bytes, name, text) {
  const url = URL.createObjectURL(new Blob([bytes])); urls.push(url);
  const link = document.createElement('a'); link.href = url; link.download = name; link.textContent = text; link.className = 'button'; $('downloads').append(link);
}
$('rom').addEventListener('change', async event => {
  const current = ++revision, file = event.target.files[0]; input = null; clearDownloads();
  $('generate').disabled = true;
  if (!file) return update();
  if (file.size < 192 || file.size > 0x2000000) { $('error').textContent = 'ROM 大小不支持'; return; }
  const data = new Uint8Array(await file.arrayBuffer());
  if (current !== revision) return;
  input = data; filename = file.name; update();
});
for (const id of ['enabled', 'sram']) $(id).addEventListener('change', update);
$('generate').addEventListener('click', async () => {
  if (busy || !input || !factory || !$('enabled').checked) return;
  busy = true; $('generate').disabled = true; clearDownloads(); $('error').textContent = '';
  try {
    const metadata = inspectRomSave(input);
    let source = input;
    if (metadata.oversized) throw new Error('sramTooLarge');
    if (!metadata.compatible && ['eeprom', 'flash'].includes(metadata.medium) && $('sram').checked) {
      source = patchRomToSram(input).bytes;
    }
    const result = patchRealMenu(source, factory);
    const report = { ...result.report, layout: result.layout, sramPatched: source !== input,
      saveMetadata: inspectRomSave(source) };
    const json = JSON.stringify(report, null, 2);
    $('report').textContent = json;
    download(result.bytes, filename.replace(/\.gba$/i, '') + '-real-menu-experimental.gba', '下载实验 ROM');
    download(json, 'real-menu-report.json', '下载诊断报告');
  } catch (error) { $('error').textContent = `生成失败：${message(error)}。原始文件未修改。`; }
  finally { busy = false; $('generate').disabled = !factory || !input || !$('enabled').checked; }
});
// 这个入口只由 Vite 开发服务器提供，正式构建不会包含它或本地原厂文件。
try {
  if (!import.meta.env.DEV || !['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) throw new Error('此实验仅限本地开发服务器');
  const response = await fetch('./private/ELINK.EXE', { cache: 'no-store' });
  if (!response.ok) throw new Error('请先运行 npm run prepare:real-menu');
  factory = await loadFactoryRealMenu(new Uint8Array(await response.arrayBuffer()));
  $('assets').textContent = '本地原厂资源校验通过 · REALMENU_LITE · 文件不会上传'; update();
} catch (error) { $('assets').textContent = message(error); }
window.addEventListener('pagehide', clearDownloads);

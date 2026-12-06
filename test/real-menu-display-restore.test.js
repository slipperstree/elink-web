import test from 'node:test';
import assert from 'node:assert/strict';
import { planRealMenu } from '../experiments/real-menu/layout.js';
import { installDisplayRestore } from '../experiments/real-menu/display-restore.js';

test('显示恢复补丁拒绝错误模板、重复应用和菜单重叠，失败时不改动输入', () => {
  const layout = planRealMenu(0x80000), bytes = new Uint8Array(layout.imageLength);
  const view = new DataView(bytes.buffer);
  view.setUint32(layout.irqOffset + 0x638, 0xe0d021b0, true);
  view.setUint32(layout.irqOffset + 0x63c, 0xe0c121b0, true);
  const before = bytes.slice();
  assert.throws(() => installDisplayRestore(bytes, { ...layout, stateOffset: layout.menuOffset + 0x7fc0 }), /realMenuDisplayRestore/);
  assert.deepEqual(bytes, before);
  const bad = bytes.slice(); bad[layout.irqOffset + 0x63c] ^= 1;
  const badBefore = bad.slice();
  assert.throws(() => installDisplayRestore(bad, layout), /realMenuDisplayRestore/);
  assert.deepEqual(bad, badBefore);
  const report = installDisplayRestore(bytes, layout), patched = bytes.slice();
  assert.equal(report.addedRamBytes, 0);
  assert.ok(report.stubOffset >= layout.menuOffset + 0x7fc0);
  assert.throws(() => installDisplayRestore(bytes, layout), /realMenuDisplayRestore/);
  assert.deepEqual(bytes, patched);
});

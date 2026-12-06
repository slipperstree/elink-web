import test from 'node:test';
import assert from 'node:assert/strict';
import { capabilityWords, capabilityBytes, disableUnsupportedMenus } from '../experiments/real-menu/menu-capabilities.js';

test('无数据的菜单保护拒绝损坏模板/重复应用，失败时不留下部分修改', () => {
  const menu = new Uint8Array(27376), view = new DataView(menu.buffer);
  for (const [at, word] of capabilityWords) view.setUint32(at, word, true);
  for (const at of capabilityBytes) menu[at] = 1;
  const bad = menu.slice(); bad[0x2824] ^= 1;
  const before = bad.slice();
  assert.throws(() => disableUnsupportedMenus(bad), /realMenuCapabilities/);
  assert.deepEqual(bad, before);
  assert.equal(disableUnsupportedMenus(menu).cheats, 'disabled-no-data');
  const patched = menu.slice();
  assert.throws(() => disableUnsupportedMenus(menu), /realMenuCapabilities/);
  assert.deepEqual(menu, patched);
});

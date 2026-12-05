import test from 'node:test';
import assert from 'node:assert/strict';
import { installBootHeaderGuard } from '../experiments/real-menu/boot-guard.js';

function menu() {
  const bytes = new Uint8Array(27376), view = new DataView(bytes.buffer);
  for (const [at, word] of [[0xcc0, 0xe243cc68], [0xcc4, 0xe25ccf53], [0xcc8, 0x01d23ab2],
    [0xccc, 0x0243cc64], [0xcd0, 0x025ccf5d], [0xcd4, 0x1a000000], [0xcd8, 0xeafffffe]]) view.setUint32(at, word, true);
  return bytes;
}
test('RTS 保护拒绝其他型号、损坏模板与重复应用，且失败时不修改输入', () => {
  const bytes = menu(), before = bytes.slice();
  assert.throws(() => installBootHeaderGuard(bytes, 4), /realMenuModel/);
  assert.deepEqual(bytes, before);
  bytes[0xcd8] ^= 1;
  const corrupted = bytes.slice();
  assert.throws(() => installBootHeaderGuard(bytes), /realMenuBootGuard/);
  assert.deepEqual(bytes, corrupted);
  const good = menu(); installBootHeaderGuard(good); const patched = good.slice();
  assert.throws(() => installBootHeaderGuard(good), /realMenuBootGuard/);
  assert.deepEqual(good, patched);
});

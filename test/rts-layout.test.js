import test from 'node:test';
import assert from 'node:assert/strict';
import { profiles, saveBase } from '../src/cartridge.js';
import { directory } from './usb-device.js';
import { planRtsLayout, modelEraseIntent, simulateErase } from '../experiments/rts/layout.js';

const menuFor = (profile, rows = [{ address: 0x40000, length: 0x20000 }]) => directory(rows, saveBase(profile));
const options = (profile = profiles[3]) => ({ menu: menuFor(profile), profile, romLength: 0x80000, payloadLength: 2048, sectorSize: 0x20000 });

test('RTS model reserves complete erase sectors for all ELink profiles and geometry hypotheses', () => {
  for (const profile of Object.values(profiles)) for (const sectorSize of [0x10000, 0x20000, 0x40000]) {
    const layout = planRtsLayout({ ...options(profile), sectorSize });
    assert.equal(layout.stateAddress % sectorSize, 0);
    assert.equal(layout.reservedLength % sectorSize, 0);
    assert.ok(layout.reservedLength >= 448 * 1024 + 65536);
    assert.ok(layout.stateOffset >= layout.payloadOffset + layout.payloadLength);
    assert.ok(layout.reservedEnd <= layout.allocationEnd);
    assert.equal(layout.imageLength % 0x20000, 0);
    assert.equal(layout.hardwareReady, false);
  }
});

test('RTS replacement accounts for expansion and never consumes a following game', () => {
  const profile = profiles[3];
  const menu = menuFor(profile, [{ address: 0x40000, length: 0x80000 }, { address: 0xc0000, length: 0x20000 }]);
  assert.throws(() => planRtsLayout({ ...options(profile), menu, replaceSlot: 0 }), /replacementSpace/);
  const roomyMenu = menuFor(profile, [{ address: 0x40000, length: 0x200000 }, { address: 0x240000, length: 0x20000 }]);
  const layout = planRtsLayout({ ...options(profile), menu: roomyMenu, replaceSlot: 0 });
  assert.ok(layout.reservedEnd <= 0x240000);
  assert.equal(layout.slot, 0);
});

test('RTS model refuses full ROMs, exhausted cart space and unsupported save/sector sizes', () => {
  assert.throws(() => planRtsLayout({ ...options(), romLength: 0x2000000 }), /romSize/);
  const profile = profiles[3], menu = menuFor(profile, [{ address: 0x3fa0000, length: 0x20000 }]);
  assert.throws(() => planRtsLayout({ ...options(profile), menu }), /space/);
  assert.throws(() => planRtsLayout({ ...options(), saveLength: 0x20000 }), /rtsSaveSize/);
  assert.throws(() => planRtsLayout({ ...options(), sectorSize: 0x18000 }), /rtsGeometry/);
  for (const payloadLength of [0, 16, -1, NaN, Infinity, 1.5, 65537]) assert.throws(() => planRtsLayout({ ...options(), payloadLength }), /rtsPayloadSize/);
});

test('RTS simulated erase preserves boot, menu, game code, padding and all neighbouring data', () => {
  for (const sectorSize of [0x10000, 0x20000, 0x40000]) {
    const layout = planRtsLayout({ ...options(), sectorSize });
    const memory = new Uint8Array(layout.allocationEnd + 0x40000);
    for (let i = 0; i < memory.length; i++) memory[i] = (i * 31 + (i >>> 16)) & 255;
    const before = memory.slice();
    simulateErase(memory, layout, layout.stateOffset, layout.reservedLength);
    assert.deepEqual(memory.subarray(0, layout.stateAddress), before.subarray(0, layout.stateAddress));
    assert.deepEqual(memory.subarray(layout.reservedEnd), before.subarray(layout.reservedEnd));
    assert.ok(memory.subarray(layout.stateAddress, layout.reservedEnd).every(x => x === 255));
    for (const [offset, length] of [[0, sectorSize], [layout.stateOffset - sectorSize, sectorSize], [layout.stateOffset + 1, sectorSize], [layout.stateOffset, layout.reservedLength + sectorSize], [layout.stateOffset, 1], [-1, sectorSize], [layout.stateOffset, Infinity]]) {
      const snapshot = memory.slice();
      assert.throws(() => simulateErase(memory, layout, offset, length), /rtsEraseRange/);
      assert.deepEqual(memory, snapshot, 'rejected erase must not mutate memory');
    }
    assert.throws(() => modelEraseIntent({ ...layout, stateAddress: 0 }, 0, sectorSize), /rtsUntrustedLayout/);
    assert.throws(() => simulateErase(new Uint8Array(4), layout, layout.stateOffset, sectorSize), /rtsMemory/);
    assert.ok(Object.isFrozen(layout));
  }
});

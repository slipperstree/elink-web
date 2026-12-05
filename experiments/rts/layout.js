// SPDX-License-Identifier: GPL-3.0-or-later
// Independent offline layout model. No upstream payload or hardware commands.
import { allocateRom, menuLength } from '../../src/cartridge.js';

const layouts = new WeakMap();
const stateBytes = 448 * 1024;
const align = (value, unit) => Math.ceil(value / unit) * unit;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

export function planRtsLayout({ menu, profile, romLength, payloadLength, saveLength = 65536, sectorSize, replaceSlot }) {
  // Sector geometry is a caller-supplied simulation hypothesis, never detection.
  if (![65536, 131072, 262144].includes(sectorSize)) throw new Error('rtsGeometry');
  if (!positiveInteger(payloadLength) || payloadLength < 24 || payloadLength > 65536) throw new Error('rtsPayloadSize');
  if (![512, 8192, 32768, 65536].includes(saveLength)) throw new Error('rtsSaveSize');
  const initial = allocateRom(menu, romLength, replaceSlot, profile);
  const payloadOffset = align(romLength, 4);
  // Align the state area in the hypothetical physical/logical linear window,
  // not just relative to the individual ROM. Its full erase sectors are owned.
  const stateOffset = align(initial.address + payloadOffset + payloadLength, sectorSize) - initial.address;
  const reservedLength = align(stateBytes + saveLength, sectorSize);
  const imageLength = align(stateOffset + reservedLength, menuLength);
  // Re-run real allocation with the expanded length; never borrow neighbouring space.
  const allocation = allocateRom(menu, imageLength, replaceSlot, profile);
  const layout = Object.freeze({
    slot: allocation.slot, gameAddress: allocation.address, romLength, payloadLength,
    payloadOffset, stateOffset, stateBytes, saveLength, reservedLength, sectorSize,
    imageLength, addedBytes: imageLength - romLength,
    stateAddress: allocation.address + stateOffset,
    reservedEnd: allocation.address + stateOffset + reservedLength,
    allocationEnd: allocation.address + imageLength,
    mappingHypothesis: 'linear-game-window', hardwareReady: false,
  });
  layouts.set(layout, { ...layout });
  return layout;
}

export function modelEraseIntent(layout, romOffset, length) {
  const model = layouts.get(layout);
  if (!model) throw new Error('rtsUntrustedLayout');
  if (!Number.isSafeInteger(romOffset) || !positiveInteger(length)) throw new Error('rtsEraseRange');
  const address = model.gameAddress + romOffset;
  const end = address + length;
  if (!Number.isSafeInteger(end) || address % model.sectorSize || length % model.sectorSize ||
      address < model.stateAddress || end > model.reservedEnd) throw new Error('rtsEraseRange');
  // These are model coordinates, not an ELink command or a proven physical address.
  return Object.freeze({ address, length, hardwareReady: false });
}

export function simulateErase(memory, layout, romOffset, length) {
  if (!(memory instanceof Uint8Array)) throw new Error('rtsMemory');
  const intent = modelEraseIntent(layout, romOffset, length);
  if (intent.address + intent.length > memory.length) throw new Error('rtsMemory');
  memory.fill(255, intent.address, intent.address + intent.length);
  return intent;
}

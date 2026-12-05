import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readCartridge, readGameSave, importGameSave, profileFor, saveBase, sha256 } from "../src/cartridge.js";
import { loadSaveFile, saveFilename } from "../src/save-file.js";
import { directory, UsbCart } from "./usb-device.js";

const boot = new Uint8Array(0x20000).fill(0x53);
boot.set(await readFile(new URL("./fixtures/boot-prefix.bin", import.meta.url)));
async function ready(model = 3, active = 0, Cart = UsbCart) {
  const profile = profileFor(model);
  const menu = directory([{ address: 0x40000, length: 0x20000 }, { address: 0x60000, length: 0x20000 }], saveBase(profile));
  menu.fill(0xff, 0x16000);
  menu[0x16000] = active;
  const device = new Cart(menu, boot, model);
  for (let slot = 0; slot < 2; slot++) device.set(saveBase(profile) - slot * 0x10000, new Uint8Array(0x10000).fill(0xa0 + slot));
  await readCartridge(device, false, () => {}, profile);
  device.commands.length = 0;
  device.frames.length = 0;
  return { device, profile, menu };
}
const selection = (cart, slot = 0) => ({ profile: cart.profile, menu: cart.menu, slot });
const file = (bytes = new Uint8Array(0x10000).fill(0x39)) => new File([bytes], "game.sav");
async function plan(cart, slot = 0) {
  return { ...selection(cart, slot), file: file() };
}
const noWrite = device => assert.equal(device.commands.some(({ op }) => [1, 6, 7].includes(op)), false);

test("raw save files accept supported sizes, pad FF and reject oversized saves and save states", async () => {
  for (const size of [512, 8192, 32768, 65536]) {
    const result = await loadSaveFile(file(new Uint8Array(size).fill(0x17)));
    assert.equal(result.sourceLength, size);
    assert.equal(result.payload.length, 65536);
    assert.ok(result.payload.subarray(0, size).every(x => x === 0x17));
    assert.ok(result.payload.subarray(size).every(x => x === 0xff));
  }
  for (const size of [0, 1, 1024, 65535, 131072]) await assert.rejects(loadSaveFile(file(new Uint8Array(size))), /saveSize/);
  await assert.rejects(loadSaveFile(new File([new Uint8Array(65536)], "state.ss0")), /saveExtension/);
  assert.equal(saveFilename('a/b:c?', 0), '01-a_b_c_.sav');
});

test("exports read exactly the selected 64 KiB slot for every model without write or cache commands", async () => {
  for (const model of [1, 2, 3, 4]) {
    const cart = await ready(model);
    for (const slot of [0, 1]) {
      const result = await readGameSave(cart.device, selection(cart, slot));
      assert.equal(result.data.length, 0x10000);
      assert.ok(result.data.every(x => x === 0xa0 + slot));
      assert.equal(result.hash, await sha256(result.data));
      assert.equal(cart.device.commands.filter(x => x.address === saveBase(cart.profile) - slot * 0x10000 && x.length === 0x10000).length, 2);
    }
    noWrite(cart.device);
  }
});

test("imports preserve both halves of the erase block, boot, menu and all other slots for every model", async () => {
  for (const model of [1, 2, 3, 4]) for (const slot of [0, 1]) {
    const cart = await ready(model);
    const operation = await plan(cart, slot);
    await importGameSave(cart.device, operation);
    const address = saveBase(cart.profile) - slot * 0x10000;
    assert.ok(cart.device.get(address, 0x10000).every(x => x === 0x39));
    assert.ok(cart.device.get(saveBase(cart.profile) - (1 - slot) * 0x10000, 0x10000).every(x => x === 0xa0 + 1 - slot));
    assert.deepEqual(cart.device.get(0, 0x20000), boot);
    assert.deepEqual(cart.device.get(0x20000, 0x20000), cart.menu);
    assert.deepEqual(cart.device.commands.filter(x => x.op === 1), [{ op: 1, address: cart.profile.window - 0x20000, length: 0x20000 }]);
    assert.equal(cart.device.commands.filter(x => x.op === 6).length, slot === 0 ? 1 : 0);
    if (slot === 0) {
      const cache = new DataView(Uint8Array.from(cart.device.frames.find(x => x[0] === 6)).buffer);
      assert.equal(cache.getUint32(4, true), address); // byte address, not address / 2
      assert.equal(cache.getUint32(8, true), 0);
    }
    assert.equal(cart.device.commands.at(-1).op, 7);
    await assert.rejects(importGameSave(cart.device, operation), /baselineRequired/);
  }
});

test("the factory save journal selects cache refresh using its last committed byte", async () => {
  const cart = await ready(3, 0);
  cart.menu[0x16001] = 1;
  cart.device.set(0x20000, cart.menu);
  await readCartridge(cart.device, false, () => {}, cart.profile);
  cart.device.commands.length = 0;
  await importGameSave(cart.device, await plan(cart, 1));
  assert.deepEqual(cart.device.commands.filter(x => x.op === 6), [{ op: 6, address: saveBase(cart.profile) - 0x10000, length: 0 }]);
});

test("invalid save plans and files fail before USB is opened", async () => {
  const cart = await ready();
  const operation = await plan(cart);
  for (const bad of [
    { ...operation, slot: -1 }, { ...operation, slot: 2 },
    { ...operation, profile: { ...cart.profile, window: 0x08000000 } },
    { ...operation, profile: { ...cart.profile, inferred: true } },
    { ...operation, file: file(new Uint8Array(131072)) },
    { ...operation, file: new File([new Uint8Array(65536)], 'test.state') },
  ]) {
    const count = cart.device.outputs.length;
    await assert.rejects(importGameSave(cart.device, bad));
    assert.equal(cart.device.outputs.length, count);
  }
  noWrite(cart.device);
});

test("changed boot/menu stop imports before any write", async () => {
  for (const address of [0x21000, 0x10000]) {
    const cart = await ready();
    const operation = await plan(cart);
    cart.device.set(address, new Uint8Array([0x7b]));
    await assert.rejects(importGameSave(cart.device, operation), /saveChanged|changed/);
    noWrite(cart.device);
  }
});

test("import needs no manual export and uses the save present when import begins", async () => {
  const cart = await ready();
  const operation = await plan(cart);
  cart.device.set(0x03ff0000, new Uint8Array(65536).fill(0x42));
  await importGameSave(cart.device, operation);
  assert.ok(cart.device.get(0x03ff0000, 65536).every(x => x === 0x39));
  assert.ok(cart.device.get(0x03fe0000, 65536).every(x => x === 0xa1));
});

test("a source file cannot mutate the selected slot or menu while it is being read", async () => {
  const cart = await ready();
  const operation = await plan(cart);
  operation.file = { name: 'game.sav', size: 65536, async arrayBuffer() {
    operation.slot = 1;
    operation.profile = profileFor(4);
    operation.menu.fill(0);
    return new Uint8Array(65536).fill(0x29).buffer;
  } };
  await importGameSave(cart.device, operation);
  assert.ok(cart.device.get(0x03ff0000, 0x10000).every(x => x === 0x29));
  assert.ok(cart.device.get(0x03fe0000, 0x10000).every(x => x === 0xa1));
});

test("readback corruption stops cache reload and finish and quarantines the session", async () => {
  const cart = await ready();
  const operation = await plan(cart);
  cart.device.corruptWrites = true;
  await assert.rejects(importGameSave(cart.device, operation), error => error.message === 'changed' && error.writingStarted);
  assert.equal(cart.device.commands.some(x => x.op === 6 || x.op === 7), false);
  await assert.rejects(readGameSave(cart.device, selection(cart)), /baselineRequired/);
  await assert.rejects(readCartridge(cart.device, false, () => {}, cart.profile), /reconnectRequired/);
});

test("failure to persist the automatic save backup blocks every write", async () => {
  const cart = await ready();
  const operation = await plan(cart);
  const originals = Object.fromEntries(['window','localStorage','sessionStorage','indexedDB'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis,k)]));
  const map = new Map();
  const storage = { getItem: k => map.get(k) || null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
  try {
    for (const [k,value] of Object.entries({ window: {}, localStorage: storage, sessionStorage: storage, indexedDB: undefined })) Object.defineProperty(globalThis,k,{ value, configurable:true });
    await assert.rejects(importGameSave(cart.device, operation), /backupStorage/);
    noWrite(cart.device);
  } finally {
    for (const [k,value] of Object.entries(originals)) { if (value) Object.defineProperty(globalThis,k,value); else delete globalThis[k]; }
  }
});

test("an invalid current-save journal and ROM overlap cannot reach a save write", async () => {
  const cart = await ready(3, 32);
  await assert.rejects(importGameSave(cart.device, await plan(cart)), /saveCacheState/);
  noWrite(cart.device);
  // Existing-menu parsing permits a ROM extent that reaches into save slots.
  // Save import must reject that layout instead of erasing those ROM bytes.
  const entries = Array.from({ length: 6 }, (_, i) => ({ address: 0x40000 + i * 0x20000, length: i === 5 ? 0x03ee0000 : 0x20000 }));
  const overlap = directory(entries, 0x03ff0000);
  const count = cart.device.outputs.length;
  await assert.rejects(readGameSave(cart.device, { profile: cart.profile, menu: overlap, slot: 5 }), /layout/);
  assert.equal(cart.device.outputs.length, count);
});

test("corruption confined to the neighbouring save still blocks cache refresh and finish", async () => {
  class BadNeighbour extends UsbCart {
    async transferOut(endpoint, input) {
      const wasPayload = this.remaining > 0;
      const result = await super.transferOut(endpoint, input);
      if (wasPayload && this.remaining === 0) this.set(0x03fe0100, new Uint8Array([0x77]));
      return result;
    }
  }
  const cart = await ready(3, 0, BadNeighbour);
  await assert.rejects(importGameSave(cart.device, await plan(cart)), /changed/);
  assert.ok(cart.device.get(0x03ff0000, 0x10000).every(x => x === 0x39));
  assert.equal(cart.device.commands.some(x => x.op === 6 || x.op === 7), false);
});

test("post-cache checks detect boot changes and block the finish command", async () => {
  class BadCache extends UsbCart {
    async transferOut(endpoint, input) {
      const result = await super.transferOut(endpoint, input);
      if (input instanceof DataView && input.getUint16(0, true) === 6) this.set(0x10000, new Uint8Array([0x77]));
      return result;
    }
  }
  const cart = await ready(3, 0, BadCache);
  await assert.rejects(importGameSave(cart.device, await plan(cart)), /changed/);
  assert.equal(cart.device.commands.some(x => x.op === 6), true);
  assert.equal(cart.device.commands.some(x => x.op === 7), false);
});

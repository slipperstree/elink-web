import test from 'node:test';
import assert from 'node:assert/strict';
import { savePatchedRom,loadPatchedRom,latestPatchedRom } from '../src/patched-roms.js';
test('patched ROM downloads round-trip through localStorage and large-ROM IndexedDB fallback',async()=>{
  const oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),oldDb=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
  const memory=new Map(),blobs=new Map();let full=false;
  const storage={getItem:k=>memory.get(k)||null,setItem(k,v){if(full&&k.startsWith('elink-patched-rom-v1:'))throw new Error('quota');memory.set(k,v);},removeItem:k=>memory.delete(k)};
  const indexedDB={open(){const request={};queueMicrotask(()=>{request.result={createObjectStore(){},close(){},transaction(){const tx={objectStore(){return{put(row){blobs.set(row.id,structuredClone(row));queueMicrotask(()=>tx.oncomplete());return{};},get(id){const result={result:structuredClone(blobs.get(id))};queueMicrotask(()=>tx.oncomplete());return result;}};}};return tx;}};request.onupgradeneeded?.();request.onsuccess();});return request;}};
  try{
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:indexedDB});
    await assert.rejects(latestPatchedRom(),/patchedRomMissing/);
    const bytes=new Uint8Array(0x20000).fill(0x42);
    const small=await savePatchedRom(bytes,'small-sram.gba','EEPROM_V120');
    assert.equal(small.storage,'localStorage');assert.deepEqual((await loadPatchedRom(small.id)).data,bytes);
    full=true;const fallback=await savePatchedRom(bytes,'quota-sram.gba','FLASH_V123');assert.equal(fallback.storage,'indexedDB');
    const largeBytes=new Uint8Array(1024*1024).fill(0x29);const large=await savePatchedRom(largeBytes,'large-sram.gba','FLASH_V123');
    assert.equal(large.storage,'indexedDB');assert.deepEqual((await latestPatchedRom()).data,largeBytes);
    assert.deepEqual((await loadPatchedRom(small.id)).data,bytes,'earlier files remain downloadable');
    memory.clear();await assert.rejects(loadPatchedRom(large.id),/patchedRomMissing/);
  }finally{if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else delete globalThis.localStorage;if(oldDb)Object.defineProperty(globalThis,'indexedDB',oldDb);else delete globalThis.indexedDB;}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inspectRomSave,patchRomToSram } from '../src/rom-save.js';
import { PATCH_BY_SAVE_TYPE } from '../src/vendor/gba-save-patcher/js/patchers/sram-data.js';
import { hexToBytes } from '../src/vendor/gba-save-patcher/js/core/binary.js';
const boot=await readFile(new URL('./fixtures/boot-prefix.bin',import.meta.url));
function fixture(library) {
  const bytes=new Uint8Array(0x20000).fill(255);bytes.set(boot);bytes.set(new TextEncoder().encode(library),0x200);bytes[0x200+library.length]=0;
  const info=PATCH_BY_SAVE_TYPE[library];
  const identifiers=info.type==='simple'?info.steps.map(step=>step.identifier):info.type==='tail_trampoline'?[info.identifier]:[];
  identifiers.forEach((identifier,i)=>{
    const at=0x1000+i*0x1000;
    if(identifier.marker)bytes.set(hexToBytes(identifier.marker),at);
    else for(const [offset,value]of identifier.checks)bytes[at+offset]=value;
  });
  return bytes;
}
test('all supported EEPROM/64K FLASH libraries convert atomically and are recognized on re-upload',()=>{
  for(const [library,info]of Object.entries(PATCH_BY_SAVE_TYPE)) {
    if(info.type==='already_sram'||library.startsWith('FLASH1M'))continue;
    const bytes=fixture(library),before=bytes.slice();
    assert.equal(inspectRomSave(bytes).patchable,true,library);
    let result;
    try {result=patchRomToSram(bytes);}catch(error){error.message=library+': '+error.message;throw error;}
    assert.equal(result.changed,true,library);
    assert.deepEqual(bytes,before,'input is immutable: '+library);
    assert.equal(inspectRomSave(result.bytes).compatible,true,library);
    assert.equal(inspectRomSave(result.bytes).patched,true,library);
    // ELink's normal header normalization clears the upstream marker.
    const markerless=result.bytes.slice();markerless[0xbe]=0;markerless[0xbf]=0;
    assert.equal(inspectRomSave(markerless).compatible,true,'structural recognition: '+library);
    assert.equal(patchRomToSram(result.bytes).changed,false,'idempotence: '+library);
  }
});
test('native SRAM is accepted, ambiguous/unknown and 128K FLASH are never auto-patched',()=>{
  for(const library of ['SRAM_V113','SRAM_F_V110'])assert.equal(inspectRomSave(fixture(library)).compatible,true);
  const unknown=new Uint8Array(0x20000).fill(255);
  assert.equal(inspectRomSave(unknown).patchable,false);
  assert.throws(()=>patchRomToSram(unknown),/sramUnsupported/);
  const large=fixture('FLASH1M_V103');
  assert.equal(inspectRomSave(large).oversized,true);
  assert.throws(()=>patchRomToSram(large),/sramTooLarge/);
  const mixed=fixture('FLASH_V123');mixed.set(new TextEncoder().encode('EEPROM_V124'),0x400);
  assert.equal(inspectRomSave(mixed).confidence,'ambiguous');
  assert.equal(inspectRomSave(mixed).patchable,false);
});
test('missing hooks, partial patches and insufficient trampoline space fail without changing the input',()=>{
  const missing=fixture('EEPROM_V120');missing.fill(255,0x2000,0x2100);
  const before=missing.slice();assert.throws(()=>patchRomToSram(missing),/sramPatchFailed/);assert.deepEqual(missing,before);
  const partial=patchRomToSram(fixture('EEPROM_V120')).bytes;
  partial.set(fixture('EEPROM_V120').subarray(0x2000,0x2100),0x2000);
  assert.equal(inspectRomSave(partial).compatible,false);
  const full=fixture('EEPROM_V110');full.fill(0x44,0x12000);
  assert.throws(()=>patchRomToSram(full),/sramPatchFailed/);
  const spoof=new Uint8Array(0x20000).fill(255);spoof[0xbe]=0x4c;spoof[0xbf]=0x0c;
  assert.equal(inspectRomSave(spoof).compatible,false,'a marker alone is not proof');
});

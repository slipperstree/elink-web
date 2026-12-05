// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from Lesserkuma/GBA_Save_Type_Patcher sram.js at 34c375cae7dbfcf9369610b688d3a17ce7a1049a.
// ELink adapter: no batteryless, RTC, waitstate or FLASH1M bank-switch patches.
import { detectRomSaveMetadata } from './vendor/gba-save-patcher/js/patchers/save-type.js';
import { PATCH_BY_SAVE_TYPE } from './vendor/gba-save-patcher/js/patchers/sram-data.js';
import { hexToBytes, findBytes, startsWithBytes, readU32 } from './vendor/gba-save-patcher/js/core/binary.js';

function hooks(bytes, identifier, matchAll = true) {
  const found = [];
  const pattern = identifier.marker ? hexToBytes(identifier.marker) : null;
  const checks = identifier.checks || [];
  const min = Math.min(0, ...checks.map(x=>x[0]));
  const max = Math.max(0, ...checks.map(x=>x[0]));
  const first=pattern?pattern[0]:checks.find(([offset])=>offset===0)?.[1];
  if(first===undefined)return found;
  for (let pos = bytes.indexOf(first,Math.max(192,-min)); pos>=0 && pos < bytes.length - max; pos=bytes.indexOf(first,pos+1)) {
    if (pattern ? startsWithBytes(bytes,pos,pattern) : checks.every(([offset,value])=>bytes[pos+offset]===value)) {
      found.push(pos);
      if (!matchAll) break;
    }
  }
  return found;
}

function completedSimple(bytes, info) {
  return info.steps.every(step => {
    const anchor = [...step.writes].sort((a,b)=>b.hex.length-a.hex.length)[0];
    const pattern = hexToBytes(anchor.hex);
    let start = 192;
    while (start < bytes.length) {
      const at = findBytes(bytes, pattern, start);
      if (at < 0) return false;
      const base = at - (anchor.target_add || 0);
      if (step.writes.every(write => startsWithBytes(bytes, base+(write.target_add||0),hexToBytes(write.hex)))) return true;
      start = at + 1;
    }
    return false;
  });
}

function completedTrampoline(bytes, info) {
  const hook = info.writes.find(w=>w.base==='hook' && w.hex && !w.target_add);
  const body = info.writes.find(w=>w.base==='injection' && w.hex);
  if (!hook || !body) return false;
  // The hook's final pointer is relocated; compare its instruction prefix only.
  const prefix = hexToBytes(hook.hex).subarray(0,4);
  let start = 192;
  while (start < bytes.length) {
    const at = findBytes(bytes,prefix,start);
    if (at < 0 || at+8>bytes.length) return false;
    const target = (readU32(bytes,at+4)&~1)-0x08000000;
    if (target>=192 && target+info.injection_size<=bytes.length && startsWithBytes(bytes,target,hexToBytes(body.hex).subarray(0,184)) && readU32(bytes,target+184)===0x08000000+at+0x21) return true;
    start=at+1;
  }
  return false;
}

export function inspectRomSave(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const metadata = detectRomSaveMetadata(bytes);
  const info = PATCH_BY_SAVE_TYPE[metadata.library];
  const marker = bytes[0xbe]===0x4c && (bytes[0xbf]&0x18)===0x08 && !(bytes[0xbf]&0x20);
  const oversized = metadata.size>65536 || (marker && (bytes[0xbf]&7)===5);
  if (metadata.medium==='sram' && !oversized) return {...metadata,compatible:true,patched:marker,patchable:false};
  let patched = false;
  if (info?.type==='simple') patched=completedSimple(bytes,info) && !info.steps.some(step=>hooks(bytes,step.identifier,false).length);
  if (info?.type==='tail_trampoline') patched=completedTrampoline(bytes,info) && !hooks(bytes,info.identifier,false).length;
  const compatible = patched && !oversized;
  return {...metadata,compatible,patched,oversized,patchable:!compatible && !oversized && Boolean(info && ['simple','tail_trampoline'].includes(info.type))};
}

export function patchRomToSram(input) {
  const original = new Uint8Array(input);
  const metadata = inspectRomSave(original);
  if (metadata.compatible) return {bytes:original,metadata,changed:false};
  if (!metadata.patchable) throw new Error(metadata.oversized ? 'sramTooLarge' : 'sramUnsupported');
  const info = PATCH_BY_SAVE_TYPE[metadata.library];
  const writes = [];
  const write = (offset, bytes) => {
    if (!Number.isInteger(offset) || offset<192 || offset+bytes.length>original.length) throw new Error('sramPatchFailed');
    for (const previous of writes) {
      const from=Math.max(offset,previous.offset),to=Math.min(offset+bytes.length,previous.offset+previous.bytes.length);
      for(let i=from;i<to;i++) if(bytes[i-offset]!==previous.bytes[i-previous.offset]) throw new Error('sramPatchFailed');
    }
    writes.push({offset,bytes});
  };
  if (info.type==='simple') {
    for (const step of info.steps) {
      const offsets=hooks(original,step.identifier,info.match_all!==false);
      if (!offsets.length) throw new Error('sramPatchFailed');
      for (const at of offsets) for(const item of step.writes) write(at+(item.target_add||0),hexToBytes(item.hex));
    }
  } else {
    const offsets=hooks(original,info.identifier,info.match_all!==false);
    if (!offsets.length) throw new Error('sramPatchFailed');
    // Only a uniform blank tail is used; leave the final 256 bytes intact.
    const limit=Math.min(original.length,0x02000000-256);
    let tail=limit;
    const fill=original[limit-1];
    if (fill!==0 && fill!==255) throw new Error('sramPatchFailed');
    while(tail>192 && original[tail-1]===fill) tail--;
    const hookSpan=Math.max(...info.writes.filter(w=>w.base==='hook').map(w=>(w.target_add||0)+(w.hex?w.hex.length/2:4)));
    let injection=Math.ceil(Math.max(tail+64,...offsets.map(h=>h+hookSpan+64))/16)*16;
    for(const at of offsets) {
      if(injection+info.injection_size>limit || offsets.some(h=>injection<h+hookSpan && injection+info.injection_size>h)) throw new Error('sramPatchFailed');
      for(const item of info.writes) {
        const location=(item.base==='hook'?at:injection)+(item.target_add||0);
        if(item.hex) {
          let value=hexToBytes(item.hex);
          // Resolve upstream placeholder relocations before staging overlapping writes.
          for(const relocation of info.writes.filter(w=>w.u32_value && w.base===item.base)) {
            const relative=(relocation.target_add||0)-(item.target_add||0);
            if(relative>=0 && relative+4<=value.length) {
              const pointer=relocation.u32_value==='injection_address'?0x08000000+injection+1:0x08000000+at+0x21;
              new DataView(value.buffer).setUint32(relative,pointer,true);
            }
          }
          write(location,value);
        } else {
          const value=item.u32_value==='injection_address'?0x08000000+injection+1:0x08000000+at+0x21;
          const data=new Uint8Array(4);new DataView(data.buffer).setUint32(0,value,true);write(location,data);
        }
      }
      injection=Math.ceil((injection+info.injection_size)/16)*16;
    }
  }
  if(!writes.length)throw new Error('sramPatchFailed');
  const output=original.slice();
  for(const item of writes)output.set(item.bytes,item.offset);
  // Compatible upstream marker in reserved header bytes, outside the GBA checksum range.
  output[0xbe]=0x4c;output[0xbf]=0x08+(metadata.size===512?1:metadata.size===8192?2:metadata.size===32768?3:4);
  let checksum=0x19;for(let i=0xa0;i<=0xbc;i++)checksum+=output[i];output[0xbd]=(-checksum)&255;
  const result=inspectRomSave(output);
  if(!result.compatible)throw new Error('sramPatchFailed');
  return {bytes:output,metadata:result,changed:true};
}

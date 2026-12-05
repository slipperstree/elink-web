// SPDX-License-Identifier: GPL-3.0-or-later
const indexKey='elink-patched-rom-index-v1';
const prefix='elink-patched-rom-v1:';
async function dbAction(mode,action) {
  if(!globalThis.indexedDB)throw new Error('patchStorage');
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('elink-patched-roms-v1',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('roms',{keyPath:'id'});
    request.onerror=()=>reject(new Error('patchStorage'));
    request.onsuccess=()=>{
      const db=request.result,tx=db.transaction('roms',mode);
      let result;
      try { result=action(tx.objectStore('roms')); }
      catch { db.close();reject(new Error('patchStorage'));return; }
      tx.oncomplete=()=>{db.close();resolve(result?.result);};
      tx.onerror=tx.onabort=()=>{db.close();reject(new Error('patchStorage'));};
    };
  });
}
export async function savePatchedRom(bytes,name,sourceType) {
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  const id=crypto.randomUUID();
  let storage='indexedDB';
  // Keep small ROMs in localStorage as requested. Large ROMs exceed its quota.
  if(bytes.length<=512*1024) {
    let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    try {localStorage.setItem(prefix+id,btoa(binary));storage='localStorage';} catch { /* Fall back to binary browser storage. */ }
  }
  const record={id,name,sourceType,hash,size:bytes.length,date:new Date().toISOString(),storage};
  if(storage==='indexedDB')await dbAction('readwrite',store=>store.put({...record,data:bytes.slice()}));
  try {
    const rows=JSON.parse(localStorage.getItem(indexKey)||'[]');
    localStorage.setItem(indexKey,JSON.stringify([...rows,record]));
  } catch {throw new Error('patchStorage');}
  const saved=await loadPatchedRom(id);
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',saved.data)),x=>x.toString(16).padStart(2,'0')).join('');
  if(actual!==hash)throw new Error('patchStorage');
  return record;
}
export async function loadPatchedRom(id) {
  let record;
  try {record=JSON.parse(localStorage.getItem(indexKey)||'[]').find(row=>row.id===id);} catch {throw new Error('patchStorage');}
  if(!record)throw new Error('patchedRomMissing');
  if(record.storage==='localStorage') {
    const encoded=localStorage.getItem(prefix+id);
    if(!encoded)throw new Error('patchedRomMissing');
    return {...record,data:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))};
  }
  const stored=await dbAction('readonly',store=>store.get(id));
  if(!stored?.data)throw new Error('patchedRomMissing');
  return stored;
}
export async function latestPatchedRom() {
  let rows;try {rows=JSON.parse(localStorage.getItem(indexKey)||'[]');}catch{throw new Error('patchStorage');}
  if(!rows.length)throw new Error('patchedRomMissing');
  return loadPatchedRom(rows.at(-1).id);
}

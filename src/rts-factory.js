// SPDX-License-Identifier: GPL-3.0-or-later
import { loadFactoryRealMenu } from '../experiments/real-menu/assets.js';
let handle = null;

async function cache(mode, bytes) {
  if (!globalThis.indexedDB) throw new Error('realMenuFactoryCache');
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('elink-rts-factory-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('files');
    request.onerror = () => reject(new Error('realMenuFactoryCache'));
    request.onsuccess = () => {
      const db = request.result, transaction = db.transaction('files', mode);
      const store = transaction.objectStore('files');
      const operation = mode === 'readonly' ? store.get('factory') : store.put(bytes, 'factory');
      transaction.oncomplete = () => { db.close(); resolve(operation.result); };
      transaction.onerror = transaction.onabort = () => { db.close(); reject(new Error('realMenuFactoryCache')); };
    };
  });
}

export async function selectRtsFactory(file) {
  if (file?.size !== 2932224) throw new Error('realMenuFactoryFile');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const verified = await loadFactoryRealMenu(bytes);
  handle = verified;
  // 文件仅留在当前浏览器，不上传、不运行。缓存失败仍可在当前页面使用已校验资源。
  try { await cache('readwrite', bytes); } catch { /* 下次访问时重新选择文件即可。 */ }
  return handle;
}

export async function restoreRtsFactory() {
  if (handle) return handle;
  try {
    const bytes = await cache('readonly');
    if (bytes) return handle = await loadFactoryRealMenu(new Uint8Array(bytes));
  } catch { /* 缓存损坏、缺失或被禁用，都不影响普通烧录。 */ }
  // 开发页面复用用户已经准备的本地文件；生产构建移除此分支，不打包或远程拉取 EXE。
  if (import.meta.env?.DEV) {
    try {
      const response = await fetch('/experiments/real-menu/private/ELINK.EXE', { cache: 'no-store' });
      if (response.ok) return selectRtsFactory(new Blob([await response.arrayBuffer()]));
    } catch { /* 生产流程由文件选择器提供已拥有的原厂文件。 */ }
  }
  return null;
}

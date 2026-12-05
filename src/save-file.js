export const saveLength = 0x10000;
export async function loadSaveFile(file) {
  // Raw battery saves only: never accept emulator save states or truncate 128 KiB saves.
  if (!file || !/\.sav$/i.test(file.name || "")) throw new Error("saveExtension");
  if (![512, 8192, 32768, saveLength].includes(file.size)) throw new Error("saveSize");
  const source = new Uint8Array(await file.arrayBuffer());
  if (source.length !== file.size) throw new Error("saveSize");
  const payload = new Uint8Array(saveLength).fill(0xff);
  payload.set(source);
  return { payload, sourceLength: source.length, name: file.name };
}

export function saveFilename(title, slot, backup = false) {
  const safe = String(title || "game").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/g, "").slice(0, 80) || "game";
  return `${String(slot + 1).padStart(2, "0")}-${safe}${backup ? "-before-import" : ""}.sav`;
}

import { diagnosticLog, journal, buildId, latestBackup, latestSaveBackup, listSaveBackups } from "./safety.js";
import { loadSaveFile, saveFilename } from "./save-file.js";
import { inspectRomSave, patchRomToSram } from "./rom-save.js";
import { savePatchedRom, loadPatchedRom, latestPatchedRom } from "./patched-roms.js";
import { previewRomPreparation, prepareRomForWrite } from './rom-preparation.js';
import { planRealMenu } from '../experiments/real-menu/layout.js';
import { restoreRtsFactory, selectRtsFactory } from './rts-factory.js';
import {
  defaultMenuTitle,
  encodeMenuTitle,
  renderMenuTitle,
  drawMenuTitle,
} from "./menu-title.js";
import "./style.css";
import {
  selectDevice,
  resetConnectionAfterPowerCycle,
  readCartridge,
  readGameSave,
  importGameSave,
  parseDirectory,
  allocateRom,
  createTruncatePlan,
  getRomSpace,
  applyPlan,
  menuLength,
  menuAddress,
  sha256,
  windowSize,
} from "./cartridge.js";
import { storageMap } from "./storage.js";
import { getLocale, setLocale, t, errorText } from "./i18n.js";

const app = document.querySelector("#app");
const colors = [
  "#6650ce",
  "#239daf",
  "#4584d4",
  "#ae70d0",
  "#bf7e38",
  "#54956c",
  "#ba6192",
  "#628399",
];
const supported = Boolean(
  navigator.usb && globalThis.isSecureContext && crypto.subtle,
);
const state = {
  device: null,
  snapshot: null,
  boot: null,
  backupId: null,
  bootHash: null,
  profile: null,
  recognized: false,
  busy: false,
  phase: "",
  progress: null,
  selected: null,
  modal: false,
  saveOperation: null,
  saveHistory: null,
  replaceSlot: undefined,
  plan: null,
  preview: null,
  verifyAfterWrite: true,
  error: null,
  result: null,
  resultKind: "rom",
  resultPatchedRom: null,
  rtsFactory: null,
  rtsFactoryLoading: false,
  log: [],
  revision: 0,
};
let lastProgress = 0;
let modalOpener;

function escape(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}
const label = (key) => escape(t(key));
function size(bytes) {
  return `${new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 }).format((bytes * 8) / 1048576)} Mbit`;
}
function color(slot) {
  return colors[slot % colors.length];
}
function log(key, detail = "") {
  state.log.push({ time: new Date().toISOString(), stage: key, detail });
  try { journal("ui", { stage: key, detail }); } catch { /* Protocol persistence still blocks writes; export retains UI events. */ }
}
function progress(phase, done, total) {
  state.phase = phase;
  state.progress = total ? { done, total } : null;
  if (phase !== state.log.at(-1)?.stage) log(phase);
  if (!total || done === total || performance.now() - lastProgress > 150) {
    lastProgress = performance.now();
    render();
  }
}
function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function clearCart() {
  state.saveOperation = null;
  state.saveHistory = null;
  state.snapshot = null;
  state.boot = null;
  state.backupId = null;
  state.bootHash = null;
  state.profile = null;
  state.recognized = false;
  state.device = null;
  state.plan = null;
  state.preview = null;
  state.selected = null;
}
function readOnlyReason() {
  if (state.profile?.inferred) return new Error("model");
  if (!state.boot) return new Error("baselineRequired");
  if (!state.recognized || !state.profile) return new Error("identity");
  try {
    getRomSpace(state.snapshot, state.profile);
  } catch (error) {
    return error;
  }
}

function render() {
  document.documentElement.lang = getLocale() === "zh" ? "zh-CN" : getLocale();
  app.innerHTML = `
    <header class="header"><div class="brand" aria-label="elink / elink2 web"><img src="/cart.svg" width="37" height="37" alt=""><span class="brand-name" aria-hidden="true">elink / elink2</span><span class="brand-badge" aria-hidden="true">web</span></div>
      <div class="header-actions"><span class="connection ${state.snapshot ? "online" : ""}"><i></i>${label(state.snapshot ? "connected" : "disconnected")}</span>
      <div class="language-control"><label for="language">Language</label><select id="language"><option value="zh" ${getLocale() === "zh" ? "selected" : ""}>简体中文</option><option value="zh-Hant" ${getLocale() === "zh-Hant" ? "selected" : ""}>繁體中文</option><option value="ja" ${getLocale() === "ja" ? "selected" : ""}>日本語</option><option value="en" ${getLocale() === "en" ? "selected" : ""}>English</option></select></div>
      ${state.snapshot ? `<button class="quiet" id="disconnect" ${state.busy ? "disabled" : ""}>${label("disconnect")}</button>` : ""}
      <a class="github-link" href="https://github.com/slipperstree/elink-web" target="_blank" rel="noopener noreferrer" aria-label="${label("githubLink")}" title="${label("githubLink")}"><img src="/github.svg" width="20" height="20" alt=""><span>GitHub</span></a></div></header>
    <main>
      ${!supported ? `<p class="notice compatibility-notice" role="alert">${label("unsupported")}</p>` : ""}
      ${state.snapshot ? dashboard() : connection()}
      ${state.result ? resultBanner() : ""}
      ${state.error && !state.modal ? errorBanner() : ""}
      <details class="diagnostics"><summary>${label("diagnostics")}</summary><div class="diagnostic-actions">
        ${state.snapshot ? `<button id="menu-backup" class="secondary">${label("menuBackup")}</button>` : ""}
        ${state.boot ? `<button class="secondary" id="boot-backup">${label("bootBackup")}</button>` : ""}
        <button class="secondary" id="saved-backup">${label("savedBackup")}</button>
        <button class="secondary" id="saved-game-backup">${label("savedGameBackup")}</button>
        <button class="secondary" id="save-history">${label("saveHistory")}</button>
        <button class="secondary" id="patched-rom-download">${label("patchedRomDownloadLatest")}</button>
        <button class="secondary" id="logs">${label("logs")}</button></div><p class="muted small">${label("local")}</p></details>
    </main><footer>${label("source")} <span class="small">${buildId}</span> <span class="footer-credit">· ${label("maintainedBy")} <a href="https://github.com/slipperstree/elink-web" target="_blank" rel="noopener noreferrer">MangoLoveCarrot</a> · ${label("originalBy")} <a href="https://github.com/knktc/elink2-web" target="_blank" rel="noopener noreferrer">knktc</a></span></footer><dialog id="operation-dialog" aria-labelledby="dialog-title"></dialog>`;
  document.querySelector("#language").onchange = (event) => {
    setLocale(event.target.value);
    render();
  };
  document.querySelectorAll("[data-connect]").forEach((button) => {
    button.onclick = () => connect(button.dataset.connect === "cold");
  });
  document.querySelector("#disconnect")?.addEventListener("click", () => {
    clearCart();
    state.error = null;
    state.result = null;
    render();
  });
  document
    .querySelector("#refresh")
    ?.addEventListener("click", () => connect(false, true));
  document
    .querySelector("#add")
    ?.addEventListener("click", (event) =>
      openOperation(undefined, event.currentTarget),
    );
  document.querySelectorAll("[data-replace]").forEach((button) => {
    button.onclick = (event) =>
      openOperation(Number(button.dataset.replace), event.currentTarget);
  });
  document.querySelectorAll("[data-truncate]").forEach((button) => {
    button.onclick = (event) =>
      openOperation(Number(button.dataset.truncate), event.currentTarget, true);
  });
  document.querySelectorAll("[data-slot]").forEach((button) => {
    button.onclick = () => {
      state.selected = Number(button.dataset.slot);
      document
        .querySelectorAll("[data-slot], tr[data-row]")
        .forEach((element) => {
          element.classList.toggle(
            "selected",
            Number(element.dataset.slot ?? element.dataset.row) ===
              state.selected,
          );
          if (element.hasAttribute("data-slot"))
            element.setAttribute(
              "aria-pressed",
              String(element.classList.contains("selected")),
            );
        });
    };
  });
  document.querySelectorAll("[data-save]").forEach(button => {
    button.onclick = () => openSaveOperation(Number(button.dataset.save));
  });
  document.querySelector("#saved-backup").onclick = async () => {
    try {
      const backup = await latestBackup();
      saveFile(new Blob([JSON.stringify({ ...backup, boot: Array.from(backup.boot), menu: Array.from(backup.menu) })], { type: "application/json" }), "elink-boot-menu-backup.json");
    } catch (error) { state.error = error; render(); }
  };
  document.querySelector("#reset-connection")?.addEventListener("click", () => {
    if (state.busy) return;
    try {
      resetConnectionAfterPowerCycle();
      clearCart();
      state.error = null;
      state.result = null;
    } catch (error) { state.error = error; }
    render();
  });
  document.querySelector("#export-current-backup")?.addEventListener("click", () => {
    saveFile(new Blob([JSON.stringify({
      id: state.backupId, buildId, exportedAt: new Date().toISOString(),
      model: state.profile.model, bootHash: state.bootHash,
      boot: Array.from(state.boot), menu: Array.from(state.snapshot),
    })], { type: "application/json" }), "elink-boot-menu-backup.json");
  });
  document.querySelector("#logs").onclick = () =>
    saveFile(
      new Blob([JSON.stringify({ buildId, ui: state.log, protocol: diagnosticLog() }, null, 2)], {
        type: "application/json",
      }),
      "elink-log.json",
    );
  document.querySelector("#saved-game-backup").onclick = async () => {
    try {
      const backup = await latestSaveBackup();
      saveFile(new Blob([backup.data]), saveFilename(backup.title, backup.slot, true));
    } catch (error) { state.error = error; render(); }
  };
  document.querySelector("#save-history").onclick = openSaveHistory;
    document.querySelector('#download-result-rom')?.addEventListener('click', async () => {
      try {const rom=await loadPatchedRom(state.resultPatchedRom.id);saveFile(new Blob([rom.data]),rom.name);}
      catch(error){state.error=error;render();}
    });
  document.querySelector("#patched-rom-download").onclick = async () => {
    try {const rom=await latestPatchedRom();saveFile(new Blob([rom.data]),rom.name);}
    catch(error){state.error=error;render();}
  };
  document
    .querySelector("#menu-backup")
    ?.addEventListener("click", () =>
      saveFile(new Blob([state.snapshot]), "elink-menu.bin"),
    );
  document.querySelector("#boot-backup")?.addEventListener("click", () => saveFile(new Blob([state.boot]), "elink-boot128.bin"));
  document.querySelector("#retry")?.addEventListener("click", () => {
    state.error = null;
    state.result = null;
    render();
  });
  if (state.modal) renderDialog();
}

function connection() {
  const picker = state.busy && state.phase === "picker";
  return `<section class="connect-area"><p class="eyebrow">${label("tagline")}</p>
    <ol class="steps"><li class="${picker ? "completed" : "active"}"><span>1</span>${label("stepHardware")}</li><li class="${picker ? "active" : ""}"><span>2</span>${label("stepPicker")}</li><li class="${state.busy && !picker ? "active" : ""}"><span>3</span>${label("stepReady")}</li></ol>
    <section class="connect-card">
      ${
        picker
          ? `<div class="picker-demo" aria-hidden="true"><div class="picker-caption">${label("pickerIllustration")}</div><div class="picker-row"><span>◉</span> ${label("pickerDevice")}</div><div class="picker-help"><span>${label("pickerSelect")}</span><span>${label("pickerConfirm")}</span></div></div>`
          : `<div class="cart-showcase"><p class="showcase-title">${label("supportedCarts")}</p><div class="cart-pair">
              <figure><img src="/elink1-cart.svg?v=connected-logos-1" width="480" height="300" alt="${label("cart1Alt")}"><figcaption><strong>elink</strong><span>${label("generation1")}</span></figcaption></figure>
              <figure><img src="/elink2-cart.svg?v=connected-logos-1" width="480" height="300" alt="${label("cart2Alt")}"><figcaption><strong>elink2</strong><span>${label("generation2")}</span></figcaption></figure>
            </div></div>`
      }
      <h1>${label(picker ? "pickerTitle" : "connectTitle")}</h1>
      <p class="connect-copy">${label(picker ? "pickerBody" : "connectBody")}</p>
      ${
        state.busy
          ? `<div class="live-status" role="status"><span class="spinner"></span>${label(state.phase)}</div>${picker ? `<p class="picker-note">${label("pickerNote")}</p>` : ""}`
          : `<button class="primary connect-button" data-connect="cold" ${!supported ? "disabled" : ""}><svg class="usb-icon" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" > <circle cx="10" cy="7" r="1" /> <circle cx="4" cy="20" r="1" /> <path d="M4.7 19.3 19 5" /> <path d="m21 3-3 1 2 2Z" /> <path d="M9.26 7.68 5 12l2 5" /> <path d="m10 14 5 2 3.5-3.5" /> <path d="m18 12 1-1 1 1-1 1Z" /> </svg>${label("connect")}</button>
          <p class="direct">${label("directHint")} <button class="text-button" data-connect="direct" ${!supported ? "disabled" : ""}>${label("direct")}</button></p>
          <p class="picker-note">${label("pickerBody")}</p>`
      }
      <details class="driver-help"><summary>${label("driverTitle")}</summary><div class="driver-help-body"><p>${label("driverIntro")}</p><ol>
        <li><a href="https://zadig.akeo.ie/" target="_blank" rel="noopener noreferrer">${label("driverDownload")}</a><br>${label("driverRun")}</li>
        <li>${label("driverSelect")}</li><li><strong>${label("driverId")}</strong></li>
        <li>${label("driverInstall")}</li><li>${label("driverRetry")}</li>
      </ol><p class="small">${label("driverCaution")}</p></div></details>
    </section></section>`;
}

function dashboard() {
  let map;
  try {
    map = storageMap(state.snapshot, state.profile);
  } catch {
    /* A readable unknown directory can still be listed. */
  }
  const entries = parseDirectory(state.snapshot);
  const reason = readOnlyReason();
  const capacity = windowSize(state.profile);
  return `<section class="dashboard"><div class="section-heading"><div><p class="eyebrow">${escape(state.profile.name)}</p><h1>${label("overview")}</h1></div>
    <button id="refresh" class="secondary" ${state.busy ? "disabled" : ""}>↻ ${label("refresh")}</button></div>
    ${state.backupId ? `<section class="notice success" role="status"><strong>${label("autoBackupSaved")}</strong><p>${label("autoBackupBody")}</p><div class="diagnostic-actions"><button id="export-current-backup" class="secondary" ${state.busy ? "disabled" : ""}>${label("exportCurrentBackup")}</button></div></section>` : ""}
    ${
      map
        ? `<div class="stats"><article><span>${label("cartType")}</span><strong>${escape(state.profile.name)}</strong></article><article><span>${label("addressWindow")}</span><strong>${size(capacity)}</strong></article><article><span>${label("used")}</span><strong>${size(map.used)}</strong></article><article><span>${label("available")}</span><strong>${size(map.space.available)}</strong></article></div>${state.profile.inferred ? `<p class="muted small">${label("modelInferred")}</p>` : ""}
      <section class="storage-card"><div class="storage-map" role="group" aria-label="${label("mapLabel")}">${map.regions
        .map((region) => {
          const game = region.kind === "game";
          const text = game
            ? region.title || t("untitled")
            : t(region.kind);
          const detail = game
            ? `${String(region.slot + 1).padStart(2, "0")} · ${text}`
            : text;
          const style = `width:${(region.length / capacity) * 100}%;${game ? `--game-color:${color(region.slot)};background:${color(region.slot)}` : ""}`;
          return `<${game ? "button" : "div"} class="segment ${region.kind} ${game && state.selected === region.slot ? "selected" : ""}" style="${style}" title="${escape(`${detail} · ${size(region.length)}`)}" ${game ? `data-slot="${region.slot}" aria-label="${escape(`${detail}, ${size(region.length)}`)}" aria-pressed="${state.selected === region.slot}"` : `role="img" aria-label="${escape(`${detail}, ${size(region.length)}`)}"`}>${region.kind === "reserved" || region.kind === "saves" ? "" : `<span>${escape(text)}</span>`}${region.length > capacity / 12 ? `<small>${size(region.length)}</small>` : ""}</${game ? "button" : "div"}>`;
        })
        .join("")}</div><div class="map-labels">${map.regions
        .filter(
          (region) => region.kind === "reserved" || region.kind === "saves",
        )
        .map(
          (region) =>
            `<div class="edge-label ${region.kind === "saves" ? "end" : "start"}" style="left:${((region.address + region.length / 2) / capacity) * 100}%"><span>${label(region.kind)}</span><span class="muted">${size(region.length)}</span></div>`,
        )
        .join(
          "",
        )}</div><div class="ruler">${[0, 0.25, 0.5, 0.75, 1].map((fraction, index) => `<span>${index === 0 ? "0" : size(capacity * fraction)}</span>`).join("")}</div>
      <div class="legend"><span><i class="reserved"></i>${label("reserved")}</span><span><i class="game-key"></i>${label("games")}</span><span><i class="gap"></i>${label("gap")}</span><span><i class="free"></i>${label("free")}</span><span><i class="saves"></i>${label("saves")}</span></div>
      </section>`
        : ""
    }
    ${reason ? `<p class="notice">${label("readonly")} ${escape(errorText(reason))}</p>` : ""}
    <div class="section-heading list-heading"><div><h2>${label("games")}</h2><p class="muted small">${escape(t("gameCount", { count: entries.length }))}</p></div>
      <button class="primary" id="add" ${reason || state.busy || map?.space.slot === 32 || !map?.space.available ? "disabled" : ""}>＋ ${label("add")}</button></div>
    <div class="table-wrap"><table><thead><tr><th>${label("slot")}</th><th>${label("game")}</th><th>${label("size")}</th><th>${label("actions")}</th></tr></thead><tbody>
      ${entries.map((entry) => `<tr data-row="${entry.slot}" class="${state.selected === entry.slot ? "selected" : ""}" style="--game-color:${color(entry.slot)}"><td><span class="game-dot" style="background:${color(entry.slot)}"></span>${String(entry.slot + 1).padStart(2, "0")}</td><td><button class="game-name" data-slot="${entry.slot}" aria-pressed="${state.selected === entry.slot}">${escape(entry.title || t("untitled"))}</button></td><td>${size(entry.length)}</td><td><div class="game-actions"><button class="secondary compact" data-save="${entry.slot}" ${reason || state.busy ? "disabled" : ""}>${label("manageSave")}</button><button class="secondary compact" data-replace="${entry.slot}" ${reason || state.busy ? "disabled" : ""}>${label("replace")}</button><button class="secondary compact danger-text" data-truncate="${entry.slot}" ${reason || state.busy ? "disabled" : ""}>${label("deleteToEnd")}</button></div></td></tr>`).join("")}
    </tbody></table>${entries.length ? "" : `<p class="empty">${label("empty")}</p>`}</div></section>`;
}

function errorBanner() {
  return `<section class="notice error" role="alert"><strong>${label("errorTitle")}</strong><p>${escape(errorText(state.error))}</p>${state.error.message === "reconnectRequired" ? `<p>${label("resetConnectionHint")}</p><button class="secondary" id="reset-connection" ${state.busy ? "disabled" : ""}>${label("resetConnection")}</button>` : ""}<details><summary>${label("errorDetail")}</summary><code>${escape(state.error.message)}</code></details></section>`;
}
function resultBanner() {
  const failed = state.result === "recovery";
  const titles = {
    rom: { success: "writeFinishTitle", verified: "finishTitle" },
    truncate: { success: "deleteFinishTitle", verified: "deleteVerifiedTitle" },
    save: { success: "saveFinishTitle", verified: "saveFinishTitle" },
  }[state.resultKind];
  const titleKey = failed ? "recoveryTitle" : titles[state.result];
  const bodyKey = {
    rom: "finishBody",
    truncate: "deleteFinishBody",
    save: "saveFinishBody",
  }[state.resultKind];
  return `<section class="notice ${failed ? "error" : "success"}" role="status"><h2>${label(titleKey)}</h2><p>${label(failed ? "recoveryBody" : bodyKey)}</p>${!failed && state.resultKind === "rom" && state.resultPatchedRom ? `<p>${label(state.resultPatchedRom.sourceType === 'RTS' ? 'rtsRomSaved' : 'romPatchSaved')}</p><button class="primary patched-rom-button" id="download-result-rom">${label("patchedRomDownload")}</button>` : ""}<button class="secondary" id="retry">${label("retry")}</button></section>`;
}

async function connect(cold, reuse = false) {
  if (state.busy || !supported) return;
  const existing = reuse ? state.device : null;
  const knownProfile = reuse ? state.profile : undefined;
  state.busy = true;
  state.error = null;
  state.result = null;
  state.phase = existing ? "reading" : "picker";
  clearCart();
  // Request the native picker before yielding, while the click still has activation.
  let selection;
  try {
    selection = existing ? Promise.resolve(existing) : selectDevice();
  } catch (error) {
    selection = Promise.reject(error);
  }
  render();
  try {
    const device = await selection;
    state.device = device;
    const snapshot = await readCartridge(device, cold, progress, knownProfile);
    state.snapshot = snapshot.menu;
    state.boot = snapshot.boot;
    state.backupId = snapshot.backupId;
    state.bootHash = snapshot.bootHash;
    state.profile = snapshot.profile;
    state.recognized = snapshot.recognized;
    log("read", await sha256(snapshot.menu));
  } catch (error) {
    clearCart();
    state.error = error;
    log("error", error.message);
  } finally {
    state.busy = false;
    render();
  }
}

function openOperation(slot, opener, truncate = false) {
  if (state.busy || readOnlyReason()) return;
  modalOpener = truncate ? `truncate-${slot}` : opener.id || `replace-${slot}`;
  state.modal = true;
  state.replaceSlot = slot;
  state.verifyAfterWrite = true;
  state.plan = truncate
    ? createTruncatePlan(state.snapshot.slice(), slot, state.profile)
    : null;
  state.preview = null;
  state.error = null;
  render();
}
function closeOperation() {
  if (state.busy) return;
  state.modal = false;
  state.saveOperation = null;
  state.saveHistory = null;
  state.plan = null;
  state.preview = null;
  state.error = null;
  state.revision++;
  render();
  const element =
    modalOpener === "history"
      ? document.querySelector("#save-history")
      : modalOpener.startsWith("save-")
      ? document.querySelector(`[data-save="${state.replaceSlot}"]`)
      : modalOpener === "add"
      ? document.querySelector("#add")
      : document.querySelector(
          `[data-${modalOpener.startsWith("truncate-") ? "truncate" : "replace"}="${state.replaceSlot}"]`,
        );
  element?.focus();
}
function openSaveOperation(slot) {
  if (state.busy || readOnlyReason()) return;
  const entry = parseDirectory(state.snapshot).find(row => row.slot === slot);
  if (!entry) return;
  modalOpener = `save-${slot}`;
  state.replaceSlot = slot;
  state.modal = true;
  state.error = null;
  state.saveHistory = null;
  state.saveOperation = { slot, title: entry.title, original: null, file: null, info: null, confirmed: false };
  render();
}

function saveImportReason(op) {
  if (!op.file) return "saveNeedsFile";
  if (!op.confirmed) return "saveNeedsConfirmation";
  return "";
}

function updateSaveImportState(op) {
  const reason = saveImportReason(op);
  const button = document.querySelector("#import-save");
  const hint = document.querySelector("#save-import-hint");
  if (button) button.disabled = Boolean(reason);
  if (hint) hint.textContent = reason ? t(reason) : "";
}

function renderSaveDialog() {
  const op = state.saveOperation;
  const dialog = document.querySelector("#operation-dialog");
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${escape(t("saveTitle", { title: op.title || t("untitled") }))}</h2><button class="icon-button" id="close-save" aria-label="${label("close")}" ${state.busy ? "disabled" : ""}>×</button></div>
    ${state.busy ? `<div class="operation-progress" role="status"><span class="spinner"></span><h3>${label(state.phase)}</h3>${state.progress ? `<progress max="${state.progress.total}" value="${state.progress.done}"></progress>` : ""}<p>${label("busyNote")}</p></div>` : `
    <p class="notice">${label("savePreparation")}</p><p class="muted small">${label("saveFormat")}</p>
    <p class="notice">${label("saveBackupHelp")}</p><button class="secondary" id="open-save-history">${label("saveHistory")}</button>
    <section class="preview"><h3>${label("exportSave")}</h3><button class="secondary" id="export-save">${label("exportSave")}</button>${op.original ? `<p class="success-text" role="status">${label("saveExportReady")}</p>` : ""}</section>
    <section class="preview"><h3>${label("importSave")}</h3><label for="save-file">${label("saveFile")}</label><input id="save-file" type="file" accept=".sav">${op.info ? `<p class="mono small">${escape(op.info.name)} · ${op.info.sourceLength.toLocaleString()} bytes</p>${op.info.sourceLength < 65536 ? `<p class="muted small">${label("savePadding")}</p>` : ""}` : ""}
    <label class="verify-option"><input type="checkbox" id="save-confirm" ${op.confirmed ? "checked" : ""}>${label("saveConfirm")}</label></section>
    ${state.error ? `<div class="notice error" role="alert">${escape(errorText(state.error))}</div>` : ""}
    <p class="muted small" id="save-import-hint" role="status"></p>
    <div class="dialog-actions"><button class="secondary" id="cancel-save">${label("cancel")}</button><button class="primary danger-button" id="import-save" aria-describedby="save-import-hint" ${saveImportReason(op) ? "disabled" : ""}>${label("importSave")}</button></div>`}`;
  updateSaveImportState(op);
  dialog.showModal();
  dialog.oncancel = event => { event.preventDefault(); closeOperation(); };
  document.querySelector("#close-save").onclick = closeOperation;
  document.querySelector("#open-save-history")?.addEventListener("click", openSaveHistory);
  document.querySelector("#cancel-save")?.addEventListener("click", closeOperation);
  document.querySelector("#save-confirm")?.addEventListener("change", event => {
    op.confirmed = event.target.checked;
    updateSaveImportState(op);
  });
  document.querySelector("#save-file")?.addEventListener("change", async event => {
    const revision = ++state.revision;
    const file = event.target.files[0];
    op.file = null;
    op.info = null;
    op.confirmed = false;
    state.error = null;
    updateSaveImportState(op);
    try {
      const info = await loadSaveFile(file);
      if (state.saveOperation !== op || revision !== state.revision) return;
      op.file = file;
      op.info = { name: info.name, sourceLength: info.sourceLength };
    } catch (error) {
      if (state.saveOperation !== op || revision !== state.revision) return;
      state.error = error;
    }
    renderSaveDialog();
  });
  document.querySelector("#export-save")?.addEventListener("click", async () => {
    if (state.busy) return;
    if (op.original) {
      saveFile(new Blob([op.original.data]), saveFilename(op.title, op.slot));
      return;
    }
    state.busy = true;
    state.error = null;
    progress("readingSave");
    try {
      op.original = await readGameSave(state.device, { profile: state.profile, menu: state.snapshot, slot: op.slot }, progress);
      saveFile(new Blob([op.original.data]), saveFilename(op.title, op.slot));
      log("saveExport", { slot: op.slot, hash: op.original.hash });
    } catch (error) { state.error = error; log("error", error.message); }
    finally { state.busy = false; render(); }
  });
  document.querySelector("#import-save")?.addEventListener("click", () => runSaveImport(op));
}

async function runSaveImport(op) {
  if (state.busy || state.saveOperation !== op || !op.file || !op.confirmed || readOnlyReason()) return;
  const device = state.device;
  const plan = { profile: state.profile, menu: state.snapshot, slot: op.slot, file: op.file };
  state.busy = true;
  state.error = null;
  state.resultKind = "save";
  progress("checking");
  try {
    await importGameSave(device, plan, progress);
    state.result = "verified";
    log("saveImported", { slot: op.slot });
  } catch (error) {
    state.error = error;
    if (error.writingStarted) state.result = "recovery";
    log("error", error.message);
  } finally {
    state.busy = false;
    state.modal = false;
    clearCart();
    render();
  }
}

async function openSaveHistory() {
  if (state.busy) return;
  const history = { loading: true, rows: [], error: null };
  state.saveHistory = history;
  state.saveOperation = null;
  state.modal = true;
  state.error = null;
  state.revision++;
  modalOpener = "history";
  render();
  try { history.rows = await listSaveBackups(); }
  catch (error) { history.error = error; }
  finally {
    history.loading = false;
    if (state.saveHistory === history) render();
  }
}

function historyTarget(backup) {
  if (readOnlyReason() || backup.model !== state.profile.model) return null;
  if (backup.data?.byteLength !== 65536) return null;
  return parseDirectory(state.snapshot).find(row => row.slot === backup.slot && row.title === backup.title) || null;
}

async function restoreSaveBackup(backup) {
  if (state.busy || !historyTarget(backup)) return;
  const history = state.saveHistory;
  const file = new File([backup.data], saveFilename(backup.title, backup.slot));
  try {
    const { payload } = await loadSaveFile(file);
    if (backup.hash && await sha256(payload) !== backup.hash) throw new Error("changed");
    if (state.saveHistory !== history || state.busy || !historyTarget(backup)) return;
    openSaveOperation(backup.slot);
    state.saveOperation.file = file;
    state.saveOperation.info = { name: file.name, sourceLength: file.size };
    render(); // User must review the target game and confirm before any write.
  } catch (error) {
    if (state.saveHistory === history) { history.error = error; render(); }
  }
}

function renderSaveHistory() {
  const history = state.saveHistory;
  const dialog = document.querySelector("#operation-dialog");
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${label("saveHistory")}</h2><button class="icon-button" id="close-history" aria-label="${label("close")}">×</button></div>
    <p class="muted small">${label("saveHistoryHelp")}</p>
    ${history.loading ? `<p role="status">${label("saveHistoryLoading")}</p>` : history.rows.length ? `<div class="save-history-list">${history.rows.map((backup, index) => `<section class="preview">
      <h3>${escape(backup.title || t("untitled"))}</h3><p class="small">${escape(new Date(backup.date).toLocaleString(getLocale()))} · ${label("saveHistoryModel")} ${escape(backup.model)} · ${label("saveHistorySlot")} ${escape(backup.slot + 1)} · 64 KiB</p>
      <div class="diagnostic-actions"><button class="secondary" data-save-download="${index}" ${backup.data?.byteLength !== 65536 ? "disabled" : ""}>${label("saveHistoryDownload")}</button><button class="secondary" data-save-restore="${index}" ${historyTarget(backup) ? "" : "disabled"}>${label("saveHistoryRestore")}</button></div>
      ${historyTarget(backup) ? "" : `<p class="muted small">${label("saveHistoryConnect")}</p>`}</section>`).join("")}</div>` : `<p role="status">${label("saveHistoryEmpty")}</p>`}
    ${history.error ? `<div class="notice error" role="alert">${escape(errorText(history.error))}</div>` : ""}
    <div class="dialog-actions"><button class="secondary" id="cancel-history">${label("close")}</button></div>`;
  dialog.showModal();
  dialog.oncancel = event => { event.preventDefault(); closeOperation(); };
  document.querySelector("#close-history").onclick = closeOperation;
  document.querySelector("#cancel-history").onclick = closeOperation;
  document.querySelectorAll("[data-save-download]").forEach(button => {
    button.onclick = () => {
      const backup = history.rows[Number(button.dataset.saveDownload)];
      saveFile(new Blob([backup.data]), saveFilename(backup.title, backup.slot, true));
    };
  });
  document.querySelectorAll("[data-save-restore]").forEach(button => {
    button.onclick = () => restoreSaveBackup(history.rows[Number(button.dataset.saveRestore)]);
  });
}

function operationDetails(entry) {
  const preview = state.preview;
  if (!entry && !preview) return "";
  let reason = "";
  if (preview?.error) {
    reason =
      preview.error.message === "replacementSpace" && entry
        ? t("replacementTooLarge", {
            available: size(entry.length),
            required: size(preview.length),
            excess: size(preview.length - entry.length),
          })
        : errorText(preview.error);
  }
  return `<section class="preview">
    <h3>${label(entry ? "replacementDetails" : "preview")}</h3>
    <dl>
      ${entry ? `<dt>${label("original")}</dt><dd>${escape(entry.title || t("untitled"))}</dd><dt>${label("originalSpace")}</dt><dd>${size(entry.length)}</dd>` : ""}
      ${preview ? `<dt>${label("newTitle")}</dt><dd data-new-title>${escape(preview.title)}</dd><dt>${label("requiredSpace")}</dt><dd>${size(preview.length)}</dd>` : ""}
      ${preview?.saveMetadata && !preview.error ? `<dt>${label('romSaveType')}</dt><dd>${escape(preview.saveMetadata.library || t('romSaveUnknown'))}${preview.saveMetadata.patched ? ' · '+label('romAlreadyPatched') : ''}</dd>` : ''}
      ${preview?.rtsEnabled && preview.rtsLayout ? `<dt>${label('rtsSpace')}</dt><dd>${size(preview.rtsLayout.addedBytes)} · ${label('rtsSpaceIncludes')}</dd>` : ''}
    </dl>
    ${saveCompatibilityDetails()}
    ${rtsOptions()}
    ${reason ? `<div class="replacement-result error" role="alert"><strong>${label(entry ? "cannotReplace" : "cannotWrite")}</strong><p>${escape(reason)}</p></div>` : ""}
    ${entry && state.plan ? `<div class="replacement-result success" role="status">${label("canReplace")}</div>` : ""}
  </section>`;
}

function truncateDetails(plan) {
  return `<section class="preview">
    <p>${escape(
      t("deleteSummary", {
        count: plan.removed.length,
        title: plan.removed[0].title || t("untitled"),
      }),
    )}</p>
    <ul class="delete-games">${plan.removed.map((entry) => `<li><span>${String(entry.slot + 1).padStart(2, "0")} · ${escape(entry.title || t("untitled"))}</span><span class="muted">${size(entry.length)}</span></li>`).join("")}</ul>
    <dl><dt>${label("freedSpace")}</dt><dd>${size(plan.freed)}</dd>
      <dt>${label("availableAfterDelete")}</dt><dd>${size(plan.availableAfter)}</dd></dl>
  </section>`;
}

function romWriteBlocked() {
  return !state.plan || (state.plan.kind !== 'truncate' && ((state.preview?.rtsEnabled && !state.rtsFactory) ||
    (state.preview?.saveMetadata && !state.preview.saveMetadata.compatible && !state.preview.saveDecision)));
}

function rtsOptions() {
  const preview = state.preview;
  if (!preview?.sourceBytes) return '';
  const supported = state.profile?.model === 3 && !state.profile.inferred;
  return `<section class="rts-options"><label class="verify-option"><input type="checkbox" id="enable-rts" ${preview.rtsEnabled ? 'checked' : ''} ${!supported ? 'disabled' : ''}>${label('rtsEnable')}</label>
    <p class="small muted">${label(supported ? 'rtsHint' : 'rtsUnsupportedModel')}</p>
    ${preview.rtsEnabled ? `<p class="small ${state.rtsFactory ? 'success-text' : 'notice'}">${label(state.rtsFactory ? 'rtsFactoryReady' : state.rtsFactoryLoading ? 'rtsFactoryLoading' : 'rtsFactoryNeeded')}</p>
      ${!state.rtsFactory ? `<label class="file-label" for="rts-factory-file">${label('rtsFactoryChoose')}</label><input type="file" id="rts-factory-file" accept=".exe" ${state.rtsFactoryLoading ? 'disabled' : ''}><p class="small muted">${label('rtsFactoryLocal')}</p>` : ''}` : ''}</section>`;
}

function replanSelectedRom() {
  // 勾选阶段只计算完整占用；保留原文件，关闭 RTS 后恢复普通烧录计划。
  const preview = state.preview;
  if (!preview?.sourceBytes) return;
  preview.error = null; state.error = null; state.plan = null;
  try {
    preview.rtsLayout = preview.rtsEnabled ? planRealMenu(preview.sourceBytes.length, state.profile?.model) : null;
    preview.length = preview.rtsLayout?.imageLength ?? Math.ceil(preview.sourceBytes.length / menuLength) * menuLength;
    const planned = previewRomPreparation(preview.sourceBytes, { menu: state.snapshot, profile: state.profile,
      replaceSlot: state.replaceSlot, rtsEnabled: preview.rtsEnabled });
    state.plan = { profile: state.profile, menu: state.snapshot.slice(), file: preview.sourceFile,
      title: preview.title, allocation: planned.allocation };
  } catch (error) { preview.error = error; }
}

function refreshRomDialog() {
  // 资源异步校验会重绘弹窗，保留滚动位置以免选项跳到屏幕外。
  if (!state.modal || state.busy) return;
  const position = document.querySelector('#operation-dialog')?.scrollTop ?? 0;
  renderDialog();
  document.querySelector('#operation-dialog').scrollTop = position;
}

async function enableSelectedRts(enabled) {
  if (state.busy || !state.preview?.sourceBytes || state.profile?.model !== 3 || state.profile.inferred) return;
  state.preview.rtsEnabled = enabled;
  if (enabled) state.verifyAfterWrite = true;
  replanSelectedRom(); refreshRomDialog();
  if (enabled && !state.rtsFactory && !state.rtsFactoryLoading) {
    state.rtsFactoryLoading = true; refreshRomDialog();
    try { state.rtsFactory = await restoreRtsFactory(); }
    finally { state.rtsFactoryLoading = false; refreshRomDialog(); }
  }
}

async function prepareSelectedRtsRom() {
  // 确认写入后才打补丁；结果已经缓存并读回核对，再交给现有 USB 写入保护。
  const preview = state.preview;
  progress('preparingRts');
  const result = await prepareRomForWrite(preview.sourceBytes, { menu: state.snapshot, profile: state.profile,
    replaceSlot: state.replaceSlot, filename: preview.sourceFile.name, saveDecision: preview.saveDecision,
    rtsEnabled: true, factory: state.rtsFactory });
  const file = new File([result.bytes], result.name);
  preview.file = file; preview.patchedRom = result.record; preview.saveMetadata = result.saveMetadata;
  preview.saveDecision = 'patched';
  state.plan = { profile: state.profile, menu: state.snapshot.slice(), file, title: preview.title,
    allocation: result.allocation };
}

function saveCompatibilityDetails() {
  const preview=state.preview;
  if(!preview?.saveMetadata || preview.error)return '';
  const meta=preview.saveMetadata;
  return meta.compatible ? `<p class="success-text">${label('romSramCompatible')}</p>` : `<div class="rom-save-options"><p class="notice">${label(meta.oversized?'romSaveTooLarge':meta.patchable?'romSaveWarning':'romPatchUnsupported')}</p><div class="diagnostic-actions" role="group" aria-label="${label('romSaveType')}"><button class="secondary rom-save-choice" id="patch-sram" aria-pressed="${preview.saveDecision==='patch'}" ${!meta.patchable?'disabled':''}>${label('romPatchSram')}</button><button class="secondary rom-save-choice" id="keep-rom" aria-pressed="${preview.saveDecision==='original'}">${label('romKeepOriginal')}</button></div></div>`;
}

function selectRomSaveDecision(decision) {
  if(state.busy || !state.preview?.saveMetadata || (decision==='patch' && !state.preview.saveMetadata.patchable))return;
  state.preview.saveDecision=decision;
  document.querySelector('#patch-sram')?.setAttribute('aria-pressed',String(decision==='patch'));
  document.querySelector('#keep-rom')?.setAttribute('aria-pressed',String(decision==='original'));
  const write=document.querySelector('#write');
  if(write)write.disabled=Boolean(romWriteBlocked() || document.querySelector('#menu-name')?.getAttribute('aria-invalid')==='true');
}

async function patchSelectedRom() {
  const preview=state.preview;
  if(!preview?.saveMetadata?.patchable)throw new Error('sramUnsupported');
  progress('patchingRom');
  const bytes=new Uint8Array(await preview.file.arrayBuffer());
  const result=patchRomToSram(bytes);
  const name=preview.file.name.replace(/\.gba$/i,'')+'-sram.gba';
  const record=await savePatchedRom(result.bytes,name,preview.saveMetadata.library);
  const stored=await loadPatchedRom(record.id);
  const file=new File([stored.data],name);
  const allocation=allocateRom(state.snapshot,file.size,state.replaceSlot,state.profile);
  preview.file=file;preview.saveMetadata=result.metadata;preview.saveDecision='patched';preview.patchedRom=record;
  state.plan={profile:state.profile,menu:state.snapshot.slice(),file,title:preview.title,allocation};
}

function renderDialog() {
  if (state.saveHistory) return renderSaveHistory();
  if (state.saveOperation) return renderSaveDialog();
  const dialog = document.querySelector("#operation-dialog");
  const entry = parseDirectory(state.snapshot).find(
    (item) => item.slot === state.replaceSlot,
  );
  const truncating = state.plan?.kind === "truncate";
  const title = truncating
    ? t("deleteToEnd")
    : entry
      ? t("replaceTitle", { title: entry.title || t("untitled") })
      : t("addTitle");
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${escape(title)}</h2><button class="icon-button" id="close-modal" aria-label="${label("close")}" ${state.busy ? "disabled" : ""}>×</button></div>
    ${
      state.busy
        ? `<div class="operation-progress" role="status"><span class="spinner"></span><h3>${label(state.phase)}</h3>${state.progress ? `<progress max="${state.progress.total}" value="${state.progress.done}"></progress><p class="mono small">${size(state.progress.done)} / ${size(state.progress.total)}</p>` : ""}<p class="muted">${label("busyNote")}</p></div>`
        : `${truncating ? truncateDetails(state.plan) : `<label class="file-label" for="rom-file">${label("file")}</label><input type="file" id="rom-file" accept=".gba"><p class="small muted">${escape(state.preview?.file.name || t("noFile"))}</p>${state.preview && !state.preview.error ? `<section class="menu-name-editor"><label class="file-label" for="menu-name">${label("menuName")}</label><input type="text" id="menu-name" value="${escape(state.preview.title)}" aria-describedby="menu-name-hint menu-name-error" autocomplete="off" spellcheck="false"><p id="menu-name-hint" class="small muted">${label("menuNameHint")}</p><p id="menu-name-error" class="small error-text" role="alert"></p><div class="menu-name-preview"><span class="small muted">${label("cartMenuPreview")}</span><canvas id="menu-title-preview" role="img"></canvas></div></section>` : ""}${operationDetails(entry)}`}
      ${state.error ? errorBanner() : ""}
      ${truncating ? "" : `<label class="verify-option"><input type="checkbox" role="switch" id="verify-readback" ${state.verifyAfterWrite || state.preview?.rtsEnabled ? "checked" : ""} ${state.preview?.rtsEnabled ? 'disabled' : ''}>${label("verifyAfterWrite")}</label>`}
      <div class="dialog-actions"><button class="secondary" id="cancel-modal">${label("cancel")}</button><button class="primary ${truncating ? "danger-button" : ""}" id="write" ${romWriteBlocked() ? "disabled" : ""}>${truncating ? escape(t("confirmDelete", { count: state.plan.removed.length })) : label("confirmWrite")}</button></div>`
    }`;
  dialog.showModal();
  dialog.oncancel = (event) => {
    event.preventDefault();
    closeOperation();
  };
  document.querySelector("#close-modal").onclick = closeOperation;
  document
    .querySelector("#cancel-modal")
    ?.addEventListener("click", closeOperation);
  document
    .querySelector("#rom-file")
    ?.addEventListener("change", async (event) => {
      const file = event.target.files[0];
      const revision = ++state.revision;
      state.plan = null;
      state.preview = null;
      state.error = null;
      if (!file) {
        render();
        return;
      }
      const preview = {
        file,
        title: file.name,
        length: Math.ceil(file.size / menuLength) * menuLength,
        error: null,
      };
      try {
        if (!/\.gba$/i.test(file.name)) throw new Error("extension");
        const header = new Uint8Array(await file.slice(0, 192).arrayBuffer());
        if (revision !== state.revision || !state.modal) return;
        if (header.length !== 192 || header[0xb2] !== 0x96)
          throw new Error("header");
        preview.title =
          new TextDecoder()
            .decode(header.subarray(0xa0, 0xac))
            .split("\0")[0]
            .replace(/[^ -~]/g, " ")
            .trim() || "GBA GAME";
        preview.title = defaultMenuTitle(file.name, preview.title);
        const allocation = allocateRom(
          state.snapshot,
          file.size,
          state.replaceSlot,
          state.profile,
        );
        const bytes=new Uint8Array(await file.arrayBuffer());
        if(revision!==state.revision || !state.modal)return;
        preview.saveMetadata=inspectRomSave(bytes);
        preview.sourceBytes = bytes.slice(); preview.sourceFile = file; preview.rtsEnabled = false;
        preview.saveDecision=preview.saveMetadata.patchable?'patch':null;
        state.plan = {
          profile: state.profile,
          menu: state.snapshot.slice(),
          file,
          title: preview.title,
          allocation,
        };
      } catch (error) {
        preview.error = error;
      }
      if (revision === state.revision && state.modal) state.preview = preview;
      if (revision === state.revision) render();
    });
  const nameInput = document.querySelector("#menu-name");
  if (nameInput) {
    const updateName = () => {
      const name = nameInput.value;
      const error = document.querySelector("#menu-name-error");
      const canvas = document.querySelector("#menu-title-preview");
      try {
        encodeMenuTitle(name);
        const glyph = renderMenuTitle(name);
        drawMenuTitle(canvas, glyph);
        canvas.setAttribute("aria-label", name.trim());
        canvas.hidden = false;
        error.textContent = "";
        nameInput.setAttribute("aria-invalid", "false");
        state.preview.title = name.trim();
        if (state.plan) state.plan.title = name.trim();
        document.querySelector("#write").disabled = Boolean(romWriteBlocked());
        const titleValue = document.querySelector(
          ".preview dd[data-new-title]",
        );
        if (titleValue) titleValue.textContent = name.trim();
      } catch (reason) {
        canvas.hidden = true;
        error.textContent = t(reason.message);
        nameInput.setAttribute("aria-invalid", "true");
        document.querySelector("#write").disabled = true;
      }
    };
    nameInput.addEventListener("input", updateName);
    updateName();
  }
  document
    .querySelector("#verify-readback")
    ?.addEventListener("change", (event) => {
      state.verifyAfterWrite = Boolean(state.preview?.rtsEnabled || event.target.checked);
    });
  document.querySelector("#write")?.addEventListener("click", writeOperation);
  document.querySelector('#patch-sram')?.addEventListener('click',()=>selectRomSaveDecision('patch'));
  document.querySelector('#keep-rom')?.addEventListener('click',()=>selectRomSaveDecision('original'));
  document.querySelector('#enable-rts')?.addEventListener('change',event => enableSelectedRts(event.target.checked));
  document.querySelector('#rts-factory-file')?.addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file || state.busy || state.rtsFactoryLoading) return;
    state.rtsFactoryLoading = true; state.error = null; refreshRomDialog();
    try { state.rtsFactory = await selectRtsFactory(file); }
    catch (error) { state.error = error; }
    finally { state.rtsFactoryLoading = false; refreshRomDialog(); }
  });
}

async function writeOperation() {
  if (romWriteBlocked() || state.busy) return;
  let plan = state.plan;
  const device = state.device;
  const verifyAfterWrite = plan.kind === "truncate" || state.verifyAfterWrite || Boolean(state.preview?.rtsEnabled);
  state.resultKind = plan.kind || "rom";
  state.busy = true;
  state.error = null;
  state.resultPatchedRom = null;
  let usbStarted = false;
  progress("checking");
  try {
    if (plan.kind !== 'truncate' && state.preview?.rtsEnabled) {
      await prepareSelectedRtsRom();
      plan = state.plan;
    } else if(plan.kind !== 'truncate' && state.preview?.saveDecision==='patch') {
      await patchSelectedRom();
      plan=state.plan;
    }
    usbStarted=true;
    await applyPlan(device, plan, progress, { verifyAfterWrite });
    state.resultPatchedRom=state.preview?.patchedRom || null;
    state.result = verifyAfterWrite ? "verified" : "success";
    log("complete", { operation: state.resultKind, verifyAfterWrite });
  } catch (error) {
    state.error = error;
    log("error", error.message);
    if (error.writingStarted) state.result = "recovery";
  } finally {
    state.busy = false;
    state.modal = !usbStarted;
    if(usbStarted)clearCart();
    render();
  }
}

navigator.usb?.addEventListener("disconnect", ({ device }) => {
  if (device !== state.device) return;
  log("disconnect");
  // Active operations fail through their own guarded USB calls and retain the busy lock.
  if (!state.busy) {
    state.modal = false;
    state.revision++;
    clearCart();
    state.error = new DOMException("Device disconnected", "NetworkError");
    render();
  }
});
window.addEventListener("beforeunload", (event) => {
  if (state.busy) {
    event.preventDefault();
    event.returnValue = "";
  }
});
render();

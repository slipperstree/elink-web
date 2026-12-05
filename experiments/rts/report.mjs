import { readFile, writeFile } from 'node:fs/promises';
import { profiles, saveBase } from '../../src/cartridge.js';
import { directory } from '../../test/usb-device.js';
import { planRtsLayout } from './layout.js';

const cases = [];
const inspection = await readFile(new URL('./inspection.json', import.meta.url), 'utf8').then(JSON.parse).catch(() => null);
const payloadLength = inspection?.payloadLength ?? 2048;
for (const profile of Object.values(profiles)) for (const sectorSize of [65536, 131072, 262144]) {
  const menu = directory([{ address: 0x40000, length: 0x20000 }], saveBase(profile));
  const layout = planRtsLayout({ menu, profile, romLength: 8 * 1024 * 1024, payloadLength, saveLength: 65536, sectorSize });
  cases.push({ model: profile.model, ...layout });
}
await writeFile(new URL('./layout-report.json', import.meta.url), JSON.stringify({
  date: '2026-12-05', scope: 'Offline layout model only; no hardware commands or executable payload.',
  physicalMappingVerified: false, payloadLengthIsSynthetic: !inspection,
  payloadSha256: inspection?.sha256 ?? null, cases,
}, null, 2) + '\n');
console.log(`Generated ${cases.length} hypothetical layouts; none is approved for hardware.`);

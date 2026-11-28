// Sola lettura: ultime righe di db_log (ARG = quante, default 60)
import { read, TABS } from '../src/lib/sheet.js';
const n = Number(process.env.ARG || 60);
for (const r of (await read(TABS.log)).slice(-n)) console.log('L ' + JSON.stringify(r).slice(0, 1500));

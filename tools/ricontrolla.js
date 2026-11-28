// Rimette da_ricontrollare i domini indicati (ARG separati da virgola): il crawler startup li rilegge al giro dopo.
import { upsert, TABS } from '../src/lib/sheet.js';
import { now } from '../src/lib/config.js';
const doms = String(process.env.ARG || '').split(',').map(s => s.trim()).filter(Boolean);
if (doms.length) await upsert(TABS.cand, 'dominio', doms.map(dominio => ({ dominio, stato_crawler: 'da_ricontrollare', motivo: 'da rileggere con le regole del 28 nov (registro)', ultimo_check: now() })));
console.log('rimessi da ricontrollare', doms.length);

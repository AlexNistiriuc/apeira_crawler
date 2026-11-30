import { slovakSearch, slovakPeople } from '../src/crawlers/registri/slovacchia.js';
const w = process.env.ARG || 'robotics';
const l = await slovakSearch(w, '2025-01-01');
console.log('S trovate ' + l.length);
for (const r of l.slice(0, 6)) { const p = await slovakPeople(r.numero); console.log('S ' + JSON.stringify({ ...r, p })); }

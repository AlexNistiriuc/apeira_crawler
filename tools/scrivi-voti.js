// Scrive le valutazioni di claude da config/voti/<ARG>.json (lista di righe db_valutazioni) con stage, poi views.
import { readFileSync } from 'node:fs';
import { stage, views, read } from '../src/lib/sheet.js';
const rows = JSON.parse(readFileSync(new URL(`../config/voti/${process.env.ARG}.json`, import.meta.url), 'utf8'));
const r = await stage('db_valutazioni', 'id', rows);
console.log('stage', JSON.stringify(r).slice(0, 300));
const v = await views();
console.log('views', JSON.stringify(v).slice(0, 300));
const left = (await read('db_appoggio')).filter(x => x.errore);
console.log('rifiutate', left.length, JSON.stringify(left.slice(0, 5)).slice(0, 800));

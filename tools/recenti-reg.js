// Sola lettura: candidati da registro o liste visti dal giorno ARG (default oggi), con stato e motivo (righe "G ").
import { read, TABS } from '../src/lib/sheet.js';
const dal = process.env.ARG || new Date().toISOString().slice(0, 10);
const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').slice(0, n);
const ev = {}; for (const v of await read(TABS.eval, { columns: ['dominio', 'classificatore', 'fit', 'voto'] })) (ev[v.dominio] ||= []).push(`${v.classificatore}:${v.fit}:${v.voto}`);
for (const c of await read(TABS.cand)) {
  if (String(c.primo_visto) < dal || !/^(registro|lista)/.test(String(c.hub_origine))) continue;
  console.log('G ' + JSON.stringify({ d: c.dominio, n: cut(c.nome, 50), st: c.stato_crawler, hub: cut(c.hub_origine, 40), mot: cut(c.motivo, 260), deep: c.punteggio_deep, set: cut(c.settori, 50), dom: c.dominio_registrato, v: (ev[c.dominio] || []).join(' ') }));
}

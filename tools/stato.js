// Sola lettura: tutte le startup con la valutazione che conta e le colonne utili per capire da dove arrivano gli Alto.
import { read, TABS } from '../src/lib/sheet.js';
const PREC = { sage: 0, claude: 1, euristico: 2 };
const cands = await read(TABS.cand);
if (cands[0]) console.log('COLS ' + JSON.stringify(Object.keys(cands[0])));
const evals = await read(TABS.eval, { columns: ['dominio', 'classificatore', 'versione', 'esito', 'fit', 'voto', 'motivo', 'valutato_il'] });
const best = {}, all = {};
for (const v of evals) {
  (all[v.dominio] ||= []).push(`${v.classificatore}:${v.fit}`);
  const p = PREC[v.classificatore] ?? 1;
  if (!best[v.dominio] || p < best[v.dominio]._p) best[v.dominio] = { ...v, _p: p };
}
const cut = (s, n) => String(s || '').slice(0, n);
for (const c of cands) {
  const v = best[c.dominio] || {};
  console.log('R ' + JSON.stringify({ d: c.dominio, n: cut(c.nome, 50), st: c.stato_crawler, pv: cut(c.primo_visto, 10), hub: cut(c.hub_origine, 90), paese: c.paese || '', fond: c.fondazione || c.anno_fondazione || '', set: cut(c.settori, 60), f: v.fit || '', cl: v.classificatore || '', vi: cut(v.valutato_il, 10), all: (all[c.dominio] || []).join(','), m: cut(v.motivo, 160) }));
}
console.log(`candidati ${cands.length} valutazioni ${evals.length}`);

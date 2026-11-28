// Sola lettura: la coda del classificatore claude, ordinata per euristico, con le prove compatte (righe "Q ").
// ARG = "limite[,solo_promettenti]"  es. "120,1" salta le Basso dell'euristico che non vengono da registro o liste.
import { queue, read, TABS } from '../src/lib/sheet.js';
const [lim = '120', solo = '1'] = String(process.env.ARG || '').split(',');
const rows = (await queue('claude', Number(lim) * 4, 'euristico')).rows || [];
const evals = await read(TABS.eval, { columns: ['dominio', 'classificatore', 'fit', 'voto', 'motivo'] });
const eu = {}; for (const v of evals) if (v.classificatore === 'euristico') eu[v.dominio] = v;
const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').slice(0, n);
let n = 0;
for (const c of rows) {
  const e = eu[c.dominio] || {};
  const origin = String(c.hub_origine || '');
  if (solo === '1' && e.fit === 'Basso' && !/^(registro|lista)/.test(origin)) continue;
  let ev = {}; try { ev = JSON.parse(c.evidenze || '{}'); } catch {}
  console.log('Q ' + JSON.stringify({ d: c.dominio, n: cut(c.nome, 60), hub: cut(origin, 70), mot: cut(c.motivo, 200), eu: `${e.fit || ''} ${e.voto || ''} ${cut(e.motivo, 160)}`,
    deep: c.punteggio_deep, set: cut(c.settori, 60), eur: c.europa, dom: c.dominio_registrato, arch: c.primo_archivio, anni: c.anni_sul_sito, fund: cut(c.segnali_funding, 150), team: c.team_stima,
    em: cut(c.email, 80), fn: cut(c.founder_nomi, 120), dem: cut(c.domanda_reale, 120), reg: cut(c.registro, 350), eta: cut(c.eta_verificate, 300), fond: cut(c.fondazione, 60), round: cut(c.round_notizie, 200),
    pag: ev.sito?.pagine, mz: ev.sito?.motivo_zero || '', home: cut(ev.estratto_home, 700), about: cut(ev.estratto_about || ev.estratto_team, 400) }));
  if (++n >= Number(lim)) break;
}
console.log(`Q fine ${n} su ${rows.length}`);

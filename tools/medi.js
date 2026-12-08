// Sola lettura: tutte le startup il cui voto che conta è Medio (o Alto senza email), con i campi utili alla chiusura.
import { read, TABS } from '../src/lib/sheet.js';
const PREC = { sage: 0, claude: 1, euristico: 2 };
const evals = await read(TABS.eval, { columns: ['dominio','classificatore','fit','voto','motivo','fondazione','eta_founder','team','investimenti','da_verificare'] });
const best = {};
for (const v of evals) { const p = PREC[v.classificatore] ?? 1; if (!best[v.dominio] || p < best[v.dominio]._p) best[v.dominio] = { ...v, _p: p }; }
const want = new Set(Object.values(best).filter(v => v.fit === 'Medio' || v.fit === 'Alto').map(v => v.dominio));
const cands = await read(TABS.cand, { columns: ['dominio','nome','sito','email','linkedin_azienda','linkedin_founder','founder_nomi','registro','eta_verificate','hub_origine','paese','descrizione'] });
const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').slice(0, n);
for (const c of cands) {
  if (!want.has(c.dominio)) continue;
  const v = best[c.dominio];
  console.log('M ' + JSON.stringify({ d: c.dominio, n: cut(c.nome, 60), s: cut(c.sito, 120), f: v.fit, v: v.voto, cl: v.classificatore, em: cut(c.email, 120), li: cut(c.linkedin_azienda, 150), lif: cut(c.linkedin_founder, 200), fn: cut(c.founder_nomi, 160), reg: cut(c.registro, 200), eta: cut(c.eta_verificate || v.eta_founder, 160), hub: cut(c.hub_origine, 60), paese: c.paese || '', desc: cut(c.descrizione, 200), m: cut(v.motivo, 200), fond: cut(v.fondazione, 60), team: cut(v.team, 60), inv: cut(v.investimenti, 80) }));
}

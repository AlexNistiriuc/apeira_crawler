// Sola lettura: le prove complete di alcuni domini (ARG separati da virgola, oppure "reg:YYYY-MM-DD" per tutte le
// da_valutare da registro o liste viste da quel giorno), con le valutazioni esistenti (righe "P ").
import { read, TABS } from '../src/lib/sheet.js';
const arg = String(process.env.ARG || '');
const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').slice(0, n);
const ev = {}; for (const v of await read(TABS.eval, { columns: ['dominio', 'classificatore', 'fit', 'voto', 'motivo'] })) (ev[v.dominio] ||= []).push(`${v.classificatore}:${v.fit}:${v.voto}:${cut(v.motivo, 120)}`);
const modo = arg.split(':')[0];
const want = /^(reg|alto|tutti)$/.test(modo) ? null : new Set(arg.split(',').map(s => s.trim()));
const dal = want ? '' : arg.slice(modo.length + 1);
for (const c of await read(TABS.cand)) {
  if (want ? !want.has(c.dominio) : !(c.stato_crawler === 'da_valutare' && String(c.primo_visto) >= dal && (modo === 'tutti' ? true : modo === 'alto' ? (ev[c.dominio] || []).some(x => x.startsWith('euristico:Alto')) : /^(registro|lista)/.test(String(c.hub_origine))))) continue;
  if (!want && (ev[c.dominio] || []).some(x => x.startsWith('claude:'))) continue;
  let e = {}; try { e = JSON.parse(c.evidenze || '{}'); } catch {}
  console.log('P ' + JSON.stringify({ d: c.dominio, n: cut(c.nome, 60), st: c.stato_crawler, hub: cut(c.hub_origine, 60), mot: cut(c.motivo, 220), v: ev[c.dominio] || [],
    deep: c.punteggio_deep, set: cut(c.settori, 70), eur: c.europa, dom: c.dominio_registrato, fund: cut(c.segnali_funding, 200), team: c.team_stima, em: cut(c.email, 100), fn: cut(c.founder_nomi, 150), dem: cut(c.domanda_reale, 200),
    reg: cut(c.registro, 500), eta: cut(c.eta_verificate, 400), round: cut(c.round_notizie, 200), notizie: cut(c.notizie_funding, 200), pag: e.sito?.pagine, mz: e.sito?.motivo_zero || '',
    home: cut(e.estratto_home, 1500), about: cut(e.estratto_about, 600), team_txt: cut(e.estratto_team, 600), tech: cut(e.estratto_tech, 500), inv: cut(e.estratto_investors, 300), careers: cut(e.estratto_careers, 200), li: cut(c.linkedin_dati, 500) }));
}

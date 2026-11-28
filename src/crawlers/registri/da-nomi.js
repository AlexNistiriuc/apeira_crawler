// Da lista di nomi a candidati (28 nov 2026): per coorti e premi che pubblicano solo i nomi (PDF, comunicati),
// ogni nome si cerca nel registro del paese (UK, FR, NO, CZ, con età degli amministratori), il sito si prende dalla
// lista o si indovina dal nome, gratis. Entra in db_candidati come da_ricontrollare se:
//  - il registro la trova costituita dal 2025 in poi con almeno un amministratore sotto 35 anni, oppure
//  - il registro non la trova (ancora non costituita o paese senza registro) e ha un sito.
// Le liste stanno in config/nomi/*.txt, una riga per società:  Nome | paese | sito (facoltativo)
// La prima riga "# fonte: ..." dà il nome della fonte. Uso: LISTA=ilab-2026 node src/crawlers/registri/da-nomi.js
import { readFileSync, readdirSync, appendFileSync } from 'node:fs';
import { read, upsert, logRun, TABS } from '../../lib/sheet.js';
import { now, CRITERIA as C } from '../../lib/config.js';
import { ukLookup, franceLookup, norwayLookup, czechLookup, registryStats } from '../../lib/registry.js';
import { guessSite } from '../../lib/guess-site.js';
import { siteDomain, anyYoung } from './index.js';
import { sleep } from '../../lib/http.js';

const DIR = new URL('../../../config/nomi/', import.meta.url);
const LOOKUP = { UK: ukLookup, FR: franceLookup, NO: norwayLookup, CZ: czechLookup };

/** Righe "Nome | paese | sito" di una lista. */
export function parseList(text) {
  const lines = String(text).split(/\r?\n/);
  const fonte = (lines.find(l => /^#\s*fonte:/i.test(l)) || '').replace(/^#\s*fonte:\s*/i, '').trim();
  const rows = lines.filter(l => l.trim() && !l.trim().startsWith('#')).map(l => {
    const [nome, paese = '', sito = ''] = l.split('|').map(s => s.trim());
    return { nome, paese: paese.toUpperCase(), sito };
  }).filter(r => r.nome);
  return { fonte, rows };
}

/** Decide se una società della lista entra in coda, dato quello che ha detto il registro. */
export function verdict(reg, dal = '2025-01-01') {
  if (!reg) return { ok: true, perche: 'non nel registro' };
  if (reg.costituita && reg.costituita < dal) return { ok: false, perche: `costituita ${reg.costituita}` };
  if (reg.persone?.length && !anyYoung(reg.persone)) return { ok: false, perche: 'amministratori tutti 35+' };
  return { ok: true, perche: reg.persone?.length ? 'giovane nel registro' : 'nel registro, senza età' };
}

/** Mette in coda una lista di righe {nome, paese, sito, nota} con la fonte indicata. Restituisce le statistiche. */
export async function enqueueNames(lists, { log = console.log, dry = false, componente = 'scoperta da liste di nomi' } = {}) {
  const startedAt = now();
  const known = new Set(dry ? [] : (await read(TABS.cand, { columns: ['dominio'] })).map(r => r.dominio));
  const st = { liste: lists.length, nomi: 0, nel_registro: 0, scartate: {}, senza_sito: 0, gia_note: 0, nuove_in_coda: 0, siti_indovinati: 0 };
  const out = [];
  for (const { fonte, rows } of lists) {
    for (const r of rows) {
      st.nomi++;
      const look = LOOKUP[r.paese];
      let reg = null;
      if (look) { try { reg = await look(r.nome); } catch { reg = null; } await sleep(300); }
      if (reg) st.nel_registro++;
      const v = verdict(reg, '2025-01-01');
      if (!v.ok) { st.scartate[v.perche.split(' ')[0]] = (st.scartate[v.perche.split(' ')[0]] || 0) + 1; log(`no ${r.nome}: ${v.perche}`); continue; }
      if (r.soloRegistro && !(reg && reg.persone?.length)) { st.scartate.fuori_registro = (st.scartate.fuori_registro || 0) + 1; continue; }
      let dom = siteDomain(r.sito) || siteDomain(reg?.sito), indovinato = false;
      if (!dom) { dom = await guessSite(r.nome, r.paese || 'UK'); indovinato = Boolean(dom); if (dom) st.siti_indovinati++; }
      if (!dom) { st.senza_sito++; log(`senza sito ${r.nome} (${v.perche})`); continue; }
      if (known.has(dom)) { st.gia_note++; continue; }
      known.add(dom);
      const persone = reg?.persone || [];
      const fonteReg = reg ? `registro imprese ${reg.paese}` : '';
      out.push({
        dominio: dom, nome: reg?.nome || r.nome, sito: `https://${dom}/`, hub_origine: `lista ${fonte}`, primo_visto: now(), ultimo_check: now(),
        stato_crawler: 'da_ricontrollare',
        motivo: `dalla lista ${fonte}` + (r.nota ? ` (${r.nota})` : '') + (reg ? `, registro ${reg.paese}: costituita ${reg.costituita}` : ', non trovata nel registro') + (persone.length && anyYoung(persone) ? `, almeno un amministratore sotto ${C.max_founder_age + 1} anni` : '') + (indovinato ? ', sito indovinato dal nome (controllare che sia la stessa società)' : ''),
        founder_nomi: persone.map(p => p.nome).join(', '),
        ...(reg ? { registro: JSON.stringify({ ...reg, persone: persone.map(p => ({ nome: p.nome, ruolo: p.ruolo, min: p.min, max: p.max })) }) } : {}),
        ...(persone.length ? { eta_verificate: JSON.stringify(persone.map(p => ({ nome: p.nome, ruolo: p.ruolo, min: p.min, max: p.max, fonte: fonteReg, url: reg.url }))) } : {}),
      });
      st.nuove_in_coda++;
      log(`in coda ${dom} (${r.nome}, ${v.perche}${indovinato ? ', indovinato' : ''})`);
    }
  }
  if (!dry && out.length) await upsert(TABS.cand, 'dominio', out);
  st.registri = { ...registryStats };
  if (!dry) await logRun(componente, startedAt, st);
  log(JSON.stringify(st));
  return st;
}

export async function run({ lista = process.env.LISTA || '', log = console.log, dry = process.env.DRY === '1' } = {}) {
  const files = readdirSync(DIR).filter(f => f.endsWith('.txt') && (!lista || lista.split(',').includes(f.replace(/\.txt$/, ''))));
  const lists = files.map(f => { const { fonte, rows } = parseList(readFileSync(new URL(f, DIR), 'utf8')); return { fonte: fonte || f, rows }; });
  return enqueueNames(lists, { log, dry });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().then(st => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `nuove=${st.nuove_in_coda}\n`); process.exit(0); }).catch(e => { console.error(e); process.exit(1); });
}

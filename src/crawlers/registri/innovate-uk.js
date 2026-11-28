// Innovate UK funded projects (28 nov 2026): il file pubblico dei progetti finanziati ha il numero di Companies House
// (CRN) di ogni partecipante. Si prendono le micro e piccole imprese con progetti dal 2025 e numero recente,
// si controlla in Companies House costituzione e età degli amministratori, il sito si indovina dal nome (gratis).
// Il grant si scrive nel motivo: serve al classificatore per la soglia di 1M USD.
// Uso: node src/crawlers/registri/innovate-uk.js   (IUK_URL per un altro file, DRY=1 non scrive)
import { execSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { read, upsert, logRun, TABS } from '../../lib/sheet.js';
import { now, CRITERIA as C } from '../../lib/config.js';
import { ukPeople, ukProfile } from '../../lib/registry.js';
import { sleep } from '../../lib/http.js';
import { guessSite } from '../../lib/guess-site.js';
import { anyYoung } from './index.js';

const URL0 = process.env.IUK_URL || 'https://www.ukri.org/wp-content/uploads/2022/03/IUK-271126-FundedProjectsFinancialYear2016To2017ToPresent.xlsx';

/** Righe utili dal file xlsx (via python e openpyxl, già nei runner). */
function rows() {
  execSync(`curl -sL --max-time 300 -A "Mozilla/5.0" -o /tmp/iuk.xlsx '${URL0}'`);
  execSync('pip install -q openpyxl 2>/dev/null || pip install -q --break-system-packages openpyxl');
  const py = `
import openpyxl,json,sys
wb=openpyxl.load_workbook('/tmp/iuk.xlsx',read_only=True)
ws=wb.worksheets[0]
it=ws.iter_rows(values_only=True)
h=[str(x) for x in next(it)]
ix={k:h.index(k) for k in h}
for r in it:
  g=lambda k:r[ix[k]] if k in ix else None
  crn=str(g('CRN') or '').strip()
  start=str(g('Project Start Date') or '')[:10]
  size=str(g('Enterprise Size') or '')
  if not crn or start<'2025-01-01' or 'Micro' not in size and 'Small' not in size: continue
  print(json.dumps({'crn':crn,'nome':g('Participant Name'),'progetto':str(g('Project Title') or '')[:120],'gara':str(g('Competition Title') or '')[:80],'start':start,'grant':g('Award Offered (\\u00a3)'),'settore':g('Sector')}))
`;
  const out = execSync(`python3 -c "${py.replace(/"/g, '\\"').replace(/\$/g, '\\$')}"`, { maxBuffer: 256 << 20 }).toString();
  return out.split('\n').filter(Boolean).map(l => JSON.parse(l));
}

/** Numero di Companies House recente: dal 2025 i numeri inglesi partono da circa 16.1 milioni. */
export const recentCrn = crn => /^(SC|NI)\d{6}$/i.test(crn) ? (/^SC/i.test(crn) ? +crn.slice(2) >= 820000 : +crn.slice(2) >= 720000) : /^\d{8}$/.test(crn) && +crn >= 16000000;

export async function run({ log = console.log, dry = process.env.DRY === '1', max = Number(process.env.IUK_MAX || 400) } = {}) {
  const startedAt = now();
  if (!process.env.COMPANIES_HOUSE_KEY) throw new Error('manca COMPANIES_HOUSE_KEY');
  const all = rows();
  // un partecipante può avere più progetti: si somma il grant
  const by = new Map();
  for (const r of all) {
    const crn = r.crn.padStart(8, '0').toUpperCase();
    if (!recentCrn(crn)) continue;
    const x = by.get(crn) || { ...r, crn, grant: 0, progetti: [] };
    x.grant += Number(r.grant) || 0; x.progetti.push(r.progetto);
    by.set(crn, x);
  }
  const known = new Set(dry ? [] : (await read(TABS.cand, { columns: ['dominio'] })).map(r => r.dominio));
  const seen = new Set(dry ? [] : (await read('db_scoperta', { columns: ['query', 'tipo'] })).filter(r => r.tipo === 'registro').map(r => r.query));
  const st = { righe: all.length, partecipanti_recenti: by.size, lette: 0, costituite_dal_2025: 0, giovani: 0, con_sito: 0, nuove_in_coda: 0, gia_note: 0, grant_oltre_soglia: 0 };
  const out = [], marks = [];
  for (const r of by.values()) {
    if (st.lette >= max) break;
    const q = `registro UK ${r.crn}`;
    if (seen.has(`${q} iuk`)) continue;
    st.lette++;
    const mark = esito => marks.push({ query: `${q} iuk`, tipo: 'registro', settore: 'Innovate UK', luogo: 'UK', livello: 'registro: ' + esito, usata_il: now().slice(0, 10), risultati: 1, hub_nuovi: esito === 'in coda' ? 1 : 0, hub_utili: 0 });
    const p = (await ukProfile(r.crn)) || {};
    await sleep(250);
    const costituita = p.date_of_creation || '';
    if (!costituita || costituita < '2025-01-01') { mark('costituita prima'); continue; }
    st.costituite_dal_2025++;
    const persone = await ukPeople(r.crn);
    await sleep(250);
    if (!anyYoung(persone)) { mark(persone.length ? 'amministratori tutti 35+' : 'senza età'); continue; }
    st.giovani++;
    if (r.grant * (C.fx_to_usd?.gbp || 1.3) > C.max_grants_usd) st.grant_oltre_soglia++;
    const nome = p.company_name || r.nome;
    const dom = await guessSite(nome, 'UK');
    if (!dom) { mark('senza sito'); log(`senza sito ${nome} (${r.crn}, ${costituita})`); continue; }
    st.con_sito++;
    if (known.has(dom)) { st.gia_note++; mark('già nota'); continue; }
    known.add(dom); mark('in coda');
    const url = `https://find-and-update.company-information.service.gov.uk/company/${r.crn}`;
    out.push({
      dominio: dom, nome, sito: `https://${dom}/`, hub_origine: `lista Innovate UK funded projects (${r.gara})`, primo_visto: now(), ultimo_check: now(),
      stato_crawler: 'da_ricontrollare',
      motivo: `grant Innovate UK £${Math.round(r.grant)} (${r.progetti.slice(0, 2).join('; ')}); registro UK: costituita ${costituita}, almeno un amministratore sotto ${C.max_founder_age + 1} anni; sito indovinato dal nome (controllare che sia la stessa società)`,
      founder_nomi: persone.map(x => x.nome).join(', '),
      registro: JSON.stringify({ paese: 'UK', numero: r.crn, nome, costituita, aumenti_capitale: [], persone: persone.map(x => ({ nome: x.nome, ruolo: x.ruolo, min: x.min, max: x.max })), url }),
      eta_verificate: JSON.stringify(persone.map(x => ({ nome: x.nome, ruolo: x.ruolo, min: x.min, max: x.max, fonte: 'registro imprese UK', url }))),
    });
    st.nuove_in_coda++;
    log(`in coda ${dom} (${nome}, ${costituita}, grant £${Math.round(r.grant)}, età ${persone.map(x => x.max).join('/')})`);
  }
  if (!dry && out.length) await upsert(TABS.cand, 'dominio', out);
  if (!dry && marks.length) await upsert('db_scoperta', 'query', marks);
  if (!dry) await logRun('scoperta da Innovate UK', startedAt, st);
  log(JSON.stringify(st));
  return st;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().then(st => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `nuove=${st.nuove_in_coda}\n`); process.exit(0); }).catch(e => { console.error(e); process.exit(1); });
}

// Norvegia, progetti finanziati dal Research Council (Forskningsrådet, dati aperti su GitHub) (28 nov 2026):
// imprese private con progetti dal 2025, per numero di organizzazione. Brreg dà fondazione, sito ed età delle
// persone. Entra in coda solo se costituita dal 2025 con almeno una persona sotto 35 anni.
// Uso: node src/crawlers/registri/norvegia-nfr.js   (NFR_MAX, DRY=1)
import { execSync } from 'node:child_process';
import { readFileSync, appendFileSync } from 'node:fs';
import { read, upsert, logRun, TABS } from '../../lib/sheet.js';
import { now, CRITERIA as C } from '../../lib/config.js';
import { norwayPeople } from '../../lib/registry.js';
import { sleep } from '../../lib/http.js';
import { guessSite } from '../../lib/guess-site.js';
import { anyYoung, siteDomain } from './index.js';

const CSV = process.env.NFR_CSV || 'https://raw.githubusercontent.com/Forskningsradet/open-data/main/datasets/soknader2/dataset.csv';
const NO_BASE = process.env.BRREG_BASE || 'https://data.brreg.no/enhetsregisteret/api';

/** CSV con virgole e campi tra virgolette (anche su più righe). */
export function parseCsv(text, sep = ',') {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(f); f = ''; }
    else if (ch === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...rest] = rows;
  return rest.map(r => Object.fromEntries(h.map((k, i) => [k.trim(), r[i]])));
}

export async function run({ log = console.log, dry = process.env.DRY === '1', max = Number(process.env.NFR_MAX || 300) } = {}) {
  const startedAt = now();
  execSync(`curl -sL --max-time 300 -o /tmp/nfr.csv '${CSV}'`);
  const all = parseCsv(readFileSync('/tmp/nfr.csv', 'utf8'));
  const by = new Map();
  for (const p of all) {
    if (!/næringsliv/i.test(p.sektor || '') || !/Bevilgning|Avsluttet/i.test(p.prosjektfase || '')) continue;
    if (Number(p.prosjektstart) < 2025) continue;
    const org = String(p.organisasjonsnummer || '').replace(/\D/g, '');
    if (org.length !== 9) continue;
    const x = by.get(org) || { org, nome: p.prosjektansvarlig_navn, soldi: 0, progetti: [], attivita: p.aktivitet };
    x.soldi += Number(String(p.tildelt_belop || '0').replace(/\s/g, '').replace(',', '.')) || 0; x.progetti.push(String(p.prosjekttittel || '').slice(0, 80));
    by.set(org, x);
  }
  const known = new Set(dry ? [] : (await read(TABS.cand, { columns: ['dominio'] })).map(r => r.dominio));
  const seen = new Set(dry ? [] : (await read('db_scoperta', { columns: ['query', 'tipo'] })).filter(r => r.tipo === 'registro').map(r => r.query));
  const st = { righe: all.length, imprese: by.size, lette: 0, costituite_dal_2025: 0, giovani: 0, con_sito: 0, nuove_in_coda: 0, gia_note: 0 };
  const out = [], marks = [];
  for (const x of by.values()) {
    if (st.lette >= max) break;
    const q = `registro NO ${x.org}`;
    if (seen.has(`${q} nfr`)) continue;
    st.lette++;
    const mark = esito => marks.push({ query: `${q} nfr`, tipo: 'registro', settore: 'Forskningsrådet', luogo: 'NO', livello: 'registro: ' + esito, usata_il: now().slice(0, 10), risultati: 1, hub_nuovi: esito === 'in coda' ? 1 : 0, hub_utili: 0 });
    let e = null;
    try { const r = await fetch(`${NO_BASE}/enheter/${x.org}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) }); if (r.ok) e = await r.json(); } catch { e = null; }
    await sleep(150);
    if (!e) { mark('non trovata'); continue; }
    const costituita = e.stiftelsesdato || e.registreringsdatoEnhetsregisteret || '';
    if (!costituita || costituita < '2025-01-01') { mark('costituita prima'); continue; }
    st.costituite_dal_2025++;
    const persone = await norwayPeople(x.org);
    await sleep(150);
    if (!anyYoung(persone)) { mark(persone.length ? 'tutti 35+' : 'senza età'); continue; }
    st.giovani++;
    let dom = siteDomain(e.hjemmeside), indovinato = false;
    if (!dom) { dom = await guessSite(e.navn, 'NO'); indovinato = Boolean(dom); }
    if (!dom) { mark('senza sito'); log(`senza sito ${e.navn} (${x.org})`); continue; }
    st.con_sito++;
    if (known.has(dom)) { st.gia_note++; mark('già nota'); continue; }
    known.add(dom); mark('in coda');
    const url = `https://virksomhet.brreg.no/nb/oppslag/enheter/${x.org}`;
    out.push({
      dominio: dom, nome: e.navn, sito: `https://${dom}/`, hub_origine: `lista Forskningsrådet (${String(x.attivita || '').slice(0, 50)})`, primo_visto: now(), ultimo_check: now(),
      stato_crawler: 'da_ricontrollare',
      motivo: `progetto Forskningsrådet ${Math.round(x.soldi)} NOK (${x.progetti.slice(0, 2).join('; ')}); registro NO: costituita ${costituita}, almeno una persona sotto ${C.max_founder_age + 1} anni` + (indovinato ? '; sito indovinato dal nome (controllare che sia la stessa società)' : ''),
      founder_nomi: persone.map(p => p.nome).join(', '),
      registro: JSON.stringify({ paese: 'NO', numero: x.org, nome: e.navn, costituita, aumenti_capitale: [], persone: persone.map(p => ({ nome: p.nome, ruolo: p.ruolo, min: p.min, max: p.max })), attivita: e.naeringskode1 ? `${e.naeringskode1.kode} ${e.naeringskode1.beskrivelse || ''}` : '', url }),
      eta_verificate: JSON.stringify(persone.map(p => ({ nome: p.nome, ruolo: p.ruolo, min: p.min, max: p.max, fonte: 'registro imprese NO', url }))),
    });
    st.nuove_in_coda++;
    log(`in coda ${dom} (${e.navn}, ${costituita}, ${Math.round(x.soldi)} NOK, età ${persone.map(p => p.max).join('/')})`);
  }
  if (!dry && out.length) await upsert(TABS.cand, 'dominio', out);
  if (!dry && marks.length) await upsert('db_scoperta', 'query', marks);
  if (!dry) await logRun('scoperta da Forskningsrådet', startedAt, st);
  log(JSON.stringify(st));
  return st;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().then(st => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `nuove=${st.nuove_in_coda}\n`); process.exit(0); }).catch(e => { console.error(e); process.exit(1); });
}

// CORDIS Horizon Europe (28 nov 2026): partecipanti PMI private ai progetti iniziati dal 2025, nei paesi con
// registro con le età (UK, Francia, Norvegia, Repubblica Ceca). Ogni nome si cerca nel registro: entra solo
// se costituita dal 2025 con almeno un amministratore sotto 35 anni. Sito dal campo di CORDIS o indovinato.
// Uso: node src/crawlers/registri/cordis.js   (CORDIS_MAX quante società al massimo, DRY=1 non scrive)
import { execSync } from 'node:child_process';
import { readFileSync, appendFileSync } from 'node:fs';
import { read } from '../../lib/sheet.js';
import { enqueueNames } from './da-nomi.js';

const ZIP = process.env.CORDIS_ZIP || 'https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip';
const PAESI = { UK: 'UK', FR: 'FR', NO: 'NO', CZ: 'CZ' };

/** CSV di CORDIS: separatore ;, campi tra virgolette con "" per le virgolette. */
export function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true;
    else if (ch === ';') { row.push(f); f = ''; }
    else if (ch === '\n') { row.push(f.replace(/\r$/, '')); rows.push(row); row = []; f = ''; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const [h, ...rest] = rows;
  return rest.map(r => Object.fromEntries(h.map((k, i) => [k.trim(), r[i]])));
}

export async function run({ log = console.log, dry = process.env.DRY === '1', max = Number(process.env.CORDIS_MAX || 250) } = {}) {
  execSync(`curl -sL --max-time 600 -o /tmp/cordis.zip '${ZIP}' && rm -rf /tmp/cordis && mkdir -p /tmp/cordis && cd /tmp/cordis && unzip -o -q /tmp/cordis.zip`);
  const find = n => execSync(`find /tmp/cordis -iname '${n}' | head -1`).toString().trim();
  const proj = parseCsv(readFileSync(find('project.csv'), 'utf8'));
  const start = new Map(proj.map(p => [p.id, p.startDate || '']));
  const orgs = parseCsv(readFileSync(find('organization.csv'), 'utf8'));
  const by = new Map();
  for (const o of orgs) {
    const paese = PAESI[o.country]; if (!paese) continue;
    if (String(o.SME).toLowerCase() !== 'true' || o.activityType !== 'PRC') continue;
    if ((start.get(o.projectID) || '') < '2025-01-01') continue;
    const k = `${paese}|${o.name}`;
    const x = by.get(k) || { nome: o.name, paese, sito: o.organizationURL || '', soldi: 0, progetti: [] };
    x.soldi += Number(String(o.ecContribution || '0').replace(',', '.')) || 0; x.progetti.push(o.projectAcronym);
    by.set(k, x);
  }
  // nomi già passati in un giro precedente (si segnano in db_scoperta con il nome)
  const seen = new Set(dry ? [] : (await read('db_scoperta', { columns: ['query', 'tipo'] })).filter(r => r.tipo === 'cordis').map(r => r.query));
  const rows = [...by.values()].filter(x => x.soldi <= 900000 && !seen.has(`cordis ${x.paese} ${x.nome}`)).slice(0, max)
    .map(x => ({ nome: x.nome, paese: x.paese, sito: x.sito, nota: `Horizon Europe ${x.progetti.slice(0, 3).join(', ')}, contributo UE ${Math.round(x.soldi)} EUR`, soloRegistro: true }));
  log(`CORDIS: ${by.size} PMI private nei paesi con registro, ${rows.length} da provare`);
  const st = await enqueueNames([{ fonte: 'CORDIS Horizon Europe (PMI, progetti dal 2025)', rows }], { log, dry, componente: 'scoperta da CORDIS' });
  if (!dry && rows.length) {
    const { upsert } = await import('../../lib/sheet.js');
    await upsert('db_scoperta', 'query', rows.map(r => ({ query: `cordis ${r.paese} ${r.nome}`, tipo: 'cordis', settore: 'CORDIS', luogo: r.paese, livello: 'cordis', usata_il: new Date().toISOString().slice(0, 10), risultati: 1, hub_nuovi: 0, hub_utili: 0 })));
  }
  return st;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().then(st => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `nuove=${st.nuove_in_coda}\n`); process.exit(0); }).catch(e => { console.error(e); process.exit(1); });
}

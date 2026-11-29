// Repubblica Ceca: open data del registro commerciale (dataor.justice.cz), un CSV gz per tribunale e forma giuridica
// (29 nov 2026). Ogni riga ha la data di iscrizione e, dentro "udaje", soci e membri degli organi con narozDatum
// (data di nascita completa). Gratis, senza chiave. Il file è di tutte le società valide: si tengono quelle iscritte
// dalla data di partenza e non cancellate.
import { execSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';

export const TRIBUNALI = ['praha', 'brno', 'ostrava', 'plzen', 'ceske_budejovice', 'hradec_kralove', 'usti_nad_labem'];

const ageFrom = (y, m) => {
  const n = new Date(), a = n.getUTCFullYear() - y - ((n.getUTCMonth() + 1) < m ? 1 : 0);
  return { min: a, max: a };
};
const title = s => String(s || '').toLowerCase().replace(/(^|[\s'-])\p{L}/gu, x => x.toUpperCase()).trim();

export function parseRow(line) {
  const m = line.replace(/\r$/, '').match(/^"?(\d*)"?,"((?:[^"]|"")*)","([\s\S]*)",(?:"(\d{4}-\d{2}-\d{2})?"|(\d{4}-\d{2}-\d{2})?),"?(\d{4}-\d{2}-\d{2})"?$/);
  if (!m) return null;
  const [, ico, nome, udaje, v1, v2, zapis] = m;
  if (v1 || v2) return null;
  const persone = [], seen = new Set();
  for (const o of udaje.matchAll(/(?:funkce=([^;{}]*);)?[^{}]*?osoba=\{jmeno=([^;}]*);prijmeni=([^;}]*);narozDatum=(\d{4})-(\d{2})-\d{2}/g)) {
    const nomeP = title(`${o[2]} ${o[3]}`); if (seen.has(nomeP)) continue; seen.add(nomeP);
    persone.push({ nome: nomeP, ruolo: o[1] || 'společník / statutární orgán', ...ageFrom(Number(o[4]), Number(o[5])) });
  }
  const predmet = [...udaje.matchAll(/hodnotaText=([^;]*);udajTyp=\{kod=(?:PREDMET_PODNIKANI|PREDMET_CINNOSTI)/g)].map(x => x[1]).join(' | ');
  const sito = (udaje.match(/(?:www\.)([a-z0-9-]+\.[a-z.]{2,10})/i) || [])[1] || '';
  return { paese: 'CZ', numero: ico, nome: nome.replace(/""/g, '"'), costituita: zapis, attivita: predmet.slice(0, 400), sito: sito ? `https://${sito.toLowerCase()}/` : '', persone, url: `https://or.justice.cz/ias/ui/rejstrik-$firma?ico=${ico}` };
}

// scarica (una volta per giorno e tribunale) e restituisce le società iscritte da `from`
export function czechCompanies(court, from, forma = 'sro', anno = new Date().getUTCFullYear()) {
  const f = `/tmp/cz-${forma}-${court}-${anno}.csv.gz`;
  if (!existsSync(f) || statSync(f).size < 1000) execSync(`curl -sL --max-time 600 -o ${f} 'https://dataor.justice.cz/api/file/${forma}-actual-${court}-${anno}.csv.gz'`);
  const out = execSync(`zcat ${f} | awk -F'","' '{d=$NF; gsub(/"/,"",d); if (d>="${from}") print}'`, { maxBuffer: 1 << 30 }).toString();
  const lines = out.split('\n').filter(Boolean);
  const items = lines.map(parseRow).filter(Boolean);
  items.righe = lines.length; if (lines.length && !items.length) items.esempio = lines[0].slice(-120);
  return items;
}

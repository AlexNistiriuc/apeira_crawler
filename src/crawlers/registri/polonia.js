// Polonia: registro KRS (api-krs.ms.gov.pl), aperto e senza chiave (29 nov 2026).
// I numeri KRS sono progressivi: ogni numero dal primo del 2025 all'ultimo del bollettino di ieri è una società nuova.
// L'odpis ha attività (PKD), sito, email e il PESEL mascherato tranne la prima cifra: 0 = nato dal 2000 in poi
// (età al massimo 26, under 35 verificato), 9 = anni '90 (26-36, non basta), 8 o meno = 35+.
import { sleep } from '../../lib/http.js';

const BASE = () => process.env.KRS_BASE || 'https://api-krs.ms.gov.pl/api';
const BLOCCO = 200;

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 404 || r.status === 204) return null;
      if (r.status === 429 || r.status >= 500) { await sleep(5000 * (i + 1)); continue; }
      if (!r.ok) return null;
      const t = await r.text();
      return t ? JSON.parse(t) : null;
    } catch { await sleep(2000 * (i + 1)); }
  }
  return null;
}

const day = d => d.toISOString().slice(0, 10);
async function maxOfDay(d) {
  const l = await get(`${BASE()}/Krs/Biuletyn/${d}`);
  return Array.isArray(l) && l.length ? Math.max(...l.map(Number)) : 0;
}
// il numero KRS più alto assegnato tra due date (primo giorno lavorativo utile)
export async function krsRange(from) {
  let lo = 0, hi = 0;
  const f = new Date(from + 'T00:00:00Z');
  for (let i = 0; i < 8 && !lo; i++) lo = await maxOfDay(day(new Date(f.getTime() + i * 864e5)));
  for (let i = 1; i < 8 && !hi; i++) hi = await maxOfDay(day(new Date(Date.now() - i * 864e5)));
  return { lo, hi };
}

const ageFromPesel = p => {
  const d = String(p || '')[0];
  const y = new Date().getUTCFullYear();
  if (d === '0') return { min: y - 2009 - 1, max: y - 2000 };
  if (/[2-9]/.test(d)) { const dec = 1900 + Number(d) * 10; return { min: y - dec - 10, max: y - dec }; }
  return { min: null, max: null };
};
const pdate = s => { const m = String(s || '').match(/(\d{2})\.(\d{2})\.(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

export function parseOdpis(n, j) {
  const o = j?.odpis; if (!o) return null;
  const d1 = o.dane?.dzial1 || {}, d2 = o.dane?.dzial2 || {}, d3 = o.dane?.dzial3 || {};
  const main = d3.przedmiotDzialalnosci?.przedmiotPrzewazajacejDzialalnosci?.[0] || {};
  const altre = d3.przedmiotDzialalnosci?.przedmiotPozostalejDzialalnosci || [];
  const pkd = x => [x.kodDzial, x.kodKlasa].filter(Boolean).join('.') + (x.kodPodklasa ? '.' + x.kodPodklasa : '');
  const persone = [];
  const seen = new Set();
  const add = (x, ruolo) => {
    const pesel = x?.identyfikator?.pesel; if (!pesel) return;
    const nome = `${x.imiona?.imie || ''} ${x.nazwisko?.nazwiskoICzlon || ''}`.trim();
    const k = nome + pesel; if (seen.has(k)) return; seen.add(k);
    persone.push({ nome: `${nome} (PESEL ${String(pesel)[0]}…)`, ruolo, ...ageFromPesel(pesel) });
  };
  for (const x of d2.reprezentacja?.sklad || []) add(x, x.funkcjaWOrganie || 'zarząd');
  for (const x of d1.wspolnicySpzoo || []) add(x, 'wspólnik');
  const sito = String(d1.siedzibaIAdres?.adresStronyInternetowej || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const krs = String(n).padStart(10, '0');
  return {
    paese: 'PL', numero: krs, nome: String(d1.danePodmiotu?.nazwa || '').replace(/\s*SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ|\s*PROSTA SPÓŁKA AKCYJNA|\s*SPÓŁKA AKCYJNA/i, '').trim(),
    costituita: pdate(o.naglowekA?.dataRejestracjiWKRS), attivita: `${pkd(main)} ${main.opis || ''}`.trim(), pkd: pkd(main), pkd_altre: altre.map(pkd),
    sito: sito ? `https://${sito}/` : '', email: String(d1.siedzibaIAdres?.adresPocztyElektronicznej || '').toLowerCase(), persone,
    url: `https://wyszukiwarka-krs.ms.gov.pl/details?krs=${krs}`,
  };
}

export const odpis = async n => parseOdpis(n, await get(`${BASE()}/krs/OdpisAktualny/${String(n).padStart(10, '0')}?rejestr=P&format=json`));

// scorre i numeri a blocchi di 200, dal più recente; i blocchi già letti (in fatti) si saltano.
// onBlock(blocco) segna il blocco come letto; onItem(r) riceve le società che passano il filtro
export async function polandScan({ from, doneBlocks, deep, late, onItem, onBlock, parallel = 4, log = () => {} }) {
  const { lo, hi } = await krsRange(from);
  const st = { lo, hi, blocchi: 0, lette: 0, filtrate: 0, giovani: 0 };
  if (!lo || !hi || hi <= lo) return st;
  for (let b = Math.floor(hi / BLOCCO); b >= Math.floor(lo / BLOCCO) && !late(); b--) {
    if (doneBlocks.has(b)) continue;
    const nums = []; for (let n = b * BLOCCO; n < (b + 1) * BLOCCO; n++) if (n >= lo && n <= hi) nums.push(n);
    let i = 0, stopped = false;
    const worker = async () => {
      while (i < nums.length) {
        if (late()) { stopped = true; return; }
        const r = await odpis(nums[i++]); st.lette++;
        if (!r) continue;
        if (!deep(r)) continue;
        st.filtrate++;
        await onItem(r);
      }
    };
    await Promise.all(Array.from({ length: parallel }, worker));
    if (stopped) break;
    st.blocchi++; await onBlock(b);
  }
  const tot = Math.floor(hi / BLOCCO) - Math.floor(lo / BLOCCO) + 1;
  st.restanti = Math.max(0, tot - doneBlocks.size - st.blocchi);
  return st;
}

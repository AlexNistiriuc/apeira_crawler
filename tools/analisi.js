// Sola lettura: imbuto del crawler, motivi di scarto, resa per fonte, cosa blocca i Medio.
import { read, TABS } from '../src/lib/sheet.js';
const PREC = { sage: 0, claude: 1, euristico: 2 };
const cands = await read(TABS.cand, { columns: ['dominio','hub_origine','primo_visto','stato_crawler','motivo','email','eta_verificate','fondazione','team_stima','segnali_funding','settori','europa','linkedin_azienda'] });
const evals = await read(TABS.eval, { columns: ['dominio','classificatore','fit','motivo','da_verificare','eta_founder','fondazione','esito'] });
const best = {};
for (const v of evals) { const p = PREC[v.classificatore] ?? 1; if (!best[v.dominio] || p < best[v.dominio]._p) best[v.dominio] = { ...v, _p: p }; }
const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const src = h => { h = String(h || '').toLowerCase();
  for (const k of ['registro uk sic','registro uk','registro no','registro sk','registro cz','registro fr','registro pl','registro','innovate','cordis','forsknings','nomi','linkedin','manuale']) if (h.includes(k)) return k;
  return 'hub'; };
const norm = m => String(m || '').toLowerCase().replace(/[0-9]+/g, '#').replace(/\(.*?\)/g, '').split(/[;,:.]/)[0].trim().slice(0, 50);
const out = { stato: {}, stato14: {}, motivi: {}, motivi14: {}, fit_src: {}, alto_src: {}, mese: {}, medio_blocco: {}, alto_email: {}, coda: 0, hub_alto: {}, hub_tot: {} };
const d14 = '2026-11-21';
for (const c of cands) {
  const s = src(c.hub_origine), v = best[c.dominio] || {}, f = v.fit || '-';
  inc(out.stato, c.stato_crawler);
  if (c.primo_visto >= d14) inc(out.stato14, s + '|' + c.stato_crawler);
  if (c.stato_crawler === 'scartata' || c.stato_crawler === 'sito_morto') { inc(out.motivi, norm(c.motivo)); if (c.primo_visto >= d14) inc(out.motivi14, norm(c.motivo)); }
  if (c.stato_crawler === 'da_valutare' && !v.fit) out.coda++;
  inc(out.fit_src, s + '|' + f);
  inc(out.mese, String(c.primo_visto).slice(0, 7) + '|' + f);
  if (s === 'hub') { const h = String(c.hub_origine).replace(/^https?:\/\//, '').split('/')[0]; inc(out.hub_tot, h); if (f === 'Alto') inc(out.hub_alto, h); }
  if (f === 'Alto') inc(out.alto_email, c.email ? 'con_email' : 'senza_email');
  if (f === 'Medio') {
    const t = (String(v.motivo) + ' ' + String(v.da_verificare) + ' ' + String(v.eta_founder)).toLowerCase();
    const b = [];
    if (/et[aà]|age|anni/.test(t)) b.push('eta');
    if (/fondaz|founded|costitu/.test(t)) b.push('fondazione');
    if (/deep tech|settore|prova/.test(t)) b.push('deeptech');
    if (/fund|invest|round/.test(t)) b.push('funding');
    if (/sito|non lett|pagine/.test(t)) b.push('sito');
    inc(out.medio_blocco, b.join('+') || 'altro');
    inc(out.medio_blocco, '_con_email', c.email ? 1 : 0);
    inc(out.medio_blocco, '_con_linkedin', c.linkedin_azienda ? 1 : 0);
  }
}
const top = (o, n = 25) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n));
for (const k of Object.keys(out)) if (typeof out[k] === 'object') console.log('A ' + k + ' ' + JSON.stringify(k.startsWith('hub') || k.startsWith('motivi') ? top(out[k], 30) : out[k]));
console.log('A coda ' + out.coda);
// tasso Alto per hub con almeno 30 candidati
const rate = Object.entries(out.hub_tot).filter(([h, n]) => n >= 30).map(([h, n]) => [h, n, out.hub_alto[h] || 0]).sort((a, b) => b[2] / b[1] - a[2] / a[1]);
console.log('A hub_rate ' + JSON.stringify(rate.slice(0, 25)));
console.log('A hub_rate_zero ' + JSON.stringify(rate.filter(r => r[2] === 0).sort((a, b) => b[1] - a[1]).slice(0, 25)));

// Sola lettura: prova il registro polacco KRS. Prende il bollettino di un giorno (ARG=YYYY-MM-DD), i numeri KRS più alti
// (società nuove) e stampa un estratto dell'odpis (righe "S ").
const day = process.env.ARG || '2026-11-20';
const get = async u => { const r = await fetch(u, { headers: { accept: 'application/json' } }); return r.ok ? r.json() : { errore: r.status }; };
const list = await get(`https://api-krs.ms.gov.pl/api/Krs/Biuletyn/${day}`);
const nums = [...new Set((Array.isArray(list) ? list : []).map(Number))].sort((a, b) => b - a);
console.log('S numeri', nums.length, 'max', nums.slice(0, 8).join(','));
for (const n of nums.slice(0, 4)) {
  const k = String(n).padStart(10, '0');
  const j = await get(`https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/${k}?rejestr=P&format=json`);
  console.log('S ===== ' + k);
  console.log('S ' + JSON.stringify(j).slice(0, 3500));
}

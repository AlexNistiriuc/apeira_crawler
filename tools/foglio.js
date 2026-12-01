// Sola lettura: legge un Google Sheet condiviso con link (ARG = id del foglio) via gviz CSV e stampa tutte le righe (righe "S ").
const id = String(process.env.ARG || '').trim();
if (!/^[\w-]{20,}$/.test(id)) { console.log('S id non valido'); process.exit(0); }
const q = encodeURIComponent('select A,B,D,F,J,N,V,X,Z,Q,T');
const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&tq=${q}`, { headers: { 'user-agent': 'Mozilla/5.0' } });
const t = await r.text();
console.log(`S status ${r.status} byte ${t.length}`);
for (const l of t.split('\n')) console.log('S ' + l.replace(/\s+/g, ' ').slice(0, 700));

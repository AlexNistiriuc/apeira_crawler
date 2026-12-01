// Sola lettura: legge un Google Sheet condiviso con link (ARG = id del foglio) via gviz e stampa una riga JSON per riga del foglio ("S ").
const id = String(process.env.ARG || '').trim();
if (!/^[\w-]{20,}$/.test(id)) { console.log('S id non valido'); process.exit(0); }
const q = encodeURIComponent('select A,B,D,F,J,N,V,X,Z,Q,T');
const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:json&tq=${q}`, { headers: { 'user-agent': 'Mozilla/5.0' } });
const t = await r.text();
const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
console.log(`S righe ${j.table.rows.length}`);
const cut = (v, n) => String(v ?? '').replace(/\s+/g, ' ').slice(0, n);
for (const row of j.table.rows) {
  const v = row.c.map(c => (c ? c.v : ''));
  console.log('S ' + JSON.stringify({ n: cut(v[0], 40), s: cut(v[1], 80), f: v[2], set: cut(v[3], 60), em: cut(v[4], 60), eta: cut(v[5], 70), fond: cut(v[6], 45), inv: cut(v[7], 30), team: cut(v[8], 25), desc: cut(v[9], 220) }));
}

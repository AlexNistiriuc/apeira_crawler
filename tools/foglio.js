// Sola lettura: legge un Google Sheet condiviso con link (ARG = id del foglio, opzionale "#gid") via gviz e stampa intestazioni e una riga JSON per riga ("S ").
const [id, gid] = String(process.env.ARG || '').trim().split('#');
if (!/^[\w-]{20,}$/.test(id)) { console.log('S id non valido'); process.exit(0); }
const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:json&headers=1${gid ? '&gid=' + gid : ''}`, { headers: { 'user-agent': 'Mozilla/5.0' } });
const t = await r.text();
const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
const h = j.table.cols.map((c, i) => c.label || String.fromCharCode(65 + (i % 26)));
console.log('S ' + JSON.stringify({ righe: j.table.rows.length, colonne: h }));
const cut = v => String(v ?? '').replace(/\s+/g, ' ').slice(0, 220);
for (const row of j.table.rows) {
  const o = {}; row.c.forEach((c, i) => { const v = c ? c.v : ''; if (v !== '' && v != null) o[h[i]] = cut(v); });
  console.log('S ' + JSON.stringify(o));
}

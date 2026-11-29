// Sola lettura: prova un endpoint pubblico. ARG = "URL" oppure "URL|corpo JSON" (POST). Stampa il JSON indentato
// (righe "S ", al massimo MAXR righe, default 150) o l'inizio del testo.
const [url, body] = String(process.env.ARG || '').split('|');
if (!/^https:\/\//.test(url)) process.exit(0);
const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body } : { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0' } });
const t = await r.text();
console.log(`S ===== ${r.status} ${url} (${t.length} byte)`);
let out; try { out = JSON.stringify(JSON.parse(t), null, 1).split('\n'); } catch { out = t.split('\n'); }
for (const l of out.slice(0, Number(process.env.MAXR || 150))) console.log('S ' + l.slice(0, 400));

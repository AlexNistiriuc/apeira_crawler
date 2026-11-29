// Sola lettura: scarica URL pubblici (ARG separati da spazio) e stampa le prime righe (righe "S "). Per i CSV grandi
// stampa intestazione e le ultime righe. HEAD=n righe dall'inizio (default 60), TAIL=n dalla fine (default 20).
import { execSync } from 'node:child_process';
for (const url of String(process.env.ARG || '').split(/\s+/).filter(Boolean)) {
  if (!/^https:\/\/[^\s'"]+$/.test(url)) continue;
  try {
    execSync(`curl -sL --max-time 300 -A "Mozilla/5.0" -o /tmp/s.dat '${url}'`);
    const size = execSync('wc -c < /tmp/s.dat').toString().trim();
    console.log(`S ===== ${url} (${size} byte)`);
    if (/git\/trees/.test(url)) { for (const t of JSON.parse(execSync('cat /tmp/s.dat').toString()).tree || []) console.log(`S ${t.path} ${t.size || ''}`); continue; }
    if (/\.gz$/.test(url)) execSync('mv /tmp/s.dat /tmp/s.gz && zcat /tmp/s.gz > /tmp/s.dat');
    const t = execSync(`head -n ${process.env.HEAD || 60} /tmp/s.dat; echo ...; tail -n ${process.env.TAIL || 20} /tmp/s.dat`, { maxBuffer: 64 << 20 }).toString();
    for (const l of t.split('\n')) console.log('S ' + l.slice(0, 600));
  } catch (e) { console.log('S errore ' + e.message.slice(0, 100)); }
}

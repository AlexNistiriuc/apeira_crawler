// Sola lettura: scarica uno o più PDF pubblici (ARG = URL separati da spazio) e ne stampa il testo (righe "T ").
import { execSync } from 'node:child_process';
try { execSync('which pdftotext', { stdio: 'ignore' }); } catch { execSync('sudo apt-get install -y -qq poppler-utils >/dev/null 2>&1'); }
for (const [i, url] of String(process.env.ARG || '').split(/\s+/).filter(Boolean).entries()) {
  if (!/^https:\/\/[^\s'"]+$/.test(url)) { console.log('T URL non valido'); continue; }
  try {
    execSync(`curl -sL --max-time 120 -A "Mozilla/5.0" -o /tmp/f${i}.pdf '${url}'`);
    const t = execSync(`pdftotext -layout /tmp/f${i}.pdf -`, { maxBuffer: 64 << 20 }).toString();
    console.log(`T ===== ${url}`);
    for (const l of t.split('\n')) if (l.trim()) console.log('T ' + l.replace(/\s+$/, ''));
  } catch (e) { console.log('T errore ' + url + ' ' + e.message.slice(0, 100)); }
}

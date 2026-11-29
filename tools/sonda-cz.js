// Sola lettura: prova il file open data del registro ceco (justice.cz). Stampa quante società sono iscritte dal 2025
// e un esempio recente con i pezzi che parlano di persone e date di nascita (righe "S ").
import { execSync } from 'node:child_process';
const court = process.env.ARG || 'ostrava';
execSync(`curl -sL --max-time 300 -o /tmp/cz.gz 'https://dataor.justice.cz/api/file/sro-actual-${court}-2026.csv.gz'`);
const rows = execSync(`zcat /tmp/cz.gz | awk -F'","' '{d=$NF; gsub(/"/,"",d); if (d>="2025-01-01") print}'`, { maxBuffer: 1 << 30 }).toString().split('\n').filter(Boolean);
console.log('S iscritte dal 2025', rows.length);
const ex = rows.find(r => /narozen/i.test(r)) || rows[0] || '';
console.log('S ' + ex.slice(0, 300));
for (const m of ex.matchAll(/.{0,250}narozen.{0,250}/gi)) console.log('S >> ' + m[0]);
for (const m of ex.matchAll(/.{0,40}(STATUTARNI|CLEN|SPOLECNIK|PREDMET).{0,300}/g)) console.log('S :: ' + m[0].slice(0, 340));

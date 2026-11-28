// Prova senza scrivere: società UK recenti con un amministratore giovane, sito indovinato dal nome.
import { ukSearch, ukPeople } from '../src/lib/registry.js';
import { guessSite } from '../src/lib/guess-site.js';
import { anyYoung, monthWindows } from '../src/crawlers/registri/index.js';
const sics = (process.env.ARG || '72190,26110,30300').split(',');
let tot = 0, young = 0, hit = 0;
for (const [da, a] of monthWindows('2025-01-01').slice(0, 2)) for (const sic of sics) {
  const { items } = await ukSearch(sic, da, 0, 30, a);
  for (const r of items) {
    tot++;
    const p = await ukPeople(r.numero);
    if (!anyYoung(p)) continue;
    young++;
    const t = Date.now();
    const g = await guessSite(r.nome, 'UK');
    if (g) hit++;
    console.log(`P ${sic} ${r.costituita} ${r.nome} -> ${g || '-'} (${Math.round((Date.now() - t) / 1000)}s)`);
  }
}
console.log(`P totale ${tot} giovani ${young} siti ${hit}`);

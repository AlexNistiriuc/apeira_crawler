// Trova il sito di una società dal solo nome, senza ricerche a pagamento (28 nov 2026).
// Prova pochi domini plausibili (nome attaccato, col trattino, prime parole) sui domini di primo livello
// del paese e accetta solo una home che nomina la società e non è un dominio parcheggiato o in vendita.
import { getRaw } from './http.js';
import { normName } from './registry.js';
import { bad } from './url.js';

const TLD = {
  UK: ['co.uk', 'com', 'ai', 'io', 'tech', 'uk', 'co', 'bio'],
  NO: ['no', 'com', 'ai', 'io', 'tech', 'co'],
  FR: ['fr', 'com', 'ai', 'io', 'tech', 'eu', 'co', 'bio'],
  CZ: ['cz', 'com', 'ai', 'io', 'eu'],
  LV: ['lv', 'com', 'ai', 'io', 'eu'],
  FI: ['fi', 'com', 'ai', 'io'],
  BE: ['be', 'com', 'ai', 'io', 'eu'],
  PL: ['pl', 'com', 'ai', 'io', 'tech', 'eu'],
  EE: ['ee', 'com', 'ai', 'io', 'eu'],
  SK: ['sk', 'com', 'ai', 'io', 'eu'],
  DK: ['dk', 'com', 'ai', 'io', 'eu'],
  SE: ['se', 'com', 'ai', 'io', 'eu'],
  DE: ['de', 'com', 'ai', 'io', 'eu', 'tech'],
  AT: ['at', 'com', 'ai', 'io', 'eu'],
  CH: ['ch', 'com', 'ai', 'io', 'swiss'],
  NL: ['nl', 'com', 'ai', 'io', 'eu', 'tech'],
  ES: ['es', 'com', 'ai', 'io', 'eu'],
  PT: ['pt', 'com', 'ai', 'io', 'eu'],
  IE: ['ie', 'com', 'ai', 'io', 'eu'],
  HU: ['hu', 'com', 'ai', 'io', 'eu'],
  RO: ['ro', 'com', 'ai', 'io', 'eu'],
  LT: ['lt', 'com', 'ai', 'io', 'eu'],
  SI: ['si', 'com', 'ai', 'io', 'eu'],
  HR: ['hr', 'com', 'ai', 'io', 'eu'],
};
const GENERIC = /^(the|and|of|uk|gb|ltd|limited|company|co|services?|holdings?|group|global|international|enterprises?|ventures?|trading|consult\w*|solutions?)$/;
const PARKED = /domain (is )?for sale|buy this domain|this domain (name )?(may be|is) for sale|parked (free|domain)|sedo|dan\.com|afternic|hugedomains|godaddy\.com\/domainsearch|domain has expired|website coming soon from|future home of|default web site page|apache2 (ubuntu|debian) default|welcome to nginx|index of \//i;

/** Domini candidati dal nome (al massimo `max`), dal più probabile. */
export function domainCandidates(name, paese = 'UK', max = 22) {
  const words = normName(name).split(' ').filter(w => w && !GENERIC.test(w));
  if (!words.length) return [];
  const stems = [];
  const add = s => { if (s && s.length >= 4 && s.length <= 40 && !stems.includes(s)) stems.push(s); };
  add(words.join(''));
  if (words.length > 1) add(words.join('-'));
  if (words.length > 2) add(words.slice(0, 2).join(''));
  if (words.length > 1 && words[0].length >= 5) add(words[0]);
  // senza la parola di settore in coda ("orbital forge robotics" -> orbitalforge) e con hq ("qubitworkshq")
  const tail = /^(technolog\w*|tech|robotics?|systems?|labs?|bio|therapeutics|energy|aerospace|space|quantum|ai|industries|innovations?|dynamics|sciences?|materials)$/;
  if (words.length > 1 && tail.test(words[words.length - 1])) add(words.slice(0, -1).join(''));
  add(words.join('') + 'hq');
  const tlds = TLD[paese] || ['com', 'eu', 'ai', 'io'];
  // prima i tre domini più probabili per ogni forma del nome, poi il resto
  const out = [];
  for (const [lo, hi] of [[0, 3], [3, tlds.length]]) for (const s of stems) for (const t of tlds.slice(lo, hi)) { const d = `${s}.${t}`; if (!bad(d)) out.push(d); }
  return out.slice(0, max);
}

/** La home nomina la società: tutte le parole distintive (o la forma attaccata) nel testo o nel titolo. */
export function pageMatches(name, html) {
  const text = normName(String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).slice(0, 60000);
  if (!text || PARKED.test(html)) return false;
  const words = normName(name).split(' ').filter(w => w && !GENERIC.test(w));
  if (!words.length) return false;
  const glued = text.replace(/ /g, '');
  return words.every(w => text.includes(w)) || glued.includes(words.join(''));
}

/**
 * Prova i domini candidati, qualcuno in parallelo, e restituisce il primo che risponde con una home della società.
 * @returns {Promise<string>} dominio o ''
 */
export async function guessSite(name, paese, { get = getRaw, max = 22, parallel = 6, ms = 7000 } = {}) {
  const cands = domainCandidates(name, paese, max);
  for (let i = 0; i < cands.length; i += parallel) {
    const batch = cands.slice(i, i + parallel);
    const res = await Promise.all(batch.map(async d => {
      const r = await get(`https://${d}/`, ms);
      if (r.status !== 200 || !r.text) return '';
      // un redirect verso un altro dominio va bene solo se la pagina finale nomina comunque la società
      return pageMatches(name, r.text) ? d : '';
    }));
    const hit = res.find(Boolean);
    if (hit) return hit;
  }
  return '';
}

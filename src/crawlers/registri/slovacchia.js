// Slovacchia (30 nov 2026): RPO (api.statistics.sk, aperto) per cercare società nuove per parola nel nome,
// e l'estratto dell'Obchodný register (orsr.sk, pubblico) per le date di nascita di konatelia e soci.
const UA = { 'user-agent': 'Mozilla/5.0 (apeira-crawler)', accept: 'application/json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function slovakSearch(parola, from) {
  const u = `https://api.statistics.sk/rpo/v1/search?fullName=${encodeURIComponent(parola)}&establishmentAfter=${from}`;
  for (let t = 0; t < 3; t++) {
    const r = await fetch(u, { headers: UA });
    if (r.status === 504 || r.status === 429) { await sleep(3000); continue; }
    if (!r.ok) return [];
    const j = await r.json();
    return (j.results || []).filter(x => (x.establishment || '') >= from && !(x.terminatedOn)).map(x => ({
      paese: 'SK', numero: x.identifiers?.[x.identifiers.length - 1]?.value,
      nome: x.fullNames?.[x.fullNames.length - 1]?.value || '', costituita: x.establishment,
      registro_ok: (x.sourceRegister?.value?.code === '1'),
    })).filter(x => x.numero && x.registro_ok);
  }
  return [];
}

function decode(buf) { try { return new TextDecoder('windows-1250').decode(buf); } catch { return Buffer.from(buf).toString('latin1'); } }
const txt = h => h.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

export async function slovakPeople(ico) {
  const h1 = decode(await (await fetch(`https://www.orsr.sk/hladaj_ico.asp?ICO=${ico}&SID=0`, { headers: { 'user-agent': UA['user-agent'] } })).arrayBuffer());
  const m = h1.match(/vypis\.asp\?ID=(\d+)&amp;SID=(\d+)&amp;P=0/);
  if (!m) return [];
  await sleep(400);
  const h2 = decode(await (await fetch(`https://www.orsr.sk/vypis.asp?ID=${m[1]}&SID=${m[2]}&P=0`, { headers: { 'user-agent': UA['user-agent'] } })).arrayBuffer());
  const t = txt(h2);
  // sezioni con persone: Spoločníci, Štatutárny orgán (konatelia); ogni persona ha "Dátum narodenia : dd.mm.yyyy"
  const out = [], seen = new Set(), oggi = new Date();
  const re = /((?:Ing\.|Mgr\.|Bc\.|MUDr\.|RNDr\.|PhDr\.|JUDr\.|doc\.|prof\.|PhD\.|,|\s)*[A-ZÁČĎÉÍĽĹŇÓÔŔŠŤÚÝŽ][\p{L}.\- ]{2,60}?)\s+(?:[^]{0,160}?)Dátum narodenia\s*:\s*(\d{2})\.(\d{2})\.(\d{4})/gu;
  let x;
  while ((x = re.exec(t))) {
    const nome = x[1].replace(/\s+/g, ' ').trim().split(' ').slice(-4).join(' ');
    const nato = new Date(`${x[4]}-${x[3]}-${x[2]}`);
    let eta = oggi.getFullYear() - nato.getFullYear(); if (oggi < new Date(oggi.getFullYear(), nato.getMonth(), nato.getDate())) eta--;
    const k = nome + x[4]; if (seen.has(k)) continue; seen.add(k);
    out.push({ nome, ruolo: 'konateľ/spoločník', min: eta, max: eta });
  }
  return out;
}

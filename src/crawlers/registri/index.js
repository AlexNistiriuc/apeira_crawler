// Scoperta da registro: parte dalle società, non dagli hub. Registri con data di nascita degli amministratori
// (Norvegia e Francia sempre, Regno Unito con COMPANIES_HOUSE_KEY), per codice di attività e costituite di recente.
// Una società entra in db_candidati (stato da_ricontrollare, così il crawler startup ne legge il sito) solo se:
//  - almeno un amministratore con data di nascita ha meno di 35 anni (dal 24 nov 2026; prima servivano tutti);
//  - ha un sito: dal registro o, se manca, da una ricerca (al massimo ricerche_sito_per_giro a giro).
// registro ed eta_verificate si scrivono subito: il criterio severo li legge come età verificate.
// Uso: npm run registri        (DRY=1 non scrive nel foglio, stampa solo)
import { readFileSync, appendFileSync } from 'node:fs';
import { read, upsert, logRun, TABS } from '../../lib/sheet.js';
import { now } from '../../lib/config.js';
import { CRITERIA as C } from '../../lib/config.js';
import { reg, host, bad } from '../../lib/url.js';
import { norwaySearch, norwayPeople, ukSearch, ukPeople, franceSearch, francePeople, finlandSearch, normName, registryStats } from '../../lib/registry.js';
import { latviaCompanies } from './lettonia.js';
import { belgiumCompanies } from './belgio.js';
import { polandScan } from './polonia.js';
import { czechCompanies, TRIBUNALI } from './cechia.js';
import { slovakSearch, slovakPeople } from './slovacchia.js';
import { franceScan } from './francia.js';
import { webSearch, searchEnabled, searchLog } from '../../lib/search.js';
import { sleep } from '../../lib/http.js';
import { guessSite } from '../../lib/guess-site.js';
import { registrationDate } from '../../signals/age.js';

const CFG = JSON.parse(readFileSync(new URL('../../../config/registri.json', import.meta.url), 'utf8'));

/** Finestre mensili [da, a] dalla più recente fino alla data indicata (YYYY-MM-DD). */
export function monthWindows(from, today = new Date()) {
  const out = [], start = new Date(from + 'T00:00:00Z');
  let y = today.getUTCFullYear(), m = today.getUTCMonth();
  const iso = d => d.toISOString().slice(0, 10);
  while (true) {
    const a = new Date(Date.UTC(y, m, 1)), b = new Date(Date.UTC(y, m + 1, 0));
    if (b < start) break;
    out.push([iso(a < start ? start : a), iso(b)]);
    if (--m < 0) { m = 11; y--; }
  }
  return out;
}

/** Dominio del sito dal campo del registro ("www.x.no", "https://x.no/"). */
export function siteDomain(s) {
  const t = String(s || '').trim(); if (!t) return '';
  const h = host(/^https?:\/\//i.test(t) ? t : 'https://' + t);
  return h && !bad(h) ? reg(h) : '';
}

/** Tutti giovani: almeno una persona con età nota e nessuna oltre il limite. */
export const anyYoung = persone => persone.some(p => p.max != null && p.max <= C.max_founder_age);
export const allYoung = anyYoung;   // nome vecchio, stesso significato nuovo

/** Il sito trovato con una ricerca è della società se il dominio contiene una parola distintiva del nome. */
export function siteFromResults(name, results) {
  const words = normName(name).split(' ').filter(w => w.length >= 4 && !/^(technolog|systems?|labs?|industries|solutions?|group|holding|research|international)/.test(w));
  if (!words.length) return '';
  for (const r of results || []) {
    const h = host(r.url); if (!h || bad(h) || /linkedin|facebook|crunchbase|companieshouse|company-information|find-and-update|endole|opencorporates|dnb\.com|proff|brreg|purehelp|bizstats|zoominfo|pitchbook|tracxn/i.test(h)) continue;
    const d = reg(h).split('.')[0].replace(/-/g, '');
    if (words.some(w => d.includes(w))) return reg(h);
  }
  return '';
}

export async function run({ log = console.log, dry = process.env.DRY === '1' } = {}) {
  const startedAt = now();
  const st = { societa_lette: 0, giovani: 0, con_sito: 0, siti_da_ricerca: 0, nuove_in_coda: 0, gia_note: 0, ricerche_sito: 0, per_codice: {} };
  const known = new Set(dry ? [] : (await read(TABS.cand, { columns: ['dominio'] })).map(r => r.dominio));
  // ogni società letta si segna in db_scoperta (tipo registro), giovane o no, con o senza sito: non si rilegge
  // e soprattutto non si ripaga la ricerca del sito al giro dopo
  // livello 'registro' senza esito = letta prima del 28 nov 2026 (quando senza crediti non si cercava il sito):
  // quelle si ripassano una volta per provare a indovinare il sito dal nome, gratis
  const regRows = dry ? [] : (await read('db_scoperta', { columns: ['query', 'tipo', 'livello'] })).filter(r => r.tipo === 'registro');
  const indovina = CFG.indovina_sito !== false && process.env.INDOVINA_SITO !== '0';
  const seenReg = new Set(regRows.filter(r => !(indovina && r.livello === 'registro' && /^registro (UK|NO|FR) /.test(r.query))).map(r => r.query));
  st.da_ripassare = regRows.length - seenReg.size;
  const key = r => `registro ${r.paese} ${r.numero}`;
  const out = [], seenRows = [];
  let budget = CFG.max_societa_per_giro;
  // tempo massimo interno (il passo del workflow viene ucciso a 15 minuti e allora non si scrive niente):
  // a scadenza si smette di leggere e si scrive quello che c'è
  const t0 = Date.now(), maxMs = (Number(process.env.REGISTRI_MINUTI) || CFG.minuti_massimi || 11) * 60000;
  const late = (margine = 0) => Date.now() - t0 > maxMs - margine;
  const quota = CFG.quota_per_paese || {};
  const usate = {}, cercate = {};
  const quotaOk = paese => (usate[paese] || 0) < (quota[paese]?.societa ?? Infinity);

  // restituisce true solo se ha chiamato il registro (serve per la pausa tra una chiamata e l'altra)
  async function consider(r, people, codice, { senzaEta = false, ignoraBudget = false } = {}) {
    if (late()) { st.fermato_per_tempo = true; return false; }
    if (seenReg.has(key(r))) return false;
    if (!ignoraBudget && !quotaOk(r.paese)) return false;
    st.societa_lette++; if (!ignoraBudget) budget--; usate[r.paese] = (usate[r.paese] || 0) + 1;
    seenReg.add(key(r));
    const mark = esito => { seenRows.push({ query: key(r), tipo: 'registro', settore: codice, luogo: r.paese, livello: 'registro: ' + esito, usata_il: now().slice(0, 10), risultati: 1, hub_nuovi: esito === 'in coda' ? 1 : 0, hub_utili: 0 }); return true; };
    const persone = senzaEta ? [] : await people(r.numero);
    if (!senzaEta && !anyYoung(persone)) return mark(persone.length ? 'amministratori tutti 35+' : 'senza età');
    if (!senzaEta) st.giovani++;
    let dom = siteDomain(r.sito);
    // registri senza età (Finlandia): niente ricerca del sito, si prende solo quello scritto nel registro
    if (!dom && !senzaEta && searchEnabled() && st.ricerche_sito < CFG.ricerche_sito_per_giro && (cercate[r.paese] || 0) < (quota[r.paese]?.ricerche_sito ?? Infinity)) {
      st.ricerche_sito++; cercate[r.paese] = (cercate[r.paese] || 0) + 1;
      const paese = { UK: 'UK', NO: 'Norway', FR: 'France', LV: 'Latvia', FI: 'Finland' }[r.paese] || '';
      dom = siteFromResults(r.nome, await webSearch(`"${r.nome.replace(/\b(ltd|limited|as|sas|sasu|sarl)\b\.?/gi, '').trim()}" ${paese}`, { count: 5 }));
      if (dom) st.siti_da_ricerca++;
    }
    // senza crediti (o se la ricerca non l'ha trovato): si prova a indovinare il dominio dal nome, gratis
    let indovinato = false;
    if (!dom && !senzaEta && indovina && !late(60000)) {
      st.siti_provati = (st.siti_provati || 0) + 1;
      const g = await guessSite(r.nome, r.paese);
      if (g) {
        // un dominio registrato molto prima della società è di qualcun altro con lo stesso nome
        const anno = Number(String(r.costituita).slice(0, 4));
        const rd = await registrationDate(g).catch(() => null);
        if (rd && rd !== 'n/a' && anno && Number(rd.slice(0, 4)) < anno - 3) st.siti_indovinati_vecchi = (st.siti_indovinati_vecchi || 0) + 1;
        else { dom = g; indovinato = true; st.siti_indovinati = (st.siti_indovinati || 0) + 1; }
      }
    }
    if (!dom) return mark('senza sito');
    st.con_sito++;
    if (known.has(dom)) { st.gia_note++; return mark('già nota'); }
    known.add(dom); mark('in coda');
    const fonte = `registro imprese ${r.paese}`;
    const registro = { paese: r.paese, numero: r.numero, nome: r.nome, costituita: r.costituita, aumenti_capitale: [], persone: persone.map(p => ({ nome: p.nome, ruolo: p.ruolo, min: p.min, max: p.max })), url: r.url || (r.paese === 'UK' ? `https://find-and-update.company-information.service.gov.uk/company/${r.numero}` : '') };
    out.push({
      dominio: dom, nome: r.nome, sito: `https://${dom}/`, hub_origine: `registro ${r.paese} codice ${codice}`, primo_visto: now(), ultimo_check: now(),
      stato_crawler: 'da_ricontrollare', motivo: `dal registro ${r.paese}: costituita ${r.costituita}` + (indovinato ? ', sito indovinato dal nome (controllare che sia la stessa società)' : '') + (senzaEta ? ', età non nel registro' : `, almeno un amministratore sotto ${C.max_founder_age + 1} anni`),
      founder_nomi: persone.map(p => p.nome).join(', '),
      ...(r.email && !/@(gmail|outlook|hotmail|wp|onet|o2|interia|yahoo)\./.test(r.email) ? { email: r.email } : {}),
      registro: JSON.stringify(registro),
      ...(senzaEta ? {} : { eta_verificate: JSON.stringify(persone.map(p => ({ nome: p.nome, ruolo: p.ruolo, min: p.min, max: p.max, fonte, url: registro.url }))) }),
    });
    st.nuove_in_coda++;
    st.per_codice[codice] = (st.per_codice[codice] || 0) + 1;
    return true;
    log(`in coda ${dom}${indovinato ? ' (indovinato)' : ''} (${r.nome}, ${r.paese}, ${r.costituita}, età ${persone.map(p => p.max).join('/')})`);
  }

  // per parola nel nome (28 nov 2026): molte startup deep tech si registrano con codici generici (software, consulenza)
  // ma hanno la tecnologia nel nome; gli agenti ci hanno trovato diversi Alto. Gratis. Al massimo metà della quota UK,
  // e ogni giro parte da una parola diversa così in poche ore si passano tutte
  // REGISTRI_PARTE=nomi: solo la ricerca per parola nel nome (giro dedicato, quota piena); =codici: tutto tranne quella
  const parte = process.env.REGISTRI_PARTE || '';
  const parole = (parte === '' || parte === 'nomi') ? [...(CFG.parole_nome || []), ...(CFG.parole_nome_2 || []), ...(CFG.parole_nome_3 || []).map(w => `${w}#sic`)] : [];
  if (parole.length) parole.sort((a, b) => (b.endsWith('#sic') ? 1 : 0) - (a.endsWith('#sic') ? 1 : 0));
  const giro = Math.floor(Date.now() / 900000);
  const ruota = arr => arr.map((_, i) => arr[(i + giro) % arr.length]);
  const metaUK = parte === 'nomi' ? (quota.UK?.societa ?? 100) : Math.floor((quota.UK?.societa ?? 100) / 2);
  // 30 nov 2026: la ricerca per nome UK va mese per mese (prima si fermava a 500 risultati per parola) e ricorda le coppie
  // parola-mese già finite, tranne il mese in corso: così le parole nuove o comuni si passano tutte, una volta sola
  const meseCorrente = new Date().toISOString().slice(0, 7);
  // niente rotazione: le coppie finite si saltano subito, e le parole con codici tecnici (le più nuove) vanno per prime
  if (process.env.COMPANIES_HOUSE_KEY && parole.length) for (const w of parole) {
    if (budget <= 0 || late() || (usate.UK || 0) >= metaUK) break;
    for (const [da, a] of monthWindows(CFG.costituite_dal)) {
      if (budget <= 0 || late() || (usate.UK || 0) >= metaUK) break;
      const conSic = w.endsWith('#sic'); const parola = w.replace(/#sic$/, ''); const sicW = conSic ? (CFG.parole_nome_3_sic || '') : '';
      const k = `registro UK nome ${parola}${conSic ? ' sic' : ''} ${da.slice(0, 7)}`;
      if (seenReg.has(k)) continue;
      let finito = true;
      for (let p = 0; p < 20; p++) {
        if (budget <= 0 || late() || (usate.UK || 0) >= metaUK) { finito = false; break; }
        const { items, pagine } = await ukSearch(sicW, da, p * 100, 100, a, parola);
        await sleep(120);
        for (const r of items) { if (budget <= 0 || (usate.UK || 0) >= metaUK) { finito = false; break; } if (await consider(r, ukPeople, `nome "${parola}"${conSic ? ' + SIC tecnici' : ''}`)) await sleep(300); }
        if (p + 1 >= pagine) break;
      }
      if (finito && da.slice(0, 7) !== meseCorrente) { seenReg.add(k); seenRows.push({ query: k, tipo: 'registro', settore: 'UK', luogo: 'UK', livello: 'registro', usata_il: now().slice(0, 10), risultati: 0, hub_nuovi: 0, hub_utili: 0 }); }
    }
  }
  for (const w of ruota(parole.filter(x => !x.endsWith('#sic')))) for (let p = 0; p < 3 && budget > 0 && !late() && (usate.NO || 0) < (parte === 'nomi' ? (quota.NO?.societa ?? 60) : Math.floor((quota.NO?.societa ?? 60) / 2)); p++) {
    const { items, pagine } = await norwaySearch('', CFG.costituite_dal, p, 100, w);
    for (const r of items) { if (budget <= 0) break; if (await consider(r, norwayPeople, `nome "${w}"`)) await sleep(150); }
    if (p + 1 >= pagine) break;
  }

  // Polonia (29 nov 2026): KRS numerato in sequenza, a blocchi di 200 dal più recente; età dalla prima cifra del PESEL
  if (parte === 'pl' || (parte === '' && CFG.polonia_attiva)) {
    const vPL = CFG.polonia_versione > 1 ? ` v${CFG.polonia_versione}` : '';
    const done = new Set(regRows.map(r => r.query).filter(q => q.startsWith(`registro PL${vPL} blocco `) && /\d+$/.test(q)).map(q => Number(q.split(' ').pop())));
    const codici = new Set(CFG.polonia_pkd || ['20', '21', '26', '27', '28', '29', '30', '72']);
    const nomeRe = new RegExp(`\\b(${(CFG.parole_nome || []).join('|')})`, 'i');
    const nomeRe2 = new RegExp(`\\b(${[...(CFG.parole_nome || []), ...(CFG.parole_nome_2 || [])].join('|')})`, 'i');
    const deep = r => codici.has(String(r.pkd).split('.')[0]) || [...codici].some(c => c.includes('.') && r.pkd.startsWith(c)) || nomeRe2.test(r.nome);
    st.polonia = await polandScan({
      from: CFG.costituite_dal, doneBlocks: done, deep, late: () => late(60000),
      onItem: async r => { await consider(r, async () => r.persone, `PL PKD ${r.pkd}`, { ignoraBudget: true }); },
      onBlock: async b => { seenRows.push({ query: `registro PL${vPL} blocco ${b}`, tipo: 'registro', settore: 'PL', luogo: 'PL', livello: 'registro', usata_il: now().slice(0, 10), risultati: 200, hub_nuovi: 0, hub_utili: 0 }); },
    });
  }

  // Repubblica Ceca (29 nov 2026): open data justice.cz per tribunale, date di nascita complete di soci e organi
  // 30 nov 2026: giro dedicato Regno Unito per codice SIC tecnico, mese per mese, ricordando le coppie codice-mese finite
  // (il giro "codici" ripartiva ogni volta dal mese più recente e si fermava a metà quota). Quota piena del giro al Regno Unito.
  if (parte === 'uksic' && process.env.COMPANIES_HOUSE_KEY) {
    quota.UK = { ...(quota.UK || {}), societa: CFG.max_societa_per_giro };
    const meseOra = new Date().toISOString().slice(0, 7);
    st.uksic_coppie = 0;
    for (const [da, a] of monthWindows(CFG.costituite_dal)) {
      if (budget <= 0 || late() || !quotaOk('UK')) break;
      for (const sic of CFG.uk_sic) {
        if (budget <= 0 || late() || !quotaOk('UK')) break;
        const k = `registro UK sic ${sic} ${da.slice(0, 7)}`;
        if (seenReg.has(k)) continue;
        let finito = true;
        for (let p = 0; p < 50; p++) {
          if (budget <= 0 || late() || !quotaOk('UK')) { finito = false; break; }
          const { items, pagine } = await ukSearch(sic, da, p * 100, 100, a);
          await sleep(120);
          for (const r of items) { if (budget <= 0 || late() || !quotaOk('UK')) { finito = false; break; } if (await consider(r, ukPeople, `SIC ${sic}`)) await sleep(300); }
          if (!finito || p + 1 >= pagine) break;
        }
        if (finito && da.slice(0, 7) !== meseOra) { st.uksic_coppie++; seenReg.add(k); seenRows.push({ query: k, tipo: 'registro', settore: 'UK', luogo: 'UK', livello: 'registro', usata_il: now().slice(0, 10), risultati: 0, hub_nuovi: 0, hub_utili: 0 }); }
      }
    }
  }
  // 30 nov 2026: Slovacchia, RPO per parola nel nome (società dal 2025) e date di nascita dall'estratto ORSR. Gratis.
  if (parte === 'sk' || parte === 'sk2') {
    quota.SK = { ...(quota.SK || {}), societa: CFG.max_societa_per_giro };
    st.slovacchia_parole = 0;
    const skParole = [...(CFG.slovacchia_parole || []), ...(CFG.parole_nome || [])];
    // sk2 gira in parallelo a sk partendo dal fondo della lista
    for (const w of (parte === 'sk2' ? skParole.reverse() : skParole)) {
      if (budget <= 0 || late()) { st.fermato_per_tempo = true; break; }
      const k = `registro SK v2 nome ${w}`;
      if (seenReg.has(k)) continue;
      const items = await slovakSearch(w, CFG.costituite_dal);
      if (items === null) { st.slovacchia_errori = (st.slovacchia_errori || 0) + 1; st.fermato_per_tempo = true; await new Promise(z => setTimeout(z, 5000)); continue; }
      let finito = true;
      for (const r of items) { if (budget <= 0 || late()) { finito = false; st.fermato_per_tempo = true; break; } if (await consider(r, slovakPeople, `SK nome "${w}"`)) await new Promise(z => setTimeout(z, 600)); }
      if (finito) { st.slovacchia_parole++; seenReg.add(k); seenRows.push({ query: k, tipo: 'registro', settore: 'SK', luogo: 'SK', livello: 'registro', usata_il: now().slice(0, 10), risultati: items.length, hub_nuovi: 0, hub_utili: 0 }); }
      await new Promise(z => setTimeout(z, 800));
    }
  }
  if (parte === 'cz') {
    const nomeRe = new RegExp(`\\b(${(CFG.parole_nome || []).join('|')})`, 'i');
    const attRe = new RegExp(CFG.cechia_attivita || 'výzkum a vývoj v oblasti přírodních|elektronick|optick|biotechnolog|laser|kvantov|robot|kosmick|letadel|léčiv|polovodi|zdravotnick(ých|é) prostředk|chemick', 'i');
    const giro = Math.floor(Date.now() / 900000);
    const corti = TRIBUNALI.map((_, i) => TRIBUNALI[(i + giro) % TRIBUNALI.length]);
    st.cechia = {};
    for (const court of corti) for (const forma of ['sro', 'as']) {
      if (late(2 * 60000)) break;
      let items = [];
      try { items = czechCompanies(court, CFG.costituite_dal, forma); } catch (e) { st.cechia[`${court} ${forma}`] = 'errore ' + e.message.slice(0, 80); continue; }
      const deep = items.filter(r => nomeRe.test(r.nome) || attRe.test(r.attivita));
      st.cechia[`${court} ${forma}`] = { righe: items.righe, iscritte: items.length, deep: deep.length, ...(items.esempio ? { esempio: items.esempio } : {}) };
      for (const r of deep) { if (late(60000)) { st.cechia_interrotta = true; break; } if (await consider(r, async () => r.persone, `CZ ${forma} ${court}`, { ignoraBudget: true })) st.cechia_lette = (st.cechia_lette || 0) + 1; }
    }
  }

  // Francia (30 nov 2026): scansione per codice NAF di recherche-entreprises, anno e mese di nascita dei dirigenti
  if (parte === 'fr') {
    const { items, st: s2 } = await franceScan({ from: CFG.costituite_dal, late: () => late(4 * 60000), log: () => {} });
    st.francia = { codici: s2, create: items.length };
    const giovani = items.filter(r => r.persone.some(p => p.max != null && p.max <= 34));
    st.francia.con_giovane = giovani.length;
    for (const r of giovani) { if (late(60000)) { st.francia_interrotta = true; break; } if (await consider(r, async () => r.persone, `FR NAF ${r.attivita.split(' ')[0]}`, { ignoraBudget: true })) st.francia_lette = (st.francia_lette || 0) + 1; }
  }

  if (parte === '' || parte === 'codici') {
  // Norvegia: API aperta
  for (const nace of CFG.norvegia_nace) for (let p = 0; p < CFG.pagine_per_codice && budget > 0 && !late() && quotaOk('NO'); p++) {
    const { items, pagine } = await norwaySearch(nace, CFG.costituite_dal, p);
    for (const r of items) { if (budget <= 0) break; if (await consider(r, norwayPeople, `NACE ${nace}`)) await sleep(150); }
    if (p + 1 >= pagine) break;
  }
  // Regno Unito: solo con la chiave di Companies House
  // a finestre di un mese, dalla più recente: la ricerca avanzata non va oltre i primi risultati per codice
  if (process.env.COMPANIES_HOUSE_KEY) for (const [da, a] of monthWindows(CFG.costituite_dal)) for (const sic of CFG.uk_sic) for (let p = 0; p < CFG.pagine_per_codice && budget > 0 && !late() && quotaOk('UK'); p++) {
    const { items, pagine } = await ukSearch(sic, da, p * 100, 100, a);
    await sleep(120);
    for (const r of items) { if (budget <= 0) break; if (await consider(r, ukPeople, `SIC ${sic}`)) await sleep(300); }
    if (p + 1 >= pagine) break;
  } else st.uk = 'saltato: manca COMPANIES_HOUSE_KEY';
  // Francia: creazioni nel BODACC per parola dell'attività, età dei dirigenti dal registro (anno e mese)
  for (const kw of CFG.francia_parole || []) for (let p = 0; p < CFG.pagine_per_codice && budget > 0 && !late() && quotaOk('FR'); p++) {
    const { items, pagine } = await franceSearch(kw, CFG.costituite_dal, p * 100);
    for (const r of items) {
      if (budget <= 0) break;
      if (CFG.francia_escludi && new RegExp(CFG.francia_escludi, 'i').test(`${r.nome} ${r.attivita}`)) continue;
      if (await consider(r, francePeople, `FR "${kw}"`)) await sleep(250);
    }
    if (p + 1 >= pagine) break;
  }

  // Finlandia: registro senza età; entrano solo le società con il sito scritto nel registro
  for (const code of CFG.finlandia_codici || []) for (let p = 1; p <= CFG.pagine_per_codice && budget > 0 && !late() && quotaOk('FI'); p++) {
    const { items, pagine } = await finlandSearch(code, CFG.costituite_dal, p);
    for (const r of items) { if (budget <= 0) break; if (!r.sito) continue; await consider(r, null, `FI ${code}`, { senzaEta: true }); }
    if (p >= pagine) break;
  }
  // Lettonia: due file grandi (circa 170 MB), una volta al giorno; età dal codice personale, nome deep tech
  const lvKey = `registro LV giorno ${now().slice(0, 10)}`;
  if (CFG.lettonia_parole_nome && !seenReg.has(lvKey) && budget > 0 && !late(5 * 60000)) {
    const list = await latviaCompanies(CFG.costituite_dal, new RegExp(CFG.lettonia_parole_nome, 'i'));
    st.lettonia_societa = list.length;
    for (const r of list) { if (budget <= 0) break; const persone = r.persone; await consider(r, async () => persone, 'LV nome'); }
    seenRows.push({ query: lvKey, tipo: 'registro', settore: 'LV', luogo: 'LV', livello: 'registro', usata_il: now().slice(0, 10), risultati: list.length, hub_nuovi: 0, hub_utili: 0 });
  }

  // Belgio: zip mensile dell'open data KBO (serve l'account), una volta al mese; niente età, solo imprese col sito
  const beKey = `registro BE mese ${now().slice(0, 7)}`;
  const beErr = `registro BE errore ${now().slice(0, 10)}`;   // dopo un errore si riprova il giorno dopo (niente login a raffica)
  if (process.env.KBO_USER && process.env.KBO_PASSWORD && !seenReg.has(beKey) && !seenReg.has(beErr) && !late(7 * 60000)) {
    try {
      const { items, file } = await belgiumCompanies({ from: CFG.costituite_dal, codes: CFG.belgio_nace || [] });
      st.belgio = { file, imprese: items.length, con_sito: items.filter(x => x.sito).length };
      for (const r of items) { if (!r.sito) continue; await consider(r, null, `BE ${r.attivita}`, { senzaEta: true, ignoraBudget: true }); }
      seenRows.push({ query: beKey, tipo: 'registro', settore: 'BE', luogo: 'BE', livello: 'registro', usata_il: now().slice(0, 10), risultati: items.length, hub_nuovi: 0, hub_utili: 0 });
    } catch (e) {
      st.belgio = 'errore: ' + e.message;
      seenRows.push({ query: beErr, tipo: 'registro', settore: 'BE', luogo: 'BE', livello: 'registro', usata_il: now().slice(0, 10), risultati: 0, hub_nuovi: 0, hub_utili: 0 });
    }
  }

  }
  st.minuti = Math.round((Date.now() - t0) / 6000) / 10;
  if (!dry && out.length) await upsert(TABS.cand, 'dominio', out);
  if (!dry && seenRows.length) await upsert('db_scoperta', 'query', seenRows);
  st.per_paese = { societa: usate, ricerche_sito: cercate };
  st.registri = { ...registryStats };
  Object.assign(st, searchLog());
  if (!dry) await logRun('scoperta da registro', startedAt, st);
  log(JSON.stringify(st));
  return st;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().then(st => { if (process.env.GITHUB_OUTPUT) { const parte = process.env.REGISTRI_PARTE || ''; const altro = parte === 'fr' ? !!(st.francia_lette || st.francia_interrotta) : parte === 'pl' ? (st.polonia?.restanti ?? 1) > 0 : parte === 'cz' ? !!(st.cechia_lette || st.cechia_interrotta) : (parte === 'sk' || parte === 'sk2') ? (!((st.slovacchia_errori || 0) > 0 && !(st.societa_lette || 0)) && ((st.slovacchia_parole || 0) > 0 || !!st.fermato_per_tempo)) : parte === 'uksic' ? ((st.societa_lette || 0) > 0 || (st.uksic_coppie || 0) > 0 || !!st.fermato_per_tempo) : parte === 'nomi' ? ((st.societa_lette || 0) > 0 || !!st.fermato_per_tempo || (st.registri?.uk || 0) > 100) : true; appendFileSync(process.env.GITHUB_OUTPUT, `nuove=${st.nuove_in_coda}\naltro=${altro}\n`); } process.exit(0); }).catch(e => { console.error(e); process.exit(1); });
}

// Francia: API Recherche d'entreprises (recherche-entreprises.api.gouv.fr), aperta e senza chiave (30 nov 2026).
// Non filtra per data di creazione, ma per codice NAF si possono scorrere tutte le società attive (fino a 10.000
// per codice, 25 per pagina, 7 richieste al secondo). Si tengono quelle create dalla data di partenza; i dirigenti
// persone fisiche hanno anno e mese di nascita.
import { sleep } from '../../lib/http.js';
import { frPeople } from '../../lib/registry.js';

export const NAF_DEEP = ['72.11Z', '72.19Z', '21.10Z', '21.20Z', '20.14Z', '20.59Z', '26.11Z', '26.12Z', '26.20Z', '26.30Z',
  '26.51A', '26.51B', '26.60Z', '26.70Z', '27.11Z', '27.12Z', '27.20Z', '27.90Z', '28.29B', '28.99B', '30.30Z', '30.40Z', '32.50A', '25.40Z'];

async function page(naf, n) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?activite_principale=${naf}&etat_administratif=A&per_page=25&page=${n}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.status === 429) { await sleep(3000 * (i + 1)); continue; }
      if (!r.ok) return null;
      return await r.json();
    } catch { await sleep(2000 * (i + 1)); }
  }
  return null;
}

// restituisce le società create da `from`, per codice; late() ferma la scansione
export async function franceScan({ from, codici = NAF_DEEP, late, log = () => {} }) {
  const out = [], st = {};
  for (const naf of codici) {
    if (late()) break;
    let n = 1, pages = 1, tot = 0, nuove = 0;
    while (n <= pages && n <= 400 && !late()) {
      const j = await page(naf, n); await sleep(160);
      if (!j) break;
      pages = j.total_pages || 0; tot = j.total_results || 0;
      for (const h of j.results || []) {
        if (!h.date_creation || h.date_creation < from) continue;
        nuove++;
        out.push({ paese: 'FR', numero: h.siren, nome: h.nom_complet || h.nom_raison_sociale || '', costituita: h.date_creation,
          attivita: `${naf} ${h.siege?.libelle_activite_principale || ''}`.trim(), sito: '', persone: frPeople(h),
          url: `https://annuaire-entreprises.data.gouv.fr/entreprise/${h.siren}` });
      }
      n++;
    }
    st[naf] = { totale: tot, pagine_lette: n - 1, nuove };
    log(`FR ${naf}: ${nuove} create dal ${from} su ${tot}`);
  }
  return { items: out, st };
}

# Apeira crawler

Scouting di startup deep tech europee appena nate (fondate nel 2025-2026, prima di un vero pre-seed) per la
hackerhouse Apeira. L'obiettivo è arrivare a 100 startup "Alto" al giorno.

Tutto gira in locale su un Mac, come agenti `launchd`. I crawler scrivono in un unico database (dal 14 dic 2026
il DB locale `tools/db-locale.js`, prima il Google Sheet `pool_founder_startup`), ognuno solo nelle sue colonne.
Il crawler non dà voti: scarta solo ciò che è certo e passa tutto il resto ai valutatori con le evidenze.

## Schema dei crawler

```mermaid
flowchart LR
  subgraph FONTI["Fonti"]
    DISC["discovery1..5<br/>ricerche web via Tor/Brave<br/>+ snowball da sito a sito"]
    PAESE["country-xx (21 paesi)<br/>discovery + startup<br/>per un solo paese"]
    HOURLY["hourly<br/>pipeline completa Francia"]
    ENRICH["enrich<br/>keyword nuove da hub<br/>e startup Alto/Medio"]
    REG["registri: uk, fr, norway,<br/>fi, cz, lt, lv, rs<br/>società dal 2025 con<br/>un amministratore giovane"]
    GHO["github-org<br/>organization GitHub<br/>create dal 2025 in Europa"]
    GHR["github<br/>repo deep tech dal 2024"]
  end

  ENRICH -- keyword --> DISC
  DISC --> HUB[("db_hub<br/>pool di startup")]
  PAESE --> HUB
  HOURLY --> HUB
  HUB --> START["crawler startup<br/>legge gli hub, trova i siti,<br/>controlla età, funding,<br/>settore, team, contatti"]
  PAESE --> START
  START --> CAND[("db_candidati<br/>candidati + evidenze")]
  REG --> CAND
  GHO --> CAND
  GHR --> CAND

  CAND <--> FOUND["founders<br/>registri imprese, notizie<br/>di round, età founder"]
  CAND <--> LI["linkedin<br/>sessione di Felix,<br/>tetto pagine al giorno"]
  CAND <--> RJS["ricontrollo-js<br/>siti morti fatti in JS"]

  CAND --> EU["classify<br/>euristico: scarta,<br/>non promuove mai"]
  EU --> VAL[("db_valutazioni<br/>esito, fit, voto")]
  CAND --> CL["Claude con la skill<br/>apeira-valutazione-startup"]
  CL --> VAL
  VAL --> VISTA["Startup trovate<br/>vista per l'outreach"]
  VISTA --> OUT["foglio Outreach<br/>HackerHouse Outbound"]
```

Servizi di supporto, sempre accesi:

```mermaid
flowchart LR
  CR["ogni crawler<br/>SHEET_SPOOL=1"] -- scritture --> SP["log/spool/*.jsonl"]
  SP --> W["writer<br/>unico scrittore"]
  W --> DB[("dblocale<br/>tools/db-locale.js<br/>127.0.0.1:8797")]
  W -- scartate e siti morti --> AR[("log/archivio/<br/>archivio.sqlite")]
  DB --> ST["log/db-locale/stato.json"]
  M["monitor (15 min)<br/>check (ogni ora)"] --> RP["log/monitor-report.md<br/>log/apeira.csv"]
  A["attribuzione (ogni ora)"] --> GR["grafo della provenienza<br/>fonte → query → startup"]
  D["dashboard<br/>127.0.0.1:8787"] -. avvia e ferma .-> CR
```

| modulo | cosa fa |
|---|---|
| `discovery1` … `discovery5` | solo discovery degli hub, in 5 corsie che non si sovrappongono (hash di query e hub) |
| `country-at` … `country-se` | discovery + crawler startup + euristico per un singolo paese |
| `hourly` | pipeline completa della Francia (discovery, startup, registri) |
| `enrich` | estrae keyword di nicchia da hub e startup Alto/Medio e le aggiunge a `config/discovery-keywords.json` |
| `uk`, `fr`, `norway`, `fi`, `cz`, `lt`, `lv`, `rs` | scoperta da registro imprese: società costituite dal 2025 con codice attività deep tech e almeno un amministratore sotto i 35 anni |
| `github-org` | organization GitHub create dal 2025, con città europea e termini deep tech. Con sito: controllo come le altre startup. Senza sito: progetto `<login>.github.nodomain` |
| `github` | repo GitHub deep tech creati dal 2024, risale al proprietario. Resa bassa: i suoi candidati vanno in fondo alla coda di Claude |
| `founders` | per la coda Alto/Medio: registri (UK, FR, SE, NO, CZ, CH/DE/AT/NL via northdata), notizie di round, età founder |
| `linkedin` | unico processo che apre LinkedIn, con la sessione di Felix (Camoufox persistente), tetto pagine al giorno, stop al primo avviso. Gli altri leggono solo la cache |
| `ricontrollo-js` | rilegge i `sito_morto` con dominio giovane, con render Camoufox per i siti in JavaScript |
| `classify` | classificatore euristico su tutta la coda `da_valutare` |
| `writer` | unico scrittore del DB: fonde le scritture in coda e le scrive a blocchi |
| `dblocale` | DB locale: esegue il vero `apps-script/Code.gs` in Node dietro `127.0.0.1:8797` |
| `monitor`, `check` | conteggi ogni 15 minuti, report ogni ora (`log/monitor-report.md`, `log/apeira.csv`) |
| `attribuzione` | attribuisce le valutazioni vere alle fonti nel grafo della provenienza |
| `dashboard` | interfaccia su `http://127.0.0.1:8787`: stato dei crawler, avvio e stop, hub, keyword, repo GitHub |

## Ciclo di vita di una startup

Ogni startup passa per tre macchine a stati in fila: il crawler (`stato_crawler` in `db_candidati`), la
valutazione (`db_valutazioni`) e il contatto (colonna Stato del foglio Outreach).

```mermaid
stateDiagram-v2
  direction TB
  [*] --> trovata: hub, registro, GitHub, LinkedIn

  trovata --> scartata: fatto certo
  trovata --> sito_morto: sito irraggiungibile
  trovata --> da_ricontrollare: giro finito prima del controllo
  da_ricontrollare --> trovata: giro successivo
  sito_morto --> trovata: ricontrollo-js lo legge
  trovata --> da_valutare: nessun motivo certo per scartare

  da_valutare --> euristico
  euristico --> scartata_euristico: Esclusa
  euristico --> coda_claude: altrimenti

  coda_claude --> Alto: tutti i criteri verificati
  coda_claude --> Medio: compatibile ma manca UN dato
  coda_claude --> Basso: almeno un criterio violato
  coda_claude --> Esclusa: fuori perimetro
  Medio --> giro2: cerca solo il dato mancante
  giro2 --> Alto: dato trovato e in target
  giro2 --> Basso: dato trovato e fuori target
  giro2 --> Archiviata: dopo 2 giri solo il registro
  giro2 --> Medio_aperto: serve LinkedIn o un registro a pagamento
  Medio_aperto --> giro2: nuovi dati da founders o linkedin
  Alto --> Medio: un dubbio

  Archiviata --> [*]
  Basso --> [*]
  Esclusa --> [*]
  scartata --> [*]
  scartata_euristico --> [*]

  Alto --> controllo_duplicati
  Medio --> controllo_duplicati: medio alto, con decisione di Alex
  controllo_duplicati --> GiaContattata: già contattata
  GiaContattata --> [*]
  controllo_duplicati --> ricerca_email

  ricerca_email --> DaApprovare: email pubblicata o ipotesi verificata
  ricerca_email --> SoloLinkedIn: nessuna email usabile
  ricerca_email --> NessunContatto: né email né LinkedIn
  DaApprovare --> NonAdatta: Alex o il ricontrollo la scartano
  DaApprovare --> Approvata: Alex spunta la casella K
  Approvata --> Inviata: invio dello script
  Inviata --> Bounce: mailer-daemon
  Bounce --> Approvata: email corretta trovata e approvata
  Inviata --> FollowUpDaFare: 48 ore senza risposta
  FollowUpDaFare --> FollowUpInviato
  Inviata --> Risposto
  FollowUpInviato --> Risposto
  Risposto --> CallFissata: evento in calendario

  state "Da approvare" as DaApprovare
  state "Solo LinkedIn (nessuna email)" as SoloLinkedIn
  state "Nessun contatto" as NessunContatto
  state "Non adatta" as NonAdatta
  state "Già contattata" as GiaContattata
  state "Follow-up da fare" as FollowUpDaFare
  state "Follow-up inviato" as FollowUpInviato
  state "Call fissata" as CallFissata
  state "Medio aperto" as Medio_aperto
  state "giro 2" as giro2
  state "coda di Claude" as coda_claude
  state "scartata dall'euristico" as scartata_euristico
  state "controllo duplicati" as controllo_duplicati
  state "ricerca email" as ricerca_email
```

### Gli stati, caso per caso

**Crawler** (`stato_crawler`)

| stato | quando | cosa succede dopo |
|---|---|---|
| `da_valutare` | nessun motivo certo per scartarla | entra nella coda dell'euristico e di Claude |
| `scartata` | fatto certo: round chiuso, fondata prima del 2025, azienda grande, investitore, non deep tech, dominio vecchio, già in `config/gia-outbound.json` | finisce nell'archivio SQLite, non si rilegge |
| `sito_morto` | il sito non risponde o è vuoto | `ricontrollo-js` riprova i domini giovani con render JavaScript |
| `da_ricontrollare` | il giro è finito prima del controllo | il giro successivo del suo paese la riprende |

**Valutazione** (Claude con la skill `apeira-valutazione-startup`; l'euristico serve solo a scartare)

| esito Claude | scritto in `db_valutazioni` | significato |
|---|---|---|
| Alto | fit Alto, esito Qualificata (Needs verification se "al limite" o "non perfetta") | fondata 2025-26, tutti i founder sotto 35, team ≤ 5, nessun investitore professionale né round sopra 500k, deep tech, Europa, attiva |
| Medio | fit Medio, Needs verification, con `dato_mancante` | compatibile con Alto ma manca un dato decisivo (di solito l'età di un founder) |
| Basso | fit Basso, Esclusa | almeno un criterio violato, con la prova nel motivo |
| Esclusa | fit Basso, Esclusa | fuori perimetro netto |

Medio: secondo giro sul solo dato mancante. Dopo due giri con solo il registro (nessun sito, prodotto o
profilo) diventa Basso con la nota "Archiviata". Se il dato si può avere solo da LinkedIn o da un registro a
pagamento resta Medio aperto finché `founders` o `linkedin` non portano dati nuovi. I "medio alto" (un solo
dubbio non bloccante) vanno in Outreach solo con una decisione di Alex, con il dubbio scritto in Dettagli.

**Contatto** (colonna Stato del foglio Outreach)

| stato | quando |
|---|---|
| Da approvare | riga scritta da Claude con K non spuntata. Alex decide |
| Approvata | Alex ha spuntato K: lo script la invia al primo slot libero |
| Inviata | inviata da alex@ (fino a 40 al giorno) o people@ (altre 40) |
| Risposto / Call fissata | risposta nel thread o evento in calendario (sync ogni ora) |
| Follow-up da fare / Follow-up inviato | 48 ore senza risposta / follow-up mandato |
| Bounce | mailer-daemon: si cerca l'indirizzo giusto sul sito, Alex approva, torna Approvata |
| Solo LinkedIn (nessuna email) | nessuna email usabile: contatto dal profilo del founder |
| Nessun contatto | né email né LinkedIn |
| Non adatta / Già contattata | scartata al ricontrollo o duplicato di un contatto già fatto |

Email usabile, in ordine di preferenza:
1. **pubblicata** dalla startup o dal founder (sito, note legali, registro, paper);
2. **generica** della startup (info@, hello@, contact@): si saluta il team per nome della startup;
3. **ipotesi verificata**: al più 3 indirizzi provati, valida solo se lo strumento di verifica la dà come valida.

Un dominio catch-all rende l'ipotesi non verificabile (usabile solo se pubblicata). Un dominio senza record MX non
riceve email. Mai moduli di contatto.

## Esecuzione locale (launchd)

I moduli sono definiti in `config/crawlers.json` (unica fonte di verità). `tools/generate-plists.js` li
trasforma in plist con il path attuale del repo:

```bash
bash tools/install.sh                     # prima installazione: Node, npm ci, .env, Tor, plist
node tools/generate-plists.js --load      # rigenera e ricarica gli agenti
```

`mode=keepalive` è un loop continuo che riparte da solo se cade; `mode=interval` gira ogni N secondi.
Per spegnere un crawler senza perderlo: `launchctl bootout gui/$(id -u)/com.apeira.crawler-<id>` e plist in
`~/Library/LaunchAgents/disabilitati/`.

## Database

| tab | contenuto |
|---|---|
| `db_hub` | fonti: attivo, da_verificare, senza_resa, escluso_vc, escluso_junk, irraggiungibile, in_pausa |
| `db_candidati` | candidati con evidenze e `stato_crawler` |
| `db_valutazioni` | una riga per startup e classificatore: esito, fit, voto, motivo, prove |
| `db_scoperta` | query fatte e società di registro già lette, con la resa |
| `db_log` | log dei giri |
| `Startup trovate` | vista per l'outreach (Stato "Target" per le Qualificata) |

Dal 14 dic 2026 il foglio Google non accetta più modifiche (troppo grande). Il DB è `tools/db-locale.js`, che esegue
il vero `apps-script/Code.gs` in Node su `127.0.0.1:8797` (`SHEET_API_URL` nel `.env`), con stato in
`log/db-locale/stato.json`. Le righe scartate e i siti morti vivono in `log/archivio/archivio.sqlite`.
Per tornare a un foglio: `node tools/db-locale.js --esporta <tab>`.

Tutte le scritture passano dalla coda `log/spool/` e dall'agente `writer`, l'unico che scrive: fonde gli
aggiornamenti della stessa chiave, scrive a blocchi e cancella i file solo dopo l'ok.

## Ricerca web: Tor e Camoufox

- **Tor** (`tools/start-tor.sh`): proxy SOCKS su `127.0.0.1:9050` con `IsolateSOCKSAuth`, un circuito diverso per
  ogni richiesta. La ricerca (`SEARCH_PROVIDER=tor`, `src/lib/searchTor.js`) va su Brave con `curl`.
- **Camoufox** (`tools/setup-camoufox.sh`): Firefox stealth in un venv Python, fallback per i siti in JavaScript
  (`CAMOUFOX_ATTIVO=1`) e browser del crawler LinkedIn.

## Struttura

```
config/crawlers.json         moduli launchd
config/criteria.json         soglie dei criteri rigidi
config/discovery.json        ingredienti delle ricerche di scoperta
config/github.json           crawler GitHub dei repo
config/github-org.json       crawler GitHub delle organization
config/registri.json         codici attività e limiti dei registri
config/gia-outbound.json     startup già contattate (filtro di tutte le code)
contracts/schema.json        colonne e valori ammessi di ogni tab
contracts/CLASSIFICATORI.md  contratto dei classificatori
apps-script/Code.gs          logica del DB (gira sia in Google sia nel DB locale)
src/crawlers/                discovery, hubs, startups, registri, github, founders, linkedin
src/classifiers/             runner ed euristico
src/signals/                 euristiche pure: settori, funding, età, team, prefiltro
src/lib/                     rete, Tor, DB, coda di scrittura, archivio, grafo
tools/*.sh                   wrapper dei crawler (loop), install, generatore plist
tools/db-locale.js           DB locale
tools/dashboard*.js          dashboard
test/                        test senza rete
```

## Test

```bash
npm test                          # test senza rete
npm run classify -- euristico     # un giro dell'euristico
npm run github-org                # un giro del crawler GitHub org
```

`SHEET_DRY_RUN=1` legge senza scrivere.

## Regole

- LinkedIn si apre solo dal crawler `linkedin` con la sessione di Felix: niente captcha né aggiramento dei
  controlli, stop al primo avviso. Gli altri moduli e i valutatori leggono solo la cache.
- `robots.txt` rispettato, pausa tra richieste allo stesso host, user-agent `ApeiraScout/2.0`.
- Email salvate solo se pubblicate. Nessuna email parte senza l'approvazione di Alex sul foglio Outreach.
- Token e chiavi solo in `.env`, mai nel codice.

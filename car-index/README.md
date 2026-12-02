# Car Index

Hugos bilspotter-app. Ta bilde av en bil, så forteller Claude hvilken bil det er, og bilen blir et samlekort.

Appen er en nettside som legges på hjem-skjermen på iPhonen. Den har live-kamera med sikter, og bilkortet kommer opp med en gang bildet er tatt, uten «Bruk bilde».

## Hvordan det henger sammen

| Del | Hvor | Hva |
|---|---|---|
| `public/` | Telefonen | Selve appen. Samlingen lagres på telefonen (IndexedDB). |
| `src/worker.js` | Cloudflare | Liten server som sjekker koden og spør Claude. API-nøkkelen ligger bare her. |
| `wrangler.jsonc` | Cloudflare | Oppsett for Cloudflare Worker. |
| `test/run.mjs` | Utvikling | Test av hele flyten med en falsk Claude (`npm test`). |

Repoet er offentlig. **API-nøkkelen og koden skal aldri inn i repoet.** De legges inn som hemmeligheter i Cloudflare.

## Oppsett (ca. 15 minutter, én gang)

### 1. Claude API-nøkkel

1. Gå til <https://console.anthropic.com> og logg inn eller lag konto.
2. Under **Billing**: kjøp litt kreditt, for eksempel 10 dollar.
3. Under **Limits**: sett en månedlig grense, for eksempel 10 dollar. Da kan det aldri bli dyrere enn det.
4. Under **API keys**: trykk **Create key**, kall den `car-index`, og kopier nøkkelen (starter med `sk-ant-`). Den vises bare én gang.

### 2. Cloudflare

1. Lag en gratis konto på <https://dash.cloudflare.com>.
2. Gå til **Workers & Pages** → **Create** → **Import a repository**.
3. Koble til GitHub og velg repoet `Planet-zoo-og-iphone-deksel`.
4. Fyll inn:
   - **Project name:** `car-index`
   - **Production branch:** `claude/zealous-cori-b40sdy` (eller `main` hvis koden er flettet inn dit)
   - **Root directory / Path:** `car-index`
   - **Build command:** la stå tom
   - **Deploy command:** `npx wrangler deploy`
5. Trykk **Deploy**.
6. Når den er ferdig: gå til prosjektet → **Settings** → **Variables and Secrets** → **Add**, og legg inn to stykker av typen **Secret**:
   - `ANTHROPIC_API_KEY` = nøkkelen fra steg 1
   - `APP_PIN` = en kode du finner på, minst 8 tegn (for eksempel `turbo-hugo-2026`). Denne skrives inn på telefonen.
7. Adressen til appen står øverst, for eksempel `https://car-index.dittnavn.workers.dev`.

### 3. På Hugos iPhone

1. Åpne adressen i **Safari**.
2. Trykk **Del** (firkant med pil) → **Legg til på Hjem-skjerm**.
3. Åpne Car Index fra hjem-skjermen, skriv inn koden og trykk **Lås opp**.
4. Trykk **Skann bil** og tillat kamera.

Hver gang du endrer koden i repoet, bygger Cloudflare appen på nytt av seg selv.

## Godt å vite

- **Pris:** Hvert skann bruker Claude Opus 5.5 med lav innsats. Det koster omtrent 15–30 øre per skann. Grensen i steg 1.3 bestemmer hvor mye det kan koste på det meste. Cloudflare er gratis for dette.
- **Samlingen ligger på telefonen.** Ta sikkerhetskopi fra menyen (•••) av og til. Den lastes ned som en `.json`-fil og kan hentes inn igjen på samme eller en ny telefon.
- **Koden** hindrer at andre bruker appen på din regning hvis noen finner adressen. Bytt den i Cloudflare hvis den kommer på avveie. Telefonen spør da om den nye koden.
- **Kamera:** iPhone kan spørre om kameratilgang på nytt når appen åpnes fra hjem-skjermen. Det er en iOS-greie og ikke noe appen kan styre.

## Utvikling

```bash
cd car-index
npm install
npm test          # hele flyten med falsk Claude, trenger Playwright
npx wrangler dev  # kjør lokalt; legg nøkkel og kode i .dev.vars (ikke i git)
```

`.dev.vars`:

```
ANTHROPIC_API_KEY=sk-ant-...
APP_PIN=en-kode
```

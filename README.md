# RayDTV — Pagina Web (GitHub Pages) e APK Android

Questo repository è configurato con due workflow automatici su **GitHub Actions** per pubblicare **RayDTV** sia come sito web pubblico su **GitHub Pages** sia come app Android scaricabile (**`RayDTV.apk`**).

Include tutti i canali del digitale terrestre italiano in chiaro (oltre 420 emittenti nazionali LCN e regionali) e i canali **RSI LA 1** (LCN 18) e **RSI LA 2** (LCN 19) con player **Shaka ClearKey** e audio bloccato in italiano.

## 1. Pubblicare la pagina web su GitHub Pages

1. Carica il progetto nel tuo repository GitHub (es. `RayDTV`) sul branch `main` o `master`.
2. Su GitHub apri **Settings > Pages**.
3. Alla voce **Build and deployment > Source** seleziona **GitHub Actions**.
4. Il workflow **Deploy RayDTV Public Website (GitHub Pages)** si avvia automaticamente ad ogni push (oppure manualmente da **Actions > Run workflow**) e pubblica il sito all'indirizzo:
   `https://<tuo-username>.github.io/<nome-repository>/`

## 2. Scaricare l'APK Android (`RayDTV.apk`)

1. Su GitHub apri la scheda **Actions**.
2. Seleziona il workflow **Build RayDTV Android APK** (si avvia ad ogni push su `main`/`master` oppure cliccando **Run workflow**).
3. Al termine della compilazione, scarica l'artifact **`RayDTV-APK`** che contiene il file **`RayDTV.apk`** già configurato con:
   - Nome app **RayDTV** e **icona TV** adattiva + splash screen scuro
   - Supporto streaming **HLS** e **DASH ClearKey (Shaka Player)** per **RSI LA 1** e **RSI LA 2** con audio italiano
   - Accelerazione hardware video e status bar scura

## 3. Funzionamento standalone vs backend opzionale (`VITE_API_BASE_URL`)

- **Senza alcun server esterno (GitHub Pages e APK):** RayDTV carica automaticamente l'elenco live dei canali italiani in chiaro + RSI LA 1 e RSI LA 2 direttamente nel browser/APK.
- **Con backend Express opzionale (per proxy flussi CORS e Guida TV EPG integrata):** se pubblichi anche il server Node (`server.ts`), imposta su GitHub in **Settings > Secrets and variables > Actions > Variables** la variabile `VITE_API_BASE_URL` con l'URL del tuo server (es. `https://tuo-server-raydtv.run.app`).

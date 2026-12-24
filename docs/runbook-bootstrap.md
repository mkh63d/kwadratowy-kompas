# Uruchomienie od zera (runbook)

Jak przygotować nowy deployment Convex: źródła, klucze logowania, pierwszy administrator, przełączniki i tokeny dla `/ingest`. Opis działania tych mechanizmów: [specs/foundation.md](../specs/foundation.md).

> **Nie otwieraj rejestracji dla wszystkich**, dopóki wysyłka e-maili nie ma limitu. Dziś każdy, bez logowania, może prosić o kod dowolną liczbę razy i zasypać cudzą skrzynkę.

## Zanim zaczniesz

- Komendy z JSON-em uruchamiaj w **Git Bash** (albo w powłoce na macOS i Linuksie). Windows PowerShell 5.1 psuje cudzysłowy w JSON-ie.
- Lokalnie: backend musi działać (`npm run dev` w drugim terminalu). Jak go założyć bez konta: [README](../README.md#lokalny-backend-convex).
- Produkcja: do każdej komendy `npx convex ...` dopisz `--prod`. Zamiast `npm run seed` wpisz `npx convex run sources/seed:run --prod`.

## 1. Źródła (seed)

```bash
npm run seed
```

Zwraca listę dodanych źródeł: `manual`, `form`, `startupywpolsce-wa`. Można uruchamiać wiele razy. Seed **tylko dodaje brakujące** wiersze, więc zmiana domyślnej wartości istniejącego źródła wymaga migracji.

## 2. Zmienne logowania i poczty

```bash
npx convex env set SITE_URL http://localhost:5173
```

`SITE_URL` to adres frontendu, **bez ukośnika na końcu**.

Klucze do podpisywania sesji (`JWT_PRIVATE_KEY`, `JWKS`). Komenda generuje je i wysyła prosto do Convex, bez zapisu na dysku i bez wypisywania:

```bash
node -e "const c=require('crypto'),{execSync:x}=require('child_process');const k=c.generateKeyPairSync('rsa',{modulusLength:2048});const set=(n,v)=>x('npx convex env set '+n,{input:v,stdio:['pipe','inherit','inherit']});set('JWT_PRIVATE_KEY',k.privateKey.export({type:'pkcs8',format:'pem'}));set('JWKS',JSON.stringify({keys:[{use:'sig',...k.publicKey.export({format:'jwk'})}]}));"
```

Na produkcji dopisz `--prod` wewnątrz komendy: `'npx convex env set --prod '+n`. Ponowne uruchomienie podmienia klucze i wylogowuje wszystkich.

### Poczta na produkcji

**Ustaw ją, zanim pierwszy raz wdrożysz logowanie na produkcję.** Domyślne `log` nie wysyła nic i zapisuje kody logowania i resetu hasła w logach Convex, więc kto czyta logi, może przejąć konto.

```bash
npx convex env set EMAIL_PROVIDER resend --prod
npx convex env set EMAIL_FROM "<adres nadawcy>" --prod
npx convex env set EMAIL_API_KEY --prod
```

Ostatnia komenda pyta o wartość, więc klucz nie zostaje w historii terminala.

Na produkcji nigdy nie ustawiaj `AUTH_LOG_LEVEL=DEBUG` ani `AUTH_LOG_SECRETS=true`.

## 3. Pierwszy administrator

Ekranów logowania jeszcze nie ma, więc konto zakłada się z terminala. Podstaw swój e-mail i hasło (co najmniej 10 znaków). Hasło zostaje w historii terminala.

`> /dev/null` jest ważne: odpowiedź zawiera tokeny sesji. Nie usuwaj tego i nie wklejaj nigdzie wyniku.

1. Włącz rejestrację:

   ```bash
   npx convex run switches/cli:set '{"key":"registration","enabled":true}'
   ```

2. Załóż konto:

   ```bash
   npx convex run auth:signIn '{"provider":"password","params":{"flow":"signUp","email":"admin@example.com","password":"<haslo>"}}' > /dev/null
   ```

3. Weź 8-cyfrowy kod. Lokalnie (`EMAIL_PROVIDER=log`) widać go w wyniku kroku 2 i w logach, na produkcji przyjdzie e-mailem. Jest ważny 15 minut.

4. Potwierdź konto kodem **razem z hasłem**:

   ```bash
   npx convex run auth:signIn '{"provider":"password","params":{"flow":"email-verification","email":"admin@example.com","code":"<kod>","password":"<haslo>"}}' > /dev/null
   ```

5. Nadaj rolę. Działa tylko dla potwierdzonego adresu, inaczej dostaniesz `conflict`:

   ```bash
   npx convex run accounts/cli:grantRole '{"email":"admin@example.com","role":"admin"}'
   ```

   Role: `user`, `moderator`, `admin`. Ostatniego administratora nie da się zdegradować.

6. Wyłącz rejestrację:

   ```bash
   npx convex run switches/cli:set '{"key":"registration","enabled":false}'
   ```

## 4. Przełączniki

```bash
npx convex run switches/cli:set '{"key":"mcp","enabled":false,"reason":"przerwa"}'
npx convex run switches/queries:get '{"key":"mcp"}'
```

Każda zmiana trafia do tabeli `switchLog`. Pole `reason` jest opcjonalne.

| Klucz                                                                         | Domyślnie     |
| ----------------------------------------------------------------------------- | ------------- |
| `scraping`, `ai`, `reminders`, `digest`, `mcp`                                | włączony      |
| `submitForm`                                                                  | włączony      |
| `discord`, `sponsoring`, `registration`                                       | **wyłączony** |
| `scraping.source:<źródło>`, `ingest.source:<źródło>`, `promo.source:<źródło>` | włączony      |
| `discord.channel:<id>`, `discord.crosspost:<id>`                              | włączony      |

`<id>` kanału to same cyfry.

**Zaległości.** Gdy włączasz `ai` albo `discord*`, a coś czekało, musisz wskazać, co z tym zrobić, inaczej dostaniesz `conflict`:

- `ai`: `"backlog":"process"` (przetwórz) albo `"onlyNew"` (stare trafiają do ręcznej moderacji),
- `discord*`: `"backlog":"send"` (wyślij) albo `"skip"` (porzuć).

```bash
npx convex run switches/cli:set '{"key":"discord","enabled":true,"backlog":"skip"}'
```

Wysyłka na Discorda i analiza AI nie są jeszcze zaimplementowane, więc te dwa przełączniki na razie tylko zapisują stan i kolejkę.

## 5. Tokeny dla `/ingest`

Każde zewnętrzne źródło (rodzaj `whatsapp` albo `scraper`) ma własny token. `manual` i `form` tokenów nie mają. Klucz źródła może zawierać tylko `a-z`, `0-9` i `-`.

Utworzenie albo wymiana tokenu:

```bash
npx convex run sources/cli:rotateIngestToken '{"sourceKey":"startupywpolsce-wa"}'
```

- Token pojawia się **tylko raz**. Kompas przechowuje sam skrót (hash).
- Wpisz go od razu w konfigurację nadawcy. Nie wklejaj go do czatu, issue ani repozytorium.
- Stary token przestaje działać natychmiast. Nadawca dostaje `401`, dopóki nie dostanie nowego.

Unieważnienie (wyciek albo wyłączenie nadawcy):

```bash
npx convex run sources/cli:revokeIngestToken '{"sourceKey":"startupywpolsce-wa"}'
```

`/ingest` działa na adresie HTTP actions Convex (`*.convex.site`). Na razie dla poprawnego tokenu odpowiada `501`: przyjmowanie wpisów dopiero powstanie.

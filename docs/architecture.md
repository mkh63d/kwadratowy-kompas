# Architektura

Ten dokument pokazuje, z czego składa się Kwadratowy Kompas, którędy płyną dane i jak dodać własną funkcję tak, żeby nie wchodzić w drogę reszcie zespołu. Architekturę przejęliśmy z szablonu; jej projekt i źródła są w [specs/starter-architecture.md](../specs/starter-architecture.md). Model danych i wspólne kontrakty Kompasu opisuje [specs/foundation.md](../specs/foundation.md).

## Elementy

| Element            | Gdzie                                                                     | Rola                                                                                                         |
| ------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Frontend           | `src/`                                                                    | Vite + React 19 + Tailwind 4. Tylko widok i walidacja formularzy, bez logiki biznesowej.                     |
| Backend            | `convex/`                                                                 | Baza, zapytania, mutacje i akcje Convex. Tu mieszka logika biznesowa.                                        |
| Warstwa AI         | `convex/ai/`                                                              | Interfejs `AIProvider`, dostawca `mock` i adapter zgodny z OpenAI. Opis: [ai-providers.md](ai-providers.md). |
| Funkcje (features) | `src/features/<nazwa>/` i `convex/<nazwa>/`                               | Wszystko, co należy do jednej funkcji, w dwóch katalogach o tej samej nazwie.                                |
| Kod wspólny        | `src/app/`, `src/lib/`, `src/components/ui/`, `convex/lib/`, `convex/ai/` | Router, layout, env, prymitywy UI. Zmiany tylko w osobnym PR (patrz niżej).                                  |

## Przepływ danych

```mermaid
flowchart LR
  UI[React: src/features/<nazwa>] -->|useQuery / useMutation / useAction| API[api.<nazwa>.*]
  API --> Q[queries.ts]
  API --> M[mutations.ts]
  API --> A[actions.ts]
  Q --> DB[(Convex DB)]
  M --> DB
  A -->|runQuery| Q
  A --> P[convex/ai: getProvider]
  P --> Mock[mock]
  P --> Ext[Endpoint zgodny z OpenAI]
```

- Zapytania (`queries.ts`) czytają bazę, a React subskrybuje je reaktywnie: po zapisie lista odświeża się sama.
- Mutacje (`mutations.ts`) zapisują dane i walidują wejście. Stałe wspólne dla backendu i UI (np. limit długości pola) trzymaj w osobnym pliku funkcji, który nie importuje niczego serwerowego.
- Akcje (`actions.ts`) mogą wołać `fetch`, więc tylko one rozmawiają z modelem. Akcja czyta dane przez `ctx.runQuery(api.<nazwa>.queries.<funkcja>)`, buduje prompt i prosi dostawcę o ustrukturyzowaną odpowiedź zwalidowaną schematem Zod. Frontend nigdy nie widzi klucza ani nie łączy się z modelem.
- Konfiguracja AI pochodzi ze zmiennych środowiska wdrożenia Convex (`npx convex env set ...`), nie z `.env.local`.

## Funkcje i ich backend

| Katalog w `convex/` | Co robi                                    | Stan                                |
| ------------------- | ------------------------------------------ | ----------------------------------- |
| `accounts`          | konta, role (`user`, `moderator`, `admin`) | działa, ekran `/konto`              |
| `switches`          | przełączniki kroków przepływu              | działa, ekran `/panel/przelaczniki` |
| `sources`           | źródła, tokeny i raporty z przebiegów      | działa                              |
| `health`            | `ping` dla banera o braku połączenia       | działa                              |
| `entries`           | wpisy i publiczne zapytania                | lista, strona wpisu, archiwizacja   |
| `moderation`        | kolejka, edycja i statusy wpisów           | działa, ekrany `/panel`             |
| `ingest`            | przyjmowanie wpisów                        | `/ingest` i `/ingest/run` działają  |
| `extraction`        | model czyta wiadomość, proponuje wartości  | działa na `mock`, model nieoceniony |
| `discord`           | kolejka i wysyłka                          | wysyłka pusta                       |

Katalog `api/` to funkcje Vercel (MCP, podgląd linków, RSS, iCal, sitemap); działają RSS i iCal, pozostałe na razie odpowiadają 501. Z `convex/` wolno w nich importować jako wartość tylko `_generated/api.js`, resztę przez `import type`. Importy względne mają rozszerzenie `.js`, a testy leżą w `api/_tests/`.

We froncie `src/features/entries/` to strony dla czytelników (lista na `/`, wpis na `/w/:slug`), a `src/features/moderation/` to panel (`/panel`). Reguły, które obie strony muszą rozumieć tak samo, mają po jednym miejscu:

| Plik                               | Co rozstrzyga                                                            |
| ---------------------------------- | ------------------------------------------------------------------------ |
| `convex/moderation/contract.ts`    | pola wpisu i ich limity (Zod), wspólne dla formularza i serwera          |
| `convex/lib/entryDates.ts`         | kiedy wpis się kończy, etykiety czasowe, kolejność na liście             |
| `src/features/entries/cardData.ts` | jak pokazać datę, kwotę i etykiety wpisu (datę także na liście w panelu) |
| `src/features/entries/labels.ts`   | nazwy typów wpisów                                                       |

W `upcoming`, `search` i `expireFeatured` na razie nie ma logiki.

## Reguła wrapperów

Publiczne funkcje Convex powstają tylko przez wrappery z `convex/lib/functions.ts`: `publicQuery`, `userQuery`, `userMutation`, `moderatorQuery`, `moderatorMutation`, `adminQuery`, `adminMutation`. Wrapper sprawdza rolę, zanim ruszy Twój kod. Surowe `query`, `mutation` i `action` odrzuca ESLint oraz test `convex/lib/wrapperCoverage.test.ts`. Funkcje wewnętrzne (`internal*`) buduje się normalnie.

## Wspólne helpery

Nie zmieniaj tych danych „na skróty” przez `ctx.db`, bo helpery pilnują przy okazji reszty (Discord, wyszukiwarka, historia):

- status wpisu: tylko `convex/lib/entries.ts` (`insertEntry`, `publishEntry`, `archiveEntry`, …),
- stan surowej wiadomości: tylko `transitionRawItem` (`convex/lib/rawItems.ts`),
- wysyłka na Discorda: tylko `enqueueDiscord` (`convex/lib/discordOutbox.ts`),
- publiczna postać wpisu: tylko `toPublicEntry` (`convex/lib/publicEntry.ts`),
- przełączniki: `isEnabled` i `setSwitch` (`convex/lib/switches.ts`),
- role: `changeRole` (`convex/lib/roles.ts`).

## Ograniczenie: dane osobowe

**Serwer nie usuwa danych osobowych** z przyjmowanych treści (decyzja D25). Worker WhatsApp sam usuwa nazwy i numery nadawców przed wysłaniem. Tekst z formularza i ze scraperów, razem z nazwiskami, e-mailami i telefonami, które zawiera, trafia bez zmian do bazy i do dostawcy AI. Dlatego polityka prywatności i umowa powierzenia z dostawcą AI muszą to obejmować.

## Gdzie leży logika biznesowa

W `convex/`, nigdy w komponentach React. Czyste funkcje pomocnicze, których potrzebuje więcej niż jedna funkcja, trafiają do `convex/lib/`, ale dopiero gdy pojawi się drugi użytkownik (sugestia startera: najpierw kod we własnej funkcji, wspólny dopiero po uzgodnieniu z zespołem). Komponent woła `api.<nazwa>.<rola>.<funkcja>` i wyświetla wynik.

Zod pilnuje granic: zmienne środowiska (`src/lib/env.ts`, `convex/ai/config.ts`), odpowiedzi modelu i formularze.

## Panel i kolejny ekran

Czytelnik nie pobiera panelu: `src/features/moderation/LazyScreens.tsx` ładuje każdy ekran przez `React.lazy`, dopiero po przejściu kontroli roli. Nie importuj ekranów panelu, formularza ani `contract.ts` w kodzie stron publicznych, bo trafią do głównej paczki.

Nowy ekran panelu:

1. Komponent ładowany leniwie, jak w `LazyScreens.tsx`.
2. Wpis w `feature.tsx` (nowej funkcji albo `moderation`, gdzie domyślny eksport jest tablicą): `path` pod `/panel`, `order` i `element` owinięty w `PanelPage` z `title` i `minRole`.
3. Link w menu panelu: `links: [{ place: "panel", label: "…", minRole: "moderator" }]`. `place: "menu"` daje link w menu głównym, `place: "footer"` w stopce, a `place: "account"` to wejście na konto po prawej stronie menu (przed zalogowaniem „Zaloguj się”). Bez `links` ekran ma tylko adres.

`PanelPage` tylko ukrywa ekran. Dane chronią wrappery w `convex/`.

## Wygląd

Aplikacja ma jeden, ciemny motyw. Kolory, czcionka, rozmiary tekstu, promienie i odstępy są zapisane jako tokeny (nazwane zmienne CSS) w [src/index.css](../src/index.css). Pełny opis: [specs/new-look.md](../specs/new-look.md).

W nowym ekranie używaj:

| Potrzeba                                          | Użyj                                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| przycisk, karta, pole formularza, nagłówek strony | `Button`, `Card`, `Field` z `Input`, `Select` lub `Textarea`, `PageHeading` z `src/components/ui/` |
| link wyglądający jak przycisk                     | `buttonClass(wariant)`                                                                             |
| link w zdaniu i link stojący osobno               | klasy `link` i `link-block`                                                                        |
| biała powierzchnia, komunikat błędu               | klasy `on-paper` i `error-text`                                                                    |
| pozycja menu lub filtra                           | `MENU_LINK_CLASS` z `src/app/menuLinkClass.ts`                                                     |
| kolory                                            | tokeny, np. `bg-card`, `text-muted`, `border-control`, `bg-accent`                                 |

Domyślnej palety Tailwinda już nie ma: klasa taka jak `text-slate-600` czy `bg-white` nie generuje żadnego CSS. Wyłapuje ją `scripts/theme.test.ts`, który podaje plik i klasę. Ten sam test liczy kontrast par kolorów, więc nowy token koloru trzeba do niego dopisać.

## Katalog `convex/_generated/`

Jest generowany przez Convex i **commitowany**, żeby świeży klon przechodził `typecheck` bez wdrożenia. Zasady:

- Nie edytuj go ręcznie.
- Dodanie, zmiana nazwy lub usunięcie pliku w `convex/` wymaga regeneracji w tym samym commicie: `npx convex codegen`.
- `npm run codegen:check` uruchamia `npx convex codegen` i zawodzi, gdy wynik różni się od zacommitowanych plików. Skrypt wymaga skonfigurowanego wdrożenia Convex (wgrywa funkcje na deployment dev), więc działa lokalnie i w lane'ach, nie w CI. Jeśli nie masz wdrożenia: z kontem Convex `npx convex dev --once`, bez konta przepis z linią `CONVEX_AGENT_MODE=anonymous` w `.env.local` (patrz [README](../README.md#lokalny-backend-convex)).
- Konflikt w `_generated` przy rebase: weź dowolną stronę i uruchom `npx convex codegen`.
- Zmiany w plikach pod `convex/` nie powinny iść równolegle w kilku gałęziach, bo każda regeneruje te same pliki.

## Nazwy wygenerowanego API

Nazwa pliku w `convex/` staje się częścią ścieżki API, więc pliki nazywamy rolami:

| Plik                          | Eksport   | Odwołanie                     |
| ----------------------------- | --------- | ----------------------------- |
| `convex/<nazwa>/queries.ts`   | `list`    | `api.<nazwa>.queries.list`    |
| `convex/<nazwa>/mutations.ts` | `add`     | `api.<nazwa>.mutations.add`   |
| `convex/<nazwa>/actions.ts`   | `extract` | `api.<nazwa>.actions.extract` |

Funkcje wewnętrzne (`internalQuery`, `internalMutation`, `internalAction`) są dostępne jako `internal.<nazwa>.<plik>.*` i nie trafiają do `api`.

## Jak dodać funkcję, krok po kroku

Podział na dwa PR-y wynika z pliku wspólnego `convex/schema.ts`: kontrakt danych idzie pierwszy, dzięki czemu reszta zespołu może się na nim oprzeć.

**PR 1: kontrakt (`chore/<n>-contract-<slug>`, tytuł `feat(contract): ...`)**

1. Utwórz `convex/<nazwa>/tables.ts` z tabelami funkcji (eksportuje obiekt `<nazwa>Tables` z `defineTable`).
2. Dodaj do `convex/schema.ts` jedną linię importu i jedno `...<nazwa>Tables`.
3. Zregeneruj `convex/_generated` (`npx convex codegen`) i dodaj test kontraktu, jeśli jest potrzebny.
4. Zmiany schematu są wyłącznie addytywne: nowe tabele i nowe pola opcjonalne. Zmiana nazwy lub usunięcie pola to osobna decyzja zespołu.

**PR 2: funkcja (`feat/<n>-<slug>`)**

1. Backend: `convex/<nazwa>/queries.ts`, `mutations.ts`, `actions.ts` (tylko te, których potrzebujesz) oraz testy `*.test.ts` obok kodu (`convex-test`). Zregeneruj `_generated`.
2. Frontend: `src/features/<nazwa>/` z plikiem `feature.tsx`. Jego domyślny eksport rejestruje się sam:

   ```tsx
   export default {
     path: "/<nazwa>",
     navLabel: "<Etykieta w menu>",
     order: 10,
     element: <FeaturePage />,
   };
   ```

   `src/app/router.tsx` zbiera takie pliki przez `import.meta.glob("../features/*/feature.tsx")`, waliduje Zodem (`path` zaczyna się od `/`, `navLabel` niepusty, jeśli jest, `order` liczba) i sam buduje trasy oraz menu. Nie edytujesz routera ani layoutu. Trasę bez linku w menu (np. `/w/:slug`, wpisanie kodu, ekran moderatora) rejestrujesz bez `navLabel`. Domyślny eksport może też być tablicą takich obiektów, a `links` dodaje linki w menu głównym, w stopce i w menu panelu (patrz [Panel i kolejny ekran](#panel-i-kolejny-ekran)).

   W trybie offline (brak `VITE_CONVEX_URL`) nie ma providera Convex, więc `useQuery` i pozostałe hooki rzucają błąd, a w miejscu strony pojawia się komunikat (layout zostaje). Strona z danymi sprawdza `getEnv().convexUrl` i komponent z zapytaniem renderuje tylko, gdy adres jest ustawiony.

3. Testy komponentów (Vitest + Testing Library), a przy akcjach AI stub `fetch` zamiast prawdziwego modelu.
4. Przed PR: `npm run overlap` i `npm run verify`. W treści PR wpisz `Closes #<n>`.

Zależność npm to też zmiana pliku wspólnego (`package.json`, lockfile): idzie w osobnym PR po sprawdzeniu pakietu (licencja, utrzymanie, rozmiar).

## Pliki wspólne (hot files)

Lista jest w [.github/hot-files.txt](../.github/hot-files.txt) i to jedyne źródło prawdy dla skryptu `npm run overlap`, CI i `CLAUDE.md`:

- `convex/schema.ts`, `convex/*/tables.ts` (oraz testy kontraktu `convex/schema.test.ts`, `convex/*/tables.test.ts`),
- `convex/ai/**`, `convex/lib/**`, `convex/http.ts`, `convex/auth.ts`, `convex/auth.config.ts`, `convex/crons.ts`, `api/_lib/**`,
- `src/app/**`, `src/components/ui/**`, `src/lib/**`,
- `package.json`, `package-lock.json`, `.github/**`, `.claude/**`, `CLAUDE.md`,
- skrypty `scripts/hot-files-check.mjs`, `scripts/lib/hot-files.mjs`,
- pliki konfiguracyjne w katalogu głównym (`*.config.*`, `tsconfig*.json`, `.env.example`, `.env.e2e`, `.gitattributes`, `.gitignore`, `.npmrc`, `.nvmrc`, `.prettierrc.json`, `.prettierignore`, `index.html`, `vercel.json`).

`convex/_generated/**` jest wyjęty spod reguły: to wygenerowany wynik, który jedzie razem ze zmianą, która go wywołała. Nie liczy się jako plik wspólny ani zwykły.

CI odrzuca PR mieszający pliki wspólne ze zwykłymi, chyba że w opisie jest zaznaczone pole `- [ ] Zmiana plików wspólnych uzgodniona z zespołem` (po zaznaczeniu użyj „Re-run failed jobs”). Typowa funkcja tego nie potrzebuje, jeśli trzymasz podział na dwa PR-y.

## Dlaczego `declare const process` w akcjach Convex

Frontendowy `tsconfig.app.json` typuje także pliki akcji, bo `convex/_generated/api.d.ts` importuje typy akcji. Gdyby dodać tam typy Node, w kodzie `src/` zniknęłyby błędy dotyczące API przeglądarki. Dlatego taki plik deklaruje tylko to, czego używa (`process.env`), zamiast włączać `@types/node`.

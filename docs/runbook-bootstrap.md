# Uruchomienie od zera (runbook)

Jak przygotować nowy deployment Convex: źródła, klucze logowania, pierwszy administrator, przełączniki i tokeny dla `/ingest`. Opis działania tych mechanizmów: [specs/foundation.md](../specs/foundation.md).

> **Nie otwieraj rejestracji dla wszystkich.** Maile z kodem mają limit na jeden adres (3 od razu, potem jeden na godzinę), ale nie ma jeszcze łącznego limitu dla całej aplikacji ani pozostałych zabezpieczeń z [foundation.md §9](../specs/foundation.md).

## Produkcja: kolejność

Na produkcji nie idź po numerach sekcji, tylko tak:

1. **Zmienne, poczta i klucze** (sekcja 2, wszystko z `--prod`).
2. **Pierwszy deploy** ([deployment.md](deployment.md)). Dopiero teraz logowanie trafia na produkcję.
3. **Seed** (sekcja 1): `npx convex run sources/seed:run --prod`.
4. **Pierwszy administrator** (sekcja 3, z `--prod`).

## Zanim zaczniesz

- Komendy z JSON-em uruchamiaj w **Git Bash** (albo w powłoce na macOS i Linuksie). Windows PowerShell 5.1 psuje cudzysłowy w JSON-ie.
- Lokalnie: backend musi działać (`npm run dev` w drugim terminalu). Jak go założyć bez konta: [README](../README.md#lokalny-backend-convex).
- Produkcja: do każdej komendy `npx convex ...` dopisz `--prod`. Komend na chmurze nikt jeszcze nie uruchamiał: sprawdzone były tylko na lokalnym backendzie.

## 1. Źródła (seed)

```bash
npm run seed
```

Zwraca listę dodanych źródeł: `manual`, `form`, `startupywpolsce-wa`. Można uruchamiać wiele razy. Seed **tylko dodaje brakujące** wiersze, więc zmiana domyślnej wartości istniejącego źródła wymaga migracji.

## 2. Zmienne logowania i poczty

```bash
npx convex env set SITE_URL http://localhost:5173
```

`SITE_URL` to adres frontendu, **bez ukośnika na końcu**. Powyższa wartość jest tylko do pracy lokalnej. Na produkcji:

```bash
npx convex env set SITE_URL https://app.kwadratkreatywny.pl --prod
```

Klucze do podpisywania sesji (`JWT_PRIVATE_KEY`, `JWKS`). Komenda generuje je i wysyła prosto do Convex, bez zapisu na dysku i bez wypisywania:

```bash
node -e "const c=require('crypto'),{execSync:x}=require('child_process');const k=c.generateKeyPairSync('rsa',{modulusLength:2048});const set=(n,v)=>x('npx convex env set '+n,{input:v,stdio:['pipe','inherit','inherit']});set('JWT_PRIVATE_KEY',k.privateKey.export({type:'pkcs8',format:'pem'}));set('JWKS',JSON.stringify({keys:[{use:'sig',...k.publicKey.export({format:'jwk'})}]}));"
```

Na produkcji dopisz `--prod` wewnątrz komendy: `'npx convex env set --prod '+n`. Ponowne uruchomienie podmienia klucze, ale **nikogo nie wylogowuje**: sesje żyją dalej (patrz [sekcja 6](#6-kończenie-sesji)).

### Poczta na produkcji

**Ustaw ją przed pierwszym deployem.** Domyślne `log` nie wysyła nic, tylko zapisuje kody logowania i resetu hasła w logach Convex. Dlatego działa wyłącznie wtedy, gdy `SITE_URL` to adres lokalny (`localhost`, `127.0.0.1`, `[::1]`). W każdym innym przypadku, także bez `SITE_URL`, wysyłka kończy się błędem konfiguracji.

```bash
npx convex env set EMAIL_PROVIDER resend --prod
npx convex env set EMAIL_FROM "<adres nadawcy>" --prod
npx convex env set EMAIL_API_KEY --prod
```

Ostatnia komenda pyta o wartość, więc klucz nie zostaje w historii terminala.

Na produkcji nigdy nie ustawiaj `AUTH_LOG_LEVEL=DEBUG` ani `AUTH_LOG_SECRETS=true`.

## 3. Pierwszy administrator

Ta sekcja dotyczy tylko **pierwszego** konta: zakłada się je z terminala, bo nie ma jeszcze nikogo, kto mógłby nadać mu rolę. Kolejne osoby dodasz [z ekranu **Konta**](#kolejne-osoby). Podstaw swój e-mail i hasło (co najmniej 10 znaków). Hasło zostaje w historii terminala.

`> /dev/null` jest ważne: odpowiedź zawiera tokeny sesji. Nie usuwaj tego i nie wklejaj nigdzie wyniku.

1. Włącz rejestrację:

   ```bash
   npx convex run switches/cli:set '{"key":"registration","enabled":true}'
   ```

2. Załóż konto:

   ```bash
   npx convex run auth:signIn '{"provider":"password","params":{"flow":"signUp","email":"admin@example.com","password":"<haslo>"}}' > /dev/null
   ```

3. **Od razu wyłącz rejestrację**, także gdy krok 2 się nie udał:

   ```bash
   npx convex run switches/cli:set '{"key":"registration","enabled":false}'
   ```

4. Weź 8-cyfrowy kod. Lokalnie (`EMAIL_PROVIDER=log`) widać go w wyniku kroku 2 i w logach, na produkcji przyjdzie e-mailem. Jest ważny 15 minut.

5. Potwierdź konto kodem **razem z hasłem**:

   ```bash
   npx convex run auth:signIn '{"provider":"password","params":{"flow":"email-verification","email":"admin@example.com","code":"<kod>","password":"<haslo>"}}' > /dev/null
   ```

6. Nadaj rolę. Działa tylko dla potwierdzonego adresu, inaczej dostaniesz `conflict`:

   ```bash
   npx convex run accounts/cli:grantRole '{"email":"admin@example.com","role":"admin"}'
   ```

   Gdy się uda, komenda nic nie wypisuje. Role: `user`, `moderator`, `admin`. Ostatniego administratora nie da się zdegradować.

**Kod nie dotarł albo wygasł?** Nie otwieraj ponownie rejestracji. Zaloguj się tym samym hasłem, a dla niepotwierdzonego konta przyjdzie nowy kod (stary przestanie działać):

```bash
npx convex run auth:signIn '{"provider":"password","params":{"flow":"signIn","email":"admin@example.com","password":"<haslo>"}}' > /dev/null
```

Potem wróć do kroku 5. Rejestrację włącz ponownie (kroki 1–3) tylko wtedy, gdy krok 2 w ogóle nie utworzył konta (komenda wyżej kończy się błędem `InvalidAccountId`; inny błąd oznacza na przykład złe hasło albo kłopot z pocztą).

Na jeden adres idą najwyżej 3 maile z kodem od razu, potem jeden na godzinę. Liczą się razem: założenie konta, logowanie na niepotwierdzone konto, ponowne wysłanie kodu na niepotwierdzone konto i reset hasła, także gdy wysyłka się nie udała. Po przekroczeniu dostaniesz `rate_limited`: nic nie zostaje wysłane, a ostatni kod nadal działa, jeśli nie minęło 15 minut. Logowanie na potwierdzone konto nie jest liczone, a ponowne wysłanie kodu dla niego jest odrzucane i też się nie liczy.

### Kolejne osoby

Administrator robi to bez terminala (`<adres strony>` to `SITE_URL` z sekcji 2):

1. Włącz przełącznik `registration` ([sekcja 4](#4-przełączniki)).
2. Nowa osoba zakłada konto na `<adres strony>/konto` i potwierdza kod z e-maila.
3. Od razu wyłącz `registration`. Dopóki jest włączona, ekran **Konta** o tym przypomina.
4. Zaloguj się, kliknij **Panel** w menu, a potem w menu panelu **Konta**. Przy koncie tej osoby: **Zmień rolę**, wybierz rolę, **Zapisz rolę**. Listę od najnowszych kont dalej ładuje **Pokaż więcej**.

Wyższą rolę dostanie tylko konto z potwierdzonym e-mailem. Ostatniego administratora nie da się zdegradować.

## 4. Przełączniki

Administrator zmienia przełączniki na ekranie `/panel/przelaczniki` (w menu panelu: **Przełączniki**). Są tam też stan źródeł (ostatni przebieg i błąd) oraz historia zmian.

**Na ekranie** każdy przełącznik można włączyć i wyłączyć, z opcjonalnym powodem. Wyjątek: `ai` i `discord*` można tylko wyłączyć, bo te funkcje jeszcze nie działają.

**Tylko z terminala:** włączenie `ai` i `discord*` oraz włączenie `registration`, gdy nie ma jeszcze żadnego administratora ([sekcja 3](#3-pierwszy-administrator)).

### Z terminala

```bash
npx convex run switches/cli:set '{"key":"mcp","enabled":false,"reason":"przerwa"}'
npx convex run switches/queries:get '{"key":"mcp"}'
```

Każda zmiana trafia do tabeli `switchLog`. Pole `reason` jest opcjonalne.

**Co dziś naprawdę działa.**

- `registration`: wyłączony blokuje zakładanie kont.
- `sponsoring`: wyłączony nie pozwala zapisać wpisu jako sponsorowanego i ukrywa na stronie wpisy już tak oznaczone.
- `promo.source:*`: wyłączony zdejmuje ze strony notkę o źródle pod wpisem. Podpis źródła zostaje.
- `ingest.source:*`: wyłączony sprawia, że `/ingest` nie zapisuje niczego od tego źródła (rodzaj `whatsapp` albo `scraper`). Dla `manual` i `form` nic nie zmienia.
- `scraping` i `scraping.source:*`: dotyczą tylko źródeł `scraper`. Wyłączone, sprawiają, że `/ingest` nie przyjmuje ich wpisów, a `/ingest/run` odpowiada, żeby nie pobierać.
- `ai`: decyduje, czy `/ingest` zleca analizę zapisanych wpisów (sama analiza to na razie pusta akcja).
- `discord*`: zmiany wpisów z panelu trafiają do kolejki Discorda tylko dla skonfigurowanych kanałów. Przełącznik decyduje, czy nowa pozycja czeka wstrzymana. Wysyłki jeszcze nie ma.
- `reminders`, `digest`, `mcp`, `submitForm`: nic ich jeszcze nie słucha, ustawienie tylko się zapisuje.

**Nie włączaj `discord`, dopóki nie ma wysyłki.** Nowe wiadomości trafiłyby wtedy do kolejki jako `pending`, pusta akcja by je zignorowała, a po wdrożeniu wysyłki mogłyby polecieć bez pytania.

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

**`skip` nie porzuca usunięć, archiwizacji ani odpięć.** Czekające `delete`, `archive` i `unpin` i tak zostaną wysłane (o ile ich przełączniki są włączone), żeby wycofana treść nie została na Discordzie. Porzucane są tylko pozostałe wiadomości.

Liczba zaległości w komunikacie ma górną granicę: `200+` dla `ai`, `1000+` dla `discord*`.

Przykład: `ai` po przerwie (tryb podajesz tylko przy włączaniu):

```bash
npx convex run switches/cli:set '{"key":"ai","enabled":true,"backlog":"onlyNew"}'
```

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

Gdy wyłączasz scraper na stałe, wyłącz też jego przełącznik. Samo unieważnienie tokenu nie wystarczy: scraper, który choć raz raportował przebieg, nadal będzie mniej więcej co tydzień wywoływał e-mail o ciszy do administratorów.

```bash
npx convex run switches/cli:set '{"key":"scraping.source:example-scraper","enabled":false,"reason":"wycofany"}'
```

`/ingest` działa na adresie HTTP actions Convex (`*.convex.site`, lokalnie zwykle `http://127.0.0.1:3211`). Dla poprawnego tokenu zapisuje przysłane wpisy. Adres `/ingest/run` przyjmuje od scrapera pytanie, czy źródło jest włączone, i raport z przebiegu.

### Nowe źródło

Źródła spoza seeda dodaje się z terminala, bez zmian w kodzie. Przykład dla wymyślonego scrapera `example-scraper`:

1. Utwórz źródło:

   ```bash
   npx convex run sources/cli:createSource '{"key":"example-scraper","name":"Przykładowy scraper","kind":"scraper","noCrosspost":true,"newsSiteOnly":false}'
   ```

   - `kind`: `scraper` albo `whatsapp`. `key` tylko z `a-z`, `0-9` i `-`.
   - `noCrosspost`: `true`, jeśli wpisów nie wolno przekazywać dalej na inne serwery Discord.
   - `newsSiteOnly`: `true`, jeśli newsy z tego źródła mają być widoczne tylko na stronie i Discordzie.
   - Opcjonalnie `"attribution":{"name":"…","url":"https://…"}`, czyli podpis źródła przy wpisach.
   - Istniejący klucz daje `conflict` i niczego nie zmienia.

2. Wydaj token:

   ```bash
   npx convex run sources/cli:rotateIngestToken '{"sourceKey":"example-scraper"}'
   ```

3. Sprawdź token zapytaniem `start` (tylko dla `kind: "scraper"`, niczego nie zapisuje). `read -rs` nie pokazuje wklejonego tokenu i nie zostawia go w historii:

   ```bash
   read -rs INGEST_TOKEN
   curl -sS -X POST "<adres HTTP actions>/ingest/run" -H "Authorization: Bearer $INGEST_TOKEN" -d '{"phase":"start","source":"example-scraper"}'
   unset INGEST_TOKEN
   ```

   Odpowiedź `{"enabled":true}` oznacza, że wszystko działa. `{"enabled":false}`: któryś z przełączników `scraping`, `scraping.source:example-scraper` albo `ingest.source:example-scraper` jest wyłączony. `401` oznacza zły token.

## 6. Kończenie sesji

Po wycieku hasła albo tokenu, utracie laptopa itp. Sesja to wiersz w tabeli `authSessions`. Przeglądarka trzyma dwa tokeny: **odświeżający** (działa, dopóki istnieje sesja) i **dostępowy** (ważny do 1 godziny, baza go nie sprawdza). Dlatego same nowe klucze nie kończą sesji.

### Jeden użytkownik

Administrator robi to na ekranie **Konta** (`<adres strony>/panel/konta`):

1. **Jeśli to cudze konto administratora albo moderatora**, najpierw obniż mu rolę (**Zmień rolę** na **Użytkownik**). Działa od razu. Ostatniego administratora nie da się zdegradować: wtedy przejdź od razu dalej.
2. Przy tym koncie kliknij **Zakończ sesje**, potem **Tak, zakończ sesje**. Poczekaj na komunikat „Zakończono sesje.”. Na własnym koncie ekran od razu Cię wyloguje.

**Własne konto** (np. zgubiony laptop): pomiń krok 1 i zacznij od sesji, bo po obniżeniu swojej roli stracisz ten ekran. Możesz też poprosić innego administratora o oba kroki.

Token odświeżający przestaje działać od razu, dostępowy do godziny. Żeby uciąć go wcześniej, podmień klucze (sekcja 2, z terminala): po około minucie stare tokeny dostępowe są odrzucane, a pozostali dostają nowe automatycznie. Przez tę minutę logowanie może nie działać.

**Nie możesz się zalogować jako administrator?** Zabierz rolę z terminala (`accounts/cli:grantRole` z `"role":"user"`), a w dashboardzie Convex (`npx convex dashboard`, chmura: dashboard.convex.dev, zakładka Data) znajdź konto w tabeli `users` i usuń w `authSessions` wszystkie wiersze z jego `_id` jako `userId`.

Jeśli wyciekło hasło, zmień je przez reset. To też usuwa pozostałe sesje:

```bash
npx convex run auth:signIn '{"provider":"password","params":{"flow":"reset","email":"admin@example.com"}}' > /dev/null
npx convex run auth:signIn '{"provider":"password","params":{"flow":"reset-verification","email":"admin@example.com","code":"<kod>","newPassword":"<nowe-haslo>"}}' > /dev/null
```

Pierwsza komenda może odpowiedzieć `rate_limited`, także dlatego, że o kody na ten adres prosił ktoś obcy. Użyj wtedy najnowszego kodu ze skrzynki (działa 15 minut od wysłania), a jeśli już wygasł, poczekaj do godziny i ponów reset.

### Wszyscy

Wylogowuje każdego. Ekran tego nie robi. Komendy czyszczą obie tabele sesji (na produkcji z `--prod`):

```bash
: > pusty.jsonl
npx convex import --table authSessions --replace -y pusty.jsonl
npx convex import --table authRefreshTokens --replace -y pusty.jsonl
rm pusty.jsonl
```

Potem podmień klucze (sekcja 2), żeby nie czekać godziny na wygaśnięcie tokenów dostępowych.

## 7. Usuwanie tekstu źródłowego na prośbę

Gdy źródło prosi o usunięcie treści, zachowaj kolejność: **najpierw wycofaj wpis, potem usuń tekst.** Komenda usuwania nie dotyka wpisu.

### Krok 1: wycofaj wpis

Potrzebne jest konto z rolą `moderator` albo `admin` ([sekcja 3](#3-pierwszy-administrator)). `<adres strony>` to wartość `SITE_URL` z sekcji 2.

1. Wejdź na `<adres strony>/konto` i zaloguj się. Kliknij **Panel** w menu, a potem w menu panelu **Wpisy**.
2. Wybierz **Opublikowane** i kliknij tytuł wpisu. Lista pokazuje po 20 wpisów, więc zanim uznasz, że wpisu nie ma, klikaj **Pokaż więcej**, aż przycisk zniknie. Potem tak samo sprawdź **Archiwum** (zarchiwizowany wpis nadal ma publiczną stronę) i **Szkice**.
3. W sekcji **Wycofanie** wybierz w polu **Powód wycofania** pozycję **Prośba prawna**, kliknij **Wycofaj wpis**, a potem **Tak, wycofaj na zawsze**.
4. Po komunikacie „Wycofano wpis.” wpis znika ze strony od razu. Wycofania nie da się cofnąć.

Szkic (**Szkice**) nie jest publiczny i nie ma sekcji **Wycofanie**. Zamknij go w sekcji **Odrzucenie**: **Odrzuć wpis**, potem **Tak, odrzuć na zawsze**.

**Masz tylko surową wiadomość?** Znajdź jej wiersze jak w kroku 2 i sprawdź pole `entryId`. Puste: z wiadomości nie powstał wpis, przejdź do kroku 2. Wypełnione: otwórz `<adres strony>/panel/wpisy/<entryId>` i wycofaj ten wpis. Sprawdź tak **każdy** wiersz.

**Wpis został scalony** (widać „Scalono z wpisem:” i link)? Sam jest już niewidoczny, ale otwórz też wpis z linku. Scalenie dopisuje mu źródło, a nie przenosi treści. Jeśli jego treść pochodzi ze źródła, które prosi o usunięcie, wycofaj także jego.

Nie zmieniaj statusu wpisu ręcznie w dashboardzie Convex: pominiesz kolejkę Discorda i historię zmian.

### Krok 2: znajdź `externalId`

1. Otwórz dashboard Convex: `npx convex dashboard`, zakładka Data, tabela `rawItems`.
2. Znajdź wiersze z `sourceKey` równym `example-scraper` i adresem w `url`, o który chodzi (dla wiadomości bez adresu szukaj po `text`).
3. Skopiuj `externalId` **każdego** takiego wiersza. Po zmianie treści u źródła ten sam adres może mieć kilka wierszy.

### Krok 3: usuń tekst

Dla każdego `externalId` osobno (na produkcji z `--prod`):

```bash
npx convex run ingest/cli:eraseRawItem '{"sourceKey":"example-scraper","externalId":"<externalId>"}'
```

- `text` zostaje zastąpiony przez `[usunięto na prośbę źródła]`, a `contentHash` przez `erased`.
- Wiersz zostaje, więc ta sama wiadomość przysłana ponownie to duplikat i tekst nie wraca.
- Wiadomość czekająca na analizę albo na moderatora dostaje stan `discarded` i nie trafi już do analizy. Komenda wypisuje stan po zmianie. Stan `processed` oznacza, że z wiadomości powstał wpis: jeśli nie jest jeszcze wycofany, wróć do kroku 1.
- Propozycja AI do formularza (`suggestion`, czyli wartości wyczytane z tekstu) znika razem z tekstem. Zostaje `extraction`, bez treści ze źródła: nazwa dostawcy i modelu, czas, kod błędu, a po udanej analizie także ocena modelu, czy wiadomość pasuje do Kompasu (`relevant`), i jak bardzo jest tego pewien (`confidence`).
- Trwająca analiza niczego już nie zapisze.
- Tekst usunięty wcześniej może mieć jeszcze propozycję AI. Ta sama komenda usunie ją przy ponownym uruchomieniu.
- Nieznana para `sourceKey` i `externalId` daje `not_found`. Ponowne uruchomienie niczego nie psuje.

### Czego komenda nie cofa

- **Wpisu.** Jego tytuł, opis i pozostałe pola zostają w bazie, także po wycofaniu.
- **`url` i `externalId`.** Zostają w wierszu i mogą zawierać słowa z tytułu.
- **Tekstu już wysłanego do dostawcy AI.** Tego nie da się stąd odwołać.
- **Kopii zrobionych wcześniej** (`npx convex export`, kopie zapasowe z dashboardu Convex). Zawierają stary tekst, a ich przywrócenie go odtworzy.
- **Kolejnych wersji.** Zmieniona wiadomość przysłana pod nowym `externalId` zapisze się od nowa. Jeśli źródło nie chce tego wcale, wyłącz jego przyjmowanie:

  ```bash
  npx convex run switches/cli:set '{"key":"ingest.source:example-scraper","enabled":false,"reason":"prośba źródła"}'
  ```

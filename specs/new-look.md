# New look

Status: accepted 2026-12-29. N1 and N2 are built.
Issues: #56 (base, PR **N1**) and #57 (reader screens, PR **N2**).

This file says how the accepted design is built; for the home page the design is the state without
topics. Behaviour, copy and states stay as in [list-and-moderation.md](list-and-moderation.md) §5
unless changed here. Content shown in the design is made up: never copy it into code, tests or docs.
§4 and §5 describe what is in the code.

## 1. Scope

**In, N1:** tokens, font, shared components, app shell, current menu item, old colour classes replaced on
every screen, search that ignores Polish diacritics.

**In, N2:** home page, entry page and news in the new layout, with all their states.

**Out:** topics and matching, chat, organisation accounts, city and topic filters, choice of sorting,
result counts outside search, news tile on the home page, AI form, new layouts for the panel and the
account page. No schema change, no new Convex function, no new npm package.

## 2. Constraints

- A merge to `main` deploys to production. Each PR must leave every screen usable on its own.
- N1 mixes hot and other files, so the box "Zmiana plików wspólnych uzgodniona z zespołem" is ticked
  and the PR says why: a dark shell without the class changes would make existing screens unreadable.
  Hot files N1 changes: `src/components/ui/**`, `src/app/**`, `index.html`, `convex/lib/entries.ts`.
- **N2 changes no hot file.** Everything shared that it uses came with N1.
- React Router, focus handling, live regions and query logic stay as they are, except the focus after a retry
  on the entry page (§5.3). Existing tests change only where they check a class, a replaced heading, a moved
  text or a replaced component.

## 3. Assumptions and decisions

1. The old look is replaced; there is no light theme and no theme switch.
2. The accent is lime. `PanelPage` sets blue for moderator pages and yellow for admin pages, from
   its `minRole`.
3. Reserve violet is not added until something uses it.
4. The sign in the header is the mark drawn in the design, inline SVG, `aria-hidden`. It stays lime on
   every page.

The design is followed, apart from what §1 leaves out and these differences:

| Design                                                | Here                            | Reason                                                                                                            |
| ----------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Type filter below the grid                            | above it                        | it also filters the grid and the search results, so below it would move content above itself                      |
| Filter sticky under the header on a phone             | not sticky                      | with the header it would cover about 120 px, more at 320 px, and hide the focused element                         |
| Search in the header on desktop                       | on the home page at every width | search works only there; in a shared header it would need new behaviour on every other page                       |
| "Konto" in the menu                                   | not added                       | registration is closed to the public                                                                              |
| News `h1` hidden on a phone                           | visible                         | focus moves to the `h1` after navigation (list-and-moderation.md §5.5), so it must be seen                        |
| News snap while scrolling                             | no snapping                     | a card with a long summary or enlarged text is taller than the screen, and snapping pulls the reader away from it |
| "Czytaj dalej" on news cards                          | not added                       | the title is the link                                                                                             |
| The slant of a list date turns about the row's bottom | about its middle                | in a tall row the date would end up left of the slant                                                             |
| Amount before place in a row                          | type, organizer, place, amount  | the order of the text                                                                                             |

## 4. Base (N1)

### 4.1 Tokens

One place: `src/index.css`. `@theme` first drops Tailwind's palette with `--color-*: initial`, so an old
class produces nothing and the test in §4.4 names it. `@source not "../scripts"` keeps the sample
class names of that test out of the built CSS.

| Token                               | Value                                                                            | Use                                                                                                           |
| ----------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `--color-canvas`                    | `#101014`                                                                        | page, field background                                                                                        |
| `--color-card`                      | `#1F2027`                                                                        | cards, list rows                                                                                              |
| `--color-card-hover`                | `#282A33`                                                                        | hovered card or row                                                                                           |
| `--color-raised`                    | `#34363F`                                                                        | slanted date, secondary button                                                                                |
| `--color-line`                      | `#4B4D59`                                                                        | separators on a card (decoration only)                                                                        |
| `--color-control`                   | `#858896`                                                                        | borders of fields and tags                                                                                    |
| `--color-fg` / `--color-muted`      | `#FFFFFF` / `#C3C5D1`                                                            | text / secondary text, placeholders                                                                           |
| `--color-paper`                     | `#FFFFFF`                                                                        | white surface                                                                                                 |
| `--color-ink` / `--color-ink-muted` | `#101014` / `#4B4D59`                                                            | text on paper and on an accent / secondary text on paper                                                      |
| `--color-lime`                      | `#C6FF3D`                                                                        | dofinansowanie, reader                                                                                        |
| `--color-blue`                      | `#8FAEFF`                                                                        | szkolenie, moderator                                                                                          |
| `--color-coral`                     | `#FF8A66`                                                                        | hackathon                                                                                                     |
| `--color-yellow`                    | `#FFD84D`                                                                        | konkurs, administrator                                                                                        |
| `--color-mint`                      | `#4DF0B0`                                                                        | event                                                                                                         |
| `--color-accent`                    | `var(--color-lime)`                                                              | primary button, checkbox; overridden by `[data-accent]`                                                       |
| `--font-sans`                       | `"Bricolage Grotesque", system-ui, sans-serif`                                   | everything                                                                                                    |
| `--text-title` / `--text-heading`   | `min(2.125rem, 12.2vw)` / `min(1.625rem, 9.5vw)`; from 48 rem: 2.875 / 2.125 rem | `h1` / `h2`; the `vw` limit keeps most words whole in enlarged text; a longer word breaks, nothing is cut off |
| `--radius-card`                     | 1.5 rem; from 48 rem: 1.75 rem                                                   | cards                                                                                                         |
| `--radius-field`                    | 0.875 rem                                                                        | fields; buttons and menu pills use `rounded-3xl` (§4.3)                                                       |
| `--spacing-gutter`                  | `min(1rem, 5vw)` / 1.5 / 2 rem (base / 48 rem / `desk`)                          | page edge                                                                                                     |
| `--spacing-card`                    | `min(1.25rem, 6vw)`; from 48 rem: 1.5 rem                                        | inside a card                                                                                                 |
| `--spacing-cards`                   | 0.625 rem; from 48 rem: 0.875 rem                                                | between cards                                                                                                 |
| `--container-page`                  | 85 rem                                                                           | content width                                                                                                 |
| `--breakpoint-desk`                 | 68.75 rem                                                                        | `desk:` variant                                                                                               |

Each entry type has its colour; news and `ogloszenie` use `fg`. Values that change with width are overridden in
`@layer theme { :root { @media … } }`. Weights: 500 for body text; 700 for `Field` labels, tags, links, buttons and menu pills; 800 for
the `h1`, the big text and, on the reader screens, the titles and `h2` (`--text-heading`). The headings and
legends of the panel and account screens keep their earlier sizes and weights. Line heights: 1.45, 1.04 (`title`) and 1.1 (`heading`).

Outside `@theme`:

- `--slant: 14.84deg`; `--header-height`: 3.5 rem, and `0px` from `desk` and on `narrow`. While the
  header is sticky, `useHeaderHeight` replaces the value with the measured height, because a menu that
  wraps makes the header taller.
- `@custom-variant narrow (@media (width < 22em))`: a small screen **or** enlarged text.
- **In `@layer base`:** `html` has `color-scheme: dark`, `canvas` background, `fg` text, weight 500, line
  height 1.45 and
  `scroll-padding-top: calc(var(--header-height) + var(--sticky-status-height, 0px) + 1rem)`.
- Also in `@layer base`: `:focus-visible { outline: 3px solid var(--color-fg); outline-offset: 3px }`.
  Without a layer it would beat every utility, and the outline on paper would be white on white.
  `[data-accent="blue"]` and `[data-accent="yellow"]` set `--color-accent` for their subtree.
- `@utility on-paper`: paper background, ink text, ink `link`s and ink outline on focusable
  **descendants**.
- `@utility error-text`: `on-paper` look, bold, field radius, with a slanted "!" from
  `content: "!" / ""`, so it is not read out.
- `@utility link`: bold, underlined, `fg` (inherits on paper), `rounded`. For links inside a sentence.
- `@utility link-block`: `link` plus `inline-block`, `min-height: 2.75rem`, `padding-block: 0.75rem`,
  `max-width: 100%`, so that a long unbroken word never widens the page. For links that stand alone.
- There are no transitions or animations. The rule for later ones: switch them on only under
  `prefers-reduced-motion: no-preference`.

### 4.2 Font

- Two files from Google Fonts v10 (variable, weights 500–800), copied unchanged to `src/fonts/`:

  | File                                  | Bytes  | SHA-256                                                            |
  | ------------------------------------- | ------ | ------------------------------------------------------------------ |
  | `bricolage-grotesque-latin.woff2`     | 41 248 | `183c5d98c55eca732194a0ed8ffa9c41621d573e6ffc95a0117953c9f981ced4` |
  | `bricolage-grotesque-latin-ext.woff2` | 18 716 | `a64346ad14f795677589223b8f6466545391cd257cb2f054fc87c08eafe01b3b` |

  Polish text needs both (`ó` is in the first, `ąćęłńśźż` in the second). Use Google's `unicode-range`
  values and `font-weight: 500 800`.

- **Budget: 64 KB for all font files together.** One variable file covers three weights, so further
  subsetting would save little and would need an extra tool. An npm font package adds nothing here.
- `font-display: swap`. `index.html` preloads both files with
  `<link rel="preload" as="font" type="font/woff2" crossorigin href="/src/fonts/…">`. Without `crossorigin`
  the browser downloads them twice. Vite must give the preload and the CSS the same hashed address.
- Licence: `public/fonts/OFL.txt`, the text from the `google/fonts` repository
  (`ofl/bricolagegrotesque/OFL.txt`), served at `/fonts/OFL.txt`. It declares no reserved font name.
- `index.html` also gets `<meta name="color-scheme" content="dark">` and `theme-color` `#101014`.

### 4.3 Shared components and shell

| File                                                         | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`                                                     | pill (`rounded-3xl`: the same as fully round on one line, but a wrapped label is not cut), at least 48 px high, bold, 2 px border that is transparent on filled variants so that forced colours show the pill. `primary`: accent with ink; `secondary`: raised with `fg`; `danger`: no fill, `fg` border. `disabled` and `aria-disabled=true`: no fill, dashed `control` border, `muted` text, `GrayText` in forced colours, no opacity, no hover change. The classes come from an exported `buttonClass(variant)` in its own file, so that a link can have the look of a button |
| `Card`                                                       | `card` background, `radius-card`, `p-card`, no border or shadow                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `fieldControl`, `Input`, `Select`, `Textarea`                | `canvas` background, `control` border, 48 px, 16 px text (no zoom on iOS), placeholder `muted`; disabled dashed; `aria-invalid`: `fg` border with a 9 px left edge; native picker icons follow the dark scheme                                                                                                                                                                                                                                                                                                                                                                   |
| `Field`                                                      | label 16 px bold; hint `muted` and error `error-text`, both 14 px                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `PageHeading`                                                | `text-title`, weight 800; focus logic untouched                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `Layout`                                                     | skip link "Przejdź do treści", which moves focus to `main` without a history entry (`main` is focusable only while the link uses it, otherwise any click inside would focus it); header with the sign (link to `/`, name "Kwadratowy Kompas"), "Start" and feature links, sticky below 1100 px, static from `desk` and on `narrow`; `main` and footer `max-w-page px-gutter`; footer has the role links and "Kod źródłowy"                                                                                                                                                       |
| Menu links (`MENU_LINK_CLASS` in `src/app/menuLinkClass.ts`) | 44 px pills; `aria-[current=page]:` paper with ink text, plus an outline in forced colours                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `PanelPage`                                                  | content `mx-auto max-w-3xl`; `data-accent` from `minRole`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `BackendStatus`, `OfflineBanner`                             | `on-paper` strip; roles and text unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `RouteError`                                                 | tokens only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `SourceLink`                                                 | `link-block`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

The queue, the switches and the accounts screens show the result of an action in `StickyStatus`
(`src/features/moderation/StickyStatus.tsx`; the entry page and the new entry keep a plain `role="status"`), a `role="status"` strip that sticks below the header at
every width. It publishes its height as `--sticky-status-height`, which `scroll-padding-top` adds, and
scrolls a focused element out from under a new message.

### 4.4 Existing screens

**Shared components alone** restyle buttons, cards, fields, page headings, banners, menu and panel frame.
The rest was old classes written inside features, replaced one for one:

| Old                                                                                                                                                                                                                                                              | New                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `text-slate-600`                                                                                                                                                                                                                                                 | `text-muted`                                                             |
| `text-slate-900`                                                                                                                                                                                                                                                 | `text-fg`                                                                |
| `text-indigo-600`, link inside a sentence ("Zaloguj się", source names, the panel's `NewTabLink`)                                                                                                                                                                | `link`                                                                   |
| `text-indigo-600`, link on its own: entry titles in the reader lists and the panel's `EntryList`, `ExternalLink` to the organizer, "Zobacz aktualne okazje", "Wróć na stronę główną", the panel's `LINK_CLASS`, "Zobacz na stronie" in the panel's entry summary | `link-block`                                                             |
| `ViewLinks`: `text-indigo-600` and its `aria-current` classes; `TypeFilter`: `bg-slate-100` on `aria-current`                                                                                                                                                    | menu pill from §4.3                                                      |
| `focus-visible:outline-*`, `aria-disabled:*` on buttons                                                                                                                                                                                                          | removed: the shared rules apply                                          |
| `text-red-700`                                                                                                                                                                                                                                                   | `error-text` on the message itself, never on a wrapper that can be empty |
| `bg-slate-100` (label)                                                                                                                                                                                                                                           | `border border-control rounded-xl px-2 font-bold`                        |
| `border-slate-200`, `divide-slate-200`                                                                                                                                                                                                                           | `border-line`, `divide-line`                                             |
| `border-amber-300 bg-amber-100 text-amber-900`, `text-amber-800` (warnings)                                                                                                                                                                                      | `on-paper rounded-field border`                                          |
| `accent-indigo-600`, `size-4`, radio buttons with no colour                                                                                                                                                                                                      | `accent-accent size-6`, the label at least 44 px high                    |
| `bg-white` with `sticky top-0` (`Queue.tsx`)                                                                                                                                                                                                                     | `StickyStatus` (§4.3)                                                    |
| `rounded-lg` on the focusable list row                                                                                                                                                                                                                           | `rounded-card`                                                           |

`NotFoundPage` and `AccountPage` have `mx-auto max-w-3xl`, because `main` is wider; the home page,
the entry page and the news use its whole width. `ExternalLink` and
`NewTabLink` get their look from the caller, because they are used in both ways. The search row in
`SearchField` wraps, so that the typed text stays visible at 320 px with 32 px text.

`scripts/theme.test.ts` guards this (it reads files, and only `scripts/` has Node types). No file under
`src/` (tests excluded) may use a Tailwind palette class, a colour written as an arbitrary value or
property, a gradient function, or a colour literal in `style`, `fill` or `stroke`; the test lists the
file and the text. It does not see class names built by concatenation, a variable inside an arbitrary
value (`bg-(--x)`, `bg-[var(--x)]`), utilities missing from its list (such as `mask-*`), colours passed
through a JavaScript variable or hex values written straight into a CSS file. In `style` it reads only
`color`, `background`, `backgroundColor`, `borderColor` and `outlineColor` with a literal right after them, so
`border`, `boxShadow`, `borderTopColor`, a gradient in `backgroundImage` and a colour picked by a condition
pass. The same file checks the
contrast of the token pairs, the dark root and the font files.

### 4.5 Search

**Fold the query, not the data.** `foldDiacritics` is exported from `convex/lib/entries.ts`, and
`searchTerm` in `convex/entries/queries.ts` takes the NFC form of the typed text, trims it, cuts it to 200
characters, lower-cases and folds it, and composes it again (folding leaves Korean syllables split).
Both `search` and the panel's `searchEntries` already go through `searchTerm`.

**Entries already in production need no manual step.** `searchText` has always held every word without
diacritics: a word that has none is there as typed, any other also as a folded copy. So "lodz" is in the
stored text of every entry with "Łódź", and all spellings now become "lodz". `buildSearchText`,
`searchText`, the schema and the index stay as they are. `searchText` needs no NFC normalising, because the
unfolded copy is not what a query matches.

A search for "Łódź" now also finds an entry that says "Lodz". That is intended. What ranking loses: an exact
spelling no longer counts for more, so "kąt" and "kat" are the same query.

## 5. Reader screens (N2)

The code is in `src/features/entries/`; `/` is `src/routes/HomePage.tsx`.

### 5.1 The big text

A pure function `bigText(text)` in `bigText.ts` returns `{ prefix?, value, size, em }`. The component
`BigText` is in `BigTextView.tsx`: a file named `BigText.tsx` would be the same module as `bigText.ts` on a
file system that ignores case.

1. Trim; turn every run of whitespace into one space.
2. If the text matches `/^(do|od) (\d.*)$/iu`, the first word is `prefix`, as written, and the rest is
   `value`. Otherwise all of it is `value`: "do ustalenia" and "Nagroda do 5000 zł" stay whole.
3. In `value`, an existing space becomes non-breaking between groups of digits (before exactly three digits),
   after a digit before `zł`, `PLN` or `EUR` (in exactly this spelling, with no letter after it), and before
   `€` or `%`.
4. Count the code points of `value`:

   | Length      | `size`  | `em`                                                                        |
   | ----------- | ------- | --------------------------------------------------------------------------- |
   | up to 16    | `line`  | width of `value`                                                            |
   | 17–40       | `wrap`  | the larger of 7.5 and the width of the longest part between ordinary spaces |
   | 41 and more | `plain` | absent                                                                      |

5. **Width** is the sum over characters, first match wins. The numbers are upper bounds measured in the
   font at weight 800 with −0.04 em letter spacing:

   | Characters                                           | em   |
   | ---------------------------------------------------- | ---- |
   | whitespace, `1 i j l ł I J . , : ; ' ’ \| ! - / ( )` | 0.35 |
   | `f t r`                                              | 0.41 |
   | `m w M W % @`                                        | 1    |
   | other lower-case letters, digits, `–`                | 0.64 |
   | other upper-case letters, `+ € & ? " „ ”`            | 0.77 |
   | anything else (an emoji is one of these)             | 1.34 |

6. **Size.** The parent is a container (`@container`). `line`:
   `font-size: max(1rem, min(var(--big-max), 100cqi / em))`. `wrap`: the same with `0.6 * var(--big-max)`.
   `plain`: 1.125 rem. Weight 800, letter spacing −0.04 em, `overflow-wrap: anywhere`, never `nowrap`:
   below 1 rem the text wraps instead of leaving the card. The caller sets `--big-max`.
7. The prefix is in the same element, on its own line above, at `max(1rem, 0.3em)`, followed by a space, so
   the text is read and copied as "do 5000 zł". The line break is generated content. The paragraph has
   `line-height: 0` and each part carries its own: 1.04 for the value (1.15 in `plain`), 1.2 for the prefix.
   A line height on the paragraph would leave a band as tall as the big text around the small prefix.

| `--big-max`, base / 48 rem / `desk`    |                     |
| -------------------------------------- | ------------------- |
| grid card that takes a whole phone row | 5 / 2.5 / 4 rem     |
| grid card that shares a phone row      | 1.625 / 2.5 / 4 rem |
| entry page                             | 5 / 9 / 10.5 rem    |

A screen keeps at least 0.5 rem free above `BigText` (1 rem in the grid, 1.5 rem on the entry page): with a
line height of 1.04 the accents of the first line rise above its box.

**Which text is big** is decided in one function, `headlineOf(entry, now)` in `cardData.ts`:

| Entry                                     | Big text               | Line below it               |
| ----------------------------------------- | ---------------------- | --------------------------- |
| event types (event, szkolenie, hackathon) | short main date        | amount, if any              |
| news                                      | short publication date | amount, if any              |
| any other, with an amount                 | amount, trimmed        | full main date (`mainDate`) |
| any other, without                        | short main date        | none                        |

**Short main date** (Warsaw calendar days): "14 sty"; "23–25 sty" within a month; "28 sty – 3 lut" across
months; "Do 18 stycznia" for a deadline; "Bez terminu". A date 300 or more calendar days from today, either
way, also has its year. In a range one such end is enough: the year stands once at the end ("5–6 lis 2027"),
or at both ends when the years differ ("30 gru 2027 – 2 sty 2028"). So a near date in another year, also a
range across New Year, shows no year. `<time dateTime>` as in `mainDate`.

### 5.2 Home page

- `h1` "Kwadratowy Kompas" stays visible in every state. Order: search (at most 36 rem wide from 48 rem),
  type filter, featured grid, `h2` "Wszystkie okazje" and the list (label "Okazje"), then the RSS and calendar
  links.
- **Grid:** up to three featured entries from the existing query, under an `sr-only` `h2` "Wyróżnione".
  Phone: first card full width, the other two side by side, a lone second one full width. From 48 rem:
  equal columns, as many as there are cards. On `narrow`: one column. With none, no heading and no gap. It has
  no loading placeholder, and if its query fails the page shows no grid and no message.
- **Grid card:** type (coloured word), labels, `BigText` in the type colour, title link (`h3`), summary,
  then organizer and the line below from §5.1. The summary is on every card, also on a phone. Cards in a row
  are equally high. No place.
- **Small phone card** (two side by side): padding 1 rem / 0.875 rem, type and labels 0.875 rem, one below
  the other. At 352 px that leaves 127 px, and the longest single word, a "Sponsorowane" label, needs 122.
  A label may wrap between words ("Zapisy zamknięte"), never inside one.
- **List:** every opportunity, also those in the grid. Neutral colours. **Row:** title link (`h3`),
  summary, a line with type, organizer, place and amount, labels, and on the right the slanted date. The rows
  form one rounded block with thin lines between them.
- **Slanted date:** caption "Od", "Do" or "Od–do", white day, month (with the year under the rule of §5.1).
  An event with only a start, or ending the same day, has "Od". News in search results: "Z dnia" and the
  publication day. The drawing is `aria-hidden` and cannot be selected; an `sr-only` `<time>` holds the full
  text of `mainDate`, or for news "Opublikowano" and the full date, so a copied row has the full date once.
  No date: "Bez terminu" as plain visible text, without `<time>`. The slant turns about the middle of the row
  and is painted behind the row's text. On `narrow` the date moves below the text and loses the slant.
- **Filter:** pills with `aria-current`. One scrolling row on a phone, with no scrollbar; wrapped from 48 rem
  and on `narrow`. Address values are as before (`?typ=ogloszenie`). In the scrolling row:
  - the current pill is scrolled into view on arrival and on a change of type; a pill focused from the
    keyboard is scrolled into view and wins over the current one;
  - where a pill would end exactly at the edge, the gap grows so that one pill is cut and shows that more
    follow;
  - only a change of width or a late web font moves the row again, not a change of height (a phone's toolbar
    or keyboard), and a row the reader has scrolled keeps its place. Any change of position counts, also the
    browser's own scroll on Tab, so after that the current pill can be out of view.
- **Search results** use the same row. The count is still announced only here.

### 5.3 Entry page

- Above the cards, in every state, a `link-block` "Okazje" with an arrow, to `/`.
- Below it one live region, above the cards: "Wczytuję…", "Ten wpis jest niedostępny." or the archive notice
  (`on-paper`).
- **Header card:** type, labels, `BigText`, `h1`, summary, organizer. "Zobacz aktualne okazje" (no such
  entry), the error card and the offline text are in it too, under the `h1`.
- **Facts card:** a `dl` with "Kwota", "Miejsce", then "Termin: Bez terminu" (no main date, not for news),
  "Początek", "Koniec", "Zapisy do" or "Zgłoszenia do", "Opublikowano"; then the organizer link with
  `buttonClass("primary")`, in the archive `"secondary"`, and the host it leads to. With no fact and no link
  there is no card and no second column.
- **Body card:** `h2` "Szczegóły" and the text, then sources and promo lines. Text and sources are limited to
  `52ch`, about 66 characters of Polish text in a line (`ch` is the width of "0", wider than the average
  letter).
- One column; from `desk` the facts card is a 25 rem column on the right that sticks 1.25 rem from the top
  and scrolls inside itself when it is taller than the window. DOM order is header, facts, body.
- The `h1` is the same mounted element while loading, loaded and after an error, so focus and the page title
  hold. After "Wczytaj ponownie" the focus goes to the `h1`; if the retry fails and the focus is still there,
  the error takes it.
- News: the big text is the publication date, with the year only under the rule of §5.1. No facts row says it
  again, so the page does not show the word "Opublikowano"; the full date is in `dateTime`.

### 5.4 News

- **Card:** publication day in large type with month and year, title link (`h2`), summary, organizer, the
  amount if the news has one, labels. No type word (the whole page is news) and no "Czytaj dalej". The whole
  card is the target of the title link. A screen reader gets "Opublikowano" and the full date once.
- Phone: `min-height: 85svh`, and 5 rem less for the first card, because the header and the visible `h1` are
  above it; so with a short summary the next card shows. A longer card grows. On `narrow` no minimum.
- The first card is `on-paper`, with `ink-muted` secondary text.
- From 48 rem two columns: the first card spans both, the next two share a row; a second news with no third
  takes the whole row. From `desk` three columns: the first card spans two columns and two rows, or all three
  when it is alone; a second with no third takes the third column, both rows high. A long summary on the
  second or third card makes the first one taller.
- From 48 rem each card from the fourth on is a full-width row with the slanted date of §5.2, without a
  caption, so it shows the year only under the rule of §5.1. Below 48 rem it looks like cards two and three.
- DOM order is date order.

### 5.5 States

Loading: "Wczytuję…" in the live region, plus one still, `aria-hidden` placeholder row (under the header card
on the entry page, which meanwhile keeps room above the `h1`). One row, because after Back a taller loading
page lets the browser restore a position that hides the focused `h1`. Empty, offline and error: a card with the text, and a button where there is one. A failed query shows "Coś poszło
nie tak. Spróbuj ponownie." with "Wczytaj ponownie" on `/`, `/w/:slug` and `/newsy`. Disconnected: the banner
from N1. The copy of before N2 stays, except "Wszystkie
okazje" for the list heading. New words: "Okazje" (the back link), "Szczegóły", "Kwota", "Termin" and the
captions of the slanted date.

## 6. Accessibility, both PRs

| Topic          | Rule                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 320 px         | no horizontal page scroll at 320, 360, 768 and 1360 px. Only the filter row may scroll inside itself. For every screen                                                                                        |
| Text 200 %     | browser font size 32 px at 360 px width: no cut-off or overlapping text, no horizontal scroll                                                                                                                 |
| Contrast       | text at least 4.5:1, control borders and focus at least 3:1; `scripts/theme.test.ts` computes the token pairs                                                                                                 |
| Focus          | 3 px outline, `ink` on paper. Where a parent clips, it gets room for the outline or `outline-offset: -3px`. Not hidden under the header, also with Shift+Tab                                                  |
| Targets        | at least 44 × 44 px, except links inside a sentence. A whole card or row is clickable through its title link; other links stay above that layer                                                               |
| Reduced motion | no transition, animation or smooth scrolling                                                                                                                                                                  |
| Forced colours | current item, disabled state and focus visible without backgrounds; slanted shapes hidden. Grid, entry and news cards get a border there; `Card` and the list block have no edge and are separated by spacing |
| Colour         | type, role and state are always also a word                                                                                                                                                                   |

Print is not covered: the pages have no print style.

## 7. Order

N1 first, then N2. N2 and the RSS and calendar links both live in `HomePage.tsx`, so those links keep
the new look. New screens use tokens from the start; `scripts/theme.test.ts` fails on the old classes.
The design's layouts for the panel and the account page are a later task.

## 8. Tasks

One commit each, tests included, `npm run verify` green after each. "Files" is the complete list a task may
touch, plus tests next to them.

### N1, `feat/56-new-look-base`, "Closes #56"

| Task | Work                                                                                    | Done when                                                                                                                                                                                                                                                                                                                                                                                               | Files                                                                                                                                                                                 |
| ---- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1   | Search (§4.5)                                                                           | "Łodz", "lodz", "Łódź", "ŁÓDŹ" and the NFD form find an entry with "Łódź", in `search` and `searchEntries`; also with rows inserted directly with `searchText` "startup łódź lodz" and "startup łódź startup lodz"; a query of only spaces or combining marks returns nothing                                                                                                                           | `convex/lib/entries.ts`, `convex/entries/queries.ts`, `convex/moderation/queries.test.ts`                                                                                             |
| T2   | Tokens, font, `index.html` (§4.1, §4.2), palette not dropped yet, root still light      | contrast test on token pairs; test of the two hashes and the 64 KB budget; in `dist` each preload address equals the one in the CSS; no other domain in the font addresses                                                                                                                                                                                                                              | `src/index.css`, `src/fonts/**`, `public/fonts/OFL.txt`, `index.html`, `scripts/theme.test.ts`                                                                                        |
| T3   | Shared components (§4.3)                                                                | tests for variants, both disabled states and the error state; a link with `buttonClass` has the button's look; existing wiring tests unchanged                                                                                                                                                                                                                                                          | `src/components/ui/**`                                                                                                                                                                |
| T4   | Shell (§4.3)                                                                            | tests: current item, skip link moves focus and adds no history entry, accent by `minRole`; "Kod źródłowy" and role links still there                                                                                                                                                                                                                                                                    | `src/app/**`                                                                                                                                                                          |
| T5   | Classes in reader and account screens (§4.4), search row                                | no old class left in these folders; behaviour tests unchanged                                                                                                                                                                                                                                                                                                                                           | `src/features/{entries,account}/**`, `src/routes/**`                                                                                                                                  |
| T6   | Classes in the panel; `StickyStatus`; dark root; drop the default palette; palette test | `scripts/theme.test.ts` passes, and fails when an old class is put back; the sticky queue message is readable and below the header                                                                                                                                                                                                                                                                      | `src/features/{moderation,switches,accounts-admin}/**`, `src/index.css`, `scripts/theme.test.ts`                                                                                      |
| T7   | Checks and docs                                                                         | e2e, offline: no horizontal scroll on `/`, `/newsy`, `/konto`, `/panel` at 320 px, and at 360 px with 32 px text; computed colours of `html`, of a link inside `on-paper` (added by the test, with the ink outline) and of both `data-accent` values; each font file is requested once, from the same origin; `/fonts/OFL.txt` opens. **Hand check** (below) of every existing screen; result in the PR | `e2e/smoke.spec.ts`, `specs/new-look.md`, `docs/architecture.md`; small fixes in `src/index.css`, `scripts/theme.test.ts`, the panel's entry summary and tests of `src/components/ui` |

**Hand check**, in T7 and T14: a local backend with invented entries, one of them with a long unbroken word;
320, 352, 360, 768 and 1360 px; 360 px with 32 px text; no target under 44 px except links in a sentence;
Tab and Shift+Tab; hover; reduced motion; forced colours. Conditions in pixels of T10, T11 and T13 are
checked this way too, and the result goes into the PR.

**32 px text** means the browser's own font size: CDP `Page.setFontSizes` with `standard: 32`. Setting
`font-size` on `html` does not trigger `narrow` and would test the wrong layout.

### N2, `feat/57-new-look-reader`, "Closes #57", after N1

| Task | Work                                                             | Done when                                                                                                                                                                                                                                       | Files                                                                                                       |
| ---- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| T8   | `bigText`, `BigText`, short main date (§5.1)                     | table tests: prefix kept in any case, "do ustalenia" and "Nagroda do 5000 zł" left whole, 16/17 and 40/41 characters, digit grouping, 100 characters with and without spaces, emoji; date tests with month and year borders and Warsaw midnight | `src/features/entries/**`                                                                                   |
| T9   | List row, slanted date, search results, list states (§5.2, §5.5) | a featured entry is also in the list; each row has its summary, the type as a word and one readable date, for news the publication date; tests of `?q=`, Back, "Pokaż więcej" and focus pass                                                    | `src/features/entries/**`, `src/routes/HomePage.tsx`, `e2e/smoke.spec.ts`                                   |
| T10  | Type filter (§5.2)                                               | tests of `?typ=`, `aria-current` and unsent search text pass; the current and the focused pill are in view at 320 px                                                                                                                            | `src/features/entries/**`                                                                                   |
| T11  | Featured grid (§5.2)                                             | tests for 0, 1, 2, 3 and more entries; the grid failing leaves the list alone; at 352 and 360 px no type or label breaks inside a word                                                                                                          | `src/features/entries/**`                                                                                   |
| T12  | Entry page (§5.3)                                                | tests: back link in every state; `h1` is the same element from loading to loaded and after an error; archive button secondary; news without a repeated date; sources and promo lines as before                                                  | `src/features/entries/**`                                                                                   |
| T13  | News (§5.4)                                                      | DOM order equals date order; with 1, 3, 4 and 6 news no empty column beside a card from the fourth on; at 360 × 780 px, with a short summary, the top of the second card is on the first screen                                                 | `src/features/entries/**`                                                                                   |
| T14  | Checks and docs                                                  | hand check for `/`, `/w/:slug`, `/newsy` in every state, with amounts of 5, 16, 17, 40, 41 and 100 characters and every label: nothing leaves its card; result in the PR; §5.1 and §5.5 of list-and-moderation.md point here                    | `specs/list-and-moderation.md`, `specs/new-look.md`, `e2e/smoke.spec.ts`, `src/features/entries/*.test.tsx` |

## 9. Acceptance

#56: T1 covers search; T2 tokens, font and contrast; T3–T6 components, menu and existing screens; T7 the
320 px, 200 %, focus and target checks. #57: T8 the big text and "do"; T9 and T11 the list, grid, summaries
and type as a word; T12 and T13 the entry page and news; T9–T13 states; T9 and T10 unchanged addresses,
search and filters; T14 the whole.

Not covered by any task, to be said in the PR: a real phone, Safari, Firefox, a screen reader and print.

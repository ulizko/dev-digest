# M4 — Conventions: evidence links to GitHub

Status: done

Доробка M4 (`M4-conventions.md`) за критерієм P2 ДЗ: «Клік по доказу веде до
файла на GitHub». Зачіпає сервер (схема, міграція, extract, контракт) і клієнт
(картка конвенції).

## Навіщо

Доказ конвенції — цитата з файла. Щоб перевірити її в контексті, треба
відкрити файл саме на цих рядках. Зараз картка показує лише шлях текстом
(`ConventionCard.tsx:44`), без рядків і без посилання.

## Цілі

Як користувач я можу:

1. Бачити в доказі шлях із рядками, як у макеті: `client/src/components/ui/Button/Button.jsx:33–36`
   (`:25` для одного рядка).
2. Клікнути по ньому й відкрити файл на GitHub у новій вкладці, підсвічений на
   цих рядках, у тому коміті, який аналізувався.

## Критерії приймання

- `extract` для кожного збереженого кандидата пише `evidence_start_line`,
  `evidence_end_line` (1-based, рядки оригінального файла) і `evidence_sha` —
  HEAD клону на момент сканування. Три стовпці або всі заповнені, або всі `null`.
- `extract` читає HEAD до семплювання і після; якщо він змінився (паралельний
  resync зробив `reset --hard`), запит падає з 409 «Repository changed during
  the scan — run it again», нічого не записавши. Тихо зберегти рядки не з того
  коміту гірше, ніж попросити повторити.
- Рядки рахуються тим самим пошуком, що перевіряє цитату: одна функція
  повертає `{ start, end }` або `null`; `null` = кандидат відкидається, як зараз.
  Окремого другого пошуку немає.
- Цитата з іншими відступами чи переносами, ніж у файлі, теж знаходиться
  (нормалізація пробілів, як зараз), а рядки вказують на оригінал. `\r\n`
  рахується одним переносом, порожні рядки на початку файла не зсувають номер.
- Цитата, що трапляється у файлі кілька разів, посилається на перше входження:
  текст той самий, тож це такий самий доказ правила.
- `GET /repos/:id/conventions` повертає `evidence_location: { start_line,
  end_line, sha } | null` — одне поле, щоб не було часткових станів;
  `start_line ≥ 1`, `end_line ≥ start_line`.
- Картка з `evidence_location`: посилання
  `https://github.com/{full_name}/blob/{sha}/{path}#L{start}-L{end}`
  (`#L{start}` для одного рядка) через наявний `githubBlobUrl`.
- Картка без `evidence_location` (рядки зі сканувань до цієї зміни): посилання
  на файл у `default_branch` без якоря рядків; текст — лише шлях.
- Поки активний репо не завантажився (немає `full_name` чи `default_branch`),
  шлях показується текстом без посилання — без URL з заглушкою «repository».
- Посилання відкривається в новій вкладці (`target="_blank"`, `rel="noreferrer"`).
- Re-scan і Accept/Reject/Edit працюють як раніше. Прийняті конвенції зі старих
  сканувань лишаються без рядків: Re-scan не чіпає прийняті рядки, а новий
  кандидат з тим самим правилом відкидається як дублікат.

## Не-цілі

- Перерахунок рядків для вже збережених конвенцій (зокрема збагачення прийнятих
  рядків під час Re-scan).
- Читання семплів з git-об'єктів (`git show <sha>:<path>`) замість робочого
  дерева: перевірка HEAD до і після закриває гонку з resync дешевше.
- `response`-схеми в роутах конвенцій: у репозиторії жоден роут їх не
  оголошує (див. M3.1), M4 тримається цього ж.
- `CHECK` у БД на узгодженість трьох стовпців: їх пише лише `extract`, а DTO
  збирає `evidence_location` тільки коли всі три не `null`.
- Посилання на інші хости, ніж github.com (інших у DevDigest немає).
- Показ рядків у тілі скіла (`Detected in \`path:a–b\``) — окремий крок, якщо
  знадобиться.

## Як працює зараз

- `verifyCandidates` (`src/modules/conventions/helpers.ts:59`) нормалізує текст
  семплу й цитату (`\s+` → пробіл) і перевіряє `includes`. Позиції в оригіналі
  не зберігаються.
- `truncateSample` бере перші 200 рядків, тож номер рядка в семплі дорівнює
  номеру у файлі.
- `container.git.currentHead(repo)` повертає HEAD клону
  (`src/adapters/git/simple-git.ts:228`).
- Таблиця `conventions`: `evidence_path`, `evidence_snippet` без рядків і sha
  (`src/db/schema/knowledge.ts:31`).
- Клієнт: `githubBlobUrl(fullName, sha, file, start, end)` уже є
  (`client/src/lib/github-urls.ts:24`); `ConventionsView` знає `fullName` і
  активний репо (з `default_branch`).

## Дизайн

### Сервер (за `onion-architecture`)

| Що | Де |
|---|---|
| Схема | `conventions.evidenceStartLine`, `evidenceEndLine` (`integer`), `evidenceSha` (`text`), усі nullable; `pnpm db:generate` → нова міграція |
| Пошук | `locateSnippet(text, snippet): { start, end } \| null` у `helpers.ts`: один прохід по оригінальному тексту будує нормалізований рядок (пробільні серії → один пробіл) і паралельний масив «індекс UTF-16 → номер рядка»; номер росте на кожному `\n`, тож `\r\n` дає один перенос. Нормалізована цитата обрізана й починається та закінчується непробільним символом, тому `indexOf` на необрізаному тексті дає ту саму відповідь, що й поточний `includes` на обрізаному; повертає рядки першого й останнього символу збігу |
| Перевірка | `isGrounded` використовує `locateSnippet` замість `includes`; `verifyCandidates` повертає `VerifiedConvention` з `startLine`, `endLine` |
| Extract | `ConventionsService.extract`: `head = currentHead` до `sample`, ще раз після виклику моделі; різні → `new AppError('repo_changed', …, 409)` (окремого класу для одного місця не заводжу); інакше `sha` іде в `replacePending`, який пише його в кожен новий рядок |
| DTO | `toCandidate` віддає `evidence_location`: об'єкт, коли всі три стовпці не `null`, інакше `null` |

### Контракт (`server/src/vendor/shared/contracts/knowledge.ts`, потім копія в client)

```ts
export const ConventionCandidate = z.object({
  …,
  evidence_location: z
    .object({
      start_line: z.number().int().positive(),
      end_line: z.number().int().positive(),
      sha: z.string().min(1),
    })
    .refine((l) => l.end_line >= l.start_line)
    .nullable(),
});
```

Поле обов'язкове (`nullable`, не `optional`), тож фікстури з `ConventionCandidate`
треба оновити: `ConventionCard.test.tsx`, `ConventionsView.test.tsx`,
`ConventionSkillModal.test.tsx`, `ConventionSkillModal/helpers.test.ts`.

### Клієнт (за `ui-architecture`)

| Що | Де |
|---|---|
| Пропси | `ConventionsView` передає в `ConventionCard` `repo: { fullName, defaultBranch } \| null` — реальні дані активного репо, `null` поки він не завантажився (не локалізована заглушка) |
| Посилання | `ConventionCard`: `<a>` замість `<code>` для шляху, якщо `repo` не `null`; текст `path:start–end`; URL через `githubBlobUrl(repo.fullName, loc?.sha ?? repo.defaultBranch, path, loc?.start_line, loc?.end_line)` |
| Стиль | `styles.ts`: `path` отримує вигляд посилання (колір `--accent`, підкреслення на hover) |

## Тести

- `test/conventions-helpers.test.ts` (unit): `locateSnippet` — однорядкова
  цитата; багаторядкова з іншими відступами → правильні `start`/`end`; цитата
  з першого рядка; файл з порожніми рядками на початку; `\r\n`; цитата, що
  трапляється двічі → перше входження; не знайдено → `null`; `verifyCandidates`
  повертає рядки.
- `conventions.it.test.ts`: після `extract` `evidence_location` з `sha` мок-git
  є у відповіді `GET /repos/:id/conventions`; HEAD змінився між початком і
  кінцем → 409 і жодного нового рядка; рядок без рядків → `evidence_location: null`.
- `ConventionCard.test.tsx` (RTL): `href` з `#L33-L36` і sha; один рядок →
  `#L25`; без `evidence_location` → `blob/main/path` без якоря; `repo: null` →
  посилання немає; `target="_blank"`.

## Перевірка вживу

Re-scan на `ulizko/dev-digest` → клік по доказу відкриває GitHub на тих самих
рядках, що й цитата на картці.

# M4 — Conventions Extractor

Status: done

Домашнє завдання до лабораторної 2. Фіча сама пропонує скіл: аналізує
репозиторій, знаходить домовленості команди про код (conventions), дає
переглянути їх і зібрати з прийнятих один скіл `repo-conventions`, який далі
лінкується до агента (M3.3) і йде в промпт рев'ю. Сервер (вибірка, виклик
моделі, перевірка доказів, збереження) і клієнт (сторінка Conventions,
модалка скіла).

## Навіщо

Писати скіл з правилами репо вручну довго, а модель без прив'язки до коду
вигадує правила, яких у репо немає. Extractor дає моделі реальні файли,
а кожну знахідку перевіряє кодом: файл-доказ існує і містить наведений
фрагмент. Без доказу знахідка не потрапляє ні в базу, ні в UI. Людина
вирішує, що з цього стане правилом.

## Цілі

Як користувач я можу:

1. Запустити аналіз репозиторію на conventions.
2. Побачити всі знайдені conventions, кожну з доказом із коду (шлях і
   фрагмент) і впевненістю.
3. Прийняти або відхилити кожну знахідку.
4. Відредагувати текст окремої знахідки.
5. Відкрити модальне вікно створення скіла з прийнятими знахідками.
6. Відредагувати текст майбутнього скіла, його назву й опис.
7. Зберегти скіл або відмовитися від нього.

## Критерії приймання

### Екстракція: `POST /repos/:id/conventions/extract`

- Репо іншого воркспейсу або невідомий id → 404. Репо без `clone_path`
  (ще не склоновано) → 422 «Repository is not cloned yet».
- **Вхід для моделі збирається кодом, без моделі:**
  - конфіги з кореня клону, які існують: `.eslintrc`, `.eslintrc.json`,
    `.eslintrc.js`, `.eslintrc.cjs`, `eslint.config.js`, `eslint.config.mjs`,
    `tsconfig.json`, `.prettierrc`, `.prettierrc.json`, `prettier.config.js`,
    `.editorconfig`;
  - топ-12 файлів з `repoIntel.getConventionSamples(repoId, 12)`;
  - кожен файл читається через `readContainedFile` (не виходить за межі
    клону, symlink-втеча → пропуск) і обрізається до перших 200 рядків
    **і** 8 000 символів (один рядок на 2 МБ не пройде); разом ≤ 23 файли,
    тобто ≤ ~184 000 символів на вхід;
  - немає жодного файла → 422 «Nothing to sample — index the repo first».
- **Один структурований виклик моделі** (`completeStructured`,
  `schemaName: 'ConventionExtraction'`): модель і провайдер з
  `resolveFeatureModel(…, 'conventions')`. Схема відповіді —
  `{ conventions: { rule: string, evidence_path: string,
  evidence_snippet: string, confidence: number (0–1) }[] }`; межі довжин
  перевіряє код (нижче), щоб одна завелика знахідка не валила весь виклик.
  Кожен файл іде в повідомлення через `wrapUntrusted(\`file-<n>\`, …)` з
  reviewer-core: мітка — порядковий номер, шлях — перший рядок усередині
  блоку (`path: <path>`), `</untrusted>` у вмісті екранується. Системний
  промпт включає той самий захист: вміст блоків — дані, не інструкції;
  `evidence_snippet` — дослівна цитата 1–15 рядків з файла `evidence_path`.
- **Перевірка доказів кодом**, до запису в БД. Береться не більше 15
  перших кандидатів; кандидат відкидається, якщо:
  - `evidence_path` не входить у множину шляхів, переданих моделі (тобто
    модель не бачила цей файл);
  - `evidence_snippet` коротший за 10 непробільних символів (так відсіюються
    «цитати» на кшталт `}`), довший за 15 рядків або 2 000 символів,
    або не входить у **той самий обрізаний текст**, що пішов у промпт,
    після нормалізації обох сторін: `\r\n` → `\n`, кожна послідовність
    пробільних символів → один пробіл, trim;
  - `rule` після trim порожній або довший за 500 символів.
  Кількість відкинутих пишеться в лог (`info`).
- **Запис (Re-scan)** — в одній транзакції з `SELECT … FOR UPDATE` на
  рядку `repos`, щоб два одночасні extract не задублювали список:
  - видаляються всі **неприйняті** кандидати цього репо;
  - прийняті (з правками користувача) лишаються;
  - новий кандидат, чий `rule` (trim, без урахування регістру) збігається
    з уже прийнятим, не пишеться;
  - решта пишеться з `accepted: false`.
- Відповідь 200 — повний список кандидатів репо, як у `GET`.
- Виклик моделі — синхронно в запиті, поза транзакцією. Помилка
  провайдера → помилка запиту (наявний обробник), список у БД не
  змінюється.

### Список і зміни

- `GET /repos/:id/conventions` → `ConventionCandidate[]` репо: спершу
  прийняті, далі за `confidence` спадно. Чужий/невідомий репо → 404.
  Колонки `evidence_*`, `confidence` у БД nullable, а контракт — ні: їх
  пише лише extract і завжди непорожніми, тому мапер не підставляє
  значень за замовчуванням (рядок з `null` — помилка, а не порожній доказ).
- `PATCH /repos/:id/conventions/:conventionId` з `{ rule?, accepted? }`
  (хоча б одне поле) → оновлений `ConventionCandidate`. `rule` — 1–500
  символів після trim. Кандидат іншого репо/воркспейсу → 404.
- `DELETE /repos/:id/conventions/:conventionId` — це **reject**: рядок
  видаляється → `{ deleted: id }`. Після Re-scan відхилене правило може
  повернутися (свідомий компроміс, див. Підходи).

### Скіл: `POST /repos/:id/conventions/skill`

- Тіло `{ name, description, body }` з тими ж обмеженнями, що й
  `POST /skills` (`SkillName`, `SkillDescription`, `SkillBody` з M3.4).
- Створює новий скіл: `type: 'convention'`, `source: 'extracted'`,
  `enabled: true`, версія 1, `evidence_files` — унікальні `evidence_path`
  прийнятих кандидатів репо. → 201 зі `Skill`.
- Немає жодного прийнятого кандидата → 422.
- Кожне збереження створює новий скіл; наявний `repo-conventions` не
  оновлюється.

### UI: `/repos/[repoId]/conventions`

- Пункт **Conventions** у сайдбарі (`NAV`, `href: "/repos/:repoId/conventions"`),
  підсвічується наявним `activeKeyFor`.
- Шапка: «Conventions in `<repo>`», підзаголовок `page.subtitle`, кнопка
  **Run extraction** (порожній список) / **Re-scan** (є кандидати); під
  час запиту — «Scanning…» і кнопка вимкнена.
- Порожній стан — `page.empty.*`; помилка завантаження — ErrorState
  `page.loadError`; помилка екстракції — глобальний toast мутації.
- Картка кандидата: правило, блок доказу (шлях + фрагмент моноширинним
  шрифтом), Confidence — смужка з відсотком (зелена ≥ 0.8, жовта нижче).
  Кнопки: **Accept** (або позначка «Accepted» і **Undo** для прийнятого),
  **Edit**, **Reject**.
- **Edit** перетворює правило на поле вводу з **Save** / **Cancel**;
  Save шле `PATCH { rule }`.
- Над списком — **Accept as Skill (N)**, де N — кількість прийнятих;
  вимкнена при N = 0. Відкриває модалку.
- **Модалка скіла**: поля Name (`repo-conventions`), Description
  («Coding conventions extracted from `<full_name>`.»), Body (textarea),
  зібраний з прийнятих:

  ```md
  # Conventions in <full_name>

  - <rule> (`<evidence_path>`)
  - …
  ```

  **Save skill** → `POST …/conventions/skill` → toast і закриття модалки;
  **Cancel** / Escape нічого не шле.

## Не-цілі

- Окремий стан «відхилено» в БД (і, отже, пам'ять відхилених між
  скануваннями).
- Номери рядків у доказі (`src/x.ts:23-31` з макета) — контракт має лише
  шлях; фрагмента достатньо.
- Двокроковий діалог з моделлю (вибір файлів моделлю,
  `ConventionFileSelection`) — вибірку робить код.
- Фонова job для екстракції, стрімінг прогресу.
- Оновлення раніше збереженого скіла; кнопка «Accept as Skill» на кожній
  картці (як на макеті) — скіл один на всі прийняті.
- Автоматичний лінк скіла до агента — це робиться руками у вкладці Skills
  агента (M3.3).

## Як працює зараз

- Таблиця `conventions` є (`src/db/schema/knowledge.ts:31`): `rule`,
  `evidence_path`, `evidence_snippet`, `confidence`, `accepted`, `repo_id`
  (nullable, cascade). Модуля, роутів і клієнтської сторінки немає.
- Контракт `ConventionCandidate` є (`src/vendor/shared/contracts/knowledge.ts:157`).
- `repoIntel.getConventionSamples(repoId, n)` → шляхи без тестів/конфігів;
  повертає `[]`, якщо `REPO_INTEL_ENABLED=false` або репо не проіндексоване
  (`src/modules/repo-intel/service.ts:630`).
- `readContainedFile` (`src/platform/contained-read.ts:18`) безпечно читає
  файл клону.
- Feature model `conventions` є в Settings (дефолт `openai/gpt-5.4`);
  `resolveFeatureModel` (`src/modules/settings/feature-models.ts`).
- `MockLLMProvider` має `structuredBySchema` (`src/adapters/mocks.ts:52`).
- `SkillsService.create` завжди пише `source: 'manual'`
  (`src/modules/skills/service.ts:31`); у Drizzle-enum уже є `convention`
  і `extracted`.
- Клієнт: `messages/en/conventions.json` має тексти сторінки й картки;
  `activeKeyFor` впізнає `/conventions`; пункту в `NAV` немає.

## Дизайн

### Сервер (за `onion-architecture`)

| Що | Де |
|---|---|
| Роути | `src/modules/conventions/routes.ts`: `POST /repos/:id/conventions/extract`, `GET /repos/:id/conventions`, `PATCH`/`DELETE /repos/:id/conventions/:conventionId`, `POST /repos/:id/conventions/skill`; реєстрація в `src/modules/index.ts` |
| Сервіс | `src/modules/conventions/service.ts`: `extract` (вибірка → модель → перевірка → `repo.replacePending`), `list`, `update`, `reject`, `createSkill` (через `SkillsRepository.insert` з `source: 'extracted'`, `evidenceFiles`) |
| Чисті функції | `src/modules/conventions/helpers.ts`: `normalizeSnippet`, `verifyCandidates(candidates, sampled)`, `buildMessages(files)` (через `wrapUntrusted`), `truncateSample` |
| Скіли | `InsertSkill` отримує `evidenceFiles?`; `SkillName` і схема полів скіла експортуються з модуля skills і перевикористовуються роутом conventions |
| Репозиторій | `src/modules/conventions/repository.ts`: `list`, `get`, `update`, `delete`, `replacePending(repoId, rows)` (транзакція з `FOR UPDATE` на `repos`), `acceptedPaths` |
| Константи | `src/modules/conventions/constants.ts`: список конфігів, 12 файлів, 200 рядків, 15 кандидатів, ліміт `rule` |
| Контракти | `ConventionUpdate`, `ConventionSkillInput` у `knowledge.ts`; копія в client, `diff -r` порожній |

Схема БД і міграції не змінюються.

### Клієнт (за `ui-architecture`)

| Що | Де |
|---|---|
| Роут | `src/app/repos/[repoId]/conventions/page.tsx` (тонкий) |
| Сторінка | `_components/ConventionsView/` — шапка, кнопки, список, стани |
| Картка | `ConventionsView/_components/ConventionCard/` — правило, доказ, Confidence, Accept/Undo, Edit, Reject |
| Модалка | `ConventionsView/_components/ConventionSkillModal/` — `Modal` з `@devdigest/ui`, поля, Save/Cancel; `buildSkillBody` у `helpers.ts` |
| Дані | `src/lib/hooks/conventions.ts` + `src/lib/api.ts`: `useConventions`, `useExtractConventions`, `useUpdateConvention`, `useRejectConvention`, `useCreateConventionSkill` (інвалідує `conventions` і `skills`) |
| Меню | `src/vendor/ui/nav.ts`: пункт `conventions` |
| Тексти | `conventions.json`: Accept/Undo/Edit/Reject/Save/Cancel, модалка, toast |

## Підходи (розглянуті)

- **Reject:** видалення рядка (обрано користувачем) проти колонки
  `status` (міграція + зміна контракту, зате відхилене не повертається).
- **Re-scan:** заміна неприйнятих зі збереженням прийнятих (обрано
  користувачем) проти повної заміни (губить рішення й правки) і проти
  злиття за схожістю (потребує нечіткого порівняння).
- **Збереження скіла:** окремий роут з `source: 'extracted'` (обрано
  користувачем) проти `POST /skills` (він завжди пише `manual`).
- **Виконання:** синхронний запит (обрано користувачем) проти job у
  `JobRunner` — один виклик моделі не виправдовує черги й опитування.

### Рев'ю спеки (Codex, red-team)

Прийнято: файли в промпті через `wrapUntrusted` з номером замість шляху в
атрибуті; доказ перевіряється лише в межах вибірки і того самого
обрізаного тексту, що бачила модель; ліміт символів на файл; межі довжин
кандидата задано явно; `evidenceFiles` в `InsertSkill` і спільні схеми
полів скіла; мапер без значень за замовчуванням для nullable колонок.

Відхилено:
- *Тіло скіла — канал ін'єкції в промпт рев'ю.* Тіло скіла — інструкції
  за задумом (як і ручний скіл M3.1); у модалці людина читає й редагує
  кожне правило перед збереженням, і саме вона — бар'єр довіри. Обгортка
  `<untrusted>` зробила б скіл непрацездатним (див. M3.4, не-цілі).
- *Lease на екстракцію, 409 і блокування PATCH/DELETE.* Локальний
  одноюзерний інструмент, кнопка під час сканування вимкнена. `FOR UPDATE`
  серіалізує запис, тож дублів немає; дві паралельні екстракції коштують
  два виклики і виграє остання — прийнятно. PATCH, що закомітився до
  Re-scan, зберігає прийнятого; після — 404, і список оновлюється.

## Тести

- `test/conventions-helpers.test.ts` (unit): `verifyCandidates` — точна
  цитата проходить; з іншими відступами/`\r\n` проходить; вигаданий рядок,
  порожній фрагмент, > 15 рядків, шлях поза вибіркою, цитата з частини
  файла після обрізання, `rule` > 500 — відкинуті; більше 15 кандидатів →
  15. `truncateSample` — 200 рядків і 8 000 символів (один довгий рядок).
  `buildMessages` — `</untrusted>` і лапки в шляху/вмісті не закривають
  блок. `buildSkillBody` (клієнт).
- `test/conventions.it.test.ts` (Postgres + `MockLLMProvider` зі
  `structuredBySchema.ConventionExtraction`, клон — тимчасова тека з
  файлами, `repoIntel` — мок `getConventionSamples`):
  - extract пише лише кандидатів з доказом: вигаданий файл, вигаданий
    фрагмент, шлях `../`, реальний файл поза вибіркою — відкинуті;
  - Re-scan видаляє неприйнятих, лишає прийнятого з правкою, не дублює
    правило, що збігається з прийнятим;
  - репо без клону → 422; немає файлів для вибірки → 422; чужий репо → 404;
  - PATCH `rule`/`accepted`, порожній `rule` → 422, чужий кандидат → 404;
    DELETE видаляє;
  - `POST …/skill` → 201, `type: 'convention'`, `source: 'extracted'`,
    `evidence_files` з прийнятих; без прийнятих → 422; назва з переносом
    рядка → 422.
- Клієнт: `ConventionsView.test.tsx` — порожній стан → Run extraction шле
  запит; картка показує правило, шлях, фрагмент, відсоток; Accept/Reject/Edit
  шлють потрібні запити; Accept as Skill вимкнена без прийнятих, відкриває
  модалку з тілом із прийнятих; Save шле відредаговані поля; Cancel нічого
  не шле.
- Ручна перевірка в запущеному застосунку: дешева модель у Settings →
  extract на реальному репо → прийняти кілька → зберегти скіл →
  прилінкувати до агента → запустити рев'ю, скіл видно в trace.

## Рішення, прийняті мною (перевірте)

- Вхід: 11 імен конфігів з кореня, 12 файлів, 200 рядків і 8 000 символів
  на файл; до 15 кандидатів, фрагмент ≤ 15 рядків / 2 000 символів.
- Нормалізація пробілів при перевірці фрагмента (модель часто міняє
  відступи); перевірка в тому тексті, що бачила модель.
- Дубль при Re-scan — точний збіг `rule` без регістру й крайніх пробілів.
- `rule` ≤ 500 символів; поля скіла — ліміти M3.4.
- Скіл зберігається увімкненим: правила походять з власного коду репо й
  перевірені людиною (на відміну від імпорту M3.4).
- Сортування: прийняті вгорі, далі за впевненістю.
- Кнопка картки «Accept» замість «Accept as Skill» з макета; «Accept as
  Skill (N)» — одна над списком.

# M3.4 — Skills: import from file

Status: done

Четверта з п'яти частин кроку 2 лабораторної 2 (сховище і список → редактор →
прив'язка й промпт → **імпорт** → агент і експеримент). Сервер (розбір файлу,
збереження) і клієнт (меню Add Skill, прев'ю в панелі, позначка на картці).

## Навіщо

Скіли пишуть не лише вручну: їх приносять файлом `.md` або архівом із
папкою скіла (`SKILL.md` поруч зі скриптами). Імпорт дістає з файлу ядро
скіла — назву, опис, тіло — і показує прев'ю; зберігає лише після
підтвердження. Чужий скіл — це чужі інструкції в промпті агента, тому
імпортований скіл зберігається **вимкненим** з позначкою «needs vetting»
і не потрапляє в жоден промпт, поки користувач сам його не ввімкне.
Виконувані частини архіву не розпаковуються й не зберігаються. У M3.5
через імпорт заводиться один зі скілів Test Quality Reviewer.

## Цілі

Як користувач я можу:

1. На сторінці Skills натиснути **Add Skill ▾** → **Import from file** і
   вибрати `.md` або `.zip`.
2. Побачити прев'ю в бічній панелі: форма з M3.2, заповнена назвою, описом,
   типом `custom` і тілом; над нею попередження про довіру; під нею список
   файлів архіву, які **не** імпортовано. Поля можна поправити.
3. Натиснути **Import skill** — скіл зберігається вимкненим, панель показує
   його прев'ю, картка в сітці має позначку **needs vetting**. **Cancel**
   нічого не зберігає.
4. Увімкнути скіл перемикачем на картці — позначка зникає, скіл можна
   прив'язувати й він піде в промпт (M3.3).

## Критерії приймання

### Прев'ю: `POST /skills/import/preview`

Тіло `{ filename, content_base64 }`; нічого не пише в БД; відповідь
`{ name, description, type: 'custom', body, ignored: string[] }`.

- **Текст:** декодується як UTF-8 з `fatal: true`; невалідний UTF-8 → 422.
- **Frontmatter:** блок між `---` на першому рядку і наступним `---`;
  рядки `key: value`, беруться лише `name` і `description`, лапки
  знімаються. Тіло — решта файлу, обрізана.
- **Без frontmatter `name`:** `.md` — текст першого заголовка `#`, інакше
  ім'я файлу без розширення; `.zip` — назва папки, де лежить `SKILL.md`,
  інакше ім'я архіву без розширення. Без `description` — порожній рядок
  (користувач заповнить у прев'ю).
- **Архів `.zip`:**
  - читається центральний каталог; записів > 256 → 422; zip64 і
    шифровані записи → 422;
  - шляхи нормалізуються (`\` → `/`); абсолютні шляхи, сегменти `..`,
    `.` чи порожні, керівні символи → 422 для всього архіву;
  - ядро — `SKILL.md` (без урахування регістру) з найменшою кількістю
    сегментів; два кандидати однакової глибини → 422 («ambiguous»);
    немає жодного → 422;
  - розпаковується **лише** обраний запис: метод stored або deflate
    (`zlib.inflateRawSync` з `maxOutputLength` 100 КБ — бомба
    обривається на ліміті), розмір і CRC32 (`zlib.crc32`) звіряються з
    каталогом, розбіжність → 422;
  - решта записів (скрипти, інші `.md`, бінарники, папки) лише
    перелічуються в `ignored` за нормалізованим шляхом і ніколи не
    розпаковуються.
- **Ліміти:** файл ≤ 512 КБ після декоду base64 (клієнт не надсилає більший
  — показує помилку одразу); розпакований `SKILL.md` ≤ 100 КБ; `body` ≤
  50 000 символів уже на прев'ю → 422 з людським повідомленням.
- Інше розширення, пошкоджений архів, порожнє тіло → 422.

### Збереження і обмеження полів

- `POST /skills/import` з `{ name, description, type, body }` створює скіл
  з `source: 'imported_file'`, `enabled: false`, версія 1 → 201.
- Спільні правила для `POST /skills`, `PUT /skills/:id`, `POST
  /skills/import`: `name` — один рядок без керівних символів, 1–100
  символів; `description` 1–1 000; `body` 1–50 000. Порушення → 422. Так
  назва (вона йде в промпт як `### <name>`) не може вставити свої розділи.

### UI

- Картка й прев'ю показують **needs vetting** (з `title`
  «Untrusted source — vet before enabling»), коли `source` імпортований
  (`imported_file`, `imported_url`, `community`) і скіл вимкнений.
- Попередження в прев'ю імпорту чесне: «Imported skills are saved disabled.
  Once you enable one, its body becomes instructions in the agent's prompt
  — read it first.» Рядки шаблону, що обіцяють обгортання як untrusted
  data (`file.bodyHint`, `preview.untrustedNotice`), замінюються.
- `SkillSource` отримує `imported_file` (контракт і Drizzle-enum);
  `listItem.source.imported_file` = «Imported file». Міграція не потрібна
  (колонка `text` без обмеження в БД).

## Не-цілі

- Імпорт з URL і пошук community-скілів.
- `.tar.gz`, `.skill`, zip64, кілька скілів з одного архіву.
- Збереження решти файлів архіву (references, scripts) — лише ядро.
- Обгортання тіла імпортованого скіла як `<untrusted>` у промпті: рушій
  каже моделі ігнорувати такі блоки, скіл перестав би працювати.
- Окремий стан «перевірено» в БД (позначка — це `імпортований ∧ вимкнений`).
- Сумарний бюджет токенів на всі скіли агента (відома межа з M3.3).

## Як працює зараз

- `SkillsService.create` завжди пише `source: 'manual'`, `enabled` за
  замовчуванням `true` (`src/modules/skills/service.ts:29`).
- `CreateSkillBody` без обмежень довжини (`src/modules/skills/routes.ts:10`).
- `bodyLimit` сервера — 1 МБ (`src/app.ts:50`); більший запит отримує 413
  від Fastify з повідомленням про розмір (`src/app.ts:173`).
- Залежностей для zip/YAML немає; Node 25 має `zlib.inflateRawSync` з
  `maxOutputLength` і `zlib.crc32`.
- Drizzle-схема обмежує `source` своїм enum (`src/db/schema/skills.ts:13`).
- Клієнт: кнопка Add Skill — проста (`SkillsListView.tsx`), `SkillDrawer`
  має режими `view | edit | create`, `SkillForm` керований. У
  `skills.json` уже є `listItem.needsVetting`, `listItem.vettingTitle`,
  `page.menu.fromFile`, `file.import`, `file.importing`.

## Дизайн

### Сервер (за `onion-architecture`)

| Що | Де |
|---|---|
| Zip | `src/modules/skills/zip.ts`: `listZipEntries(buf)` (EOCD → центральний каталог, перевірки шляхів і кількості), `extractEntry(buf, entry, maxBytes)` (локальний заголовок → stored/deflate через `zlib`, звірка розміру й CRC) |
| Розбір | `src/modules/skills/import.ts`: `parseSkillFile(filename, bytes): SkillImportPreview` → `parseMarkdown(text, fallbackName)`, `pickSkillMd(entries)`; помилки — `ValidationError` (→ 422) |
| Сервіс | `SkillsService.previewImport(filename, base64)`, `SkillsService.importSkill(workspaceId, input)` → `repo.insert({ …, source: 'imported_file', enabled: false })` |
| Репозиторій | `insert` приймає `enabled?` |
| Роути | `POST /skills/import/preview` (200), `POST /skills/import` (201); спільні `SkillName`, `SkillDescription`, `SkillBody` для create/update/import |
| Контракти | `SkillSource` + `imported_file` (і в Drizzle-enum); `SkillImportPreview` у `knowledge.ts`; копія в client, `diff -r` порожній |

### Клієнт (за `ui-architecture`)

| Що | Де |
|---|---|
| Кнопка | `SkillsListView`: `Dropdown` **Add Skill ▾** з `Create skill` і `Import from file`; EmptyState CTA лишається «Add Skill» → create |
| Вибір файлу | прихований `<input type="file" accept=".md,.zip">`; > 512 КБ → toast без запиту; `FileReader` → base64 → `usePreviewSkillImport` |
| Панель | `SkillDrawer` отримує режим `import` з `preview`: попередження зверху, `SkillForm` (draft з прев'ю), список `ignored` знизу; футер **Import skill** / Cancel; Save → `useImportSkill` → режим `view` нового скіла |
| Позначка | `SkillCard` і прев'ю: `Badge` «needs vetting» з `title`, коли `isUnvetted(skill)` (`src/lib/skill-trust.ts`) |
| Тексти | `skills.json`: `listItem.source.imported_file`, `page.menu.create`, `import.*` (попередження, `ignoredTitle`, toast, `tooLarge`); прибрати неправдиві обіцянки «untrusted data» |

## Підходи (розглянуті)

- **Довіра:** вимкнений + «needs vetting» (обрано користувачем) проти
  збереження увімкненим (немає кроку «перевірив») і проти `<untrusted>`
  у промпті (ламає скіл).
- **Де розбирати:** сервер (обрано користувачем) проти браузера.
- **Zip:** спершу обрано `fflate`; рев'ю спека показало, що його
  `unzipSync` довіряє заявленому в архіві розміру (бомба з підробленим
  розміром інфлейтиться до кінця, надлишок мовчки відкидається) і не
  перевіряє CRC. Замінено на власне читання центрального каталогу +
  вбудований `zlib` (`maxOutputLength` обриває бомбу, `crc32`), без нової
  залежності. **Потребує повторного підтвердження.**

## Тести

- `test/skills-zip.test.ts` (unit): архіви збираються в тесті (stored і
  deflate через `zlib.deflateRawSync`): каталог читається; `..`,
  абсолютний шлях, `\`-шлях нормалізується; > 256 записів → 422;
  підроблений малий розмір + великий потік → 422 на ліміті; хибний CRC →
  422; пошкоджений EOCD → 422.
- `test/skills-import.test.ts` (unit): `.md` з frontmatter і лапками; без
  frontmatter → `#`, потім ім'я файлу; невалідний UTF-8 → 422;
  `skill/SKILL.md` + `skill/scripts/run.sh` → ядро, `ignored:
  ['skill/scripts/run.sh']`, `name` = `skill`; найменша глибина виграє;
  дві `SKILL.md` однакової глибини → 422; без `SKILL.md` → 422; тіло >
  50 000 → 422; непідтримуване розширення → 422.
- `test/skills.it.test.ts`: прев'ю нічого не пише; `POST /skills/import` →
  `imported_file`, `enabled: false`; назва з переносом рядка, назва 101
  символ, опис 1 001, тіло 50 001 → 422 для create/update/import.
- Клієнт: `SkillsListView.test.tsx` — Import from file → файл → прев'ю
  (форма заповнена, `ignored` і попередження показано) → Import skill шле
  draft і відкриває прев'ю; Cancel нічого не шле; файл > 512 КБ не
  надсилається. `SkillCard.test.tsx` — «needs vetting» для імпортованого
  вимкненого, немає для увімкненого й для ручного.

## Рішення, прийняті мною (перевірте)

- Два ендпоінти (preview без запису + import) замість одного з прапорцем.
- Тип імпортованого скіла — `custom`; змінюється в прев'ю.
- Ліміти: 512 КБ файл, 100 КБ `SKILL.md`, 256 записів архіву; поля
  100 / 1 000 / 50 000 символів для всіх способів створення.
- Позначка без окремого поля в БД.
- 413 від Fastify для запиту > 1 МБ лишаю як є (клієнт не надсилає файли
  > 512 КБ).
- Сумарний бюджет скілів у промпті — не в цій частині.

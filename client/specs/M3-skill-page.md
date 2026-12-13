# M3.9 — Сторінка скіла `/skills/:id`: Config, Preview, Versioning

Status: done

Фідбек ментора до лаби 2: скіл відкривається лише в бічній панелі, а
очікується окрема сторінка з вкладками Config / Preview / Versioning, де
версії можна порівняти з поточною (Diff) і повернути (Restore). Клієнт +
два серверні ендпоінти.

## Цілі

Як користувач я можу:

1. Клікнути картку скіла на `/skills` і потрапити на `/skills/:id`.
   Заголовок: назва, бейдж типу, `vN`, перемикач «увімкнено», позначка
   «unvetted» для неперевіреного імпорту. Хлібні крихти: Skills Lab ›
   Skills › назва.
2. **Config** — та сама форма, що й у панелі (назва, опис, тип, тіло),
   Save / Cancel / Delete. Зміна тіла створює нову версію (як зараз).
   Delete — через `ConfirmDialog`, потім перехід на `/skills`.
3. **Preview** — що саме отримає агент: блок `### name\n<body>` (рівно як
   його збирає `run-executor`) моноширинним текстом і `≈ N tokens`
   (`ceil(chars / 4)`, як у trace). Поруч — тип, джерело, версія.
4. **Versioning** — список версій від нової до старої (`vN`, дата,
   «current» біля поточної). Вибір старої версії показує построковий diff
   «що зміниться, якщо відновити vN»: від поточного тіла до тіла vN
   (видалене червоним, додане зеленим). **Restore vN** → `ConfirmDialog`
   → тіло vN стає новою версією N+1; історія не переписується.
5. Вкладка живе в `?tab=` (як у агента); невідома вкладка → Config.

Панель на `/skills` лишається лише для створення й імпорту; після
збереження — перехід на сторінку нового скіла.

## Критерії приймання

### Сервер

- `GET /skills/:id/versions` → `SkillVersion[]`
  (`{ skill_id, version, body, created_at }`), від нової до старої. 404,
  якщо скіла немає в workspace.
- `:version` валідує route schema: `z.coerce.number().int().positive()`
  (як у агентів); `abc`, `0`, `1.5` → 422 від валідації.
- `POST /skills/:id/versions/:version/restore` → `Skill`. Бере тіло
  версії й викликає наявний `SkillsRepository.update({ body })`: якщо
  тіло відрізняється від поточного — нова версія N+1 і рядок у
  `skill_versions`; якщо однакове — нічого не змінюється, 200 з поточним
  скілом. 404 для чужого скіла або неіснуючої версії.
- `SkillVersion` — у `vendor/shared/contracts/knowledge.ts`, копія в
  client. Рядок БД (`skillId`, `Date createdAt`) мапиться в DTO
  (`skill_id`, ISO `created_at`) хелпером `toSkillVersionDto`.

### Клієнт

- Diff — власний построковий LCS у `helpers.ts` вкладки (без нової
  залежності): `lineDiff(before, after) → { kind: "same" | "add" | "del",
  text }[]`. Тіла скілів — десятки рядків, O(n·m) прийнятно.
- Restore недоступний для поточної версії й для версії з тим самим тілом,
  що й поточне (після попереднього Restore) — там напис «Same as
  current». Після Restore — toast «Restored v2 as v5», вибір скидається
  на поточну; хук повертає promise інвалідації (`["skills"]` покриває
  список, скіл і версії), тож вибір скидається вже після refetch.
- Config: чернетка береться зі скіла при відкритті вкладки; після Save —
  з відповіді сервера; Cancel повертає до поточного стану з сервера.
  Вкладки монтуються заново при перемиканні, тож після Restore Config
  показує нове тіло.
- Карточка на `/skills` — `router.push`, а не панель; режими `view`/`edit`
  панелі зникають разом із компонентом `SkillPreview` панелі.

## Не-цілі

- Список скілів ліворуч на сторінці скіла (на агентовій сторінці він є;
  тут — хлібні крихти й назад на `/skills`).
- Diff між двома довільними старими версіями (лише vN ↔ поточна).
- Попередження про незбережені правки при перемиканні вкладок.
- Версіонування назви, опису й типу (версіонується лише тіло, як і зараз).

## Дизайн

| Що | Де |
|---|---|
| Ендпоінти | `server/src/modules/skills/routes.ts`; `service.ts`: `listVersions`, `restore`; `repository.ts`: `listVersions`, `getVersion` |
| Контракт | `SkillVersion` у `knowledge.ts` (server → `cp` у client) |
| Хуки | `src/lib/hooks/skills.ts`: `useSkill(id)` (`["skills", id]`), `useSkillVersions(id)` (`["skills", id, "versions"]`), `useRestoreSkillVersion()`; наявна інвалідація `["skills"]` за префіксом покриває обидва ключі |
| Маршрут | `src/app/skills/[id]/page.tsx` — тонкий, рендерить `SkillEditorView` |
| Сторінка | `src/app/skills/[id]/_components/SkillEditorView/` + `_components/{ConfigTab,PreviewTab,VersionsTab}/`; `lineDiff` — `VersionsTab/helpers.ts` |
| Спільне | `SkillForm` + `helpers` (`changedFields`, `isComplete`, `trimDraft`) + `EMPTY_DRAFT` + `SKILL_TYPES` разом із тестами → `src/components/skill-form/` (нічого з `_components` маршруту); `VettingBadge` + `isUnvetted` → `src/components/vetting-badge/` (обидва тепер мають двох споживачів) |
| Панель | `SkillDrawer`: лише `create` / `import`, `onSaved(id)` → `router.push` |
| Тексти | `messages/en/skills.json`: `editor.*` (вкладки, крихти, Restore, diff, toasts) |

## Тести

- Сервер, `test/skills.it.test.ts`: версії від нової до старої з точним
  JSON (`skill_id`, ISO `created_at`); restore v1 після двох правок
  створює v4 з тілом v1; restore поточного тіла не створює версію; 404
  для чужого workspace і неіснуючої версії; 422 для `abc`, `0`, `1.5`.
- `VersionsTab/helpers.test.ts`: `lineDiff` — однакові тексти, додані й
  видалені рядки, заміна посередині, порожній текст.
- `SkillEditorView.test.tsx`: невідомий `?tab` → Config; Save шле `PUT`
  лише зі зміненими полями; Delete → діалог → `DELETE` → `/skills`;
  Preview показує `### name` і `≈ N tokens`; Versioning: вибір v1 показує
  diff від поточної до v1, Restore → діалог → `POST …/restore`; для
  поточної версії й версії з тим самим тілом кнопки немає; після Save
  форма показує відповідь сервера.
- `SkillsListView.test.tsx`: клік по картці веде на `/skills/:id`; тести
  view/edit/delete панелі переїжджають у `SkillEditorView.test.tsx`;
  після створення — перехід на сторінку скіла.
- Вживу в Playwright: усі три вкладки й Restore на тестовому скілі.

## Рішення, прийняті мною (перевірте)

- Restore — окремий серверний ендпоінт (як у плані), хоча той самий
  результат дає `PUT` зі старим тілом: сервер бере тіло з
  `skill_versions`, а не з клієнта.
- Diff — від поточної до vN, тобто прев'ю того, що зробить Restore.
- `SkillPreview` панелі не переноситься: його роль бере вкладка Preview,
  а опис видно у Config.

## Критик (Codex), розбір

Прийнято: напрям diff «поточна → vN» (прев'ю Restore); Restore вимкнено
для версії з тим самим тілом; валідація `:version`; маппінг DTO; reset
чернетки Config зі snapshot сервера; хук Restore чекає інвалідацію;
`SKILL_TYPES` і тести переїжджають разом із `SkillForm`. Відхилено:
optimistic lock (`expected_version` → 409) для Restore — локальний
однокористувацький інструмент, `PUT /skills/:id` теж без нього; гонка
можлива лише з двох вкладок одночасно.

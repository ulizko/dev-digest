# M3.3 — Skills: agent linking and prompt

Status: done

Третя з п'яти частин кроку 2 лабораторної 2 (сховище і список → редактор →
**прив'язка й промпт** → імпорт → агент і експеримент). Зачіпає сервер
(міграція, API, run-executor) і клієнт (вкладка Skills, траса).

## Навіщо

Скіл корисний лише тоді, коли агент отримує його в промпт. Користувач
прив'язує скіли до агента, вмикає чи вимикає їх саме для цього агента й
задає порядок — він визначає послідовність блоків у промпті. Траса прогону
показує блок скілів і скільки токенів він додав: на цьому стоїть контрольний
експеримент M3.5 (без скілів проти зі скілами, одним кліком, без втрати
порядку).

## Цілі

Як користувач я можу:

1. Відкрити агента → вкладка **Skills** і побачити прив'язані скіли в
   порядку промпта: назва, бейдж типу, галочка «увімкнено для цього агента»,
   ↑/↓, ✕. Над списком — `N of M enabled` і кнопка **Link skill ▾** зі
   скілами воркспейсу, які ще не прив'язані.
2. Прив'язати один або кілька скілів за раз (у **Link skill ▾** галочки й
   кнопка `Link N skills`; вибрані стають у кінець у порядку вибору,
   увімкнені, одним збереженням), відв'язати, вимкнути для
   агента зі збереженням позиції, перемістити вгору чи вниз. Кожна зміна
   зберігається одразу.
3. Запустити рев'ю й у трасі (Prompt assembly) побачити блок **Skills** з
   кожним увімкненим скілом окремим підблоком `### <name>` у заданому
   порядку, а біля кожного блоку — `≈ N tokens`.

## Критерії приймання

- У промпт іде скіл, що прив'язаний, увімкнений для агента
  (`agent_skills.enabled`) **і** глобально (`skills.enabled`), у порядку
  `agent_skills.order`. Секція `## Skills / rules`, кожен скіл —
  `### <name>\n<body>`. Жодного такого скіла → секції немає, `skills: null`
  у трасі (як зараз).
- Глобально вимкнений прив'язаний скіл у вкладці приглушений з позначкою
  `disabled globally — won't run until enabled on the Skills page`, не
  рахується в `N` і не йде в промпт; його галочка лишається доступною
  (рівні незалежні: агента можна налаштувати наперед, скіл запрацює, щойно
  його ввімкнуть на картці).
- `N of M enabled`: `M` — прив'язані, `N` — прив'язані й увімкнені на обох
  рівнях. `skill_count` у `GET /agents` (картка агента) — той самий `N`:
  скіли, що реально йдуть у промпт (уточнено після M3.3, раніше рахувались
  усі прив'язані). `agent_count` у `GET /skills` (картка скіла) свідомо
  рахує всі прив'язки незалежно від `enabled`: він відповідає на питання
  «хто використовує цей скіл», а не «куди він зараз іде».
- `GET /agents/:id/skills` повертає `AgentSkillLink[]` з `enabled`,
  відсортовані за `order`.
- `POST /agents/:id/skills` з `{ skills: [{ skill_id, enabled }] }` замінює
  весь набір у цьому порядку (`order` = індекс) в одній транзакції, що
  блокує рядок агента (`SELECT … FOR UPDATE`), тож паралельні збереження не
  дають помилки PK. Режим `{ skill_id, order? }` прибирається: його ніхто не
  викликає, а «додати в кінець» поза транзакцією дає дублікати позицій.
- Скіл з іншого воркспейсу або невідомий id → 404, зв'язки не змінюються.
  Повтор `skill_id` у `skills` → 422.
- Наявні зв'язки до скіла з чужого воркспейсу (дірка до M3.3) не потрапляють
  ні у вкладку, ні в промпт: `linkedSkills` фільтрує `skills.workspace_id =
  agents.workspace_id`.
- Вкладка відкривається за `?tab=skills` (deep link). Поки зміна
  зберігається, контроли вкладки вимкнені — наступне збереження не обганяє
  попереднє.
- Міграція додає `agent_skills.enabled boolean NOT NULL DEFAULT true`;
  наявні зв'язки лишаються увімкненими.
- `PromptBlock` у трасі показує `≈ N tokens` = `ceil(chars / 4)` для
  кожного блоку (system, skills, memory, repo map, specs, callers, user).
  Це оцінка на один виклик LLM: блок `user` уже містить скіли, а
  map-reduce надсилає їх у кожному виклику по файлу, тож блоки не
  сумуються в `tokens_in`.

## Не-цілі

- ~~Перетягування рядків (лише ↑/↓)~~ — знято, див.
  `client/specs/M3-skill-drag-reorder.md`; пошук у вкладці.
- Версіонування агента при зміні зв'язків (знімок `agent_versions` не
  змінюється).
- Обгортка недовірених (імпортованих) скілів як даних — M3.4.
- Точний підрахунок токенів по блоках (точні `tokens_in` уже є в статистиці
  прогону).

## Як працює зараз

- `reviewer-core` уже приймає `skills: string[]` і збирає секцію
  `## Skills / rules` (`reviewer-core/src/prompt.ts:88`), але
  `run-executor.ts:191` їх не передає, тож `prompt_assembly.skills` завжди
  `null`.
- Траса вже малює блок Skills, коли він не `null`
  (`client/.../TraceBody/TraceBody.tsx:76`); токенів по блоках немає.
- `agent_skills (agent_id, skill_id, order)` без `enabled`
  (`src/db/schema/agents.ts:51`). `AgentsService.setSkills/linkSkill`
  перевіряють лише агента, не скіл (`src/modules/agents/service.ts:148`) —
  дірка з чужим воркспейсом, яку M3.1 записав на M3.3.
- `POST /agents/:id/skills` приймає `skill_ids` або `skill_id`; `skill_ids`
  ніхто не викликає (лише it-тести використовують `skill_id`).
- `RunExecutor` уже має `agentsRepo` (`run-executor.ts:47`).
- Редактор агента має лише вкладку Config (`AgentEditor/constants.ts:11`),
  стан вкладки — у `?tab=`.

## Дизайн

### Контракти (`server/src/vendor/shared/contracts/knowledge.ts`, потім копія в client)

`AgentSkillLink` отримує `enabled: z.boolean()`.

### Сервер (за `onion-architecture`)

| Що | Де |
|---|---|
| Схема | `agentSkills.enabled` у `src/db/schema/agents.ts`; `pnpm db:generate` → нова міграція |
| Репозиторій | `AgentsRepository.linkedSkills` повертає ще `enabled` і join'ить лише скіли воркспейсу агента; `setSkills(agentId, links: {skillId, enabled}[])` у транзакції з `SELECT … FOR UPDATE` на агенті; `linkSkill`/`unlinkSkill` видаляються |
| Перевірка воркспейсу | `AgentsService.setSkills`: усі `skill_id` мають бути скілами воркспейсу агента (один запит `skills WHERE workspace_id AND id IN (...)`), інакше `undefined` → роут кидає `NotFoundError`; `AgentsService.linkSkill` видаляється |
| Роут | `SkillLinksBody`: `{ skills: [{ skill_id: uuid, enabled: boolean }] }` з refine на унікальність `skill_id` |
| Промпт | `RunExecutor.runOneAgent`: `this.agents.linkedSkills(agent.id)` → фільтр `enabled && skill.enabled` → `skills: [\`### ${name}\n${body}\`]` у `reviewPullRequest`; у Live Log — `skills: N attached` |

### Клієнт (за `ui-architecture`)

| Що | Де |
|---|---|
| Хуки | `src/lib/hooks/skills.ts`: `useAgentSkillLinks(agentId)` (ключ `["agent-skills", agentId]`), `useSetAgentSkills()` → `POST` з `skills`, інвалідує `["agent-skills", id]`, `["agents"]`, `["skills"]` (лічильники) |
| Вкладка | `AgentEditor/constants.ts` + `{ key: "skills", labelKey: "editor.tabs.skills", icon: "Sparkles" }`; `VALID_TABS` у `agents/[id]/page.tsx` + `"skills"`; `AgentEditor` рендерить `SkillsTab` або `ConfigTab` за `tab`; `AgentEditor/_components/SkillsTab/` |
| Рядок | `SkillsTab/_components/SkillLinkRow/`: ↑/↓ (`IconBtn`, вимкнені на краях), `Checkbox` з назвою «Enable {name} for this agent», назва, бейдж типу (`SKILL_TYPE_COLOR` зі Skills), `disabled globally`, ✕ |
| Примітиви | `Checkbox` отримує `label` (→ `aria-label`) і `disabled`; `IconBtn` — `disabled` (як `Toggle` у M3.1) |
| Додати | `SkillsTab/_components/LinkSkillsMenu/`: панель із `Checkbox` по кожному неприв'язаному скілу і кнопкою `Link N skills` (вимкнена при 0); закривається кліком поза нею; порожньо → «All skills are linked». `Dropdown` не підходить — закривається після кожного кліку |
| Траса | `PromptBlock` показує `≈ N tokens` (`ceil(text.length / 4)`) |
| Тексти | `messages/en/agents.json`: `editor.tabs.skills`, `skills.*`; `messages/en/runs.json`: `trace.prompt.tokens` |

`SKILL_TYPE_COLOR` використовують і Skills, і агентський таб — переношу його
в `src/lib/skill-type-color.ts` (правило promotion з `ui-architecture`).

## Підходи (розглянуті)

- **Прапорець на зв'язку (обрано користувачем)** проти «галочка = прив'язка»
  (без міграції, але вимкнення губить позицію) і проти перемикання
  глобального `skills.enabled` з вкладки агента (міняє промпт усім агентам).
- **Список прив'язаних + Link skill (обрано користувачем)** проти всіх скілів
  воркспейсу з двома перемикачами в рядку — легко сплутати.
- **Токени:** оцінка `chars / 4` на клієнті (обрано мною) проти підрахунку
  токенайзером на сервері з новим полем у контракті траси.

## Відомі межі (з рев'ю спека, свідомо не в M3.3)

- Скіли читаються на старті прогону, а не на кліку Run: зміна зв'язків між
  ними потрапить у вже поставлений прогін. Прогони стартують одразу, тож
  вікно — секунди.
- Знімок `agent_versions` не фіксує зв'язки й версії скілів (див. не-цілі).
- Розмір тіла й кількість скілів не обмежені; великий набір може не влізти в
  контекст моделі. Ліміт розміру з'явиться в імпорті (M3.4).
- Траса впалого прогону пише `skills: null` (наявна поведінка
  `run-executor.ts:430`).
- `/runs/:id/events`, cancel і trace не перевіряють воркспейс прогону
  (наявне, `src/modules/reviews/routes.ts:48`); з тілами скілів у трасі це
  важливіше — записую в Open Questions, окремий тікет.

## Тести

- `test/agent-skills.it.test.ts` (Postgres): `POST` з `skills` зберігає
  порядок і `enabled`, `GET` їх повертає; скіл з чужого воркспейсу → 404 і
  зв'язки не змінились; повтор `skill_id` → 422; два паралельні `POST` — обидва
  200, у БД рівно один із наборів; зв'язок, вставлений напряму до скіла з
  чужого воркспейсу, не повертається в `GET`.
- `test/reviews.it.test.ts` (наявний прогін з `MockLLMProvider`): у
  `prompt_assembly.skills` лише увімкнені на обох рівнях скіли, у порядку, з
  заголовками `### name`; без таких — `null`.
- Клієнт: `SkillsTab.test.tsx` — `N of M enabled`; галочка шле весь набір з
  `enabled: false` і тим самим порядком; ↑ міняє порядок; ✕ прибирає;
  Link skill додає кілька вибраних у кінець одним збереженням; `disabled globally`; крайні стрілки вимкнені;
  під час збереження контроли вимкнені. `AgentEditor` відкриває Skills за
  `tab="skills"`. `PromptBlock`/`TraceBody` тест на `≈ N tokens`.

## Рішення, прийняті мною (перевірте)

- Чужий скіл → 404 (як решта доступу поза воркспейсом), повтор → 422.
- `skill_ids` замінено на `skills` без сумісності, режим `skill_id`
  прибрано: викликів немає, лише it-тести M3.1 (переводжу їх на `skills`).
- Секція в промпті — наявна `## Skills / rules`, підблоки `### <name>`.
- Зміна зв'язків не створює версію агента.
- `≈ N tokens` на клієнті, без зміни контракту траси.
- `SKILL_TYPE_COLOR` переїжджає в `src/lib/`.

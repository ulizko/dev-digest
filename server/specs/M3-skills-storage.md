# M3.1 — Skills: storage and list

Status: accepted

Перша з п'яти частин кроку 2 лабораторної 2 (сховище і список → редактор →
прив'язка й промпт → імпорт → агент і експеримент). Зачіпає сервер і клієнт;
spec лежить у `server/`, як M1 і M2: сервер володіє даними й контрактами.

## Навіщо

Скіл — це іменований блок інструкцій, який агент отримує в промпт. Щоб ним
керувати, треба мати скіли в БД (вона джерело правди) і бачити їх у UI: що є,
якого типу, чи увімкнений і скільки агентів його використовує. Без цього
наступні частини (редактор, прив'язка, імпорт) не мають на чому стояти.

## Цілі

Як користувач я можу:

1. Відкрити **Skills** у сайдбарі (`/skills`) і побачити сітку карток усіх
   скілів воркспейсу: назва, тип, опис, перемикач «увімкнено», `N agents`.
2. Перемкнути «увімкнено» прямо на картці; стан зберігається на сервері.
3. Клікнути по картці й побачити прев'ю праворуч (Drawer): назва, тип, джерело,
   версія, опис і тіло в markdown.
4. На сторінці **Agents** бачити на картці агента `N skills`.

## Критерії приймання

- `GET /skills` повертає скіли воркспейсу, кожен з `agent_count` — кількістю
  прив'язаних агентів **цього ж воркспейсу**. Скіл без прив'язок має `0`.
- `GET /agents` повертає кожного агента з `skill_count` — кількістю
  прив'язаних скілів **цього ж воркспейсу**. Обидва числа рахуються
  SQL-запитом, ніде не зберігаються.
- `POST /skills`, `GET/PUT/DELETE /skills/:id` працюють; чужий воркспейс або
  невідомий id → 404. `DELETE` прибирає й прив'язки (FK cascade).
- `PUT`, де `body` відрізняється від збереженого, збільшує `version` і пише
  рядок у `skill_versions`. Зміна `enabled`, назви, опису, типу або `body`,
  що дорівнює поточному, версію не чіпає.
- Два одночасні `PUT` з новим `body` дають версії 2 і 3, а не помилку PK.
- Порожній список показує EmptyState без заклику до імпорту, помилка
  завантаження — ErrorState з retry, завантаження — Skeleton.
- Клік по перемикачу на картці не відкриває прев'ю, а надсилає
  `PUT /skills/:id {enabled}`.
- У довідці шорткатів (`?`) є `g s — Go to Skills`.

## Не-цілі (наступні частини)

- Форма створення й редагування, кнопка «Додати» (M3.2). У M3.1 кнопки немає:
  пункти меню без робочих форм — мертвий UI.
- Вкладка Skills у редакторі агента, порядок, скіли в промпті (M3.3).
- Імпорт `.md` / архіву (M3.4).
- Пошук і фільтр скілів, UI історії версій.

## Як працює зараз

- Таблиці `skills`, `skill_versions`, `agent_skills (agent_id, skill_id, order)`
  уже є (`src/db/schema/skills.ts`, `src/db/schema/agents.ts:51`). Міграції не
  потрібні.
- Контракти `Skill`, `SkillType`, `SkillSource`, `AgentSkillLink` уже є
  (`src/vendor/shared/contracts/knowledge.ts:114`). `Skill` ніде не
  використовується; `AgentSkillLink` повертає `AgentsService.skillLinks`
  (`src/modules/agents/service.ts:139`).
- `agent_skills` не має `workspace_id`, а `AgentsService.setSkills/linkSkill`
  перевіряють лише агента, не скіл (`src/modules/agents/service.ts:148`). Тож
  у БД може опинитися прив'язка до скіла з чужого воркспейсу. Лічильники M3.1
  її відфільтровують; закрити саму дірку — у M3.3, де ми чіпаємо прив'язку.
- Роути в репозиторії не оголошують `response`-схем (жодного `response:` у
  `src/modules/*/routes.ts`); M3.1 тримається цього ж.
- Модуля `skills` на сервері немає. `GET /agents` повертає `Agent` без лічильника.
- Клієнт: `AgentCard` уже приймає `skillCount`, але `AgentsListView` його не
  передає. `messages/en/skills.json` уже має частину рядків сторінки.
  `app-shell` уже розпізнає шлях `/skills`, але в `NAV` пункту немає.

## Дизайн

### Контракти (`server/src/vendor/shared/contracts/knowledge.ts`, потім копія в client)

```ts
export const SkillListItem = Skill.extend({ agent_count: z.number().int() });
export const AgentListItem = Agent.extend({ skill_count: z.number().int() });
```

Окремі типи для списків, бо лічильник потрібен лише там; `Skill` і `Agent`
у відповідях create/update/get лишаються без змін.

### Сервер — новий модуль `src/modules/skills/` (за `onion-architecture`)

| Файл | Що робить |
|---|---|
| `routes.ts` | zod-схеми, `getContext`, один виклик сервісу; реєстрація в `modules/index.ts` |
| `service.ts` | `SkillsService(container)`: `list`, `get`, `create` (`source: 'manual'`), `update`, `remove`; невідомий id → `undefined`, роут кидає `NotFoundError` (як у `agents`) |
| `repository.ts` | `SkillsRepository(db)`: усі запити; `update` — у транзакції: `SELECT … FOR UPDATE` блокує рядок (паралельні запити чекають, тож версії не зіткнуться), порівнює `body`, оновлює з `version + 1` лише якщо `body` інший, тоді ж insert у `skill_versions` |
| `helpers.ts` | `toSkillDto(row)` (camelCase → snake_case) |

Роути:

| Метод | Шлях | Тіло | Відповідь |
|---|---|---|---|
| GET | `/skills` | — | `SkillListItem[]`, сортування за `name` |
| GET | `/skills/:id` | — | `Skill` |
| POST | `/skills` | `{name, description, type, body}` (усі непорожні) | `Skill`, 201 |
| PUT | `/skills/:id` | частковий `{name?, description?, type?, body?, enabled?}`, хоча б одне поле | `Skill` |
| DELETE | `/skills/:id` | — | 204 |

Запит списку: `skills LEFT JOIN agent_skills LEFT JOIN agents ON … AND
agents.workspace_id = skills.workspace_id … GROUP BY skills.id` з
`count(agents.id)`, фільтр `skills.workspace_id`. `create` пише `skills` і
`skill_versions` v1 в одній транзакції.

Агенти: `AgentsRepository.list` рахує дзеркально (`count(skills.id)` через
`agent_skills JOIN skills` того ж воркспейсу), `AgentsService.list` повертає
`AgentListItem[]`. Інші методи агентів не змінюються.

### Клієнт (за `ui-architecture`)

| Що | Де |
|---|---|
| HTTP | `src/lib/api.ts`: `listSkills`, `updateSkill` (решта CRUD — у M3.2) |
| Хуки | `src/lib/hooks/skills.ts`: `useSkills`, `useUpdateSkill` (інвалідує `["skills"]`); реекспорт у `hooks/index.ts`; `useAgents` → `AgentListItem[]` |
| Сайдбар | `src/vendor/ui/nav.ts`: `{ key: "skills", label: "Skills", icon: "Sparkles", href: "/skills", gKey: "s" }` після Agents і рядок `g s` у `SHORTCUTS` |
| Сторінка | `src/app/skills/page.tsx` → `_components/SkillsListView/` |
| Картка | `_components/SkillsListView/_components/SkillCard/`: назва (mono), `Badge` типу, опис у 2 рядки, `Toggle`, `N agents` |
| Прев'ю | `_components/SkillsListView/_components/SkillPreviewDrawer/`: `Drawer` + `Markdown` для тіла |
| Агенти | `AgentsListView` передає `skillCount={a.skill_count}` у `AgentCard` |
| Тексти | `messages/en/skills.json` — нові ключі (`card.agentCount`, `type.*`, `preview.*`); `page.empty` без заклику до імпорту (CTA повернеться в M3.2/M3.4) |

Прев'ю бере тіло зі списку: `GET /skills` повертає `body`, тож Drawer
відкривається без другого запиту. `GET /skills/:id` знадобиться редактору
в M3.2.

Кольори типу: `rubric` → accent, `convention` → green, `security` → red,
`custom` → muted (як на макеті вкладки Skills агента).

## Підходи (розглянуті)

- **Лічильники:** SQL `count` у запиті списку (обрано) проти N+1 запитів з
  клієнта по зв'язках кожного агента — повільніше й без виграшу.
- **Прев'ю:** Drawer поверх сітки (обрано користувачем) проти розділеного
  екрана як на Agents — стискає сітку до колонки, суперечить «сітці карток».

## Відомі межі

- Індексу на `agent_skills(skill_id)` немає, тож `agent_count` сканує
  таблицю. Для локального інструмента з десятками скілів це дрібниця; індекс
  додамо, якщо зв'язків стане тисячі.
- `GET /skills` без пагінації й віддає `body` кожного скіла — свідомо, заради
  миттєвого прев'ю при десятках скілів.

## Тести

- `test/skills.it.test.ts` (Postgres): CRUD; `agent_count` = 0 і = 2 після двох
  прив'язок; прив'язка до агента з чужого воркспейсу не рахується; `DELETE`
  прибирає прив'язки; новий `body` → `version` 2 і рядок у `skill_versions`;
  `enabled`, назва, опис, тип і той самий `body` → версія та сама; два
  паралельні `PUT` з новим `body` → версії 2 і 3; чужий воркспейс → 404.
- Той самий файл: `GET /agents` повертає `skill_count`.
- Клієнт: `SkillCard.test.tsx` (рендер полів, перемикач не відкриває прев'ю),
  `SkillsListView.test.tsx` (Skeleton під час завантаження; ErrorState і retry
  перезапитує; картки з мокнутого fetch; перемикач шле `PUT` з `enabled`;
  клік відкриває Drawer з тілом; порожній стан), оновлений тест
  `AgentsListView` або `AgentCard` на `N skills`.

## Рішення, прийняті мною (перевірте)

- Окремі `SkillListItem` / `AgentListItem` замість полів у `Skill` / `Agent`.
- Версіонування: лише зміна `body` створює нову версію (як у агентів —
  лише зміна конфігу).
- Лічильники ігнорують прив'язки до чужого воркспейсу; виправлення самих
  `setSkills/linkSkill` відкладене до M3.3.
- Індекс на `agent_skills(skill_id)` і `response`-схеми не додаю (див. вище).
- Кнопки «Додати» в M3.1 немає, вона з'явиться в M3.2.
- Скіли сортуються за назвою; пошуку немає.
- Пункт Skills — у групі WORKSPACE після Agents, шорткат `g s`.

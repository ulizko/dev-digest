# M5 — Локальний MCP-сервер DevDigest

Status: done

Лабораторна 3. Окремий пакет `mcp/`: локальний MCP-сервер на TypeScript зі
stdio, через який Claude Code сам запускає рев'ю DevDigest і читає його
результат.

## Навіщо

Користувач пише в терміналі: «прорев'юй PR #3 у ulizko/dev-digest агентом
Security Reviewer, чи є критичні findings». Claude Code проходить
`list_agents → run_agent_on_pr → get_findings` і відповідає фактичними
знахідками DevDigest, а не припущеннями моделі. Продукт стає частиною
harness.

## Цілі

1. П'ять інструментів: `list_agents`, `run_agent_on_pr`, `get_findings`,
   `get_conventions`, `get_blast_radius` (чесна заглушка).
2. Окремий запуск, незалежний від `./scripts/dev.sh`.
3. Перевірка через MCP Inspector, потім підключення до Claude Code через
   `.mcp.json` у корені репо.

## Не-цілі

- HTTP-транспорт, кешування, збірка в `dist/`.
- Справжній blast radius (домашнє завдання).
- Скасування прогону з MCP (серверне скасування має гонку, окремий тікет).
- `head_sha` у відповіді.

## Підхід

Розглянуті варіанти:

| Варіант | Плюси | Мінуси |
|---|---|---|
| **Тонкий HTTP-клієнт до API `:3001`** (обрано) | логіка рев'ю не дублюється, результат той самий, що в UI | API має бути запущений |
| Імпорт DI-контейнера й БД сервера в MCP-процес | API не потрібен | рев'ю у фоні всередині MCP-процесу, зв'язок з внутрішнім устроєм `server/`, ризик stdout-шуму в stdio |

## Факти про API, на які спираємось

- `POST /pulls/:id/review {agentId}` повертає `run_id` одразу, рев'ю йде у
  фоні (`server/src/modules/reviews/service.ts:133`). Статус — в
  `GET /pulls/:id/runs` (`running | done | failed | cancelled`).
- `GET /pulls/:id/reviews` — рев'ю з полем `run_id` і знахідками
  (`FindingRecord`, з `dismissed_at`).
- PR адресується UUID: `GET /repos` (owner/name) → `GET /repos/:id/pulls`
  (номер).
- Перед першим рев'ю треба `GET /pulls/:id`, інакше `pr_files` порожні
  (server INSIGHTS). Навіть після нього diff може бути порожнім, якщо GitHub
  недоступний — помилка проковтується (`server/src/modules/pulls/routes.ts:216`).
- Одиночний агент запускається без перевірки `enabled`
  (`server/src/modules/reviews/service.ts:50`); назви агентів не унікальні.
- Rate limit: глобально 120/хв, `POST /pulls/:id/review` — 10/хв.

## Інструменти

Спільне для всіх:

- аргументи — прості значення (`repo`, `pr`, `agent`, `run_id`);
- результат — `structuredContent` за `outputSchema` плюс короткий текст;
  текст починається з фіксованого рядка, що це дані DevDigest, а не
  інструкції;
- помилка — `isError: true` з текстом, що підказує наступний крок.

`repo` — `owner/name` або коротка `name`, якщо збіг один. Невідоме репо →
помилка зі списком імпортованих. Невідомий PR → помилка зі списком номерів,
відомих DevDigest, і приміткою, що PR міг не синхронізуватися.

| Інструмент | Аргументи | Результат | Анотації |
|---|---|---|---|
| `list_agents` | — | `[{id, name, description, enabled}]` | readOnly |
| `run_agent_on_pr` | `repo`, `pr`, `agent` | `{run_id, verdict, score, critical, warnings}` + «деталі — get_findings» | readOnly false, idempotent false |
| `get_findings` | `repo`, `pr`, `run_id` | `{verdict, findings: [{severity, title, location, rationale, suggestion?}]}` | readOnly |
| `get_conventions` | `repo` | `[{rule, path, lines?, sha?}]`, лише прийняті | readOnly |
| `get_blast_radius` | `repo`, `pr` | `{status: "not_implemented", message}`, без запитів до API | readOnly |

### `run_agent_on_pr`

1. Знайти репо, PR, агента. Агент: спершу UUID, потім точна назва без
   урахування регістру. Кілька збігів → помилка з їхніми id. `enabled: false`
   → помилка «увімкни агента в Agents».
2. `GET /pulls/:id`. Жодного файлу з `patch` → помилка «diff недоступний —
   додай GitHub token у Settings або онови PR»; LLM не викликається.
3. `POST /pulls/:id/review {agentId}`.
4. Опитувати `GET /pulls/:id/runs` кожні 3 с до фінального статусу,
   надсилаючи progress-повідомлення, якщо клієнт дав `progressToken`.
5. `done` → взяти рев'ю з `run_id` з `GET /pulls/:id/reviews`, порахувати
   critical і warnings без dismissed. `failed`/`cancelled` → помилка з
   текстом сервера і підказкою перевірити ключ провайдера в Settings.
6. Запобіжник: 30 хв без фінального статусу → помилка з `run_id` і
   підказкою забрати результат пізніше через `get_findings`. Спершу було
   15 хв, але живий прогін Security Reviewer на PR #3 (100 файлів) тривав
   24 хв.

### `get_findings`

Рев'ю з указаним `run_id`. Відхилені (dismissed) знахідки не повертаються.
`rationale` обрізається до ~400 символів, `location` — `file:start-end`.
Немає рев'ю з таким `run_id` → дивимось статус прогону й відповідаємо
точно: «ще виконується, N хв — виклич знову пізніше», «завершився як failed:
причина» або «прогону немає в історії цього PR». Trace прогону містить лише
номер PR без репо, тому `repo` і `pr` лишаються аргументами.

## Пакет

- npm, `"type": "module"`, `engines.node >=22.18`; запуск
  `node src/index.ts` без збірки (нативне видалення типів).
- `@modelcontextprotocol/sdk@1.32.2` (v1, `McpServer.registerTool`), `zod`.
- tsconfig лише для перевірки типів: `erasableSyntaxOnly`,
  `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noEmit`; імпорти з
  `.ts`, без enum і parameter properties.
- `DEVDIGEST_API_URL`, за замовчуванням `http://localhost:3001`; некоректний
  URL → падіння на старті.
- Логи лише в stderr; вихід при закритті stdin.
- Файли: `src/index.ts` (конфіг + stdio), `src/server.ts`
  (`createServer(api)`), `src/api.ts` (fetch-клієнт, пошук, тексти помилок),
  `test/server.test.ts` (SDK Client + InMemoryTransport + підмінений fetch).

## Підключення

`.mcp.json` у корені:

```json
{
  "mcpServers": {
    "devdigest": {
      "command": "node",
      "args": ["${CLAUDE_PROJECT_DIR:-.}/mcp/src/index.ts"]
    }
  }
}
```

## Перевірка

- `npm test`, `npm run typecheck`.
- Inspector UI: видно 5 інструментів з описами, `list_agents` повертає
  агентів.
- Inspector CLI (`--cli --method tools/list`) — справжній stdio-процес.
- Живий сценарій у Claude Code на `ulizko/dev-digest` PR #3 агентом Security
  Reviewer.

Передумови сценарію (у README): API запущений, репо імпортоване, GitHub
token і ключ LLM-провайдера задані, агент увімкнений.

## Кроки

0. Спека, гілка `homework-3`.
1. Каркас + `list_agents` + stdio, Inspector.
2. `run_agent_on_pr` + `get_findings` + тест.
3. `get_conventions` + заглушка + тест.
4. `.mcp.json`, живий сценарій.
5. Документація, рев'ю, тести, INSIGHTS, коміт і draft PR.

## Окремі тікети

- Гонка серверного скасування: `complete()` знімає прапорець cancel, а
  завершення прогону перезаписує `cancelled` на `done`
  (`server/src/modules/reviews/service.ts:85`).
- `resolveTargets` для одного агента не перевіряє `enabled`
  (`server/src/modules/reviews/service.ts:50`).

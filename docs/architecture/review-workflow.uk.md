# Воркфлоу review: від імпорту PR до findings в UI

> 🇬🇧 English version: [review-workflow.md](./review-workflow.md)

Повний шлях pull request через DevDigest: додавання репозиторію, синхронізація PR,
запуск агентів, рушій review, запис у БД, live-стрім і показ findings в UI.

## Огляд

### 1. Імпорт: репозиторій і PR

```mermaid
sequenceDiagram
  autonumber
  actor U as Користувач
  participant C as Client
  participant S as Server
  participant DB as Postgres
  participant J as JobRunner
  participant GH as GitHub

  U->>C: Додає URL репозиторію
  C->>S: POST /repos
  S->>DB: insert repos
  S->>J: enqueue clone
  J->>GH: git clone --depth 1
  Note over J: далі enqueue index (repo-intel)

  C->>S: GET /repos/:id/pulls
  S->>GH: pulls.list (state=all)
  S->>DB: upsert pull_requests
  S-->>C: PrMeta[] (status, score)

  C->>S: GET /pulls/:id
  S->>GH: getPullRequest (files, commits)
  S->>DB: перезапис pr_files + pr_commits
  S-->>C: PrDetail
```

### 2. Запуск review: від кнопки до findings

```mermaid
sequenceDiagram
  autonumber
  actor U as Користувач
  participant C as Client
  participant S as Server
  participant DB as Postgres
  participant B as RunBus (SSE)
  participant E as reviewer-core
  participant L as LLM

  U->>C: Run review
  C->>S: POST /pulls/:id/review
  S->>DB: insert agent_runs (running)
  S-->>C: run ids (відповідь одразу)
  C->>S: GET /runs/:id/events
  S->>B: subscribe (спершу буфер, потім live)

  Note over S,L: у фоні, без await
  Note over S: loadDiff: git diff, fallback на patches з pr_files
  loop кожен цільовий агент
    S->>E: reviewPullRequest(diff, prompt, llm)
    S-)B: події прогресу з onEvent
    B--)C: SSE-події (Live Log)
    E->>L: completeStructured (схема Review)
    L-->>E: JSON, повторний запит при помилці (до 2 разів)
    Note over E: reduce, grounding, score
    E-->>S: Review після grounding
    S->>DB: insert reviews + findings
    S->>DB: mark reviewed, complete run, save trace
    S->>B: complete(runId)
  end

  B--)C: стрім закривається
  C->>S: GET /pulls/:id/reviews
  S-->>C: ReviewDto[] з findings
  C->>U: FindingsPanel
  U->>C: accept або dismiss
  C->>S: POST /findings/:id/accept або dismiss
```

## Рушій review (reviewer-core)

```mermaid
flowchart TD
  A["Diff + промпт агента + контекст repo-intel"] --> B["Розбиття за strategy<br/>single-pass, за замовчуванням: увесь diff, 1 виклик<br/>map-reduce: 1 виклик на файл"]
  B --> P["assemblePrompt"]
  P --> L["llm.completeStructured<br/>Zod-валідація, повтор до 2 разів"]
  L --> R["reduceReviews"]
  R --> G{"grounding<br/>пройдено?"}
  G -->|ні| X["відкинуто, причина в лозі"]
  G -->|так| K["залишені findings"]
  K --> S["score за severity"]
```

## Життєвий цикл run (`agent_runs.status`)

```mermaid
flowchart LR
  T(["POST /pulls/:id/review"]) --> R["running"]
  R --> D["done<br/>review збережено"]
  R --> F["failed<br/>помилка diff / провайдера / LLM<br/>або reapStaleRuns при старті"]
  R --> X["cancelled<br/>POST /runs/:id/cancel"]
```

---

## 1. Імпорт репозиторію

**`POST /repos`** → `server/src/modules/repos/service.ts` (`add`)

- `parseRepoUrl` виділяє `owner/name`. Якщо репо вже є у workspace, повертається наявний запис (200).
- Створюється рядок у `repos`, у `JobRunner` ставиться job `clone`
  (`server/src/platform/jobs.ts`: p-queue з concurrency 3, timeout 120s, 2 retry;
  стан job дублюється в таблицю `jobs`).
- `runCloneJob` робить shallow clone (`CLONE_DEPTH = 1`). URL збирається заново з
  провалідованих `owner/name`, а не береться з payload. Токен у URL не потрапляє.
- Після clone ставиться job `index` (repo-intel: repo map, ранги файлів, callers).
  Він потрібен пізніше для збагачення промпту.

## 2. Імпорт PR (список)

**`GET /repos/:id/pulls`** → `server/src/modules/pulls/routes.ts`

- Якщо є GitHub-токен, викликається `gh.listPullRequests` (Octokit, `state: 'all'`) і
  робиться upsert у `pull_requests` по `(repo_id, number)`. При конфлікті оновлюються
  `title`, `headSha`, `status`, `updatedAt`.
- Без токена або офлайн повертаються вже збережені PR. Читання не падає (local-first).
- Payload списку PR не містить diff-статистики, тому для 10 PR без неї за запит дотягується detail.
- Статус у списку обчислює `deriveReviewStatus` (`server/src/modules/pulls/status.ts`):
  `needs_review`, якщо `last_reviewed_sha ≠ head_sha`; `stale` після 7 днів; інакше `reviewed`.
- Score у списку береться з останнього `review` для кожного PR.
- Ручний sync є також через `POST /repos/:id/poll` (`server/src/modules/polling/routes.ts`).
  Review він **не** запускає.

## 3. Деталі PR

**`GET /pulls/:id`** → `server/src/modules/pulls/routes.ts`

- `gh.getPullRequest` повністю перезаписує `pr_files` (разом із `patch` кожного файлу) і
  `pr_commits`, а також оновлює `body` і статистику.
- `pr_files.patch` — це fallback-джерело diff для review.

## 4. Запуск review

Клієнт: `RunReviewDropdown` → `useRunReview` (`client/src/lib/hooks/reviews.ts`) →
**`POST /pulls/:id/review`** з `{agentId}` або `{all: true}`. Rate limit: 10 запитів на хвилину.

`ReviewService.runReview` (`server/src/modules/reviews/service.ts`):

1. `resolveTargets` повертає один агент або всі enabled.
2. Для кожного агента **одразу** створюється рядок `agent_runs` (status `running`), щоб
   клієнт мав `runId` ще до початку роботи.
3. `executor.executeRuns(...)` запускається через `void`, без await. HTTP-відповідь із
   `runs` повертається відразу.

## 5. Фонове виконання

`ReviewRunExecutor` (`server/src/modules/reviews/run-executor.ts`)

**Спільна підготовка (один раз на всіх агентів):**

- `loadDiff` (`server/src/modules/reviews/diff-loader.ts`) спершу пробує
  `git diff base...headSha` у клоні. Якщо команда падає або diff порожній, unified diff
  збирається з `pr_files.patch`.
- Якщо diff не завантажився, викликається `failAll`: усі runs отримують `failed`, trace
  зберігається, у bus іде `complete`.
- **Intent PR** (`IntentService.resolveForReview`, `server/src/modules/intent/service.ts`)
  виконується після завантаження diff і перед циклом агентів, тож збій diff не коштує виклику
  класифікатора, а його рядки логу потрапляють у trace кожного run. Він ніколи не валить run:
  будь-яка помилка логується як `intent: skipped — …`, а агенти працюють без intent.
  - Докази: title, body, до 3 issues цього ж репо (`#n`), до 3 `.md`-документів цього ж репо
    (за посиланням у body або файли `specs/` / `docs/`, змінені в PR; читаються з GitHub на
    head PR, clone як fallback), теми комітів, гілка, змінені шляхи. URL інших хостів
    записуються, але ніколи не завантажуються.
  - Класифікатор використовує feature-модель `review_intent` (за замовчуванням
    `openrouter/deepseek/deepseek-v4-flash`), timeout 20 с, один повтор. Confidence виводиться
    з доказів, а не від моделі: `high` за використаного spec чи issue, `medium` за справжнього
    опису, інакше `low`; категорія `unknown` або підозра на injection дають `low`.
  - Кеш: результат зберігається в `pr_intent` з хешем точного входу класифікатора і моделі.
    Review з однаковим хешем перевикористовує його (`intent: cached`);
    `POST /pulls/:id/intent` завжди перераховує і логує лише в pino (без буфера run).
  - Fallback: класифікатор недоступний або відповідь невалідна → intent за правилами
    (префікс Conventional Commits, інакше `unknown`), `confidence = low`, `model = null`,
    зберігається з `input_hash = null`, тож наступний review знову спробує класифікатор.

```mermaid
sequenceDiagram
  participant R as run-executor
  participant I as IntentService
  participant GH as GitHub
  participant DB as Postgres
  participant L as LLM (review_intent)

  R->>I: resolveForReview(pull, repo, runLog)
  I->>GH: getIssue, getFileContent на head SHA
  Note over I: немає токена або помилка: файл із clone, або лише примітка
  I->>DB: читає pr_intent
  alt хеш входу дорівнює збереженому input_hash
    I-->>R: збережений intent
  else
    I->>L: completeStructured (timeout 20 с, 1 повтор)
    alt класифіковано
      L-->>I: category, summary, scope
      Note over I: sanitize, обчислення confidence
    else помилка або невалідно
      Note over I: fallback за правилами, input_hash null
    end
    I->>DB: upsert pr_intent
    I-->>R: PrIntent
  end
```

**Для кожного агента послідовно (`runOneAgent`):**

1. `container.llm(provider)` повертає OpenAI- або Anthropic-адаптер. Якщо ключа немає, run завершується як failed.
2. Якщо в агента `repoIntel !== false`, збирається best-effort контекст: callers змінених
   символів, repo skeleton, rank note («N файлів у top-5% за кількістю залежностей»).
   Помилки тут лише пишуться в лог.
3. `taskLine(pull)` формує інструкцію задачі. Головне правило в ній: не приховувати security/correctness-проблеми.
4. Ефективні документи агента для цього репо (власні, далі успадковані від увімкнених
   skills, кожен шлях один раз; правила — у
   [README сервера](../../server/README.md#api-map-starter)) читаються з клону один раз, до
   першого LLM-виклику (`ProjectContextService.documentsForRun`). Непридатні пропускаються,
   кожен із рядком `warning: skipped attached document <path> — <reason>` у лозі run, який для
   успадкованого закінчується на `, from skill <name>`; якщо падає сама перевірка, пропускаються всі як не знайдені. Run у будь-якому разі триває. Далі
   викликається рушій **`reviewPullRequest`** (розділ 6).
5. Запис результату: `insertReview` (verdict, summary, score, model) → `insertFindings` →
   `markReviewed(pull.id, headSha)` → `completeAgentRun` (`done`, токени, тривалість,
   grounding, `blockers = countBlockers(findings, agent.ciFailOn)`) → `saveRunTrace`
   (один JSON-документ з повним промптом, raw output і логом; `documents` зі шляхом та оцінкою
   токенів, ті самі шляхи, що й у `specs_read`, та `skipped_documents` зі шляхом, причиною та, для успадкованого, назвою skill;
   trace невдалого чи скасованого run не називає документів поза своїм логом) →
   `runBus.complete(runId)`.
6. Помилка або cancel одного агента записує `failed`/`cancelled` з текстом помилки і
   trace. Інші агенти продовжують роботу.

## 6. Рушій: `@devdigest/reviewer-core`

`reviewer-core/src/review/run.ts`. Це чиста логіка без DB і GitHub; той самий код використовує CI runner.

1. **Вибір режиму.** За замовчуванням `single-pass`: увесь diff в одному LLM-виклику
   (`server/src/modules/reviews/constants.ts`). `map-reduce` робить окремий виклик на
   кожен файл, якщо так налаштовано агента.
2. **`assemblePrompt`** (`reviewer-core/src/prompt.ts`):
   - system = промпт агента + `INJECTION_GUARD`, плюс правило про документи проєкту, якщо є
     `specs` (`reviewer-core/README.md`, "Pipeline");
   - user = task, `## PR intent`, PR description (обрізаний до 4000 символів), skills,
     memory, repo skeleton, specs, callers, diff.
   - `## PR intent` необов'язковий (`ReviewInput.intent`): category, summary, scope і
     використані докази як JSON у `<untrusted source="pr-intent">`, далі довірена примітка
     (стороння зміна — щонайбільше SUGGESTION; ніколи не знижує security/correctness finding;
     для `low` додається примітка про низьку впевненість). Без intent секції немає.
     Відрендерена секція зберігається як `trace.prompt_assembly.intent`.

   - `specs` — власні та успадковані документи агента (`{path, text}`), по блоку на кожен під
     `## Project context`, шлях — у рядку `path:` всередині блоку. Кожен map-reduce виклик
     отримує той самий набір. Секція зберігається як `trace.prompt_assembly.specs`.

   Усе зовнішнє обгорнуте в `<untrusted source="…">`, а спроби закрити цей тег чи відкрити
   підроблений екрануються.
   Кожен зібраний промпт логується однією подією `prompt <i>/<n>: …`: джерело, розмір і
   приблизні токени кожної секції, модель і run id, без тексту секцій (M8,
   `reviewer-core/README.md` "Prompt-assembly log"; `PROMPT_LOG_VERBOSE` локально додає
   мітки елементів).
3. **`llm.completeStructured<Review>`** з Zod-схемою `Review`
   (`server/src/vendor/shared/contracts/findings.ts`):
   - OpenAI: `response_format: json_schema, strict`;
   - Anthropic: примусовий tool-use з `input_schema`.

   Відповідь проходить `parseWithRepair`. Якщо JSON або схема невалідні, моделі
   надсилається повторний запит із переліком помилок (до 2 разів).
4. **`reduceReviews`** (для map-reduce): findings об'єднуються, береться найгірший verdict.
5. **Citation grounding** (`reviewer-core/src/grounding.ts`): finding лишається, тільки
   якщо його `file` є в diff, а `[start_line, end_line]` перетинає new-side рядки
   якогось hunk. Решта відкидається з причиною, яка йде в лог. Виняток: kinds
   `secret_leak`, `lethal_trifecta`, `phantom`, `hook`; для них достатньо, щоб файл був у diff.
6. **Score** не береться з відповіді моделі, а детерміновано рахується з findings, що
   пройшли grounding: `100 − 35·CRITICAL − 12·WARNING − 3·SUGGESTION`
   (`reviewer-core/src/review/reduce.ts`).

Прогрес передається через `onEvent` у `RunLogger` → `RunBus`.

## 7. Live-стрім і показ в UI

**SSE:** `GET /runs/:id/events` (`server/src/modules/reviews/routes.ts`). `RunBus`
(`server/src/platform/sse.ts`) тримає in-memory буфер і EventEmitter. Новий підписник
спершу отримує весь буфер, потім live-події. На `done` стрім закривається.

**Клієнт** (`client/src/app/repos/[repoId]/pulls/[number]/page.tsx`):

- `usePrActiveRuns` запитує `/pulls/:id/runs/active` кожні 4s, поки є running. Дані
  беруться з сервера, тому стан переживає перезавантаження сторінки.
- `RunStatus` → `useRunEvents` відкриває `EventSource` на кожен `runId` і веде Live Log.
  Події `error` показуються toast-ом.
- Коли стрім закрився, `onRunDone` інвалідує `pr-active-runs` і `pr-runs` та викликає
  `refetchReviews()` → `GET /pulls/:id/reviews`. Відповідь: reviews від найновішого,
  кожен зі своїми findings (`reviewToDto`).
- `FindingsTab` → `ReviewRunAccordion` (по одному на run) → **`FindingsPanel`**:
  сортування CRITICAL → WARNING → SUGGESTION, перемикач «hide low confidence»
  (поріг `< 0.65`), навігація `j/k`, гарячі клавіші `a`/`d`.
- `FindingCard` → `POST /findings/:id/accept|dismiss` проставляє `accepted_at` або
  `dismissed_at` (взаємовиключно) → інвалідація `reviews`.
- `RunTraceDrawer` (`?trace=<runId>`) → `GET /runs/:id/trace`: повний промпт, raw output, лог,
  а в розділі Configuration — прочитані ("Specs read") та пропущені документи.

---

## Відомі нюанси

1. **`git diff` майже завжди падає і спрацьовує fallback.** Clone має `depth=1`, а
   `fetchPullHead` (`server/src/adapters/git/simple-git.ts`) визначений, але в
   продакшн-коді ніде не викликається. Отже, коміту `headSha` і merge-base для
   `base...head` у клоні зазвичай немає, і diff фактично збирається з `pr_files.patch`
   GitHub. GitHub обрізає patch для великих файлів і не віддає його для бінарних, тому
   таких файлів у diff не буде. Grounding тоді відкине findings по них, бо файлу «немає в diff».
2. **`pr_files` заповнюється тільки при відкритті сторінки деталей** (`GET /pulls/:id`).
   Якщо запустити review в обхід UI одразу після sync списку, fallback не матиме з чого зібрати diff.
3. **Стан `RunBus` живе лише в пам'яті.** Після рестарту сервера `reapStaleRuns` прибирає
   завислі runs, але live-подій уже не буде. Після завершення run історію видно з `run_traces`.

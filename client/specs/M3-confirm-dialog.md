# M3.8 — ConfirmDialog: одне підтвердження для небезпечних дій

Status: done

Фідбек ментора до лаби 2: видалення агента питає через браузерний
`window.confirm`, а видалення скіла — рядком «Delete this skill?» у футері
панелі. Треба один вигляд підтвердження. Лише клієнт.

## Цілі

Як користувач, перед кожною незворотною дією я бачу одне й те саме вікно
підтвердження застосунку: заголовок, пояснення, червона кнопка дії й
Cancel. Це стосується всіх п'яти місць:

| Дія | Де зараз | Як зараз |
|---|---|---|
| Видалити агента | `AgentCard` | `window.confirm` |
| Видалити скіл | `SkillDrawer` | рядок у футері панелі |
| Прибрати репозиторій | `useShellContext` (меню репо) | `window.confirm` |
| Видалити ран з історії | `pulls/[number]/page.tsx` | `window.confirm` |
| Видалити ревʼю-ран | `ReviewRunAccordion` | `window.confirm` |

## Критерії приймання

- `ConfirmDialog` у `@devdigest/ui` (`vendor/ui/kit`), на основі `Modal`,
  ширина ~440. Пропи: `title`, `body`, `confirmLabel`, `cancelLabel`,
  `onConfirm`, `onCancel`. Тексти приходять пропами (у kit немає
  next-intl).
- `role="alertdialog"` з назвою (заголовок) і описом (`aria-describedby`
  на тіло); фокус при відкритті — на Cancel (Enter не видаляє
  випадково); після закриття фокус повертається туди, де був, якщо той
  елемент ще в DOM (тригер видалення репо зникає разом із меню).
- Escape, хрестик і клік по фону = Cancel.
- Escape у діалозі над панеллю (`Drawer`) закриває лише діалог.
  Причина: і `Modal`, і `Drawer` слухають `keydown` на `document`, тож
  Escape зараз закрив би обидва. Виправлення лише в `ConfirmDialog` (не в
  `Modal`, щоб не чіпати Escape у `SearchableSelect`, `CommandPalette`
  тощо): власний слухач на `window` у фазі capture, `stopPropagation()`
  і Cancel — до `document` подія не доходить, тож ні `Modal`, ні `Drawer`
  її не бачать. Діалог завжди верхній і без полів вводу, тож нічого
  нижче цей Escape не потребує.
- Виклик — як `window.confirm`, але асинхронно:
  `if (await confirm({ title, body, confirmLabel })) del.mutate(id)`.
  `useConfirm()` з `src/lib/confirm.tsx`; `ConfirmProvider` у
  `Providers` рендерить один діалог на весь застосунок. Cancel за
  замовчуванням — `common.actions.cancel`.
- Перехід на іншу сторінку (зміна `pathname`) закриває відкритий діалог
  як Cancel — підтвердження не спрацює для сторінки, яку вже покинули.
- Діалог рендериться в корені, не всередині картки, тож клік у ньому не
  долітає до `onClick` картки агента чи заголовка акордеона.
- Тексти всіх п'яти підтверджень — у `messages/en/*.json` (зараз три з
  них захардкоджені англійською в коді).
- У `SkillDrawer` зникають стан `confirmingDelete`, рядок у футері й
  ключі `form.confirmDeleteQuestion`/`form.confirmDelete`; Delete одразу
  відкриває діалог.

## Не-цілі

- Повний focus trap у `Modal` (Tab може вийти за межі діалогу) — окрема
  вада `Modal` для всіх модалок.
- Кілька модалок одна над одною (зараз таких немає).
- Підтвердження для дій, яких сьогодні не підтверджують.

## Дизайн

| Що | Де |
|---|---|
| Діалог | `src/vendor/ui/kit/ConfirmDialog.tsx`, експорт з `kit/index.ts`; `Modal` отримує пропи `role` (`dialog` за замовчуванням) і `describedBy` |
| Escape | `ConfirmDialog`: `window.addEventListener("keydown", …, true)` + `stopPropagation()`; `Modal` не змінюється |
| Провайдер | `src/lib/confirm.tsx`: `ConfirmProvider` (стан `{ options, resolve }`), `useConfirm()`; новий `confirm`, поки відкритий попередній, відповідає попередньому `false` |
| Виклики | 5 місць із таблиці вище |
| Тексти | `agents.json` (`delete.*`), `skills.json` (`form.deleteConfirm*`), `shell.json` (`removeRepo.*`), `prReview.json` (`deleteRun.*`, `deleteReview.*`) |

## Тести

- `ConfirmDialog.test.tsx`: роль `alertdialog` з назвою; фокус на
  Cancel; Confirm → `onConfirm`; Cancel, Escape → `onCancel`; Escape
  не доходить до слухача на `document`.
- `confirm.test.tsx`: `confirm()` повертає `true` після Confirm і `false`
  після Cancel; фокус повертається на кнопку-тригер; зміна `pathname`
  резолвить `false`.
- По тесту на кожне з п'яти місць, де вже є тестовий файл компонента:
  видалення лише після Confirm, Cancel нічого не шле. `AgentCard`:
  картка не отримує `onClick`. `SkillsListView`: Escape у діалозі лишає
  панель відкритою. Для `useShellContext` і `pulls/[number]/page.tsx`
  тестових файлів немає — перевіряю вживу в Playwright.
- Наявні тести, що мокають `window.confirm`, переходять на клік у діалозі.

## Рішення, прийняті мною (перевірте)

- Promise-API `useConfirm()` з одним діалогом у корені, а не
  `<ConfirmDialog>` у кожному компоненті: кожен виклик лишається одним
  рядком, і хуку `useShellContext` не треба рендерити розмітку.
- Фокус за замовчуванням на Cancel, а не на кнопці дії.

## Критик (Codex), розбір

Прийнято: Escape-перехоплення лише в `ConfirmDialog`, а не в `Modal`
(інакше ламається Escape у `SearchableSelect` у модалці);
`aria-describedby`; повернення фокуса лише на елемент, що ще в DOM;
закриття діалогу при зміні сторінки; тести для кожного місця з тестовим
файлом. Відхилено: focus trap (вада всіх модалок, не-ціль); локалізація
`label="Close"` у `Modal` (так само для всіх модалок); черга одночасних
confirm (діалог перекриває сторінку, другий запит неможливий без
програмного виклику).

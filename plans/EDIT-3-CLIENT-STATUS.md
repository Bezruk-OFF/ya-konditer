# Правка №3. Статусы клиентов — показываем только «Без заказов более 12 месяцев»

> Спецификация правки №3 «Статусы клиентов». Дополняет [этап 3 «Клиенты, адреса и каталог»](STAGE-3-CLIENTS.md) (раздел §2 «Список клиентов» и §3 «Статус клиента») и не переоткрывает его завершённый статус. Границы: в **карточке** клиента ([`ClientCard.tsx`](../src/features/clients/components/ClientCard.tsx:74)) и в **строке списка** ([`ClientListItem.tsx`](../src/features/clients/components/ClientListItem.tsx:37)) визуально показывается **только** статус `stale` — «Без заказов более 12 месяцев». Бейджи «Новый» и «Текущий» больше не рендерятся. Ниже — границы, решения и обоснования, изменения UI, тесты, команды и приёмка, **не реализация**.

> **Статус: РЕАЛИЗОВАНО И ПРОВЕРЕНО.** Бейдж [`ClientStatusBadge.tsx`](../src/features/clients/components/ClientStatusBadge.tsx:32) рендерит только `stale`/«В архиве»; введён чистый модуль [`clientBadge.ts`](../src/features/clients/clientBadge.ts:1) с тестом [`clientBadge.test.ts`](../src/features/clients/__tests__/clientBadge.test.ts); контейнер бейджа в [`ClientCard.tsx`](../src/features/clients/components/ClientCard.tsx:74) рендерится условно. Схема, домен и миграции не затрагивались. `npm run check` зелёный. Отметки §7/§8 проставлены по факту.

---

## 1. Границы и цель

**Сквозной сценарий.** Кондитер открывает список клиентов и карточку клиента и видит **одну** статусную пометку — «Без заказов более 12 месяцев» — только у тех клиентов, чей последний неотменённый заказ старше 12 месяцев. У новых и действующих клиентов статусный бейдж отсутствует: карточка и строка выглядят чище, внимание привлекает единственное важное для кондитера состояние — «клиент давно не заказывал». Пометка «В архиве» сохраняется как была.

**Объём правки (in scope):**

- [`ClientStatusBadge`](../src/features/clients/components/ClientStatusBadge.tsx:32) перестаёт рендерить бейдж статуса для `new`/`current`; показываются только `stale` и «В архиве»;
- новая чистая функция видимости бейджа в клиентской фиче без React (по образцу [`orderCard.ts`](../src/features/orders/orderCard.ts:59)) — чтобы правило покрывалось Node-тестом без устройства;
- [`ClientCard`](../src/features/clients/components/ClientCard.tsx:74): строка бейджа рендерится только когда пометка есть; строка «Последний заказ: …» ([`ClientCard.tsx:78`](../src/features/clients/components/ClientCard.tsx:78)) сохраняется;
- [`ClientListItem`](../src/features/clients/components/ClientListItem.tsx:37): пропсы не меняются — поведение определяет бейдж;
- тесты: новый чистый тест видимости бейджа; доменные тесты и тесты списка остаются зелёными как регрессия.

**Вне объёма (out of scope):**

- **вычисление статуса** — домен [`clientStatus()`](../src/domain/clientStatus.ts:119), `CLIENT_STATUSES`, `statusOrdersOf`, `referenceDueDate`, `clientStatusBoundary` **не меняются** (см. §2, решение 1);
- **сортировка строк** списка по статусу «Текущий → Новый → Остывшие» ([`sortClientRows()`](../src/features/clients/clientsList.ts:123), [`CLIENT_STATUS_ORDER`](../src/features/clients/keys.ts:80)) — сохраняется как есть;
- **тип `ClientRow.status`** ([`clientsList.ts:34`](../src/features/clients/clientsList.ts:34)) — поле остаётся;
- **подписи статусов** [`CLIENT_STATUS_LABELS`](../src/domain/clientStatus.ts:55) — правки текстов **не требуются** (см. §2, решение 3);
- **строка «Последний заказ: …»** в карточке — это метаинформация о дате, а не статусный бейдж, и правкой не затрагивается;
- **фильтры по статусу в UI** — сейчас их нет и они не вводятся (см. §2, решение 2);
- **архивность** — отдельный признак `archived`, со статусом не смешивается (решение №11).

**Границы итераций не переоткрываются.** Завершённый статус [этапа 3](STAGE-3-CLIENTS.md) остаётся историческим следом; эта правка поставляется отдельным документом, а отметки этапа 3 получают пометку о пересмотре со ссылкой на этот файл (правило проекта «не удалять выполненные пункты»).

---

## 2. Ключевые решения и обоснования

1. **Вычисление `clientStatus` сохраняется без изменений; упрощается только представление.** Домен [`clientStatus()`](../src/domain/clientStatus.ts:119) и его спутники (`CLIENT_STATUSES`, `statusOrdersOf`, `referenceDueDate`, `clientStatusBoundary`) остаются как есть. Обоснование:
   - **Их ещё используют данные и порядок.** [`statusOrdersOf()`](../src/features/clients/clientsList.ts:61) собирает вход статуса в [`buildClientRows()`](../src/features/clients/clientsList.ts:84), а поле `ClientRow.status` управляет порядком строк в [`sortClientRows()`](../src/features/clients/clientsList.ts:123). Убрав вычисление, пришлось бы переписать тип строки, сортировку и её тесты — при нулевом выигрыше.
   - **[`referenceDueDate()`](../src/domain/clientStatus.ts:99) — не только внутренность статуса.** В [`ClientCard`](../src/features/clients/components/ClientCard.tsx:67) он даёт дату для строки «Последний заказ: …». Это единственная связь клиента с его последним заказом в карточке, и она сохраняется.
   - **Правка касается визуального слоя.** Задача — «визуально разгрузить карточки и список», то есть перестать **рисовать** два состояния, а не перестать их знать. Домен остаётся полным: фильтры по статусу (будущая задача) и сортировка работают на нём без переделок.
   - Прецедент проекта: слой представления задаёт видимый набор, домен сохраняет полный набор — решение №3 по простому режиму статусов заказа (§13 [плана](PLAN.md)).

2. **Селектор не упрощается до булева `isStale`.** Альтернатива «заменить `ClientRow.status` на `isStale` и убрать `clientStatus`» отклонена: сортировка «Текущий → Новый → Остывшие» опирается на трёхзначный статус, а сведение к булеву флагу либо потеряет порядок «Текущий → Новый», либо потребует второй независимой функции для того же значения. Один источник истины (`clientStatus`) дешевле двух.

3. **Тексты `CLIENT_STATUS_LABELS` не правятся.** Подпись [`stale` = «Без заказов более 12 месяцев»](../src/domain/clientStatus.ts:58) уже соответствует правке. Записи `new`/`current` остаются в объекте: тип `Record<ClientStatus, string>` требует полноты, тест «задаёт подпись для каждого статуса» ([`clientStatus.test.ts:33`](../src/domain/__tests__/clientStatus.test.ts:33)) проверяет все три, а будущие фильтры/сортировка используют тот же реестр. Удаление записей сломало бы тип и разошлось бы с доменом, который продолжает различать три статуса.

4. **Правило видимости — чистая функция в клиентской фиче, а не условие внутри JSX.** По образцу [`orderCardActions()`](../src/features/orders/orderCard.ts:59) правило выносится в отдельный модуль (например `src/features/clients/clientBadge.ts`) без React. Обоснование: в проекте нет React-рендер-тестов компонентов (стенд — Node + локальный jsdom для хуков, [`useCalendarSignificantDates.test.ts`](../src/features/clients/__tests__/useCalendarSignificantDates.test.ts:1)), поэтому правило, вынесенное в чистую функцию, покрывается обычным `.ts`-тестом, а `ClientStatusBadge` остаётся тонкой обёрткой.

5. **Правило живёт в одном месте для карточки и списка.** И `ClientCard`, и `ClientListItem` показывают бейдж через [`ClientStatusBadge`](../src/features/clients/components/ClientStatusBadge.tsx:32); меняя поведение внутри одного компонента, получаем одинаковый результат в обоих местах без дублирования условия. `ClientListItem` править по пропсам не нужно.

6. **Пустой контейнер бейджа не оставляет отступ.** В [`ClientCard`](../src/features/clients/components/ClientCard.tsx:73) строка бейджа обёрнута в `<View style={styles.badgeRow}>` со `marginTop`. При невидимой пометке контейнер тоже не рендерится (по той же чистой функции), иначе под именем осталась бы пустая вертикальная щель. В [`ClientListItem`](../src/features/clients/components/ClientListItem.tsx:37) бейдж стоит в колонке `info` — возврат `null` не создаёт отступа, отдельная правка не требуется.

7. **Схема, домен, репозитории и миграции не затрагиваются.** Правка — чисто UI. [`clientStatus.ts`](../src/domain/clientStatus.ts:1), [`clientsList.ts`](../src/features/clients/clientsList.ts:1), [`keys.ts`](../src/features/clients/keys.ts:1), схема БД и бандл миграций остаются без изменений; DDL-миграция и `npm run db:generate` не нужны.

---

## 3. Изменения домена

**Изменений нет.** Модуль [`src/domain/clientStatus.ts`](../src/domain/clientStatus.ts:1) сохраняется целиком:

- [`CLIENT_STATUSES`](../src/domain/clientStatus.ts:47) — по-прежнему `['new', 'current', 'stale']`;
- [`CLIENT_STATUS_LABELS`](../src/domain/clientStatus.ts:55) — без правок (решение 3);
- [`clientStatusBoundary()`](../src/domain/clientStatus.ts:87), [`referenceDueDate()`](../src/domain/clientStatus.ts:99), [`clientStatus()`](../src/domain/clientStatus.ts:119) — без правок.

Также без изменений остаются:

- [`statusOrdersOf()`](../src/features/clients/clientsList.ts:61) и `ClientRow.status` ([`clientsList.ts:34`](../src/features/clients/clientsList.ts:34)) — вход статуса строки списка;
- `selectClientRows` / `buildClientRows` / `filterClientRows` / `sortClientRows` ([`clientsList.ts`](../src/features/clients/clientsList.ts:84)) — сборка, фильтр и порядок строк;
- [`CLIENT_STATUS_ORDER`](../src/features/clients/keys.ts:80) — порядок «Текущий → Новый → Остывшие».

---

## 4. Изменения UI

### 4.1. Чистая функция видимости бейджа — `src/features/clients/clientBadge.ts` (новый файл)

Модуль без React и БД, рядом с [`clientsList.ts`](../src/features/clients/clientsList.ts:1):

```ts
import type { ClientStatus } from '@/domain/clientStatus';

/** Виды пометок клиента, которые вообще могут быть показаны. */
export type ClientBadgeKind = 'stale' | 'archived';

/**
 * Видные пометки клиента: только «остывший» статус и архивность.
 * «Новый» и «Текущий» намеренно не показываются (правка №3).
 */
export function clientBadgeKinds(status: ClientStatus, archived: boolean): ClientBadgeKind[] {
  const kinds: ClientBadgeKind[] = [];
  if (status === 'stale') kinds.push('stale');
  if (archived) kinds.push('archived');
  return kinds;
}

/** Есть ли что показывать: у `new`/`current` без архива — нечего. */
export function isClientBadgeVisible(status: ClientStatus, archived: boolean): boolean {
  return status === 'stale' || archived;
}
```

Правило видимости статуса — `status === 'stale'`; архивность добавляет пометку независимо от статуса. Функция — единственная точка правила для бейджа, карточки и списка.

### 4.2. [`ClientStatusBadge`](../src/features/clients/components/ClientStatusBadge.tsx:32)

- пропсы **не меняются**: `status: ClientStatus`, `archived?: boolean`;
- рендер строится на `clientBadgeKinds(status, archived)`: при пустом наборе компонент возвращает `null`;
- бейдж статуса рисуется **только** для `stale` — с подписью [`CLIENT_STATUS_LABELS.stale`](../src/domain/clientStatus.ts:58) = «Без заказов более 12 месяцев»;
- бейдж «В архиве» рендерится как прежде, когда `archived === true`;
- `TONES: Record<ClientStatus, …>` сводится к единственной константе тона для `stale` (например `STALE_TONE = { background: palette.warningSoft, text: palette.warning }`), потому что тон `new`/`current` больше не нужен. Импорт `CLIENT_STATUS_LABELS` сохраняется (источник подписи), `ClientStatus` — только для типа пропса;
- комментарий-докблок обновляется: бейдж показывает **только** «Без заказов более 12 месяцев» и «В архиве»; полный статус считает домен и он нужен сортировке/будущим фильтрам (ссылка на этот документ).

Набросок формы компонента:

```tsx
export function ClientStatusBadge({ status, archived = false }: ClientStatusBadgeProps) {
  const kinds = clientBadgeKinds(status, archived);
  if (kinds.length === 0) return null;

  return (
    <View style={styles.row}>
      {kinds.includes('stale') ? (
        <View style={[styles.badge, { backgroundColor: STALE_TONE.background }]}>
          <Text style={[styles.label, { color: STALE_TONE.text }]}>
            {CLIENT_STATUS_LABELS.stale}
          </Text>
        </View>
      ) : null}
      {kinds.includes('archived') ? (
        <View style={[styles.badge, styles.archived]}>
          <Text style={[styles.label, styles.archivedLabel]}>В архиве</Text>
        </View>
      ) : null}
    </View>
  );
}
```

Стили `row`, `badge`, `archived`, `label`, `archivedLabel` сохраняются.

### 4.3. [`ClientCard`](../src/features/clients/components/ClientCard.tsx:74)

- вычисления не меняются: `statusOrders`, `status` ([`clientStatus`](../src/domain/clientStatus.ts:119)) и `reference` ([`referenceDueDate`](../src/domain/clientStatus.ts:99)) остаются, `reference` продолжает питать строку «Последний заказ: …» ([`ClientCard.tsx:78`](../src/features/clients/components/ClientCard.tsx:78));
- контейнер бейджа рендерится условно — по [`isClientBadgeVisible(status, detail.archived)`](../src/features/clients/clientBadge.ts:1):

```tsx
{
  isClientBadgeVisible(status, detail.archived) ? (
    <View style={styles.badgeRow}>
      <ClientStatusBadge status={status} archived={detail.archived} />
    </View>
  ) : null;
}
```

У нового/действующего неархивного клиента пустой щели под именем не остаётся.

### 4.4. [`ClientListItem`](../src/features/clients/components/ClientListItem.tsx:37)

- изменений в коде **нет**: строка по-прежнему вызывает `<ClientStatusBadge status={client.status} archived={client.archived} />`, а новое поведение даёт сам бейдж (`null` для `new`/`current`). Поле `client.status` из [`ClientRow`](../src/features/clients/clientsList.ts:34) остаётся.

### 4.5. Сводная таблица «что показывается»

| Статус клиента | `archived = false`             | `archived = true`                           |
| -------------- | ------------------------------ | ------------------------------------------- |
| `new`          | — (пусто)                      | «В архиве»                                  |
| `current`      | — (пусто)                      | «В архиве»                                  |
| `stale`        | «Без заказов более 12 месяцев» | «Без заказов более 12 месяцев» + «В архиве» |

```mermaid
flowchart TD
    A[Статус клиента] --> B{stale}
    B -->|да| C[Показать Без заказов более 12 месяцев]
    B -->|нет| D[Статусный бейдж не показывать]
    C --> E{archived}
    D --> E
    E -->|да| F[Добавить В архиве]
    E -->|нет| G[Больше пометок нет]
```

---

## 5. Обновление тестов

| Уровень                | Файл                                                                                                            | Что проверяем                                                                                                                                                                                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Домен (регрессия)      | [`src/domain/__tests__/clientStatus.test.ts`](../src/domain/__tests__/clientStatus.test.ts:1)                   | **Без изменений.** Три статуса, границы 12 месяцев, `referenceDueDate`, `CLIENT_STATUS_LABELS` — должны остаться зелёными, подтверждая, что домен не тронут                                                                                                   |
| Домен (редактирование) | —                                                                                                               | Правок нет: `clientStatus`/`statusOrdersOf`/`referenceDueDate` сохраняются как есть                                                                                                                                                                           |
| Список (регрессия)     | [`src/features/clients/__tests__/clientsList.test.ts`](../src/features/clients/__tests__/clientsList.test.ts:1) | **Без изменений.** Сборка строк, `ClientRow.status`, фильтр и порядок «Текущий → Новый → Остывшие» остаются верными                                                                                                                                           |
| UI-логика (новый)      | `src/features/clients/__tests__/clientBadge.test.ts`                                                            | `clientBadgeKinds('new', false) → []`; `('current', false) → []`; `('stale', false) → ['stale']`; любое `× true` содержит `'archived'`; `('stale', true) → ['stale','archived']`. `isClientBadgeVisible` согласован: `true` только для `stale` или `archived` |

Дополнительно (рекомендация, без обязательных RN-моков): проверить, что [`ClientStatusBadge`](../src/features/clients/components/ClientStatusBadge.tsx:32) при пустом наборе возвращает `null`. Рендер RN-компонентов требует окружения React Native, которого нет в Node-стенде проекта; поэтому правило вынесено в чистую функцию [`clientBadge.ts`](../src/features/clients/clientBadge.ts:1) (§2, решение 4), и основной тест — на неё. Если в проекте позже появится `@testing-library/react-native`, добавить лёгкий рендер-тест бейджа на три случая (таблица §4.5).

Сводный прогон существующего набора не должен уменьшиться по числу зелёных проверок: доменные тесты клиента и тесты списка остаются; добавляется один набор `clientBadge.test.ts`.

---

## 6. Команды проверки

```bash
npx tsc --noEmit     # типы: новый модуль clientBadge и правки бейджа/карточки
npx expo lint        # линт: неиспользуемые импорты TONES/палитры после упрощения
npm run check        # typecheck + lint + format:check + jest (полный прогон)
```

`npm run check` — обязательный финальный гейт (как в §9 [этапа 3](STAGE-3-CLIENTS.md)); миграции не запускаются, `npm run db:generate` не требуется.

---

## 7. Критерии приёмки

- [x] В строке списка клиента ([`ClientListItem`](../src/features/clients/components/ClientListItem.tsx:37)) бейдж «Новый» и «Текущий» не отображаются ни при каких данных.
- [x] В карточке клиента ([`ClientCard`](../src/features/clients/components/ClientCard.tsx:74)) бейджи «Новый» и «Текущий» не отображаются; при невидимой пометке под именем нет пустого отступа.
- [x] У клиента без неотменённых заказов более 12 месяцев (статус `stale`) в списке и карточке виден бейдж «Без заказов более 12 месяцев».
- [x] Пометка «В архиве» показывается как прежде и комбинируется со `stale`; архивный клиент с `new`/`current` показывает только «В архиве».
- [x] Строка «Последний заказ: …» в карточке сохраняется и показывает ту же дату, что и раньше.
- [x] Порядок строк списка не изменился: «Текущий → Новый → Остывшие», внутри — по имени.
- [x] Домен [`clientStatus.ts`](../src/domain/clientStatus.ts:1), [`clientsList.ts`](../src/features/clients/clientsList.ts:1) и [`keys.ts`](../src/features/clients/keys.ts:1) не изменены; тесты [`clientStatus.test.ts`](../src/domain/__tests__/clientStatus.test.ts:1) и [`clientsList.test.ts`](../src/features/clients/__tests__/clientsList.test.ts:1) зелёные без правок.
- [x] Добавлен и зелёный тест `clientBadge.test.ts` на правило видимости (§5).
- [x] `npx tsc --noEmit`, `npx expo lint`, `npm run check` — зелёные; web-сборка проходит.
- [x] Схема БД, репозитории и бандл миграций не затронуты.

---

## 8. Обновление планов и реестра решений

- [x] В [`plans/STAGE-3-CLIENTS.md`](STAGE-3-CLIENTS.md) §2 («Строка показывает имя, производный статус, …») и §3 («Статус клиента») добавить пометку о пересмотре со ссылкой на этот документ: **визуально показывается только статус «Без заказов более 12 месяцев»**; вычисление статуса и порядок строк сохранены. Завершённый статус этапа 3 не переоткрывается; отметки §9 остаются историческим следом. (Выполнено: пометки добавлены в §2 и §3 [STAGE-3-CLIENTS.md](STAGE-3-CLIENTS.md).)
- [x] В [`plans/PLAN.md`](PLAN.md) §13 добавить решение **№36** (правка №3 «Статусы клиентов») с обоснованием: вычисление `clientStatus`/`statusOrdersOf`/`referenceDueDate` сохраняется (сортировка и строка «Последний заказ», будущие фильтры), упрощается только представление бейджа; тексты `CLIENT_STATUS_LABELS` не правятся; схема и миграции не затрагиваются. (Выполнено: решение №36 и следствия по слоям добавлены в §13.)
- [x] При необходимости добавить строку правки №3 в §12 [плана](PLAN.md) рядом с правками №1 и №2 №6 — как отдельную UI-правку после этапа 6. (Выполнено: раздел «Правка №3 — статусы клиентов» добавлен в §13.)

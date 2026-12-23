# Правка №3. Режим темы и выбор светлой схемы

> Спецификация правки №3 «Режим темы и выбор светлой схемы» из пакета [UI-REVAMP](UI-REVAMP.md) (пункт №3, файл EDIT-8). Дополняет визуальный слой проекта и не переоткрывает завершённые циклы EDIT-6, EDIT-7 и EDIT-7-R1. Ниже — контракты, решения и приёмка, **не реализация**.

> **Статус: спецификация готова.** Дата: 2026-12-23. Реестр: [`plans/UI-REVAMP.md`](UI-REVAMP.md:26). Ожидает ревью заказчика. Реализация — режим Code (данные и домен темы) и режим Code ui (визуальный слой, навигация, экран настроек). Открытая развилка (§6, схемы «только акцент» vs «вся палитра») решается **по показу на телефоне и ревью заказчика**, а не в этом документе.

> Связанный код: тема — [`src/ui/theme.ts`](../src/ui/theme.ts:1), корневой layout и `StatusBar` — [`src/app/_layout.tsx`](../src/app/_layout.tsx:51), таб-бар — [`src/app/(tabs)/_layout.tsx`](../src/app/(tabs)/_layout.tsx:39), реестр настроек — [`src/data/schema.ts`](../src/data/schema.ts:107) и [`src/data/settings.ts`](../src/data/settings.ts:170), стор и хуки — [`src/features/orders/store.ts`](../src/features/orders/store.ts:550) и [`src/features/orders/hooks.ts`](../src/features/orders/hooks.ts:311), профиль — [`src/app/profile.tsx`](../src/app/profile.tsx:162), конфигурация приложения — [`app.json`](../app.json:9).

---

## 1. Границы и цель (in/out of scope)

**Сквозной сценарий.** Кондитер открывает профиль, выбирает режим темы (`light` / `dark` / `system`) и одну из десяти светлых схем оформления. Интерфейс перекрашивается сразу, без перезапуска: светлая схема меняет акцент, тёмная схема даёт ночной режим, а в режиме `system` приложение следует теме ОС и переключается на лету, когда телефон меняет день на ночь. Таб-бар и строка состояния (`StatusBar`) перестают быть захардкоженными и следуют эффективной теме.

**Объём правки (in scope):**

- разбиение [`src/ui/theme.ts`](../src/ui/theme.ts:1) на статические токены (`spacing`, `radius`, `fontSize`, `hitSlopSize`) и палитры (`lightSchemes` — 10 светлых, `darkPalette` — одна тёмная), созданная с нуля;
- новые ключи настроек `theme_mode` (`light | dark | system`) и `theme_scheme` (идентификаторы 10 светлых схем) в [`SETTINGS_KEYS`](../src/data/schema.ts:107) и [`DEFINITIONS`](../src/data/settings.ts:170);
- чистая функция эффективной темы `resolveTheme(mode, systemScheme)` в домене;
- runtime-тема: `ThemeProvider` + хук `useTheme`, подписка на смену системной темы через `useColorScheme`;
- хук-хелпер `useThemedStyles` для построения стилей из runtime-палитры;
- миграция всех точек импорта палитры на `useTheme` (объём и поэтапность — §5);
- темизация таб-бара ([`(tabs)/_layout.tsx`](../src/app/(tabs)/_layout.tsx:37)) и `StatusBar` ([`_layout.tsx`](../src/app/_layout.tsx:51));
- блок выбора темы в профиле ([`profile.tsx`](../src/app/profile.tsx:162)).

**Вне объёма (out of scope):**

- **сплэш и иконки не темизируются.** Цвет фона заставки зафиксирован в [`app.json`](../app.json:46) (`#FDF8F3`), фон адаптивной иконки Android — в [`app.json`](../app.json:22) (`#FDF3E7`), акцент уведомлений — в [`app.json`](../app.json:52) (`#8B4A2B`). Это build-time значения, они не зависят от `theme_mode` и не меняются;
- **миграция БД не создаётся.** Настройки живут в таблице «ключ — значение» [`settings`](../src/data/schema.ts:729); набор ключей в схеме — типовой enum Drizzle (проверяется на этапе сборки TypeScript), а не внешний `CHECK` в SQL. Добавление ключей не меняет форму данных и не требует миграции (§3);
- **тема системы навигации react-navigation** (`ThemeProvider` из `@react-navigation/native`) — опциональна и не входит в обязательный объём: фон корневого стека задаётся явно через `contentStyle` (§4.2);
- **переопределение платформенной темы контролов** (клавиатура, нативные пикеры даты/времени) — граница правки; показываются как есть;
- **динамическая генерация палитр** (пользовательские цвета, произвольный HEX) — не входит: схемы фиксированы и предопределены.

**Границы завершённых итераций не переоткрываются.** Циклы EDIT-6, EDIT-7 и EDIT-7-R1 остаются завершёнными; их спецификации и отметки не пересматриваются. Правка поставляется отдельным документом.

---

## 2. Ключевые решения и обоснования

1. **Тема становится runtime-значением, но статические токены остаются статическими.** Из [`theme.ts`](../src/ui/theme.ts:12) от темы зависит **только `palette`**: `spacing` ([:61](../src/ui/theme.ts:61)), `radius` ([:70](../src/ui/theme.ts:70)), `fontSize` ([:77](../src/ui/theme.ts:77)) и `hitSlopSize` ([:90](../src/ui/theme.ts:90)) одинаковы во всех темах. Это ключевое наблюдение: миграции подлежит **только `palette`**, а не весь объект [`theme`](../src/ui/theme.ts:92). Размеры и отступы продолжают импортироваться статически, поэтому поверхность правки сокращается на порядок.

2. **Один хук `useTheme()` отдаёт палитру и метаданные.** По образцу `useSettings()` ([`hooks.ts`](../src/features/orders/hooks.ts:311)) тема читается из общего снимка настроек и `useColorScheme`, поэтому источник правды один: `theme_mode`/`theme_scheme` в настроек + системная тема ОС. Компоненты не читают настройки напрямую — только `useTheme()`.

3. **Эффективная тема — чистая функция домена.** `resolveTheme(mode, systemScheme)` живёт в домене и покрывается тестами без React и без базы. Экран, провайдер и `StatusBar` читают один и тот же результат, поэтому «какая тема сейчас» имеет одну точку правды.

4. **`system` — дефолт режима.** В [`app.json`](../app.json:9) уже задано `"userInterfaceStyle": "automatic"`, то есть система и так сообщает ОС о намерении следовать её теме. Дефолт `system` согласован с этим и даёт «из коробки» ночной режим на тёмных телефонах. Альтернатива — дефолт `light` (в точности текущий вид при обновлении); выбор фиксируется на ревью, в спецификации принят `system` (см. §3.2, дефолт ключа).

5. **Дефолт схемы — существующая палитра.** Схема по умолчанию (`cocoa`, идентификатор `default`) воспроизводит текущую палитру [`theme.ts:12`](../src/ui/theme.ts:12) один в один: обновление приложения не меняет привычный вид, пока пользователь не выбрал другую схему. Это правило проекта «поведение по умолчанию не ломается».

6. **Тёмная тема — одна и фиксированная.** Отдельный `darkPalette` создаётся с нуля на тех же 24 токенах [`palette`](../src/ui/theme.ts:12); тёмная тема не умножается на 10 схем. Множественность схем — свойство **светлого** оформления; в тёмном режиме `theme_scheme` сохраняется, но не влияет на цвета (при возврате в `light` схема применяется снова).

7. **`StatusBar` и таб-бар читают эффективную тему, а не строку.** Захардкоженный `<StatusBar style="dark" />` ([`_layout.tsx:51`](../src/app/_layout.tsx:51)) заменяется на `style={scheme === 'dark' ? 'light' : 'dark'}`; цвета таб-бара ([`(tabs)/_layout.tsx:39`](../src/app/(tabs)/_layout.tsx:39)) берутся из `useTheme()`. Это устраняет последние жёсткие хардкоды цвета темы в навигационном слое.

8. **Правка `theme.ts` — пересмотр без удаления выполненных пунктов.** [`theme.ts`](../src/ui/theme.ts:1) был зафиксирован без режима темы; настоящая правка его расширяет, а не переписывает. Старые токены сохраняют имена и значения; добавляются палитры и типы. В файле ставится пометка о пересмотре со ссылкой на эту спецификацию (правило «не удалять выполненные пункты», §7 [реестра](UI-REVAMP.md:14)).

9. **Никаких «миганий» при старте.** Снимок настроек читается асинхронно ([`loadSettings`](../src/features/orders/store.ts:550)). До его загрузки провайдер использует **предварительную** тему по системной схеме (`resolveTheme('system', systemScheme)`), а после загрузки — сохранённые `theme_mode`/`theme_scheme`. Предварительная тема совпадает с итоговой в дефолтном сценарии `system`, поэтому подмена незаметна (§4.1, §5.3).

---

## 3. Контракты (домен / репозиторий / схема / миграция)

### 3.1. Домен: эффективная тема

Новый чистый модуль [`src/domain/theme.ts`](../src/domain/theme.ts:1) — рядом с прочей доменной логикой, без React и без базы:

```ts
/** Режим темы, выбираемый пользователем. */
export const THEME_MODES = ['light', 'dark', 'system'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/** Схема светлого оформления (идентификаторы 10 вариантов). */
export const THEME_SCHEMES = [
  'cocoa', 'caramel', 'honey', 'vanilla',
  'mint', 'pistachio', 'berry', 'cherry',
  'lavender', 'coffee',
] as const;
export type ThemeScheme = (typeof THEME_SCHEMES)[number];

/** Эффективная тема после разрешения режима и системной схемы. */
export type EffectiveTheme = 'light' | 'dark';

/** Разрешает режим в эффективную тему; system следует теме ОС. */
export function resolveTheme(
  mode: ThemeMode,
  systemScheme: EffectiveTheme | null | undefined,
): EffectiveTheme {
  if (mode === 'system') return systemScheme === 'dark' ? 'dark' : 'light';
  return mode;
}
```

Правила:

- `systemScheme === null` (платформа не сообщила тему) считается `light` — дефолт совпадает с текущим видом;
- функция **тотальна**: любое сочетание `mode × systemScheme` даёт `light` или `dark`;
- `THEME_SCHEMES` — единый список идентификаторов: и для `DEFINITIONS` настроек, и для палитр.

```mermaid
flowchart TD
    A[theme_mode] --> B{system}
    B -->|нет| C[Взять mode напрямую]
    B -->|да| D[useColorScheme ОС]
    D --> E{dark}
    E -->|да| F[Эффективная тема dark]
    E -->|нет| G[Эффективная тема light]
    C --> H{mode dark}
    H -->|да| F
    H -->|нет| G
```

### 3.2. Схема настроек: `SETTINGS_KEYS` и `DEFINITIONS`

**Ключи** добавляются в массив [`SETTINGS_KEYS`](../src/data/schema.ts:107) (перед `order_reminders_prompted`):

```ts
  // Правка №3: режим темы и светлая схема оформления.
  'theme_mode',
  'theme_scheme',
```

После этого [`SettingsKey`](../src/data/schema.ts:144) расширяется автоматически (он выведен из массива), а типовой enum колонки [`text('key', { enum: SETTINGS_KEYS })`](../src/data/schema.ts:730) получает новые значения.

**Типы значений** добавляются в [`SettingsValues`](../src/data/settings.ts:39):

```ts
  /** Режим темы: светлая, тёмная или по системе (правка №3). */
  theme_mode: ThemeMode;
  /** Идентификатор светлой схемы оформления (правка №3). */
  theme_scheme: ThemeScheme;
```

**Определения** добавляются в реестр [`DEFINITIONS`](../src/data/settings.ts:170) по образцу `tax_mode` (enum-строки с точным разбором, без приведения truthy):

```ts
  theme_mode: {
    schema: z.enum(THEME_MODES),
    // Дефолт «по системе»: согласован с app.json userInterfaceStyle automatic.
    defaultValue: 'system',
    parseRaw: (raw) => (THEME_MODES as readonly string[]).includes(raw) ? (raw as ThemeMode) : null,
    serialize: (value) => value,
  },
  theme_scheme: {
    schema: z.enum(THEME_SCHEMES),
    // Дефолт воспроизводит текущую палитру: обновление не меняет вид.
    defaultValue: 'cocoa',
    parseRaw: (raw) => (THEME_SCHEMES as readonly string[]).includes(raw) ? (raw as ThemeScheme) : null,
    serialize: (value) => value,
  },
```

Правила разбора сохраняют инварианты реестра (§заголовок [`settings.ts:1`](../src/data/settings.ts:1)): отсутствующий ключ → дефолт без диагностики; повреждённая строка (неизвестный enum) → дефолт **и** диагностика по ключу, **без перезаписи** базы.

### 3.3. Миграция БД — не требуется

- Таблица [`settings`](../src/data/schema.ts:729) хранит плоские пары «ключ — значение»; новых колонок и таблиц нет.
- Enum в [`text('key', { enum: SETTINGS_KEYS })`](../src/data/schema.ts:730) — типовое ограничение Drizzle (только TypeScript), SQL-ограничение на набор ключей не создаётся, поэтому добавление значений не конфликтует с существующими строками.
- `bundle.generated.ts`, каталог миграций и `drizzle-kit generate` не запускаются; миграционные тесты [`src/data/__tests__/migration-*.test.ts`](../src/data/__tests__/migration-integrity.test.ts:1) остаются без изменений.
- Прецедент уже есть: ключи правились без миграции при EDIT-5/EDIT-7, а удалённый `order_reminders_enabled` оставлен как legacy-строка ([`schema.ts:124`](../src/data/schema.ts:124)).

### 3.4. Стор и хуки

Запись настроек идёт существующим путём без новых методов:

- [`store.setSetting(key, value)`](../src/features/orders/store.ts:573) уже валидирует и обновляет снимок; `theme_mode` и `theme_scheme` пишутся тем же вызовом;
- [`store.loadSettings()`](../src/features/orders/store.ts:550) читает снимок, куда попадают оба ключа;
- новые тонкие хуки в [`src/ui/ThemeProvider.tsx`](../src/ui/ThemeProvider.tsx:1) (визуальный слой): `useTheme()` и `useSetTheme()`; они оборачивают [`useSettings()`](../src/features/orders/hooks.ts:311) и `api.setSetting`, не создавая вторую копию источника правды.

---

## 4. Изменения UI

### 4.1. `ThemeProvider`, `useTheme`, палитры

Новый модуль [`src/ui/ThemeProvider.tsx`](../src/ui/ThemeProvider.tsx:1):

```ts
export interface ThemeValue {
  /** Эффективная тема: light или dark. */
  scheme: EffectiveTheme;
  /** Режим и схема из настроек (для экрана профиля). */
  mode: ThemeMode;
  lightScheme: ThemeScheme;
  /** Активная палитра: 24 токена текущей темы. */
  palette: Palette;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { values, loaded } = useSettings();
  const systemScheme = useColorScheme(); // react-native

  const mode = loaded ? values.theme_mode : 'system';
  const lightScheme = loaded ? values.theme_scheme : 'cocoa';
  // Предварительная тема = system до загрузки: подмена незаметна (§2 п. 9).
  const scheme = resolveTheme(mode, systemScheme ?? 'light');

  const value = useMemo(
    () => ({ scheme, mode, lightScheme, palette: pickPalette(scheme, lightScheme) }),
    [scheme, mode, lightScheme],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue { /* читает контекст */ }
```

Правила:

- `pickPalette(scheme, lightScheme)` — чистая функция: `scheme === 'dark'` → `darkPalette`, иначе → `lightSchemes[lightScheme]`;
- `useColorScheme()` берётся из `react-native` (RN 0.88, см. [`package.json:56`](../package.json:56)); смена темы ОС запускает перерендер подписчиков автоматически;
- провайдер ставится **внутрь** `OrdersServiceProvider` (там, где доступен снимок настроек), но **снаружи** навигации, чтобы `Stack`, `Tabs` и `StatusBar` видели контекст.

### 4.2. Корневой layout: `StatusBar` и фон стека

В [`_layout.tsx`](../src/app/_layout.tsx:47):

- убрать статический импорт `palette` ([:16](../src/app/_layout.tsx:16));
- `screens` строится внутри компонента, читающего `useTheme()`: `contentStyle={{ backgroundColor: theme.palette.background }}` вместо [`palette.background`](../src/app/_layout.tsx:55);
- хардкод [`<StatusBar style="dark" />`](../src/app/_layout.tsx:51) заменяется на `<StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />`.

Провайдер темы оборачивает `screens`; порядок: `SQLiteProvider` → `DatabaseProvider` → `OrdersServiceProvider` → `ThemeProvider` → `screens` (+ `OnboardingGate`, как сейчас).

### 4.3. Таб-бар

В [`(tabs)/_layout.tsx`](../src/app/(tabs)/_layout.tsx:34):

- убрать статический импорт [`palette`](../src/app/(tabs)/_layout.tsx:5);
- `TabsLayout` читает `const { palette } = useTheme()`; цвета [`tabBarActiveTintColor` / `tabBarInactiveTintColor` / `tabBarStyle`](../src/app/(tabs)/_layout.tsx:39) берутся из runtime-палитры;
- `fontSize.caption` ([:46](../src/app/(tabs)/_layout.tsx:46)) остаётся статическим токеном;
- `tabIcon` ([`:20`](../src/app/(tabs)/_layout.tsx:20)) получает безопасный цвет из `useTheme()` (фолбэк `palette.cocoa500` заменяется на runtime-значение).

### 4.4. Экран выбора темы в профиле

Новый презентационный компонент `ThemeSection` добавляется в [`profile.tsx`](../src/app/profile.tsx:162) в список разделов (между `FinanceSettingsSection` и `TaxSettingsSection`), по образцу `Section` ([`profile.tsx:1149`](../src/app/profile.tsx:1149)):

- **режим темы** — три варианта `light` / `dark` / `system` через [`Chip`](../src/ui/Chip.tsx:1) (сегментированный выбор), текущий берётся из `useTheme().mode`;
- **схема светлого оформления** — сетка из десяти [`Chip`](../src/ui/Chip.tsx:1), по одному на `THEME_SCHEMES`; активная — `useTheme().lightScheme`. При `mode = dark` блок схем скрывается или помечается как «применится в светлой теме» (решение по показу на устройстве, см. §6.3);
- каждый выбор вызывает `setSetting('theme_mode', …)` / `setSetting('theme_scheme', …)` соответственно; ошибка записи показывается тем же `writeErrorMessage` ([`profile.tsx:96`](../src/app/profile.tsx:96)) и **не сбрасывает** выбранное значение в UI до подтверждения;
- выбор применяется сразу (перекраска без перезапуска): снимок настроек обновляется [`setSetting`](../src/features/orders/store.ts:573), провайдер пересчитывает палитру;
- на web без базы раздел не рисуется (как остальные разделы профиля, [`profile.tsx:112`](../src/app/profile.tsx:112)).

### 4.5. Сплэш и иконки — не темизируются

Явно фиксируется: цвета заставки ([`app.json:46`](../app.json:46)) и иконок ([`app.json:22`](../app.json:22)) остаются как есть. Правка их не трогает, тема на них не влияет.

---

## 5. Миграция статической темы на runtime-`useTheme`

### 5.1. Объём

Импорт темы встречается примерно в **78 файлах** (grep `from '@/ui/theme'`), плюс внутренние примитивы `src/ui/*` используют относительный `./theme` (например, [`Card.tsx:4`](../src/ui/Card.tsx:4), [`Chip.tsx:3`](../src/ui/Chip.tsx:3), [`DatePicker.tsx:5`](../src/ui/DatePicker.tsx:5)). Из них **только часть меняет палитру**; остальные импортируют лишь `spacing`/`radius`/`fontSize`/`hitSlopSize` и миграции **не требуют**.

- **Не меняются вовсе** (импорт без `palette`): например [`PriceEditor.tsx:7`](../src/features/recipes/components/PriceEditor.tsx:7) (только `spacing`).
- **Меняют только палитру** (все прочие): `palette` заменяется на `useTheme().palette`, стили строятся из runtime-значений.

### 5.2. Технический шаблон миграции

Файлы хранят стили на уровне модуля — `StyleSheet.create({ … palette.… })` (пример: [`Card.tsx:42`](../src/ui/Card.tsx:42), [`MoneyText.tsx:48`](../src/ui/MoneyText.tsx:48), [`Button.tsx:88`](../src/ui/Button.tsx:88)). Такой вызов вычисляется один раз при загрузке модуля и не может зависеть от runtime-темы. Шаблон правки — **фабрика стилей + хелпер**:

До:

```tsx
import { palette, spacing } from '@/ui/theme';
const styles = StyleSheet.create({ card: { backgroundColor: palette.surface, padding: spacing.lg } });
```

После:

```tsx
import { spacing } from '@/ui/theme';
import { useThemedStyles } from '@/ui/useThemedStyles';
const createStyles = (t: Theme) => StyleSheet.create({ card: { backgroundColor: t.palette.surface, padding: spacing.lg } });
// в компоненте:
const styles = useThemedStyles(createStyles);
```

Хелпер [`src/ui/useThemedStyles.ts`](../src/ui/useThemedStyles.ts:1): кэширует результат `StyleSheet.create` по ссылке на объект палитры (`useMemo` по `theme.palette`), поэтому пересоздание стилей происходит только при смене темы. Инлайн-стили, читающие `palette` напрямую ([`Field.tsx:42`](../src/ui/Field.tsx:42), [`Button.tsx:55`](../src/ui/Button.tsx:55), [`DatePicker.tsx:78`](../src/ui/DatePicker.tsx:78)), заменяют `palette.x` на `theme.palette.x` в теле компонента.

Совместимость: `theme.ts` продолжает экспортировать `spacing`/`radius`/`fontSize`/`hitSlopSize` без изменений, поэтому импорты этих токенов остаются валидными на всех этапах. Статический экспорт `palette` сохраняется на время миграции как **светлая палитра схемы по умолчанию** (для тестов и некомпонентных мест), но прямой импорт `palette` в новых компонентах запрещён; на финальном шаге статические использования в компонентах удаляются (§5.4, шаг F).

### 5.3. Поэтапность

| Этап | Что делается | Проверка после этапа |
| ---- | ------------ | -------------------- |
| A. Фундамент | `src/domain/theme.ts`; `lightSchemes` + `darkPalette` в `theme.ts`; `ThemeProvider`/`useTheme`; `useThemedStyles` | `npx tsc --noEmit` |
| B. Данные | ключи и определения настроек; обновление [`settings.test.ts`](../src/data/__tests__/settings.test.ts:34) | `npm test` |
| C. Навигация | `_layout.tsx` (ThemeProvider, `StatusBar`, `contentStyle`); `(tabs)/_layout.tsx` | lint + ручной прогон |
| D. Примитивы `src/ui/*` | `Button`, `Card`, `Chip`, `Field`, `Sheet`, `MoneyText`, `StatusBadge`, `EmptyState`, `ScreenPlaceholder`, `DatePicker*`, `WheelDatePicker`, `DatabaseStatusCard` | tsc + lint |
| E. Экраны и фичи | `src/app/**` и `src/features/**/components/**` | tsc + lint |
| F. Экран и зачистка | `ThemeSection` в профиле; удаление прямых импортов `palette` из компонентов | `npm run check` |

Порядок обязателен: фундамент (A) до данных (B), данные до навигации (C), примитивы (D) до экранов (E). После каждого этапа — зелёные `tsc`/`lint`, чтобы не накапливать ошибки.

### 5.4. Риски

1. **Мигание при старте.** Снимок настроек асинхронный; до загрузки показывается предварительная `system`-тема (§2 п. 9). Если на ревью понадобится полная синхронность — удерживать заставку через `SplashScreen` до `loaded` (сейчас авто-скрытие, [`_layout.tsx:22`](../src/app/_layout.tsx:22)); это отдельное решение, в обязательный объём не входит.
2. **Стоимость перерендера.** `StyleSheet.create` в фабрике вызывается при каждой смене темы, а `useThemedStyles` кэширует по палитре. Без кэша смена темы пересоздавала бы стили на каждом кадре.
3. **Стили на уровне модуля.** Любой пропущенный `palette`-импорт в `StyleSheet.create` останется «замороженным» на светлой палитре — поэтому этапы D–E завершаются только при нуле статических `palette`-импортов в компонентах (проверяется grep на финальном шаге).
4. **Тексты на тёмном фоне.** Семантические цвета (`success`/`danger`/`warning`/`info`) — заливки «soft» и текст «strong» ([`theme.ts:29`](../src/ui/theme.ts:29)); для тёмной темы контраст считается заново, тесты проверяют наличие всех 24 токенов и различие заливки и текста.
5. **`useColorScheme` на web/Android.** Возвращает `null` до готовности; `resolveTheme` трактует `null` как `light` (§3.1), поэтому фолбэк детерминирован.
6. **Тест дефолтов настроек.** [`settings.test.ts:34`](../src/data/__tests__/settings.test.ts:34) сравнивает объект настроек целиком — после добавления ключей тест **обязан** быть расширен, иначе `npm test` упадёт (это ожидаемая правка, не регрессия).

---

## 6. Развилка: 10 светлых схем — «только акцент» или «вся палитра»

**Это развилка, а не решение.** Оба варианта допустимы; выбор делает заказчик на ревью после визуального сравнения на телефоне. Точка решения — **ревью заказчиком §9, критерий §6.3**. Реализация на этапе A обязана сохранить такую структуру, чтобы переключение варианта не требовало переделки провайдера, хуков, ключей настроек и экрана.

### 6.1. Вариант 1 — схемы различаются только акцентом

Все десять светлых схем имеют **общий нейтральный базис**: `background`, `surface`, `surfaceMuted`, оттенки какао-текста, границы, смысловые цвета (`success`/`danger`/`warning`/`info`/`significantDate`/`holiday`) — одинаковы. Различаются только **акцентные токены**: `cocoa500` (основной акцент действий), `caramel`/`caramelSoft` (`accent`, `accentSoft`).

Структура:

```ts
const lightBase: Palette = { /* общий базис, 1 источник */ };
const accents: Record<ThemeScheme, AccentTokens> = {
  cocoa: { accent: '#8B4A2B', accentSoft: '#FBEBD7' },
  mint:  { accent: '#2E8B6E', accentSoft: '#E2F3EC' },
  /* …ещё 8… */
};
export const lightSchemes: Record<ThemeScheme, Palette> =
  mapValues(accents, (a) => ({ ...lightBase, cocoa500: a.accent, caramel: a.accent, caramelSoft: a.accentSoft }));
```

**Последствия:** минимум работы и QA (контраст проверяется на базисе один раз + для акцента); схемы выглядят «одной семьёй», различие мягкое; смысловые цвета не разъезжаются; ограниченная визуальная выразительность.

### 6.2. Вариант 2 — схемы различаются всей палитрой

Каждая схема — **полная палитра из 24 токенов**: свой фон, поверхности, оттенки текста, границы и смысловые цвета. Схемы дают заметно разный вид (тёплая какао, прохладная мятная, пастельная и т. п.).

Структура:

```ts
export const lightSchemes: Record<ThemeScheme, Palette> = {
  cocoa:  { /* полные 24 токена */ },
  mint:   { /* полные 24 токена */ },
  /* …ещё 8 полных палитр… */
};
```

**Последствия:** выраженный выбор для пользователя; но десятикратный объём дизайна и контрастного QA (каждая схема проверяется на AA отдельно); риск конфликта смысловых цветов (красный долг на розовом фоне) и «пёстрости»; больше кода и тестов.

### 6.3. Точка решения и критерий сравнения

- **Оба варианта строятся поверх одного контракта** `lightSchemes: Record<ThemeScheme, Palette>` (§3.1/§4.1), поэтому вариант 1 — частный случай варианта 2. Провайдер, `useTheme`, настройки и экран профиля **не меняются** при переходе между вариантами.
- **Решение принимает заказчик на ревью** после визуального сравнения на телефоне (Expo Go / dev-build), а не этот документ.
- **Критерий сравнения:** (а) различимы ли десять схем, когда открыты рядом; (б) остаётся ли читаемым смысловой цвет (успех/долг) в каждой схеме; (в) не утомляет ли схема на длинном списке заказов; (г) как выглядит схема при системном крупном шрифте.
- **Что фиксируется сейчас:** контракт `Record<ThemeScheme, Palette>` и десять идентификаторов `THEME_SCHEMES` — общие для обоих вариантов; в спецификации по умолчанию описан **вариант 1** (минимальный риск и объём), но обязательным до ревью не считается.

```mermaid
flowchart TD
    A[Десять светлых схем] --> B{Только акцент или вся палитра}
    B -->|только акцент| C[Общий базис плюс accents]
    B -->|вся палитра| D[Десять полных палитр]
    C --> E[Ревью заказчиком на телефоне]
    D --> E
    E --> F[Выбор варианта]
```

---

## 7. Список тестов

| Уровень | Файл | Что проверяем |
| ------- | ---- | ------------- |
| Домен | `src/domain/__tests__/theme.test.ts` (новый) | `resolveTheme` по матрице `mode × systemScheme`; `null` системной схемы → `light`; список `THEME_SCHEMES` содержит ровно 10 идентификаторов и включает `cocoa` |
| Тема (юнит) | `src/ui/__tests__/themePalettes.test.ts` (новый) | каждая из 10 светлых схем и `darkPalette` содержат все 24 токена палитры; значения схемы `cocoa` совпадают с текущей [`theme.ts:12`](../src/ui/theme.ts:12); `pickPalette('dark', …)` возвращает `darkPalette` |
| Настройки | [`src/data/__tests__/settings.test.ts`](../src/data/__tests__/settings.test.ts:34) | дефолты `theme_mode = 'system'` и `theme_scheme = 'cocoa'`; разбор `'dark'`/`'mint'`; неизвестное значение → дефолт и диагностика без перезаписи базы; сериализация/round-trip; проверка, что все ключи `SETTINGS_KEYS` имеют определение |
| Стор | [`src/features/orders/__tests__/store.test.ts`](../src/features/orders/__tests__/store.test.ts:1) | `setSetting('theme_mode')` обновляет снимок; ошибка записи не меняет снимок |

Правило проекта: тесты настроек идут через настоящий SQLite на бандле миграций ([`settings.test.ts:16`](../src/data/__tests__/settings.test.ts:16)); новые миграционные тесты не создаются, так как миграция не вводится (§3.3).

---

## 8. Команды проверки

```bash
npx tsc --noEmit
npx expo lint
npm test
```

`npm run check` (typecheck + lint + format:check + jest, [`package.json:21`](../package.json:21)) — сводный гейт на финальном этапе. Каждый этап §5.3 завершается зелёными проверками. Ручной прогон на Android — сценарий §9.

---

## 9. Критерии приёмки

- [ ] `src/domain/theme.ts` содержит `THEME_MODES`, `THEME_SCHEMES` (10 светлых схем), `resolveTheme`; функция тотальна и покрыта тестами.
- [ ] Ключи `theme_mode` и `theme_scheme` добавлены в [`SETTINGS_KEYS`](../src/data/schema.ts:107) и [`DEFINITIONS`](../src/data/settings.ts:170); [`SettingsValues`](../src/data/settings.ts:39) расширен; дефолты `system` и `cocoa`.
- [ ] **Миграция БД не создаётся**; `bundle.generated.ts` и миграционные тесты не меняются.
- [ ] `ThemeProvider` + `useTheme` отдают runtime-палитру; статические токены (`spacing`/`radius`/`fontSize`/`hitSlopSize`) остаются статическими; подписка на системную тему через `useColorScheme` работает.
- [ ] Эффективная тема: `light`/`dark` выбираются напрямую, `system` следует теме ОС; смена темы ОС перекрашивает приложение без перезапуска.
- [ ] Тёмная тема создана с нуля (одна, фиксированная); все 24 токена заданы; контраст текста на тёмном фоне проверен.
- [ ] Десять светлых схем доступны в `theme_scheme`; выбранная схема применяется в светлой теме; структура допускает переход между вариантами §6 без переделки провайдера/хуков/ключей.
- [ ] Таб-бар темизирован: цвета берутся из `useTheme()`, а не из статической [`palette`](../src/app/(tabs)/_layout.tsx:5).
- [ ] `StatusBar` темизирован: `style` зависит от эффективной темы, хардкод [`style="dark"`](../src/app/_layout.tsx:51) удалён; фон корневого стека — из runtime-палитры.
- [ ] Экран профиля даёт выбор режима и светлой схемы; выбор применяется сразу; ошибка записи показывается и не сбрасывает выбор; на web без базы раздел не рисуется.
- [ ] **Сплэш и иконки не темизируются**: [`app.json`](../app.json:46) цвета заставки и иконок не изменены.
- [ ] Нет визуальных «миганий»: до загрузки настроек показывается предварительная `system`-тема, совпадающая с дефолтом; подмена незаметна.
- [ ] Нет жёстких хардкодов цвета темы вне палитр: grep не находит прямых `palette`-импортов в компонентах (`src/app/**`, `src/features/**/components/**`, `src/ui/**`) — только через `useTheme`/`useThemedStyles`.
- [ ] `npx tsc --noEmit`, `npx expo lint`, `npm test` зелёные; ранее существовавшие тесты (EDIT-6, EDIT-7, EDIT-7-R1) остаются зелёными.
- [ ] Ручной прогон Android/Expo Go: переключение `light` → `dark` → `system` перекрашивает все экраны, таб-бар и строку состояния; смена темы ОС в режиме `system` подхватывается; выбор светлой схемы меняет акцент.

### Пометки о пересмотре (правило «не удалять выполненные пункты»)

- **ПЕРЕСМОТР.** Хардкод `<StatusBar style="dark" />` ([`_layout.tsx:51`](../src/app/_layout.tsx:51)) и статическая палитра таб-бара ([`(tabs)/_layout.tsx:39`](../src/app/(tabs)/_layout.tsx:39)) — прежнее зафиксированное поведение; настоящей правкой оно **меняется** на runtime-тему (§4.2, §4.3). Прежние пункты не удаляются, фиксируется пересмотр со ссылкой на эту спецификацию.
- **ПЕРЕСМОТР.** Статический экспорт `palette` ([`theme.ts:12`](../src/ui/theme.ts:12)) сохраняет имя и значения, но перестаёт быть источником цвета в компонентах; прямое использование заменяется на `useTheme()` (§5). Форма данных не меняется.
- Завершённые циклы EDIT-6, EDIT-7 и EDIT-7-R1 **не переоткрываются**: их отметки и спецификации остаются историческим следом.

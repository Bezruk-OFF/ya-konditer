/**
 * Домен темы оформления: режим, светлые схемы и палитры (правка №3, EDIT-8).
 *
 * Модуль чистый: ни React, ни базы. Здесь живут все значения темы и правила
 * разрешения эффективной темы, поэтому «какая тема сейчас» имеет одну точку
 * правды, покрытую юнит-тестами без устройства. Статические токены размеров
 * (`spacing`/`radius`/`fontSize`/`hitSlopSize`) остаются в [`src/ui/theme.ts`](../ui/theme.ts:1)
 * и в домен не переезжают: от темы зависит только палитра.
 *
 * Ключевые решения (§2, §3.1, §6 EDIT-8):
 *
 * - режим `system` следует теме ОС; `null` системной схемы трактуется как
 *   `light` — фолбэк совпадает с текущим видом;
 * - десять светлых схем различаются **только акцентом** (вариант 1 §6.1):
 *   общий нейтральный базис плюс три акцентных токена (`cocoa500`, `caramel`,
 *   `caramelSoft`). Схема `cocoa` воспроизводит прежнюю палитру один в один,
 *   поэтому обновление приложения не меняет привычный вид;
 * - тёмная тема одна и фиксированная, создана с нуля на тех же 24 токенах.
 */

/** Режим темы, выбираемый пользователем. */
export const THEME_MODES = ['light', 'dark', 'system'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

/**
 * Идентификаторы десяти светлых схем. Единый список и для `DEFINITIONS`
 * настроек, и для ключей `lightSchemes` (§3.1).
 */
export const THEME_SCHEMES = [
  'cocoa',
  'caramel',
  'honey',
  'vanilla',
  'mint',
  'pistachio',
  'berry',
  'cherry',
  'lavender',
  'coffee',
] as const;
export type ThemeScheme = (typeof THEME_SCHEMES)[number];

/**
 * Дефолт режима — «по системе»: согласован с `userInterfaceStyle: automatic`
 * в [`app.json`](../../app.json:9), поэтому на тёмных телефонах ночной режим
 * включается «из коробки».
 */
export const DEFAULT_THEME_MODE: ThemeMode = 'system';

/**
 * Дефолт светлой схемы — `cocoa`: воспроизводит прежнюю палитру один в один,
 * поэтому обновление приложения не меняет привычный вид.
 */
export const DEFAULT_THEME_SCHEME: ThemeScheme = 'cocoa';

/** Эффективная тема после разрешения режима и системной схемы. */
export type EffectiveTheme = 'light' | 'dark';

/**
 * Палитра темы — 24 токена цвета. Имена сохранены из прежнего
 * [`src/ui/theme.ts`](../ui/theme.ts:12), поэтому миграция компонентов не
 * меняет обращений к токенам.
 */
export interface Palette {
  background: string;
  surface: string;
  surfaceMuted: string;

  cocoa900: string;
  cocoa700: string;
  cocoa500: string;
  cocoa300: string;

  caramel: string;
  caramelSoft: string;

  success: string;
  successSoft: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  warningSoft: string;
  info: string;
  infoSoft: string;
  significantDate: string;
  holiday: string;
  holidaySoft: string;

  border: string;
  borderStrong: string;
  textMuted: string;
  overlay: string;
}

/**
 * Общий нейтральный базис всех светлых схем (вариант 1 §6.1): фон, поверхности,
 * оттенки текста, границы, смысловые цвета и служебные токены одинаковы.
 * Акцентные токены (`cocoa500`, `caramel`, `caramelSoft`) переопределяются
 * каждой схемой ниже.
 */
const lightBase: Palette = {
  background: '#FDF8F3',
  surface: '#FFFFFF',
  surfaceMuted: '#F5EDE4',

  cocoa900: '#3B2318',
  cocoa700: '#5A3A28',
  // Переопределяется акцентом схемы.
  cocoa500: '#8B4A2B',
  cocoa300: '#C08A6A',

  // Переопределяется акцентом схемы.
  caramel: '#D98324',
  // Переопределяется акцентом схемы.
  caramelSoft: '#FBEBD7',

  success: '#2E7D4F',
  successSoft: '#E4F3E9',
  danger: '#C0392B',
  dangerSoft: '#FBE7E4',
  warning: '#B7791F',
  warningSoft: '#FDF3DC',
  info: '#2C6E9B',
  infoSoft: '#E4F0F8',
  significantDate: '#2C6E9B',
  holiday: '#6B5D54',
  holidaySoft: '#E4DAD2',

  border: '#E7D9CA',
  borderStrong: '#D3BFA9',
  textMuted: '#8A7566',
  overlay: 'rgba(59, 35, 24, 0.45)',
};

/** Акцентные токены светлой схемы: единственное, чем схемы различаются. */
interface AccentTokens {
  cocoa500: string;
  caramel: string;
  caramelSoft: string;
}

/**
 * Акценты десяти светлых схем. `cocoa` воспроизводит прежнюю палитру точно:
 * `cocoa500 = #8B4A2B`, `caramel = #D98324`, `caramelSoft = #FBEBD7`.
 */
const LIGHT_ACCENTS: Record<ThemeScheme, AccentTokens> = {
  cocoa: { cocoa500: '#8B4A2B', caramel: '#D98324', caramelSoft: '#FBEBD7' },
  caramel: { cocoa500: '#B5651D', caramel: '#E08A2E', caramelSoft: '#FBE8D0' },
  honey: { cocoa500: '#A8791B', caramel: '#D9A521', caramelSoft: '#FBF3D6' },
  vanilla: { cocoa500: '#8A6D3B', caramel: '#C2A05A', caramelSoft: '#F7F0E0' },
  mint: { cocoa500: '#2E8B6E', caramel: '#46A98A', caramelSoft: '#E2F3EC' },
  pistachio: { cocoa500: '#5D8A3A', caramel: '#7BA84F', caramelSoft: '#EAF1DC' },
  berry: { cocoa500: '#8E3B78', caramel: '#B2539A', caramelSoft: '#F5E4F1' },
  cherry: { cocoa500: '#B02A37', caramel: '#D04A57', caramelSoft: '#FBE3E5' },
  lavender: { cocoa500: '#6A5AA8', caramel: '#8878C0', caramelSoft: '#ECE8F7' },
  coffee: { cocoa500: '#5A4030', caramel: '#8A6A50', caramelSoft: '#EFE7DE' },
};

/** Собирает светлые схемы: базис плюс акцент своей схемы. */
function buildLightSchemes(): Record<ThemeScheme, Palette> {
  const result = {} as Record<ThemeScheme, Palette>;

  for (const scheme of THEME_SCHEMES) {
    result[scheme] = { ...lightBase, ...LIGHT_ACCENTS[scheme] };
  }

  return result;
}

/**
 * Десять светлых схем. Ключ `cocoa` (дефолт) совпадает с прежней палитрой
 * [`palette`](../ui/theme.ts:12) один в один.
 */
export const lightSchemes: Record<ThemeScheme, Palette> = buildLightSchemes();

/**
 * Единственная тёмная тема, созданная с нуля на тех же 24 токенах.
 *
 * Смысл токенов сохранён, но значения инвертированы по светлоте: `cocoa900` —
 * основной цвет текста (светлый на тёмном), `background`/`surface` — тёмные
 * поверхности, смысловые цвета подобраны для читаемости на тёмном фоне.
 */
export const darkPalette: Palette = {
  background: '#191411',
  surface: '#241D18',
  surfaceMuted: '#2F261F',

  cocoa900: '#F7EFE7',
  cocoa700: '#DCCDBF',
  cocoa500: '#C08A6A',
  cocoa300: '#8C7565',

  caramel: '#E39B4A',
  caramelSoft: '#3A2A1C',

  success: '#6BC48D',
  successSoft: '#1E3327',
  danger: '#E4796C',
  dangerSoft: '#3A2320',
  warning: '#E0B25C',
  warningSoft: '#3A2F1C',
  info: '#7FB6DB',
  infoSoft: '#1E2E38',
  significantDate: '#7FB6DB',
  holiday: '#B7A79C',
  holidaySoft: '#2E2721',

  border: '#3D332B',
  borderStrong: '#544636',
  textMuted: '#A99A8C',
  overlay: 'rgba(0, 0, 0, 0.6)',
};

/**
 * Разрешает режим в эффективную тему; `system` следует теме ОС.
 *
 * `systemScheme === null`/`undefined` (платформа не сообщила тему) считается
 * `light` — дефолт совпадает с текущим видом. Функция тотальна: любое
 * сочетание `mode × systemScheme` даёт `light` или `dark`.
 */
export function resolveTheme(
  mode: ThemeMode,
  systemScheme: EffectiveTheme | null | undefined,
): EffectiveTheme {
  if (mode === 'system') return systemScheme === 'dark' ? 'dark' : 'light';
  return mode;
}

/**
 * Выбирает палитру по режиму, светлой схеме и системной теме.
 *
 * Вызов с двумя аргументами (`pickPalette(scheme, lightScheme)`) трактует
 * первый аргумент как уже разрешённую эффективную тему — так работает
 * `ThemeProvider` (§4.1). Вызов с тремя аргументами
 * (`pickPalette(mode, lightScheme, systemScheme)`) разрешает `system` по ОС
 * через [`resolveTheme()`](theme.ts:…) — обе формы дают один результат.
 */
export function pickPalette(
  mode: ThemeMode,
  lightScheme: ThemeScheme,
  systemScheme: EffectiveTheme | null = null,
): Palette {
  const scheme = resolveTheme(mode, systemScheme);
  return scheme === 'dark' ? darkPalette : lightSchemes[lightScheme];
}

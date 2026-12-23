/**
 * Тесты домена темы (правка №3, EDIT-8).
 *
 * Тема влияет на каждый экран, поэтому проверяется без React и без базы:
 * `resolveTheme` — по всей матрице «режим × системная тема» (включая `null`),
 * `pickPalette` — по обеим формам вызова, а палитры — по инвариантам:
 * 10 светлых схем + одна тёмная, все 24 токена заданы, светлые схемы
 * различаются ТОЛЬКО акцентом, схема `cocoa` воспроизводит прежнюю палитру.
 */

import {
  THEME_MODES,
  THEME_SCHEMES,
  darkPalette,
  lightSchemes,
  pickPalette,
  resolveTheme,
} from '@/domain/theme';
import type { Palette, ThemeMode, ThemeScheme } from '@/domain/theme';

/** 24 токена палитры в детерминированном порядке. */
const PALETTE_KEYS: readonly (keyof Palette)[] = [
  'background',
  'surface',
  'surfaceMuted',
  'cocoa900',
  'cocoa700',
  'cocoa500',
  'cocoa300',
  'caramel',
  'caramelSoft',
  'success',
  'successSoft',
  'danger',
  'dangerSoft',
  'warning',
  'warningSoft',
  'info',
  'infoSoft',
  'significantDate',
  'holiday',
  'holidaySoft',
  'border',
  'borderStrong',
  'textMuted',
  'overlay',
];

/** Токены, которыми разрешено различаться светлым схемам (вариант 1 §6.1). */
const ACCENT_KEYS: readonly (keyof Palette)[] = ['cocoa500', 'caramel', 'caramelSoft'];

/** Прежняя палитра `src/ui/theme.ts:12`, воспроизводимая схемой `cocoa`. */
const LEGACY_COCOA: Palette = {
  background: '#FDF8F3',
  surface: '#FFFFFF',
  surfaceMuted: '#F5EDE4',
  cocoa900: '#3B2318',
  cocoa700: '#5A3A28',
  cocoa500: '#8B4A2B',
  cocoa300: '#C08A6A',
  caramel: '#D98324',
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

describe('THEME_MODES и THEME_SCHEMES', () => {
  it('содержит ровно три режима в порядке light/dark/system', () => {
    expect(THEME_MODES).toEqual(['light', 'dark', 'system']);
  });

  it('содержит ровно десять светлых схем, включая cocoa', () => {
    expect(THEME_SCHEMES).toHaveLength(10);
    expect(new Set(THEME_SCHEMES).size).toBe(10);
    expect(THEME_SCHEMES).toContain('cocoa');
  });
});

describe('resolveTheme: матрица режим × системная тема', () => {
  const cases: [ThemeMode, 'light' | 'dark' | null | undefined, 'light' | 'dark'][] = [
    // Явный light: системная тема не влияет.
    ['light', 'dark', 'light'],
    ['light', 'light', 'light'],
    ['light', null, 'light'],
    ['light', undefined, 'light'],
    // Явный dark: системная тема не влияет.
    ['dark', 'light', 'dark'],
    ['dark', 'dark', 'dark'],
    ['dark', null, 'dark'],
    ['dark', undefined, 'dark'],
    // system: следует теме ОС, null/undefined — light.
    ['system', 'dark', 'dark'],
    ['system', 'light', 'light'],
    ['system', null, 'light'],
    ['system', undefined, 'light'],
  ];

  it.each(cases)('mode=%s, systemScheme=%s → %s', (mode, systemScheme, expected) => {
    expect(resolveTheme(mode, systemScheme)).toBe(expected);
  });

  it('тотальна: любое сочетание даёт light или dark', () => {
    for (const mode of THEME_MODES) {
      for (const systemScheme of ['light', 'dark', null, undefined] as const) {
        expect(['light', 'dark']).toContain(resolveTheme(mode, systemScheme));
      }
    }
  });
});

describe('pickPalette', () => {
  it('в режиме dark возвращает единственную тёмную палитру', () => {
    expect(pickPalette('dark', 'cocoa')).toBe(darkPalette);
    expect(pickPalette('dark', 'mint')).toBe(darkPalette);
    // Тёмная тема не умножается на схемы: любая схема даёт ту же палитру.
    expect(pickPalette('system', 'mint', 'dark')).toBe(darkPalette);
  });

  it('в светлом режиме возвращает палитру выбранной схемы', () => {
    expect(pickPalette('light', 'cocoa')).toBe(lightSchemes.cocoa);
    expect(pickPalette('light', 'mint')).toBe(lightSchemes.mint);
    // `system` при светлой ОС — тоже светлая палитра выбранной схемы.
    expect(pickPalette('system', 'mint', 'light')).toBe(lightSchemes.mint);
    // `null` системной схемы трактуется как light (§3.1).
    expect(pickPalette('system', 'berry', null)).toBe(lightSchemes.berry);
  });

  it('двухаргументная и трёхаргументная формы согласованы', () => {
    // ThemeProvider вызывает `pickPalette(scheme, lightScheme)` с уже
    // разрешённой темой; результат совпадает с трёхаргументной формой.
    for (const scheme of THEME_SCHEMES) {
      expect(pickPalette('dark', scheme)).toBe(pickPalette('dark', scheme, null));
      expect(pickPalette('light', scheme)).toBe(pickPalette('light', scheme, null));
    }
  });
});

describe('палитры: 10 светлых схем и одна тёмная', () => {
  it('lightSchemes содержит ровно десять ключей THEME_SCHEMES', () => {
    expect(Object.keys(lightSchemes).sort()).toEqual([...THEME_SCHEMES].sort());
  });

  it('каждая светлая схема задаёт все 24 токена непустыми строками', () => {
    for (const scheme of THEME_SCHEMES) {
      const palette = lightSchemes[scheme];
      for (const key of PALETTE_KEYS) {
        const value = palette[key];
        expect({ scheme, key, defined: typeof value === 'string' && value.length > 0 }).toEqual({
          scheme,
          key,
          defined: true,
        });
      }
    }
  });

  it('тёмная палитра задаёт все 24 токена непустыми строками', () => {
    for (const key of PALETTE_KEYS) {
      const value = darkPalette[key];
      expect({ key, defined: typeof value === 'string' && value.length > 0 }).toEqual({
        key,
        defined: true,
      });
    }
  });

  it('схема cocoa воспроизводит прежнюю палитру один в один', () => {
    expect(lightSchemes.cocoa).toEqual(LEGACY_COCOA);
  });

  it('светлые схемы различаются ТОЛЬКО акцентными токенами (вариант 1)', () => {
    const neutralKeys = PALETTE_KEYS.filter((key) => !ACCENT_KEYS.includes(key));

    for (const scheme of THEME_SCHEMES) {
      for (const key of neutralKeys) {
        expect({ scheme, key, value: lightSchemes[scheme][key] }).toEqual({
          scheme,
          key,
          value: lightSchemes.cocoa[key],
        });
      }
    }
  });

  it('акцент схемы совпадает с её записью в списке акцентов', () => {
    const expected: Partial<Record<ThemeScheme, Pick<Palette, 'cocoa500' | 'caramel'>>> = {
      mint: { cocoa500: '#2E8B6E', caramel: '#46A98A' },
      berry: { cocoa500: '#8E3B78', caramel: '#B2539A' },
      cherry: { cocoa500: '#B02A37', caramel: '#D04A57' },
    };

    for (const scheme of Object.keys(expected) as ThemeScheme[]) {
      expect(lightSchemes[scheme].cocoa500).toBe(expected[scheme]?.cocoa500);
      expect(lightSchemes[scheme].caramel).toBe(expected[scheme]?.caramel);
    }
  });

  it('тёмная палитра отличается от светлой и остаётся тёмной', () => {
    expect(darkPalette.background).not.toBe(lightSchemes.cocoa.background);
    // В тёмной теме фон темнее поверхности света, а основной текст — светлый.
    expect(darkPalette.background).toBe('#191411');
    expect(darkPalette.cocoa900).toBe('#F7EFE7');
  });
});

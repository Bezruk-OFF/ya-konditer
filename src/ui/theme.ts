/**
 * Токены темы приложения «Я кондитер».
 *
 * Отдельная задача дизайна — не выглядеть «программистским приложением».
 * Палитра намеренно тёплая, на основе какао, карамели и сливочного фона:
 * кондитер должен узнавать свой мир, а не бухгалтерскую программу.
 *
 * Все размеры кратны четырём: это даёт ровную сетку на любых экранах
 * и не требует выравнивания по пикселям вручную.
 */

export const palette = {
    /** Сливочный фон базовых экранов. Мягче, чем белый, и не утомляет глаза на кухне. */
    background: '#FDF8F3',
    surface: '#FFFFFF',
    surfaceMuted: '#F5EDE4',

    /** Какао: основной цвет текста и «дорогих» акцентов. */
    cocoa900: '#3B2318',
    cocoa700: '#5A3A28',
    cocoa500: '#8B4A2B',
    cocoa300: '#C08A6A',

    /** Карамель: акцент действий. Тёплый, хорошо читается в тёмной теме. */
    caramel: '#D98324',
    caramelSoft: '#FBEBD7',

    /** Смысловые цвета статусов. Договорились: зелёный — деньги получены, красный — долг. */
    success: '#2E7D4F',
    successSoft: '#E4F3E9',
    danger: '#C0392B',
    dangerSoft: '#FBE7E4',
    warning: '#B7791F',
    warningSoft: '#FDF3DC',
    info: '#2C6E9B',
    infoSoft: '#E4F0F8',

    border: '#E7D9CA',
    borderStrong: '#D3BFA9',
    textMuted: '#8A7566',
    overlay: 'rgba(59, 35, 24, 0.45)',
} as const;

/** Размеры отступов и радиусов. Кратны четырём. */
export const spacing = {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    xxl: 32,
} as const;

export const radius = {
    sm: 8,
    md: 12,
    lg: 16,
    pill: 999,
} as const;

export const fontSize = {
    caption: 12,
    small: 14,
    body: 16,
    subtitle: 18,
    title: 22,
    display: 28,
} as const;

/**
 * Минимальная зона нажатия. По рекомендациям доступности — 44 точки.
 * У кондитера часто заняты руки, промах по кнопке раздражает сильнее, чем у обычного пользователя.
 */
export const hitSlopSize = 44;

export const theme = {
    palette,
    spacing,
    radius,
    fontSize,
    hitSlopSize,
} as const;

export type Theme = typeof theme;

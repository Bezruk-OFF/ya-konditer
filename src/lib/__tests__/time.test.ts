import { TIME_PATTERN, formatTimeInput, isTimeOnly } from '../time';

describe('время: маска ввода', () => {
    it('ставит двоеточие автоматически после двух цифр', () => {
        expect(formatTimeInput('0')).toBe('0');
        expect(formatTimeInput('09')).toBe('09');
        expect(formatTimeInput('093')).toBe('09:3');
        expect(formatTimeInput('0930')).toBe('09:30');
    });

    it('сохраняет двоеточие, набранное вручную, пока минут ещё нет', () => {
        expect(formatTimeInput('09:')).toBe('09:');
        expect(formatTimeInput('9:')).toBe('9:');
    });

    it('отбрасывает лишние знаки и ограничивает длину', () => {
        expect(formatTimeInput('09:3012')).toBe('09:30');
        expect(formatTimeInput('12:34:56')).toBe('12:34');
        expect(formatTimeInput('абв')).toBe('');
        expect(formatTimeInput('')).toBe('');
    });
});

describe('время: проверка значения', () => {
    it('принимает корректное время HH:mm', () => {
        expect(isTimeOnly('00:00')).toBe(true);
        expect(isTimeOnly('23:59')).toBe(true);
        expect(isTimeOnly('09:30')).toBe(true);
        expect(TIME_PATTERN.test('24:00')).toBe(false);
    });

    it('отвергает неполное или некорректное время', () => {
        expect(isTimeOnly('9:30')).toBe(false);
        expect(isTimeOnly('0930')).toBe(false);
        expect(isTimeOnly('24:00')).toBe(false);
        expect(isTimeOnly('')).toBe(false);
        expect(isTimeOnly(null)).toBe(false);
    });
});

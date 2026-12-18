/**
 * Тесты правила «CTA действия — в одном месте блока» (правка №4
 * `plans/EDIT-4-SINGLE-CTA.md`, §3.3, §5).
 *
 * Стенд — без React и БД: правило живёт как чистая функция метаданных блока
 * [`expenseBlockAction()`](../financeView.ts:1). Проверяем оба вида блока
 * (`order` — затраты заказа, `period` — общие расходы периода): постоянная
 * нижняя кнопка видна в любом состоянии, а пустое состояние собственной
 * кнопки не рисует. RN-рендер-тестов в проекте нет (§5.1), поэтому правило
 * закрепляется данными, а не разметкой.
 */

import { expenseBlockAction } from '../financeView';
import type { ExpenseBlockKind } from '../financeView';

const KINDS: readonly ExpenseBlockKind[] = ['order', 'period'];

describe('единый CTA в блоках расходов', () => {
  it.each(KINDS)('у блока «%s» CTA не дублируется в пустом состоянии', (kind) => {
    expect(expenseBlockAction(kind).emptyStateAction).toBe(false);
  });

  it.each(KINDS)('у блока «%s» постоянная кнопка видна в любом состоянии', (kind) => {
    expect(expenseBlockAction(kind).persistent).toBe(true);
  });

  it('правило стабильно: повторный вызов даёт равный результат', () => {
    for (const kind of KINDS) {
      expect(expenseBlockAction(kind)).toEqual(expenseBlockAction(kind));
    }
  });
});

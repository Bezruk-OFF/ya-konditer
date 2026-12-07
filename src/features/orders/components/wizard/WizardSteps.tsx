import { useFieldArray, useFormContext } from 'react-hook-form';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { useRef, type ComponentRef } from 'react';

import { FULFILLMENTS, PAYMENT_METHODS, UNITS } from '@/data/schema';
import { Button } from '@/ui/Button';
import { DatePicker } from '@/ui/DatePicker';
import { SheetTriggerContext } from '@/ui/Sheet';
import { spacing } from '@/ui/theme';
import {
  changeDraftFulfillment,
  newWizardItem,
  type OrderDraft,
  type OrderDraftEvaluation,
  type WizardField,
} from '../../orderWizard';
import { WizardProductSheet } from './WizardCatalog';
import {
  AmountRow,
  Choice,
  DraftField,
  DraftTimeField,
  LabeledChoices,
  WizardError,
  WizardHint,
  WizardSection,
} from './WizardFields';

const unitLabels = { pcs: 'шт.', kg: 'кг', g: 'г', l: 'л', ml: 'мл' };
const fulfillmentLabels = { pickup: 'Самовывоз', delivery: 'Доставка' };
const paymentLabels = { cash: 'Наличные', card: 'Карта', sbp: 'СБП', other: 'Другое' };
type FieldError = (field: WizardField) => string | undefined;

export function WizardItemsStep({
  draft,
  amounts,
  error,
  productOpen,
  onProductOpen,
  onProductClose,
  onQuickBusy,
}: {
  draft: OrderDraft;
  amounts: OrderDraftEvaluation;
  error: FieldError;
  productOpen: boolean;
  onProductOpen: () => void;
  onProductClose: () => void;
  onQuickBusy: (busy: boolean) => void;
}) {
  const { control, setValue } = useFormContext<OrderDraft>();
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const trigger = useRef<ComponentRef<typeof Pressable>>(null);
  return (
    <>
      <WizardSection
        title="Состав заказа"
        description="Выберите изделие из каталога или добавьте разовую позицию. Цену можно изменить для этого заказа."
      >
        <Choice
          label="Выбрать изделие"
          fullWidth
          triggerRef={trigger}
          onPress={() => {
            Keyboard.dismiss();
            onProductOpen();
          }}
        />
        <Button
          title="Добавить разовую позицию"
          variant="secondary"
          onPress={() => append(newWizardItem(), { shouldFocus: false })}
        />
        <WizardError message={error('items')} />
      </WizardSection>
      {fields.map((field, index) => {
        const item = draft.items[index] ?? field;
        return (
          <WizardSection
            key={field.id}
            title={`Позиция ${index + 1}`}
            description={item.productId ? 'Из каталога' : 'Разовая позиция'}
          >
            <DraftField
              name={`items.${index}.name`}
              label="Название"
              required
              error={error(`items.${index}.name`)}
            />
            <DraftField
              name={`items.${index}.qty`}
              label="Количество"
              required
              keyboardType="decimal-pad"
              error={error(`items.${index}.qty`)}
              placeholder="Например, 1,5"
            />
            <LabeledChoices
              label="Единица измерения"
              options={UNITS}
              labels={unitLabels}
              value={item.unit}
              error={error(`items.${index}.unit`)}
              onChange={(unit) => setValue(`items.${index}.unit`, unit, { shouldDirty: true })}
            />
            <DraftField
              name={`items.${index}.unitPrice`}
              label="Цена за единицу, ₽"
              required
              keyboardType="decimal-pad"
              error={error(`items.${index}.unitPrice`)}
            />
            <AmountRow label="Сумма позиции" value={amounts.lineTotals[index] ?? null} />
            <Button
              title={`Удалить позицию ${index + 1}`}
              variant="ghost"
              onPress={() => remove(index)}
            />
          </WizardSection>
        );
      })}
      <WizardSection title="Предварительная сумма">
        <AmountRow label="Позиции" value={amounts.itemsAmount} emphasis />
      </WizardSection>
      <SheetTriggerContext.Provider value={trigger}>
        <WizardProductSheet
          visible={productOpen}
          onClose={onProductClose}
          onQuickBusy={onQuickBusy}
          onSelect={(product) => append(newWizardItem(product), { shouldFocus: false })}
        />
      </SheetTriggerContext.Provider>
    </>
  );
}

export function WizardDetailsStep({
  draft,
  amounts,
  error,
  busy,
}: {
  draft: OrderDraft;
  amounts: OrderDraftEvaluation;
  error: FieldError;
  busy: boolean;
}) {
  const { setValue, getValues } = useFormContext<OrderDraft>();
  const hasPayment = !!draft.prepayment.amount.trim();
  return (
    <>
      <WizardSection title="Срок и получение">
        <DatePicker
          label="Дата выдачи"
          value={draft.dueDate}
          disabled={busy}
          error={error('dueDate')}
          onChange={(date) => setValue('dueDate', date, { shouldDirty: true })}
        />
        <DraftTimeField
          name="dueTime"
          label="Время выдачи (необязательно)"
          placeholder="ЧЧ:ММ"
          disabled={busy}
          error={error('dueTime')}
        />
        <LabeledChoices
          label="Способ получения"
          options={FULFILLMENTS}
          labels={fulfillmentLabels}
          value={draft.fulfillment}
          disabled={busy}
          error={error('fulfillment')}
          onChange={(fulfillment) => {
            const next = changeDraftFulfillment(getValues(), fulfillment);
            setValue('fulfillment', next.fulfillment, { shouldDirty: true });
            setValue('delivery', next.delivery, { shouldDirty: true });
          }}
        />
        {draft.fulfillment === 'delivery' ? (
          <>
            <DraftField
              name="delivery.addressText"
              label="Адрес доставки"
              required
              disabled={busy}
              error={error('delivery.addressText')}
              placeholder="Улица, дом, квартира"
            />
            <WizardHint>
              Окно доставки необязательно. Укажите оба времени или оставьте оба поля пустыми.
            </WizardHint>
            <View style={styles.pair}>
              <View style={styles.half}>
                <DraftTimeField
                  name="delivery.windowFrom"
                  label="Начало окна"
                  placeholder="ЧЧ:ММ"
                  error={error('delivery.windowFrom')}
                  disabled={busy}
                />
              </View>
              <View style={styles.half}>
                <DraftTimeField
                  name="delivery.windowTo"
                  label="Конец окна"
                  placeholder="ЧЧ:ММ"
                  error={error('delivery.windowTo')}
                  disabled={busy}
                />
              </View>
            </View>
            <DraftField
              name="delivery.cost"
              label="Стоимость доставки, ₽"
              placeholder="0"
              keyboardType="decimal-pad"
              error={error('delivery.cost')}
              disabled={busy}
            />
          </>
        ) : null}
        <DraftField
          name="note"
          label="Заметка к заказу (необязательно)"
          multiline
          disabled={busy}
        />
      </WizardSection>
      <WizardSection title="Стоимость заказа">
        <DraftField
          name="discount"
          label="Скидка, ₽ (необязательно)"
          placeholder="0"
          keyboardType="decimal-pad"
          error={error('discount')}
          disabled={busy}
        />
        <AmountRow label="Позиции" value={amounts.itemsAmount} />
        <AmountRow label="Скидка" value={amounts.discount} />
        <AmountRow label="Доставка" value={amounts.deliveryCost} />
        <AmountRow label="Итого" value={amounts.totalAmount} emphasis />
        <WizardError message={error('total')} />
      </WizardSection>
      <WizardSection
        title="Первый платёж"
        description="Укажите только фактически полученную оплату. Если денег пока не получили, оставьте сумму пустой."
      >
        {amounts.suggestedPrepayment !== null ? (
          <AmountRow label="Ориентир по предоплате" value={amounts.suggestedPrepayment} />
        ) : null}
        <DraftField
          name="prepayment.amount"
          label="Получено, ₽ (необязательно)"
          keyboardType="decimal-pad"
          error={error('prepayment.amount')}
          disabled={busy}
        />
        {hasPayment ? (
          <>
            <LabeledChoices
              label="Способ оплаты"
              options={PAYMENT_METHODS}
              labels={paymentLabels}
              value={draft.prepayment.method}
              error={error('prepayment.method')}
              disabled={busy}
              onChange={(method) => setValue('prepayment.method', method, { shouldDirty: true })}
            />
            <DatePicker
              label="Дата получения оплаты"
              value={draft.prepayment.date}
              disabled={busy}
              error={error('prepayment.date')}
              onChange={(date) => setValue('prepayment.date', date, { shouldDirty: true })}
            />
            <DraftTimeField
              name="prepayment.time"
              label="Время получения оплаты"
              required
              placeholder="ЧЧ:ММ"
              error={error('prepayment.time')}
              disabled={busy}
            />
            <DraftField
              name="prepayment.note"
              label="Заметка к платежу (необязательно)"
              disabled={busy}
            />
          </>
        ) : null}
        <AmountRow label="Осталось получить" value={amounts.balance?.due ?? null} emphasis />
        {(amounts.balance?.overpaid ?? 0) > 0 ? (
          <AmountRow label="Переплата" value={amounts.balance?.overpaid ?? null} />
        ) : null}
      </WizardSection>
    </>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  half: { flexGrow: 1, flexBasis: 128 },
});

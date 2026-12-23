import { Controller, useFieldArray, useFormContext } from 'react-hook-form';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useEffect, useRef, type ComponentRef } from 'react';

import { FULFILLMENTS, PAYMENT_METHODS, UNITS } from '@/data/schema';
import type { ClientAddressView } from '@/data/repositories/addresses';
import type { PresetSuggestion } from '@/data/repositories/presets';
import { formatKopecks } from '@/domain/money';
import { useProductCost } from '@/features/recipes/hooks';
import { Button } from '@/ui/Button';
import { DatePicker } from '@/ui/DatePicker';
import { Field } from '@/ui/Field';
import { SheetTriggerContext } from '@/ui/Sheet';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';
import {
  addressSnapshotText,
  changeDraftFulfillment,
  newWizardItem,
  selectDraftAddress,
  type OrderDraft,
  type OrderDraftEvaluation,
  type WizardField,
  type WizardItem,
} from '../../orderWizard';
import { WizardProductSheet } from './WizardCatalog';
import {
  AmountRow,
  Choice,
  DraftAddressField,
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
/** Подписи меток адреса. Локальны для формы — это не правило данных. */
const addressLabels = { home: 'Дом', work: 'Работа', other: 'Другой' };
type FieldError = (field: WizardField) => string | undefined;

/** Человекочитаемое описание деталей адреса, кроме самого текста. */
function addressDetails(address: ClientAddressView): string | null {
  const parts = [
    address.entrance !== null && address.entrance.trim() !== ''
      ? `подъезд ${address.entrance.trim()}`
      : null,
    address.floor !== null && address.floor.trim() !== '' ? `этаж ${address.floor.trim()}` : null,
    address.intercom !== null && address.intercom.trim() !== ''
      ? `код ${address.intercom.trim()}`
      : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Себестоимость позиции с авто-подстановкой из рецепта (этап 4, §7.3).
 *
 * Для изделия с активным рецептом значение по умолчанию берётся из
 * [`costForProduct()`](../../../../data/repositories/recipes.ts) через
 * [`useProductCost()`](../../../recipes/hooks.ts) и помечается подписью «из
 * рецепта»; поле остаётся редактируемым. Ручная правка снимает метку и не
 * трогает рецепт — переопределение действует только на этот заказ. Без
 * активного рецепта (или у разовой позиции) поведение прежнее: пустое поле и
 * ручной ввод (мини-этап 3.2). Подстановка касается только новой позиции при
 * создании заказа — снимки оформленных заказов неприкосновенны (§7.1).
 */
function WizardItemCostField({
  index,
  productId,
  fromRecipe,
  source,
  error,
}: {
  index: number;
  productId: string | null;
  fromRecipe: boolean;
  source: WizardItem['unitCostSource'];
  error?: string;
}) {
  const { control, getValues, setValue } = useFormContext<OrderDraft>();
  const { cost } = useProductCost(productId);
  const autoCost = cost?.unitCost;
  const applied = useRef(false);

  // Авто-подстановка «один раз на позицию»: ручную правку не перебиваем, а при
  // отсутствии активного рецепта оставляем поле пустым (ручной путь 3.2).
  useEffect(() => {
    if (applied.current) return;
    if (source === 'recipe') {
      applied.current = true;
      return;
    }
    if (productId === null || autoCost === undefined) return;
    applied.current = true;
    if (getValues(`items.${index}.unitCost`).trim() === '') {
      setValue(`items.${index}.unitCost`, formatKopecks(autoCost, { withSymbol: false }), {
        shouldDirty: false,
      });
      setValue(`items.${index}.unitCostSource`, 'recipe', { shouldDirty: false });
    }
  }, [autoCost, getValues, index, productId, setValue, source]);

  return (
    <Controller
      control={control}
      name={`items.${index}.unitCost`}
      render={({ field }) => (
        <Field
          label="Себестоимость за единицу, ₽ (необязательно)"
          keyboardType="decimal-pad"
          placeholder="0"
          error={error}
          hint={
            fromRecipe
              ? 'Себестоимость из рецепта — её можно изменить для этого заказа.'
              : undefined
          }
          value={field.value}
          onChangeText={(text) => {
            field.onChange(text);
            // Ручная правка снимает метку источника: значение больше не «из рецепта».
            setValue(`items.${index}.unitCostSource`, undefined, { shouldDirty: true });
          }}
          onBlur={field.onBlur}
        />
      )}
    />
  );
}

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
            <WizardItemCostField
              index={index}
              productId={item.productId}
              fromRecipe={item.unitCostSource === 'recipe'}
              source={item.unitCostSource}
              error={error(`items.${index}.unitCost`)}
            />
            <WizardHint>
              Себестоимость нужна только для расчёта маржи и не входит в сумму заказа.
            </WizardHint>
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
  addresses,
  addressesLoading,
  reasonSuggestions,
  isHoliday,
  holidayLabel,
}: {
  draft: OrderDraft;
  amounts: OrderDraftEvaluation;
  error: FieldError;
  busy: boolean;
  /** Адресная книга выбранного клиента; пустой список — ручной ввод. */
  addresses: readonly ClientAddressView[];
  addressesLoading?: boolean;
  /** Подсказки повода из сохранённых вариантов (решение №7). */
  reasonSuggestions: readonly PresetSuggestion[];
  /**
   * Дата выдачи попадает на выходной мастерской (правка №2 EDIT-7, §6.6).
   * Это только предупреждение: сохранение заказа не блокируется.
   */
  isHoliday?: boolean;
  /** Человекочитаемая дата выходного — часть текста предупреждения. */
  holidayLabel?: string | null;
}) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const { setValue, getValues } = useFormContext<OrderDraft>();
  const hasPayment = !!draft.prepayment.amount.trim();

  /** Выбор адреса из книги: фиксирует снимок текста и ссылку (решение №9). */
  const pickAddress = (address: ClientAddressView | null) => {
    const next = selectDraftAddress(getValues(), address);
    setValue('delivery.addressId', next.delivery.addressId, { shouldDirty: true });
    setValue('delivery.addressText', next.delivery.addressText, { shouldDirty: true });
  };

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
        {/*
          Предупреждение о выходном дне (§6.6): подсказка, а не запрет.
          Ровно как у предоплаты — текст информирует, кнопка «Сохранить заказ»
          не блокируется, `evaluateOrderDraft` не меняется.
        */}
        {isHoliday ? (
          <WizardHint>
            {holidayLabel
              ? `${holidayLabel} — выходной день. Заказ всё равно можно сохранить.`
              : 'Дата на выходном дне. Заказ всё равно можно сохранить.'}
          </WizardHint>
        ) : null}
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
            {addressesLoading ? (
              <View style={styles.addressesLoading}>
                <ActivityIndicator color={theme.palette.cocoa500} />
                <Text accessibilityLiveRegion="polite" style={styles.loadingText}>
                  Загружаем адреса клиента…
                </Text>
              </View>
            ) : addresses.length > 0 ? (
              <View style={styles.addressChoices} accessibilityRole="radiogroup">
                <Text style={styles.addressGroupLabel}>Адрес из книги клиента</Text>
                {addresses.map((address) => (
                  <Choice
                    key={address.id}
                    label={addressSnapshotText(address)}
                    secondary={[
                      addressLabels[address.label],
                      address.isDefault ? 'основной' : null,
                      addressDetails(address),
                    ]
                      .filter((part): part is string => part !== null && part !== '')
                      .join(' · ')}
                    radio
                    fullWidth
                    disabled={busy}
                    selected={draft.delivery.addressId === address.id}
                    onPress={() => pickAddress(address)}
                  />
                ))}
                <Choice
                  label="Ввести адрес вручную"
                  radio
                  fullWidth
                  disabled={busy}
                  selected={draft.delivery.addressId === null}
                  onPress={() => pickAddress(null)}
                />
              </View>
            ) : null}
            <DraftAddressField
              label={addresses.length > 0 ? 'Адрес доставки (можно поправить)' : 'Адрес доставки'}
              disabled={busy}
              error={error('delivery.addressText')}
              hint={
                addresses.length > 0
                  ? 'Правка текста отвязывает заказ от записи в книге: в заказе останется этот адрес.'
                  : undefined
              }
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
      <WizardSection
        title="Повод заказа"
        description="Необязательно. Можно написать свободно или выбрать из тех, что вы сохраняли раньше."
      >
        <DraftField
          name="reason"
          label="Повод (необязательно)"
          placeholder="Например, день рождения"
          disabled={busy}
          error={error('reason')}
        />
        {reasonSuggestions.length > 0 ? (
          <View style={styles.reasonChips} accessibilityRole="radiogroup">
            <Text style={styles.addressGroupLabel}>Сохранённые поводы</Text>
            {reasonSuggestions.map((preset) => (
              <Choice
                key={preset.id}
                label={preset.text}
                selected={draft.reason.trim() === preset.text.trim()}
                disabled={busy}
                onPress={() => setValue('reason', preset.text, { shouldDirty: true })}
              />
            ))}
          </View>
        ) : null}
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

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    pair: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    half: { flexGrow: 1, flexBasis: 128 },
    addressChoices: { gap: spacing.sm },
    addressGroupLabel: {
      fontSize: fontSize.small,
      fontWeight: '600',
      color: theme.palette.cocoa700,
    },
    addressesLoading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
    },
    loadingText: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
    reasonChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });

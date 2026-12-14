import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { parseAmountToKopecks } from '@/domain/money';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { spacing } from '@/ui/theme';

import { formatQuantity, parseQuantityInput, unitLabel } from '../ingredientLabels';

/**
 * Поля цены и фасовки для смены цены ингредиента (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Значения локальные: правка не уходит в базу, пока не подтверждён диалог
 * последствий. Разбор — теми же правилами, что и форма ингредиента: деньги
 * через доменный [`parseAmountToKopecks`](../../../domain/money.ts:62), фасовка
 * через терпимый [`parseQuantityInput`](../ingredientLabels.ts). Экран открывает
 * диалог последствий по `onSubmit`, а сама цена пишется только после
 * подтверждения.
 */

export type PriceEditorProps = {
  /** Базовая единица ингредиента — для подсказки размера фасовки. */
  unit: import('@/domain/units').Unit;
  /** Текущие копейки за фасовку. */
  initialPackPrice: number;
  /** Текущий размер фасовки в базовой единице. */
  initialPackSize: number;
  busy?: boolean;
  onCancel: () => void;
  onSubmit: (next: { packPrice: number; packSize: number }) => void;
};

export function PriceEditor({
  unit,
  initialPackPrice,
  initialPackSize,
  busy = false,
  onCancel,
  onSubmit,
}: PriceEditorProps) {
  const [packPrice, setPackPrice] = useState(
    initialPackPrice === 0 ? '' : formatQuantity(initialPackPrice / 100),
  );
  const [packSize, setPackSize] = useState(formatQuantity(initialPackSize));
  const [priceError, setPriceError] = useState<string | undefined>();
  const [sizeError, setSizeError] = useState<string | undefined>();

  const submit = () => {
    let ok = true;

    const priceRaw = packPrice.trim();
    const price = priceRaw === '' ? 0 : parseAmountToKopecks(priceRaw);
    if (price === null || price < 0) {
      setPriceError('Цена должна быть числом, например 90 или 90,50.');
      ok = false;
    } else {
      setPriceError(undefined);
    }

    const size = parseQuantityInput(packSize.trim());
    if (size === null || size <= 0) {
      setSizeError('Размер фасовки должен быть числом больше нуля.');
      ok = false;
    } else {
      setSizeError(undefined);
    }

    if (!ok || price === null || size === null) return;
    onSubmit({ packPrice: price, packSize: size });
  };

  return (
    <View style={styles.container}>
      <Field
        label="Цена за упаковку, ₽"
        value={packPrice}
        onChangeText={setPackPrice}
        keyboardType="decimal-pad"
        placeholder="Например, 90"
        error={priceError}
        disabled={busy}
      />
      <Field
        label={`Размер упаковки, ${unitLabel(unit)}`}
        value={packSize}
        onChangeText={setPackSize}
        keyboardType="decimal-pad"
        placeholder="Например, 1000"
        error={sizeError}
        disabled={busy}
      />
      <Button
        title="Посмотреть последствия"
        onPress={submit}
        loading={busy}
        disabled={busy}
        fullWidth
      />
      <Button title="Отмена" variant="ghost" onPress={onCancel} disabled={busy} fullWidth />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: spacing.md, gap: spacing.md },
});

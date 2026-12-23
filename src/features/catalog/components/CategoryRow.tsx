import { StyleSheet, Text, View } from 'react-native';

import type { CategoryRow as CategoryRowData } from '@/features/catalog/service';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { productsCountLabel } from '../catalogList';

/**
 * Презентационная строка управления категориями (правка №5 EDIT-10, §8.3).
 *
 * Показывает имя категории и число изделий. Как и [`ProductListItem`](ProductListItem.tsx),
 * строка ничего не знает ни о роутере, ни о базе: она сообщает экрану о намерении
 * «переименовать» или «удалить», а подтверждения, транзакции и обновление кэша —
 * дело экрана.
 *
 * Имя компонента — `CategoryRow` по §8.3. Оно совпадает с именем **типа данных**
 * [`CategoryRow`](../service.ts:18) («имя + число изделий»), поэтому внутри файла
 * тип импортирован под алиасом `CategoryRowData`, а в экране — под своим. Так
 * требование спецификации соблюдено, и читатель не путает строку данных с
 * компонентом строки.
 */

export type CategoryRowProps = {
  /** Строка данных: имя категории и число изделий (включая архивные). */
  row: CategoryRowData;
  /** Открывает переименование категории. */
  onRename: (name: string) => void;
  /** Открывает подтверждение удаления категории. */
  onDelete: (row: CategoryRowData) => void;
  /** Блокирует действия, пока идёт запись: защита от двойного нажатия. */
  disabled?: boolean;
};

export function CategoryRow({ row, onRename, onDelete, disabled = false }: CategoryRowProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const name = row.name.trim() === '' ? 'Без названия' : row.name;
  // Счётчик — доменное склонение из чистого модуля списка: «1 изделие», «3 изделия».
  const countLabel = productsCountLabel(row.count);

  return (
    <Card>
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={2}>
          {name}
        </Text>
        <Text style={styles.count}>{countLabel}</Text>
      </View>

      <View style={styles.actions}>
        <Button
          title="Переименовать"
          variant="secondary"
          disabled={disabled}
          onPress={() => onRename(row.name)}
        />
        <Button
          title="Удалить"
          variant="danger"
          disabled={disabled}
          onPress={() => onDelete(row)}
        />
      </View>
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    info: { gap: spacing.xs, minWidth: 0 },
    name: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    count: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
  });

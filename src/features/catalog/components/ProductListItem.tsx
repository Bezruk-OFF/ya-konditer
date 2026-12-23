import { StyleSheet, Text, View } from 'react-native';

import type { ProductView } from '@/data/repositories/products';
import { Card } from '@/ui/Card';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { ProductPhoto } from './ProductPhoto';

/**
 * Строка списка каталога (§7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Показывает фото, название, категорию, цену и пометку «В архиве». Цена
 * приходит готовым целым числом копеек из репозитория и выводится через
 * [`MoneyText`](../../../ui/MoneyText.tsx) — строка ничего не считает.
 *
 * Архивные изделия визуально отличаются: приглушённый фон карточки и отдельная
 * пометка. Это различие, а не запрет: архивный предмет открывается и его можно
 * вернуть в работу.
 *
 * Компонент презентационный: он не знает ни про роутер, ни про базу. Переход
 * в карточку передаёт экран через `onPress(id)`.
 */

export type ProductListItemProps = {
  product: ProductView;
  /** Открывает карточку изделия; отсутствует, пока маршрут недоступен. */
  onPress?: (id: string) => void;
};

export function ProductListItem({ product, onPress }: ProductListItemProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const name = product.name.trim() === '' ? 'Без названия' : product.name;
  const category = product.category === null ? '' : product.category.trim();

  return (
    <Card
      muted={product.archived}
      onPress={onPress === undefined ? undefined : () => onPress(product.id)}
    >
      <View style={styles.row}>
        <ProductPhoto uri={product.photoUri} label={name} />

        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={2}>
            {name}
          </Text>
          {category !== '' ? (
            <View style={styles.categoryRow}>
              <Text style={[styles.category, styles.categoryLabel]} numberOfLines={1}>
                {category}
              </Text>
            </View>
          ) : null}
          {product.archived ? (
            <View style={styles.archiveRow}>
              <View style={styles.archiveBadge}>
                <Text style={styles.archiveLabel}>В архиве</Text>
              </View>
            </View>
          ) : null}
        </View>

        <MoneyText value={product.basePrice} tone={product.archived ? 'muted' : 'default'} />
      </View>
    </Card>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    info: { flex: 1, gap: spacing.xs, minWidth: 0 },
    name: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    categoryRow: { flexDirection: 'row', flexWrap: 'wrap' },
    category: {
      fontSize: fontSize.small,
      color: theme.palette.cocoa700,
    },
    categoryLabel: { flexShrink: 1 },
    archiveRow: { flexDirection: 'row' },
    archiveBadge: {
      alignSelf: 'flex-start',
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      backgroundColor: theme.palette.surface,
      borderWidth: 1,
      borderColor: theme.palette.border,
    },
    archiveLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.textMuted },
  });

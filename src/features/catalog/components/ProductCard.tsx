import { StyleSheet, Text, View } from 'react-native';

import type { ProductView } from '@/data/repositories/products';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { ProductPhoto } from './ProductPhoto';

/**
 * Карточка изделия каталога (§7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Показывает фото, категорию, базовую цену и описание. Действия — редактировать
 * и архивировать/вернуть: подтверждение и запись принадлежат экрану, карточка
 * только сообщает о нажатии.
 *
 * Архивность — мягкое удаление: изделие уходит из подсказок мастера заказа,
 * но остаётся читаемым, а позиции старых заказов не рвутся. Поэтому архивная
 * карточка не «мёртвая»: из неё изделие можно вернуть в работу.
 */

export type ProductCardProps = {
  product: ProductView;
  /** Открывает форму редактирования. */
  onEdit: () => void;
  /**
   * Открывает редактор рецепта изделия; отсутствует, пока маршрут недоступен
   * или рецепты неприменимы. Авто-себестоимость позиции заказа появляется
   * только у изделия с рецептом (§5.3).
   */
  onOpenRecipe?: () => void;
  /** Архивирует изделие; экран отвечает за подтверждение. */
  onArchive: () => void;
  /** Возвращает изделие из архива. */
  onRestore: () => void;
  busy?: boolean;
};

export function ProductCard({
  product,
  onEdit,
  onOpenRecipe,
  onArchive,
  onRestore,
  busy = false,
}: ProductCardProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const name = product.name.trim() === '' ? 'Без названия' : product.name;
  const category = product.category === null ? '' : product.category.trim();

  return (
    <View style={styles.container}>
      <Card muted={product.archived}>
        <View style={styles.headerRow}>
          <ProductPhoto uri={product.photoUri} label={name} size={96} />
          <View style={styles.headerInfo}>
            <Text style={styles.name}>{name}</Text>
            {category !== '' ? <Text style={styles.category}>{category}</Text> : null}
            <View style={styles.priceRow}>
              <Text style={styles.priceLabel}>Базовая цена</Text>
              <MoneyText value={product.basePrice} size="title" />
            </View>
          </View>
        </View>

        {product.archived ? (
          <View style={styles.archiveBadge}>
            <Text style={styles.archiveLabel}>В архиве</Text>
          </View>
        ) : null}

        {product.archived ? (
          <Text style={styles.warning}>
            Изделие в архиве: оно не предлагается в новых заказах, но позиции старых заказов
            сохраняются. Верните его, если снова печёте это.
          </Text>
        ) : null}

        <View style={styles.actions}>
          <Button title="Редактировать" variant="secondary" onPress={onEdit} disabled={busy} />
          {onOpenRecipe !== undefined ? (
            <Button title="Рецепт" variant="secondary" onPress={onOpenRecipe} disabled={busy} />
          ) : null}
        </View>
      </Card>

      {product.description !== null && product.description.trim() !== '' ? (
        <Card>
          <Text style={styles.blockTitle}>Описание</Text>
          <Text style={styles.text}>{product.description}</Text>
        </Card>
      ) : null}

      <Card muted>
        <Text style={styles.blockTitle}>Как это работает</Text>
        <Text style={styles.text}>
          Базовая цена — только подсказка мастеру заказа. В сам заказ записывается снимок названия и
          цены, поэтому изменение каталога не переписывает прошлые заказы.
        </Text>
        <Text style={styles.text}>
          Рецепт задаёт состав изделия. По нему приложение считает себестоимость единицы и
          предлагает рекомендуемую цену по целевой марже.
        </Text>
      </Card>

      {product.archived ? (
        <Button
          title="Вернуть из архива"
          onPress={onRestore}
          disabled={busy}
          loading={busy}
          fullWidth
        />
      ) : (
        <Button
          title="Убрать в архив"
          variant="danger"
          onPress={onArchive}
          disabled={busy}
          fullWidth
        />
      )}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    container: { gap: spacing.md },
    headerRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
    headerInfo: { flex: 1, gap: spacing.xs, minWidth: 0 },
    name: { fontSize: fontSize.title, fontWeight: '700', color: theme.palette.cocoa900 },
    category: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
    priceRow: { marginTop: spacing.xs, gap: spacing.xs },
    priceLabel: { fontSize: fontSize.caption, color: theme.palette.textMuted },
    archiveBadge: {
      alignSelf: 'flex-start',
      marginTop: spacing.sm,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      backgroundColor: theme.palette.surface,
      borderWidth: 1,
      borderColor: theme.palette.border,
    },
    archiveLabel: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.textMuted },
    warning: {
      marginTop: spacing.sm,
      fontSize: fontSize.small,
      color: theme.palette.warning,
      lineHeight: 20,
    },
    actions: { marginTop: spacing.md, gap: spacing.sm },
    blockTitle: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    text: {
      marginTop: spacing.xs,
      fontSize: fontSize.body,
      lineHeight: 22,
      color: theme.palette.cocoa700,
    },
  });

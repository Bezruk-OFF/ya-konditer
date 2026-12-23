import { StyleSheet, Text, View } from 'react-native';
import type { IngredientView } from '@/data/repositories/ingredients';
import { formatKopecks } from '@/domain/money';
import { Card } from '@/ui/Card';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';
import { baseUnitLabel, formatQuantity } from '../ingredientLabels';

/**
 * Строка списка справочника ингредиентов (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Показывает название, цену за базовую единицу и фасовку, из которой цена
 * получена: «250 ₽ за упаковку 1000 г» без пояснения не даёт понять, сходится
 * ли цена. Цена за базовую единицу приходит готовой из репозитория — строка
 * ничего не считает.
 *
 * Архивные ингредиенты визуально отличаются приглушённым фоном и пометкой: это
 * различие, а не запрет — архивный предмет открывается и его можно вернуть.
 *
 * Компонент презентационный: он не знает ни про роутер, ни про базу. Переход
 * в карточку передаёт экран через `onPress(id)`.
 */

export type IngredientListItemProps = {
  ingredient: IngredientView;
  /** Открывает карточку ингредиента; отсутствует, пока маршрут недоступен. */
  onPress?: (id: string) => void;
};

export function IngredientListItem({ ingredient, onPress }: IngredientListItemProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const name = ingredient.name.trim() === '' ? 'Без названия' : ingredient.name;
  // Базовое значение цены — всегда базовая единица (г/мл/шт.): у легаси-записей
  // с `kg`/`l` цена всё равно хранится за базовую единицу.
  const base = baseUnitLabel(ingredient.unit);

  return (
    <Card
      muted={ingredient.archived}
      onPress={onPress === undefined ? undefined : () => onPress(ingredient.id)}
    >
      <View style={styles.row}>
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={2}>
            {name}
          </Text>
          <Text style={styles.pack} numberOfLines={1}>
            Упаковка {formatQuantity(ingredient.packSize)} {base} ·{' '}
            {formatKopecks(ingredient.packPrice)} за упаковку
          </Text>
          {ingredient.archived ? (
            <View style={styles.archiveBadge}>
              <Text style={styles.archiveLabel}>В архиве</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.priceBlock}>
          <MoneyText
            value={ingredient.baseUnitPrice}
            tone={ingredient.archived ? 'muted' : 'default'}
          />
          <Text style={styles.perUnit}>≈ за 1 {base} (справочно)</Text>
        </View>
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
    pack: { fontSize: fontSize.small, color: theme.palette.cocoa700 },
    priceBlock: { alignItems: 'flex-end', gap: spacing.xs },
    perUnit: { fontSize: fontSize.caption, color: theme.palette.textMuted },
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

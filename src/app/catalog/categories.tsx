import { FlashList } from '@shopify/flash-list';
import { router, useSitemap, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import {
  displayCategoryName,
  isValidCategoryName,
  normalizeCategory,
} from '@/data/repositories/products';
import { catalogReadError, catalogWriteError } from '@/features/catalog/catalogMessages';
import { productsCountLabel } from '@/features/catalog/catalogList';
import { CategoryRow as CategoryRowItem } from '@/features/catalog/components/CategoryRow';
import { useCatalogCategoryRows, useCategoryMutations } from '@/features/catalog/hooks';
import type { CategoryRow } from '@/features/catalog/service';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { Field } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Экран управления категориями каталога — §8.1 `plans/EDIT-10-CATEGORIES.md`
 * (правка №5, вариант A: категория — свободный текст `products.category`).
 *
 * Категория в варианте A производна от изделий, поэтому экран умеет:
 *
 * - **показать** список «категория + число изделий» из кэша
 *   ([`useCatalogCategoryRows`](../../features/catalog/hooks.ts:117));
 * - **переименовать** категорию — массовый `UPDATE` изделий в транзакции;
 *   переименование в уже существующее имя — **слияние**, а не ошибка (§4, §7):
 *   экран предупреждает о нём до сохранения и сообщает результат после;
 * - **удалить** категорию — по политике §5.1 изделия сохраняются и остаются
 *   «без категории»: подтверждение показывает число изделий и предупреждает,
 *   что они не потеряются из каталога;
 * - **создание «впрок» в варианте A недоступно** (§6): пустая категория не
 *   существует отдельно от изделий, поэтому кнопка «Добавить категорию» показана
 *   недоступной с пояснением, а пустое состояние ведёт к добавлению изделия —
 *   категория появится из него.
 *
 * Экран не считает деньги и не работает с базой напрямую: чтение, инвалидация и
 * операции живут в слое каталога; здесь — только состояния интерфейса и
 * подтверждения. Пустое имя категории недопустимо: кнопка сохранения требует
 * непробельное имя (та же нормализация, что в данных).
 */

const NEW_PRODUCT_ROUTE = '/catalog/new';

type RouteNode = NonNullable<ReturnType<typeof useSitemap>>;

/** Проверяет наличие маршрута в карте экранов, чтобы кнопка не вела на 404. */
function hasRoute(node: RouteNode | null, path: string): boolean {
  if (node === null) return false;
  return node.href === path || node.children.some((child) => hasRoute(child, path));
}

/** На web без доступного SQLite показываем честное «данные недоступны». */
export default function CatalogCategoriesScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={styles.title}>
            Категории
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Управление категориями работает на Android: Expo Go, эмулятор или установленная сборка."
            actionTitle="К каталогу"
            onAction={() => router.replace('/catalog')}
          />
        </View>
      </SafeAreaView>
    );
  }

  return <CategoriesContent />;
}

function CategoriesContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const sitemap = useSitemap();
  const canCreateProduct = hasRoute(sitemap, NEW_PRODUCT_ROUTE);

  const { rows, settled, isStale, isError, error, reload } = useCatalogCategoryRows();
  const { rename, remove, busy } = useCategoryMutations();

  /** Имя категории, которую сейчас переименовывают; `null` — лист закрыт. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [formError, setFormError] = useState<string | undefined>(undefined);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/catalog');
  };

  const createProduct = () => {
    if (canCreateProduct) router.push(NEW_PRODUCT_ROUTE as Href);
  };

  const openRename = (name: string) => {
    setRenaming(name);
    setDraftName(name);
    setFormError(undefined);
  };

  const closeRename = () => {
    setRenaming(null);
    setDraftName('');
    setFormError(undefined);
  };

  /**
   * Категория, в которую «сливается» вводимое имя: другая существующая категория
   * с тем же нормализованным ключом. Слияние — не ошибка, но о нём нужно
   * предупредить до сохранения (§4, §7).
   */
  const mergeTarget = useMemo(() => {
    if (renaming === null) return null;
    const draftKey = normalizeCategory(draftName);
    if (draftKey === '') return null;
    const fromKey = normalizeCategory(renaming);
    if (draftKey === fromKey) return null;
    return rows.find((row) => normalizeCategory(row.name) === draftKey) ?? null;
  }, [draftName, renaming, rows]);

  const canSubmitRename = isValidCategoryName(draftName) && !busy;

  const submitRename = async () => {
    if (renaming === null) return;
    if (!isValidCategoryName(draftName)) {
      setFormError('Введите название категории');
      return;
    }

    const from = renaming;
    const to = displayCategoryName(draftName);
    const merging = mergeTarget;
    setFormError(undefined);

    try {
      const result = await rename(from, to);
      // `undefined` — повторный submit в полёте: первая запись уже идёт.
      if (result === undefined) return;
      closeRename();
      if (merging !== null) {
        Alert.alert(
          'Категории объединены',
          `Категория «${from}» слилась с «${result.name}». Изделий в объединённой категории: ${result.affected}.`,
        );
      } else {
        Alert.alert(
          'Категория переименована',
          `Теперь она называется «${result.name}». Изделий: ${result.affected}.`,
        );
      }
    } catch (writeError) {
      setFormError(catalogWriteError(writeError));
    }
  };

  const confirmDelete = (row: CategoryRow) => {
    const countLabel = productsCountLabel(row.count);
    const hasItems = row.count > 0;

    Alert.alert(
      'Удалить категорию?',
      hasItems
        ? `В категории «${row.name}» — ${countLabel}. Изделия останутся в каталоге, но без категории, и их можно будет снова отнести к любой категории. История заказов не изменится.`
        : `Категория «${row.name}» будет убрана из списка.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                const result = await remove(row.name);
                if (result !== undefined && result.affected > 0) {
                  Alert.alert(
                    'Категория удалена',
                    `Изделия (${productsCountLabel(result.affected)}) остались в каталоге без категории.`,
                  );
                }
              } catch (writeError) {
                Alert.alert('Не удалось удалить категорию', catalogWriteError(writeError));
              }
            })();
          },
        },
      ],
    );
  };

  const showInitialLoading = !settled && rows.length === 0 && !isError;
  const isUpdating = isStale && rows.length > 0;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.panel}>
        <Text
          accessibilityRole="button"
          accessibilityLabel="Назад"
          onPress={goBack}
          style={styles.back}
        >
          Назад
        </Text>
        <Text accessibilityRole="header" style={styles.title}>
          Категории
        </Text>
        <Text style={styles.subtitle}>
          Категория — это подпись изделий. Переименуйте её, чтобы обновить сразу все изделия, или
          уберите — изделия останутся в каталоге без категории.
        </Text>
      </View>

      <FlashList
        style={styles.body}
        data={showInitialLoading || isError ? [] : rows}
        keyExtractor={(row) => normalizeCategory(row.name)}
        contentContainerStyle={styles.content}
        ItemSeparatorComponent={CategorySeparator}
        renderItem={({ item }) => (
          <CategoryRowItem
            row={item}
            onRename={openRename}
            onDelete={confirmDelete}
            disabled={busy}
          />
        )}
        ListHeaderComponent={
          isUpdating ? (
            <Text accessibilityLiveRegion="polite" style={styles.updating}>
              Обновляем список…
            </Text>
          ) : null
        }
        ListEmptyComponent={
          showInitialLoading ? (
            <View style={styles.centered}>
              <ActivityIndicator color={theme.palette.cocoa500} />
              <Text style={styles.stateText}>Загружаем категории…</Text>
            </View>
          ) : isError ? (
            <Card muted style={styles.stateCard}>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось загрузить категории
              </Text>
              <Text style={styles.stateText}>{catalogReadError(error)}</Text>
              <Button
                title="Повторить загрузку"
                variant="secondary"
                onPress={() => void reload()}
              />
            </Card>
          ) : (
            <EmptyState
              title="Категорий пока нет"
              description="Откройте изделие и заполните поле «Категория» — категория появится здесь и в подсказках формы."
              actionTitle={canCreateProduct ? 'Добавить изделие' : undefined}
              onAction={canCreateProduct ? createProduct : undefined}
            />
          )
        }
        ListFooterComponent={
          rows.length > 0 ? (
            <Card muted style={styles.footerCard}>
              <Text style={styles.footerTitle}>Создание категории</Text>
              <Text style={styles.footerText}>
                Новая категория появляется из изделий: укажите её в поле «Категория» у изделия.
                Пустых категорий «впрок» приложение не создаёт.
              </Text>
              {canCreateProduct ? (
                <Button title="Добавить изделие" variant="secondary" onPress={createProduct} />
              ) : null}
            </Card>
          ) : null
        }
      />

      <Sheet
        visible={renaming !== null}
        title="Переименовать категорию"
        onClose={closeRename}
        footer={
          <Button
            title="Сохранить"
            fullWidth
            loading={busy}
            disabled={!canSubmitRename}
            onPress={() => void submitRename()}
          />
        }
      >
        <Field
          label="Новое название категории"
          required
          value={draftName}
          onChangeText={(value) => {
            setDraftName(value);
            if (formError !== undefined) setFormError(undefined);
          }}
          placeholder="Например, Торты"
          hint="Изделия этой категории получат новое название. Пустое название недопустимо."
          error={formError}
        />
        {mergeTarget !== null ? (
          <Text accessibilityLiveRegion="polite" style={styles.mergeHint}>
            Такая категория уже есть: изделия объединятся в «{mergeTarget.name}». Это не ошибка — в
            итоге будет одна категория.
          </Text>
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}

/** Промежуток между карточками категорий: списку нужен воздух. */
function CategorySeparator() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  return <View style={styles.separator} />;
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    panel: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, gap: spacing.xs },
    title: { color: theme.palette.cocoa900, fontSize: fontSize.display, fontWeight: '700' },
    subtitle: { color: theme.palette.cocoa700, fontSize: fontSize.small, lineHeight: 20 },
    back: {
      fontSize: fontSize.body,
      fontWeight: '600',
      color: theme.palette.cocoa500,
      minHeight: 44,
      textAlignVertical: 'center',
    },
    body: { flex: 1 },
    content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, paddingTop: spacing.sm },
    updating: {
      color: theme.palette.textMuted,
      fontSize: fontSize.small,
      paddingBottom: spacing.sm,
    },
    centered: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxl },
    stateCard: { gap: spacing.sm },
    stateText: { color: theme.palette.cocoa700, fontSize: fontSize.body, lineHeight: 22 },
    errorTitle: { color: theme.palette.danger, fontSize: fontSize.subtitle, fontWeight: '600' },
    separator: { height: spacing.sm },
    footerCard: { gap: spacing.sm, marginTop: spacing.md },
    footerTitle: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    footerText: { fontSize: fontSize.small, lineHeight: 20, color: theme.palette.cocoa700 },
    mergeHint: { fontSize: fontSize.small, lineHeight: 20, color: theme.palette.warning },
  });

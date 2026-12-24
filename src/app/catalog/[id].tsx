import { router, useLocalSearchParams, useSitemap, type Href } from 'expo-router';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { catalogReadError } from '@/features/catalog/catalogMessages';
import { ProductCard } from '@/features/catalog/components/ProductCard';
import { useArchiveProduct, useCatalogProduct, useRestoreProduct } from '@/features/catalog/hooks';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Карточка изделия — §7 `plans/STAGE-3-CLIENTS.md`.
 *
 * Маршрут `/catalog/:id`: данные берутся из кэша каталога. Фото показывается
 * превью, цена — через [`MoneyText`](../../ui/MoneyText.tsx), описание — как
 * отдельный блок. Переход в редактирование ведёт в ту же форму, что и создание.
 *
 * Архивность — мягкое удаление: изделие уходит из подсказок мастера заказа,
 * но карточка и позиции старых заказов остаются. Подтверждение архивации
 * принадлежит экрану, а не презентационной карточке.
 *
 * «Изделие не найдено» — производное значение кэша, а не состояние экрана:
 * статус ключа отличает «ещё не читали» от «прочитали и записи нет».
 */

const EDIT_ROUTE = '/catalog/edit';
const RECIPE_ROUTE = '/recipe/[productId]';

/** Узел карты экранов Expo Router. */
type RouteNode = NonNullable<ReturnType<typeof useSitemap>>;

/** Проверяет наличие маршрута в карте экранов, чтобы кнопка не вела на 404. */
function hasRoute(node: RouteNode | null, path: string): boolean {
  if (node === null) return false;
  return node.href === path || node.children.some((child) => hasRoute(child, path));
}

export default function ProductScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>
            Изделие
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <ProductContent />;
}

function ProductContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined || params.id === '' ? null : params.id;

  const sitemap = useSitemap();
  const canOpenRecipe = hasRoute(sitemap, RECIPE_ROUTE);

  const { product, isLoading, isError, settled, error, reload } = useCatalogProduct(id);
  const archive = useArchiveProduct();
  const restore = useRestoreProduct();

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/catalog');
  };

  const edit = () => {
    if (id !== null) router.push({ pathname: EDIT_ROUTE, params: { id } } as Href);
  };

  /**
   * Редактор рецепта изделия. Маршрут в корневом стеке, поэтому проверяем
   * его наличие через карту экранов, чтобы кнопка не вела в никуда.
   */
  const openRecipe = () => {
    if (id !== null && canOpenRecipe) {
      router.push({ pathname: RECIPE_ROUTE, params: { productId: id } } as Href);
    }
  };

  const confirmArchive = () => {
    if (id === null || product === undefined) return;
    Alert.alert(
      'Убрать изделие в архив?',
      'Оно исчезнет из подсказок мастера заказа, но позиции прошлых заказов и карточка сохранятся. Вернуть изделие можно в любой момент.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Убрать в архив',
          style: 'destructive',
          onPress: () => {
            void archive.submit(id);
          },
        },
      ],
    );
  };

  const confirmRestore = () => {
    if (id === null) return;
    void restore.submit(id);
  };

  const notFound = id !== null && settled && !isError && product === undefined;
  const showInitialLoading = product === undefined && !notFound && !isError;
  const isUpdating = product !== undefined && isLoading;

  // «Изделие не выбрано»: маршрут открыт без идентификатора.
  if (id === null) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.content}>
          <EmptyState
            title="Изделие не выбрано"
            description="Откройте каталог и нажмите на изделие, чтобы увидеть его карточку."
            actionTitle="К каталогу"
            onAction={() => router.replace('/catalog')}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text
            accessibilityRole="button"
            accessibilityLabel="Назад"
            onPress={goBack}
            style={styles.back}
          >
            Назад
          </Text>
          <Text accessibilityRole="header" style={styles.title}>
            Изделие
          </Text>
        </View>

        {isUpdating ? (
          <Text accessibilityLiveRegion="polite" style={styles.updating}>
            Обновляем карточку…
          </Text>
        ) : null}

        {showInitialLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.palette.cocoa500} />
            <Text style={styles.stateText}>Загружаем изделие…</Text>
          </View>
        ) : isError ? (
          <EmptyState
            title="Не удалось загрузить изделие"
            description={catalogReadError(error)}
            actionTitle="Повторить"
            onAction={() => void reload()}
          />
        ) : notFound ? (
          <EmptyState
            title="Изделие не найдено"
            description="Возможно, ссылка устарела или запись удалена."
            actionTitle="К каталогу"
            onAction={goBack}
          />
        ) : product !== undefined ? (
          <ProductCard
            product={product}
            onEdit={edit}
            onOpenRecipe={canOpenRecipe ? openRecipe : undefined}
            onArchive={confirmArchive}
            onRestore={confirmRestore}
            busy={archive.busy || restore.busy}
          />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    header: { gap: spacing.sm },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    updating: { fontSize: fontSize.small, color: theme.palette.textMuted },
    centered: { alignItems: 'center', paddingVertical: spacing.xxl, gap: spacing.md },
    stateText: { fontSize: fontSize.body, color: theme.palette.textMuted },
  });

import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { useCatalogProduct } from '@/features/catalog/hooks';
import { RecipeForm } from '@/features/recipes/components/RecipeForm';
import { EmptyState } from '@/ui/EmptyState';
import { spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Маршрут редактора рецепта изделия (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * `/recipe/:productId` открывается из карточки изделия каталога кнопкой
 * «Рецепт». Название изделия берётся из кэша каталога, чтобы заголовок читался
 * даже когда активного рецепта ещё нет (создание с нуля). Сам редактор — в
 * [`RecipeForm`](../../features/recipes/components/RecipeForm.tsx).
 *
 * Отсутствие активного рецепта — норма: форма предлагает его создать. Это
 * согласуется с §5.3: изделие без рецепта ведёт себя как раньше, а авто-расчёт
 * появляется, как только рецепт сохранён.
 */
export default function RecipeRoute() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const params = useLocalSearchParams<{ productId?: string }>();
  const productId =
    params.productId === undefined || params.productId === '' ? null : params.productId;

  const { product } = useCatalogProduct(productId);

  const leave = () => {
    if (router.canGoBack()) router.back();
    else if (productId !== null)
      router.replace({ pathname: '/catalog/[id]', params: { id: productId } });
    else router.replace('/catalog');
  };

  if (!isDatabaseSupported() || productId === null) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title={productId === null ? 'Изделие не выбрано' : 'Данные недоступны в этом режиме'}
          description={
            productId === null
              ? 'Откройте карточку изделия и нажмите «Рецепт».'
              : 'Рецепты хранятся в локальной базе на устройстве: Expo Go, эмулятор или сборка.'
          }
          actionTitle="К каталогу"
          onAction={() => router.replace('/catalog')}
        />
      </SafeAreaView>
    );
  }

  return (
    <RecipeForm productId={productId} productName={product?.name ?? 'Изделие'} onLeave={leave} />
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      justifyContent: 'center',
      padding: spacing.lg,
      backgroundColor: theme.palette.background,
    },
  });

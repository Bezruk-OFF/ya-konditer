import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { IngredientForm } from '@/features/recipes/components/IngredientForm';
import { EmptyState } from '@/ui/EmptyState';
import { spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Маршрут редактирования ингредиента (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Форма та же, что при создании; здесь передаётся `id`. Без корректного `id`
 * форма не монтируется: редактировать нечего, поэтому показываем понятный
 * выход к справочнику.
 */
export default function EditIngredientRoute() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined || params.id === '' ? null : params.id;

  if (!isDatabaseSupported() || id === null) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title={id === null ? 'Ингредиент не выбран' : 'Данные недоступны в этом режиме'}
          description={
            id === null
              ? 'Откройте карточку ингредиента и нажмите «Редактировать».'
              : 'Редактирование работает на устройстве с локальной базой.'
          }
          actionTitle="К справочнику"
          onAction={() => router.replace('/ingredients')}
        />
      </SafeAreaView>
    );
  }

  return (
    <IngredientForm
      ingredientId={id}
      onSaved={(ingredientId) => {
        if (router.canGoBack()) router.back();
        else router.replace({ pathname: '/ingredients/[id]', params: { id: ingredientId } });
      }}
      onLeave={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/ingredients');
      }}
    />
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

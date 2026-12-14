import { router } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { IngredientForm } from '@/features/recipes/components/IngredientForm';
import { EmptyState } from '@/ui/EmptyState';
import { palette, spacing } from '@/ui/theme';

/**
 * Маршрут создания ингредиента (§7.2 `plans/STAGE-4-RECIPES.md`).
 *
 * Форма одна на создание и редактирование; здесь передаётся `ingredientId = null`.
 * После сохранения открываем карточку, чтобы кондитер сразу увидел цену за
 * базовую единицу и мог при желании изменить её осознанно.
 */
export default function NewIngredientRoute() {
  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title="Данные недоступны в этом режиме"
          description="Чтобы добавить ингредиент, откройте приложение на устройстве с локальной базой."
          actionTitle="К справочнику"
          onAction={() => router.replace('/ingredients')}
        />
      </SafeAreaView>
    );
  }

  return (
    <IngredientForm
      ingredientId={null}
      onSaved={(id) => router.replace({ pathname: '/ingredients/[id]', params: { id } })}
      onLeave={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/ingredients');
      }}
    />
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: palette.background,
  },
});

import { router } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { ClientForm } from '@/features/clients/components/ClientForm';
import { EmptyState } from '@/ui/EmptyState';
import { spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Маршрут создания клиента — §2–§3 `plans/STAGE-3-CLIENTS.md`.
 *
 * Форма одна на создание и редактирование; здесь передаётся `clientId = null`.
 * После сохранения открываем карточку, чтобы кондитер сразу увидел результат
 * и мог добавить заказ. Черновик формы живёт в локальном хранилище и переживает
 * перезапуск приложения.
 */
export default function NewClientRoute() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title="Данные недоступны в этом режиме"
          description="Чтобы добавить клиента, откройте приложение на устройстве с локальной базой."
          actionTitle="К клиентам"
          onAction={() => router.replace('/clients')}
        />
      </SafeAreaView>
    );
  }

  return (
    <ClientForm
      clientId={null}
      onSaved={(id) => router.replace({ pathname: '/client/[id]', params: { id } })}
      onLeave={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/clients');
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

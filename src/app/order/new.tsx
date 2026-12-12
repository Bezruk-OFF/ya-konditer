import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { OrderWizard } from '@/features/orders/components/OrderWizard';
import { EmptyState } from '@/ui/EmptyState';
import { palette, spacing } from '@/ui/theme';

export default function NewOrderRoute() {
  const { dueDate, clientId } = useLocalSearchParams<{
    dueDate?: string | string[];
    clientId?: string | string[];
  }>();
  const presetClientId =
    clientId === undefined ? null : Array.isArray(clientId) ? (clientId[0] ?? null) : clientId;
  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen}>
        <EmptyState
          title="Данные недоступны в этом режиме"
          description="Чтобы оформить заказ, откройте приложение на устройстве с локальной базой."
          actionTitle="К заказам"
          onAction={() => router.replace('/orders')}
        />
      </SafeAreaView>
    );
  }
  // Клиент может прийти из карточки клиента: тогда мастер открывается сразу
  // на выборе изделий (дефект H).
  return <OrderWizard dueDate={dueDate} clientId={presetClientId} />;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: palette.background,
  },
});

import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isDatabaseSupported } from '@/data/DatabaseProvider';
import { clientReadError } from '@/features/clients/clientMessages';
import { ClientCard } from '@/features/clients/components/ClientCard';
import { useArchiveClient, useClientDetail } from '@/features/clients/hooks';
import { EmptyState } from '@/ui/EmptyState';
import { fontSize, spacing } from '@/ui/theme';
import { useTheme, type ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

/**
 * Карточка клиента — §3 `plans/STAGE-3-CLIENTS.md`.
 *
 * Маршрут `/client/:id`: данные берутся из клиентского кэша, история заказов —
 * из раскладки по клиентам (порядок от позднего срока к раннему задаёт стор).
 * Нажатие на строку истории открывает **исходный заказ**.
 *
 * Архивность — мягкое удаление: клиент уходит из списка, история и карточка
 * остаются доступными. Подтверждение архивации принадлежит экрану, а не
 * презентационной карточке.
 *
 * «Клиент не найден» — производное значение кэша, а не состояние экрана:
 * статус ключа отличает «ещё не читали» от «прочитали и записи нет». Это
 * убирает синхронизацию состояния эффектом.
 *
 * На web без доступного SQLite показываем «Данные недоступны в этом режиме».
 */

const ORDER_DETAIL_ROUTE = '/order/[id]';
const EDIT_ROUTE = '/client/edit';
const NEW_ORDER_ROUTE = '/order/new';

export default function ClientScreen() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);

  if (!isDatabaseSupported()) {
    return (
      <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.content}>
          <Text accessibilityRole="header" style={styles.title}>
            Клиент
          </Text>
          <EmptyState
            title="Данные недоступны в этом режиме"
            description="Локальная база работает на Android: Expo Go, эмулятор или установленная сборка."
          />
        </View>
      </SafeAreaView>
    );
  }

  return <ClientContent />;
}

function ClientContent() {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили и цвет индикатора — от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = params.id === undefined || params.id === '' ? undefined : params.id;

  const {
    detail,
    addresses,
    ordersByClient,
    today,
    isLoading,
    isStale,
    isError,
    settled,
    error,
    reload,
  } = useClientDetail(id);
  const archive = useArchiveClient();
  const [openError, setOpenError] = useState<string | null>(null);

  // «Не найден»: чтение завершилось, ошибки нет и карточки нет.
  const notFound = id !== undefined && settled && !isError && detail === undefined;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/clients');
  };

  const openOrder = (orderId: string) => {
    router.push({ pathname: ORDER_DETAIL_ROUTE, params: { id: orderId } } as Href);
  };

  const edit = () => {
    if (id !== undefined) router.push({ pathname: EDIT_ROUTE, params: { id } } as Href);
  };

  const createOrder = () => {
    // Заказ открывается из карточки конкретного клиента: передаём его ID,
    // чтобы мастер стартовал с выбора изделия, а клиент был предзаполнен (H).
    if (id === undefined) {
      router.push(NEW_ORDER_ROUTE as Href);
      return;
    }
    router.push({ pathname: NEW_ORDER_ROUTE, params: { clientId: id } } as Href);
  };

  const confirmArchive = () => {
    if (id === undefined) return;
    Alert.alert(
      'Убрать клиента в архив?',
      'Клиент исчезнет из списка и не будет предлагаться для новых заказов. История заказов и карточка сохранятся.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Убрать в архив',
          style: 'destructive',
          onPress: () => {
            void archive.submit(id).then((done) => {
              if (done) goBack();
            });
          },
        },
      ],
    );
  };

  const showInitialLoading = detail === undefined && !notFound && !isError;
  const isUpdating = detail !== undefined && (isStale || isLoading);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {/*
          §3.1 (EDIT-18, визуальный гейт): заголовок «Клиент» убран из карточки —
          название экрана не дублируется над содержимым. Остаётся «Назад».
        */}
        <View style={styles.header}>
          <Text
            accessibilityRole="button"
            accessibilityLabel="Назад"
            onPress={goBack}
            style={styles.back}
          >
            Назад
          </Text>
        </View>

        {isUpdating ? (
          <Text accessibilityLiveRegion="polite" style={styles.updating}>
            Обновляем карточку…
          </Text>
        ) : null}

        {openError !== null ? (
          <View style={styles.errorCard}>
            <Text accessibilityRole="alert" style={styles.errorText}>
              {openError}
            </Text>
          </View>
        ) : null}

        {showInitialLoading ? (
          <View style={styles.centered}>
            <ActivityIndicator color={theme.palette.cocoa500} />
            <Text style={styles.stateText}>Загружаем клиента…</Text>
          </View>
        ) : isError ? (
          <EmptyState
            title="Не удалось загрузить клиента"
            description={clientReadError(error)}
            actionTitle="Повторить"
            onAction={() => void reload()}
          />
        ) : notFound ? (
          <EmptyState
            title="Клиент не найден"
            description="Возможно, ссылка устарела или клиент был удалён."
            actionTitle="К списку клиентов"
            onAction={goBack}
          />
        ) : detail !== undefined ? (
          <ClientCard
            detail={detail}
            addresses={addresses}
            orders={ordersByClient[id as string] ?? []}
            today={today}
            onEdit={edit}
            onOpenOrder={openOrder}
            onCreateOrder={createOrder}
            onArchive={confirmArchive}
            onOpenError={setOpenError}
            busy={archive.busy}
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
    errorCard: {
      backgroundColor: theme.palette.dangerSoft,
      borderRadius: 12,
      padding: spacing.md,
    },
    errorText: { fontSize: fontSize.body, color: theme.palette.danger },
  });

import { router, Stack, useFocusEffect, useNavigation, usePreventRemove } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ProductView } from '@/data/repositories/products';
import { Chip } from '@/ui/Chip';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { Field } from '@/ui/Field';
import { MoneyText } from '@/ui/MoneyText';
import { fontSize, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { catalogWriteError } from '../catalogMessages';
import { useCatalogCategories, useCatalogProduct, useSaveProduct } from '../hooks';
import {
  clearProductDraft,
  catalogDraftKey,
  loadProductDraft,
  saveProductDraft,
} from '../productDraftStorage';
import {
  draftFromProduct,
  emptyProductDraft,
  evaluateProductDraft,
  isSameProductDraft,
  toCreateInput,
  toUpdateInput,
} from '../productDraft';
import type { ProductDraft } from '../productDraft';
import { ProductPhoto } from './ProductPhoto';

/**
 * Форма создания и редактирования изделия (§7 `plans/STAGE-3-CLIENTS.md`).
 *
 * Один компонент обслуживает оба сценария: `productId === null` — создание,
 * иначе — редактирование. Повторяет приём формы клиента:
 *
 * - незавершённый ввод сохраняется локально и переживает уход с экрана
 *   ([`productDraftStorage`](../productDraftStorage.ts));
 * - при монтировании форма сначала поднимает сохранённый черновик, и только
 *   если его нет — берёт изделие;
 * - после успешного сохранения черновик очищается, чтобы форма не «восстала».
 *
 * Деньги не считаются здесь: цена разбирается доменным
 * [`parseAmountToKopecks`](../../../domain/money.ts:62), а показывается готовыми
 * копейками через [`MoneyText`](../../../ui/MoneyText.tsx). Фото — путь или
 * ссылка: приложение показывает превью, но содержимое файла не хранит.
 */

const AUTOSAVE_DELAY_MS = 400;

export type ProductFormProps = {
  /** `null` — создание нового изделия. */
  productId: string | null;
  /** Куда вести после сохранения; по умолчанию возврат назад. */
  onSaved?: (id: string) => void;
  /** Возврат без сохранения. */
  onLeave: () => void;
};

/** Куда уходит черновик: новый — общий, при редактировании — свой на изделие. */
function draftKeyOf(productId: string | null): string {
  return catalogDraftKey(productId);
}

export function ProductForm({ productId, onSaved, onLeave }: ProductFormProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  const { product, isError, settled, reload } = useCatalogProduct(productId);
  const { categories } = useCatalogCategories();
  const { submit, busy } = useSaveProduct();

  const key = draftKeyOf(productId);

  /** Правки пользователя; `null` — «ещё не правил», тогда показываем базу. */
  const [edited, setEdited] = useState<ProductDraft | null>(null);
  /**
   * Прочитанный черновик вместе с ключом, для которого он загружен.
   *
   * Ключ хранится рядом с данными, чтобы «загружено ли для текущего изделия»
   * было производным значением, а не синхронизацией эффектом.
   */
  const [loaded, setLoaded] = useState<{ key: string; draft: ProductDraft | null } | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [saveError, setSaveError] = useState<string | undefined>();
  const [leaving, setLeaving] = useState(false);

  const savingRef = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    let cancelled = false;
    void loadProductDraft(key).then((value) => {
      if (!cancelled) setLoaded({ key, draft: value });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const hydrated = loaded?.key === key;
  const stored = hydrated ? loaded.draft : null;

  // Черновик — производное значение: правки, сохранённый ввод или изделие.
  const draft = useMemo<ProductDraft>(() => {
    if (edited !== null) return edited;
    // Несохранённый черновик восстанавливаем только для НОВОГО изделия. При
    // редактировании показываем последнее явно сохранённое значение: иначе
    // брошенные правки «восставали» при повторном входе в карточку.
    if (productId === null && stored !== null) return stored;
    if (productId !== null && product !== undefined) return draftFromProduct(product);
    return emptyProductDraft();
  }, [edited, product, productId, stored]);

  // Автосохранение черновика с задержкой: диск не дёргается на каждую букву.
  // Хранится только черновик НОВОГО изделия: незавершённый ввод при создании
  // достаточно ценно сохранить, а брошенные правки существующего изделия —
  // нет (их восстанавливать не нужно).
  useEffect(() => {
    if (!hydrated || productId !== null) return;
    const timer = setTimeout(() => {
      void saveProductDraft(key, draft);
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, hydrated, key, productId]);

  /**
   * Основа первой правки — текущий черновик, а не пустой: иначе первое же
   * изменение поля обнулило бы остальные загруженные значения. Актуальный
   * `draft` берётся из замыкания.
   */
  const update = useCallback(
    (patch: Partial<ProductDraft>) => {
      setEdited((current) => ({ ...(current ?? draft), ...patch }));
    },
    [draft],
  );

  const evaluation = evaluateProductDraft(draft);
  const fieldError = (field: keyof ProductDraft): string | undefined =>
    attempted ? evaluation.issues.find((issue) => issue.field === field)?.message : undefined;

  const original: ProductView | null = productId === null ? null : (product ?? null);
  const isDirty =
    original === null
      ? draft.name.trim() !== '' ||
        draft.category.trim() !== '' ||
        draft.price.trim() !== '' ||
        draft.description.trim() !== '' ||
        draft.photoUri.trim() !== ''
      : !isSameProductDraft(draft, original);

  const navigation = useNavigation();

  /**
   * Отложенный выход: снимаем перехват (`leaving`) и выполняем переход уже
   * после того, как React применит это состояние.
   *
   * Синхронно вызвать навигацию сразу после `setLeaving(true)` нельзя: пока
   * `leaving` не применён, `usePreventRemove` продолжает перехватывать переход
   * и подтверждение зацикливается — именно этот дефект делал выход
   * невозможным. Переход выполняется следующим макротаском, когда блокировка
   * уже снята.
   */
  const runExit = useCallback((fn: () => void) => {
    setLeaving(true);
    setTimeout(fn, 0);
  }, []);

  /** Прямой выход без подтверждения (например, «К каталогу» у ненайденного изделия). */
  const leave = useCallback(() => runExit(onLeave), [onLeave, runExit]);

  usePreventRemove(!leaving && (isDirty || busy), ({ data }) => {
    if (savingRef.current || busy) return;
    Alert.alert('Выйти без сохранения?', 'Изменения не сохранятся. В форме остались правки.', [
      { text: 'Остаться', style: 'cancel' },
      {
        text: 'Выйти',
        style: 'destructive',
        onPress: () => runExit(() => navigation.dispatch(data.action)),
      },
    ]);
  });

  const finish = useCallback(
    (id: string) => {
      runExit(() => {
        if (onSaved !== undefined) onSaved(id);
        else if (router.canGoBack()) router.back();
        else router.replace('/catalog');
      });
    },
    [onSaved, runExit],
  );

  const save = async () => {
    if (savingRef.current || busy) return;
    setAttempted(true);

    const check = evaluateProductDraft(draft);
    if (!check.valid) {
      scroll.current?.scrollTo({ y: 0, animated: false });
      return;
    }

    savingRef.current = true;
    setSaveError(undefined);
    try {
      const saved = await submit(productId, toCreateInput(draft), toUpdateInput(draft));
      if (saved === undefined) return;
      await clearProductDraft(key);
      finish(saved.id);
    } catch (caught) {
      setSaveError(catalogWriteError(caught));
      scroll.current?.scrollTo({ y: 0, animated: false });
      if (productId !== null) void reload();
    } finally {
      savingRef.current = false;
    }
  };

  /**
   * Выход по кнопке и системному «назад».
   *
   * Всегда идём через `onLeave()`: если есть несохранённые правки, навигацию
   * перехватит `usePreventRemove` и покажет подтверждение; если нет — переход
   * произойдёт сразу.
   */
  const back = useCallback(() => {
    if (savingRef.current || busy || leaving) return;
    onLeave();
  }, [busy, leaving, onLeave]);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        back();
        return true;
      });
      return () => subscription.remove();
    }, [back]),
  );

  const title = productId === null ? 'Новое изделие' : 'Изделие';
  const showLoading = productId !== null && !hydrated && product === undefined && !isError;
  const notFound = productId !== null && hydrated && settled && product === undefined && !isError;

  // Цена показывается рядом с полем: кондитер видит, как приложение поняло ввод.
  const previewPrice = evaluation.basePrice ?? 0;
  const priceUnderstood = draft.price.trim() !== '' && evaluation.basePrice !== null;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      {/*
        Жест-возврат свайпом отключён: вместе с `usePreventRemove` на iOS он
        «залипает» (экран отъезжает и возвращается) — это рекомендация
        навигатора. Выход доступен кнопкой «Назад» и системной кнопкой назад.
      */}
      <Stack.Screen options={{ gestureEnabled: false }} />
      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.content}
        >
          <View style={styles.header}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Назад"
              hitSlop={8}
              onPress={back}
              disabled={busy}
            >
              <Text style={styles.back}>Назад</Text>
            </Pressable>
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
          </View>

          {saveError !== undefined ? (
            <Card muted>
              <Text accessibilityRole="alert" style={styles.errorTitle}>
                Не удалось сохранить
              </Text>
              <Text style={styles.text}>{saveError}</Text>
            </Card>
          ) : null}

          {showLoading ? (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Загружаем изделие…
            </Text>
          ) : isError ? (
            <EmptyState
              title="Не удалось загрузить изделие"
              description="Локальная база не ответила. Ввод можно повторить."
              actionTitle="Повторить"
              onAction={() => void reload()}
            />
          ) : notFound ? (
            <EmptyState
              title="Изделие не найдено"
              description="Возможно, ссылка устарела или запись удалена."
              actionTitle="К каталогу"
              onAction={leave}
            />
          ) : (
            <>
              <Card>
                <Field
                  label="Название изделия"
                  required
                  value={draft.name}
                  onChangeText={(value) => update({ name: value })}
                  placeholder="Например, Медовик"
                  hint="Так изделие появится в подсказках мастера заказа."
                  error={fieldError('name')}
                />

                <Field
                  label="Категория"
                  value={draft.category}
                  onChangeText={(value) => update({ category: value })}
                  placeholder="Например, Торты"
                  hint="Необязательно. Свободный текст: список категорий собирается из ваших изделий."
                  error={fieldError('category')}
                />

                {categories.length > 0 ? (
                  <View style={styles.chips}>
                    <Text style={styles.chipsLabel}>Уже использованные категории</Text>
                    <View style={styles.chipsRow}>
                      {categories.slice(0, 8).map((category) => (
                        <Chip
                          key={category}
                          label={category}
                          selected={draft.category.trim() === category}
                          accessibilityHint="Подставить эту категорию"
                          onPress={() => update({ category })}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}

                <Field
                  label="Базовая цена, ₽"
                  value={draft.price}
                  onChangeText={(value) => update({ price: value })}
                  keyboardType="decimal-pad"
                  placeholder="Например, 2500"
                  hint="Подсказка для заказа, а не цена конкретного заказа: в заказ записывается снимок."
                  error={fieldError('price')}
                />
                {priceUnderstood ? (
                  <View style={styles.pricePreview}>
                    <Text style={styles.pricePreviewLabel}>Приложение поняло это как</Text>
                    <MoneyText value={previewPrice} />
                  </View>
                ) : null}

                <Field
                  label="Описание"
                  value={draft.description}
                  onChangeText={(value) => update({ description: value })}
                  placeholder="Состав, вес, особенности"
                  multiline
                  hint="Необязательно. Помогает вспомнить, что это за изделие."
                  error={fieldError('description')}
                />
              </Card>

              <Card>
                <Text style={styles.blockTitle}>Фото</Text>
                <View style={styles.photoRow}>
                  <ProductPhoto
                    uri={draft.photoUri.trim() === '' ? null : draft.photoUri}
                    label={draft.name.trim() || 'Изделие'}
                    size={96}
                  />
                  <View style={styles.photoHint}>
                    <Text style={styles.text}>
                      Укажите путь к файлу на устройстве или ссылку. Приложение хранит только адрес,
                      а не содержимое снимка.
                    </Text>
                  </View>
                </View>
                <Field
                  label="Путь или ссылка на фото"
                  value={draft.photoUri}
                  onChangeText={(value) => update({ photoUri: value })}
                  placeholder="file:///…/photo.jpg или https://…"
                  hint="Необязательно. Пустое поле — изделие без фото."
                  error={fieldError('photoUri')}
                />
              </Card>

              <Button
                title={productId === null ? 'Добавить в каталог' : 'Сохранить'}
                onPress={() => void save()}
                loading={busy}
                fullWidth
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.palette.background },
    keyboard: { flex: 1 },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    header: { gap: spacing.sm },
    back: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa500 },
    title: { fontSize: fontSize.display, fontWeight: '700', color: theme.palette.cocoa900 },
    text: { fontSize: fontSize.body, lineHeight: 22, color: theme.palette.cocoa700 },
    errorTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.danger },
    blockTitle: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa700 },
    chips: { gap: spacing.sm },
    chipsLabel: { fontSize: fontSize.small, color: theme.palette.textMuted },
    chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    pricePreview: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    pricePreviewLabel: { fontSize: fontSize.small, color: theme.palette.textMuted },
    photoRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
    photoHint: { flex: 1 },
  });

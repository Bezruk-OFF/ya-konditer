import { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';

import type { ClientAddressView, CreateAddressInput } from '@/data/repositories/addresses';
import { Button } from '@/ui/Button';
import { Field } from '@/ui/Field';
import { fontSize, radius, spacing } from '@/ui/theme';
import type { ThemeValue } from '@/ui/ThemeProvider';
import { useThemedStyles } from '@/ui/useThemedStyles';

import { ADDRESS_LABEL_ORDER, ADDRESS_LABEL_TITLES } from '../../addressLabels';
import { ChoiceButton } from './ChoiceButton';

/**
 * Редактор адресной книги клиента (§6 `plans/STAGE-3-CLIENTS.md`).
 *
 * Адреса — отдельный CRUD: их правки сохраняются сразу, а не вместе с формой
 * клиента. Так инвариант «ровно один адрес по умолчанию» держит репозиторий
 * ([`addresses`](../../../../data/repositories/addresses.ts:1)), и не бывает
 * состояния, когда у клиента нет подставляемого адреса при непустом списке.
 *
 * У каждого адреса своя форма (метка, текст, детали доставки, комментарий) и
 * управление: сделать основным и удалить. Основной адрес помечен и
 * показывается первым — это порядок репозитория, а не перестановка строк.
 *
 * Компонент презентационный: подтверждения и запись принадлежат экрану.
 */
export type AddressDraft = {
  label: ClientAddressView['label'];
  address: string;
  entrance: string;
  floor: string;
  intercom: string;
  comment: string;
};

/** Пустая форма нового адреса. */
export function emptyAddressDraft(): AddressDraft {
  return { label: 'home', address: '', entrance: '', floor: '', intercom: '', comment: '' };
}

/** Собирает форму из сохранённого адреса. */
export function addressDraftFrom(address: ClientAddressView): AddressDraft {
  return {
    label: address.label,
    address: address.address,
    entrance: address.entrance ?? '',
    floor: address.floor ?? '',
    intercom: address.intercom ?? '',
    comment: address.comment ?? '',
  };
}

/**
 * Превращает форму в вход репозитория.
 *
 * Пустые детали доставки сводятся к `null`: «не задано» и «пусто» в базе —
 * одно значение, а не пустая строка. Текст адреса обрезается — пробелы по
 * краям обязательным его не делают.
 */
export function toAddressInput(draft: AddressDraft): CreateAddressInput {
  const optional = (value: string): string | null => (value.trim() === '' ? null : value.trim());
  return {
    label: draft.label,
    address: draft.address.trim(),
    entrance: optional(draft.entrance),
    floor: optional(draft.floor),
    intercom: optional(draft.intercom),
    comment: optional(draft.comment),
  };
}

export type AddressEditorProps = {
  addresses: readonly ClientAddressView[];
  /** Клиента ещё нет: адреса станут доступны после первого сохранения. */
  disabled?: boolean;
  busy?: boolean;
  isLoading?: boolean;
  /** Создаёт адрес; экран превращает форму в вход репозитория. */
  onCreate: (draft: AddressDraft) => void;
  /** Обновляет адрес. */
  onUpdate: (addressId: string, draft: AddressDraft) => void;
  /** Удаляет адрес; экран подтверждает удаление. */
  onRemove: (addressId: string) => void;
  /** Делает адрес основным. */
  onSetDefault: (addressId: string) => void;
  /** Ошибка поля по индексу строки, если экран её нашёл. */
  errorAt?: (index: number) => string | undefined;
};

export function AddressEditor({
  addresses,
  disabled = false,
  busy = false,
  isLoading = false,
  onCreate,
  onUpdate,
  onRemove,
  onSetDefault,
  errorAt,
}: AddressEditorProps) {
  // ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): стили — фабрика от runtime-палитры.
  const styles = useThemedStyles(createStyles);
  // Новая строка — локальное состояние редактора: она не входит в черновик
  // клиента и сохраняется собственной мутацией. `editingId` переключает строку
  // из режима показа в режим правки, чтобы список читался без «полей везде».
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<AddressDraft>(emptyAddressDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<AddressDraft>(emptyAddressDraft);

  const startAdd = () => {
    setDraft(emptyAddressDraft());
    setEditingId(null);
    setAdding(true);
  };

  const cancelAdd = () => {
    setAdding(false);
    setDraft(emptyAddressDraft());
  };

  const submitAdd = () => {
    if (draft.address.trim() === '') return;
    onCreate(draft);
    setAdding(false);
    setDraft(emptyAddressDraft());
  };

  const startEdit = (address: ClientAddressView) => {
    setAdding(false);
    setEditingId(address.id);
    setEditDraft(addressDraftFrom(address));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditDraft(emptyAddressDraft());
  };

  const submitEdit = () => {
    if (editingId === null || editDraft.address.trim() === '') return;
    onUpdate(editingId, editDraft);
    setEditingId(null);
  };

  const confirmRemove = (address: ClientAddressView) => {
    const run = () => onRemove(address.id);
    const hint = address.isDefault
      ? 'Это основной адрес — основным станет другой адрес из списка.'
      : 'Заказы сохранят свой сохранённый текст адреса и не изменятся.';
    if (Platform.OS === 'web') {
      // `Alert` на web не диалоговый: спрашиваем браузерным подтверждением.
      const confirmed =
        typeof globalThis.confirm === 'function'
          ? globalThis.confirm(`Удалить адрес? ${hint}`)
          : true;
      if (confirmed) run();
      return;
    }
    Alert.alert('Удалить адрес?', hint, [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Удалить', style: 'destructive', onPress: run },
    ]);
  };

  /**
   * Общая разметка полей адреса — используется и при добавлении, и при правке.
   *
   * `ordinal` добавляется к подписи поля: у списка адресов несколько полей
   * «Адрес», и скринридер должен различать их голосом, а не только позицией.
   */
  const renderFields = (
    current: AddressDraft,
    change: (patch: Partial<AddressDraft>) => void,
    options: { error?: string; ordinal?: number; prefix?: string } = {},
  ) => {
    const ordinal = options.ordinal === undefined ? '' : ` ${options.ordinal}`;
    const prefix = options.prefix ?? '';
    return (
      <>
        <View style={styles.labelRow} accessibilityRole="radiogroup">
          <Text style={styles.labelCaption}>Метка</Text>
          <View style={styles.choiceRow}>
            {ADDRESS_LABEL_ORDER.map((label) => (
              <ChoiceButton
                key={label}
                label={ADDRESS_LABEL_TITLES[label]}
                selected={current.label === label}
                accessibilityLabel={`${prefix}метка «${ADDRESS_LABEL_TITLES[label]}»`}
                onPress={() => change({ label })}
              />
            ))}
          </View>
        </View>

        <Field
          label={`Адрес${ordinal}`}
          required
          value={current.address}
          onChangeText={(value) => change({ address: value })}
          placeholder="Город, улица, дом, квартира"
          hint="Как показать адрес в заказе. Обязательное поле."
          error={options.error}
        />
        <Field
          label={`Подъезд${ordinal}`}
          value={current.entrance}
          onChangeText={(value) => change({ entrance: value })}
          placeholder="Например, 2"
          hint="Необязательно."
        />
        <Field
          label={`Этаж${ordinal}`}
          value={current.floor}
          onChangeText={(value) => change({ floor: value })}
          placeholder="Например, 5"
          hint="Необязательно."
        />
        <Field
          label={`Код домофона${ordinal}`}
          value={current.intercom}
          onChangeText={(value) => change({ intercom: value })}
          placeholder="Например, 1234"
          hint="Необязательно. Поможет курьеру войти."
        />
        <Field
          label={`Комментарий${ordinal}`}
          value={current.comment}
          onChangeText={(value) => change({ comment: value })}
          placeholder="Ориентир, пожелания по доставке"
          multiline
          hint="Необязательно. Видите только вы."
        />
      </>
    );
  };

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Адреса</Text>
      <Text style={styles.hint}>
        Сохранённые адреса подставляются в новый заказ. Основной адрес предлагается первым; в самом
        заказе остаётся его текст, поэтому правки здесь старый заказ не изменят.
      </Text>

      {disabled ? (
        <Text style={styles.empty}>
          Адреса можно добавить после сохранения клиента: сначала создайте клиента.
        </Text>
      ) : null}

      {isLoading && addresses.length === 0 && !disabled ? (
        <Text style={styles.empty}>Загружаем адреса…</Text>
      ) : null}

      {!disabled && addresses.length === 0 && !isLoading ? (
        <Text style={styles.empty}>Адресов пока нет. Добавьте адрес доставки, если он нужен.</Text>
      ) : null}

      {addresses.map((address, index) => {
        const isEditing = editingId === address.id;
        return (
          <View key={address.id} style={styles.card}>
            {isEditing ? (
              <>
                {renderFields(
                  editDraft,
                  (patch) => setEditDraft((current) => ({ ...current, ...patch })),
                  {
                    ordinal: index + 1,
                    prefix: `Правка адреса ${index + 1}: `,
                  },
                )}
                <View style={styles.controls}>
                  <Button
                    title="Сохранить адрес"
                    onPress={submitEdit}
                    loading={busy}
                    disabled={editDraft.address.trim() === ''}
                  />
                  <Button title="Отмена" variant="secondary" onPress={cancelEdit} disabled={busy} />
                </View>
              </>
            ) : (
              <>
                <View style={styles.titleRow}>
                  <Text style={styles.addressTitle}>{ADDRESS_LABEL_TITLES[address.label]}</Text>
                  {address.isDefault ? <Text style={styles.defaultBadge}>Основной</Text> : null}
                </View>
                <Text style={styles.text}>{address.address}</Text>
                {address.entrance !== null ||
                address.floor !== null ||
                address.intercom !== null ? (
                  <Text style={styles.meta}>
                    {[
                      address.entrance !== null ? `подъезд ${address.entrance}` : null,
                      address.floor !== null ? `этаж ${address.floor}` : null,
                      address.intercom !== null ? `код ${address.intercom}` : null,
                    ]
                      .filter((part): part is string => part !== null)
                      .join(' · ')}
                  </Text>
                ) : null}
                {address.comment !== null && address.comment.trim() !== '' ? (
                  <Text style={styles.meta}>{address.comment}</Text>
                ) : null}

                <View style={styles.controls}>
                  {!address.isDefault ? (
                    <ChoiceButton
                      label="Сделать основным"
                      accessibilityLabel={`Сделать адрес ${index + 1} основным`}
                      onPress={() => onSetDefault(address.id)}
                    />
                  ) : null}
                  <ChoiceButton
                    label="Изменить"
                    accessibilityLabel={`Изменить адрес ${index + 1}`}
                    onPress={() => startEdit(address)}
                  />
                  <ChoiceButton
                    label="Удалить"
                    tone="danger"
                    accessibilityLabel={`Удалить адрес ${index + 1}`}
                    onPress={() => confirmRemove(address)}
                  />
                </View>
              </>
            )}
          </View>
        );
      })}

      {!disabled ? (
        adding ? (
          <View style={styles.card}>
            {renderFields(draft, (patch) => setDraft((current) => ({ ...current, ...patch })), {
              error: errorAt?.(addresses.length),
              prefix: 'Новый адрес: ',
            })}
            <View style={styles.controls}>
              <Button
                title="Добавить адрес"
                onPress={submitAdd}
                loading={busy}
                disabled={draft.address.trim() === ''}
              />
              <Button title="Отмена" variant="secondary" onPress={cancelAdd} disabled={busy} />
            </View>
          </View>
        ) : (
          <ChoiceButton label="Добавить адрес" onPress={startAdd} />
        )
      ) : null}
    </View>
  );
}

/** ПЕРЕСМОТР (правка №3, EDIT-8 §5.2): фабрика стилей от runtime-палитры. */
const createStyles = (theme: ThemeValue) =>
  StyleSheet.create({
    section: { gap: spacing.sm },
    sectionTitle: { fontSize: fontSize.subtitle, fontWeight: '600', color: theme.palette.cocoa900 },
    hint: { fontSize: fontSize.small, color: theme.palette.cocoa700, lineHeight: 20 },
    empty: { fontSize: fontSize.small, color: theme.palette.textMuted },
    card: {
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.palette.border,
      backgroundColor: theme.palette.surface,
    },
    titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    addressTitle: { fontSize: fontSize.body, fontWeight: '600', color: theme.palette.cocoa900 },
    defaultBadge: {
      fontSize: fontSize.caption,
      fontWeight: '600',
      color: theme.palette.cocoa900,
      backgroundColor: theme.palette.caramelSoft,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      overflow: 'hidden',
    },
    text: { fontSize: fontSize.body, color: theme.palette.cocoa900, lineHeight: 22 },
    meta: { fontSize: fontSize.small, color: theme.palette.textMuted, lineHeight: 20 },
    labelRow: { gap: spacing.xs },
    labelCaption: { fontSize: fontSize.small, fontWeight: '600', color: theme.palette.cocoa900 },
    choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    controls: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });

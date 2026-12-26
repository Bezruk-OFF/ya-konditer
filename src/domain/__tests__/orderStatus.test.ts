/**
 * Тесты конечного автомата статусов заказа.
 *
 * Автомат — это правило, которое защищает смысл данных. Ошибка здесь не
 * проявляется как падение: заказ просто уходит в состояние, из которого
 * отчёты считают неверную загрузку, а закрытый месяц переписывается задним
 * числом. Поэтому проверяется не только «разрешённые переходы разрешены»,
 * но и что запрещённые действительно запрещены, а схема переходов совпадает
 * с диаграммой из `plans/PLAN.md` (раздел 7).
 */

import { formatKopecks } from '@/domain/money';
import {
  ORDER_STATUSES,
  ORDER_STATUS_FLOW,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TRANSITIONS,
  SIMPLE_VISIBLE_STATUSES,
  assertSimpleTransitionAllowed,
  assertTransitionAllowed,
  availableTransitions,
  calendarStatusGroup,
  canEditField,
  canTransition,
  checkSimpleTransition,
  checkTransition,
  isActiveStatus,
  isOrderEditable,
  isOrderStatus,
  isSimpleVisibleStatus,
  isTerminalStatus,
  nextStatus,
  orderEditPolicy,
  simplePrimaryTransition,
  simpleTransitions,
  toSimpleStatus,
  transitionContextFromBalance,
} from '@/domain/orderStatus';
import type { OrderEditField, OrderStatus } from '@/domain/orderStatus';

/** Статусы, из которых выйти уже нельзя. */
const TERMINAL: OrderStatus[] = ['delivered', 'cancelled'];

/** Отмена доступна всюду, кроме выдачи. */
const CANCELLABLE_FROM: OrderStatus[] = ['new', 'confirmed', 'in_progress', 'ready'];

describe('состав статусов', () => {
  it('содержит ровно шесть состояний из плана', () => {
    expect(ORDER_STATUSES).toEqual([
      'new',
      'confirmed',
      'in_progress',
      'ready',
      'delivered',
      'cancelled',
    ]);
  });

  it('не содержит дублей', () => {
    expect(new Set(ORDER_STATUSES).size).toBe(ORDER_STATUSES.length);
  });

  it('рабочая последовательность содержит пять шагов без отмены', () => {
    // Отменённый заказ вне потока: он не «шаг», а выход из процесса.
    expect(ORDER_STATUS_FLOW).toEqual(['new', 'confirmed', 'in_progress', 'ready', 'delivered']);
    expect(ORDER_STATUS_FLOW).not.toContain('cancelled');
  });

  it('каждый шаг последовательности — существующий статус', () => {
    for (const status of ORDER_STATUS_FLOW) {
      expect(ORDER_STATUSES).toContain(status);
    }
  });
});

describe('подписи', () => {
  it('заданы для каждого статуса', () => {
    for (const status of ORDER_STATUSES) {
      const label = ORDER_STATUS_LABELS[status];
      expect({ status, label: typeof label }).toEqual({ status, label: 'string' });
      expect(label.trim()).not.toBe('');
    }
  });

  it('содержит русские названия из плана', () => {
    expect(ORDER_STATUS_LABELS.new).toBe('Новый');
    expect(ORDER_STATUS_LABELS.confirmed).toBe('Подтверждён');
    expect(ORDER_STATUS_LABELS.in_progress).toBe('В работе');
    expect(ORDER_STATUS_LABELS.ready).toBe('Готов');
    expect(ORDER_STATUS_LABELS.delivered).toBe('Выдан');
    expect(ORDER_STATUS_LABELS.cancelled).toBe('Отменён');
  });
});

describe('матрица переходов', () => {
  it('описывает все шесть статусов', () => {
    for (const status of ORDER_STATUSES) {
      expect({ status, defined: status in ORDER_STATUS_TRANSITIONS }).toEqual({
        status,
        defined: true,
      });
    }
  });

  it('ведёт только в существующие статусы', () => {
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUS_TRANSITIONS[from]) {
        expect({ from, to, known: ORDER_STATUSES.includes(to) }).toEqual({ from, to, known: true });
      }
    }
  });

  it('не содержит переходов в себя', () => {
    for (const from of ORDER_STATUSES) {
      expect({ from, self: ORDER_STATUS_TRANSITIONS[from].includes(from) }).toEqual({
        from,
        self: false,
      });
    }
  });

  it('совпадает с диаграммой из плана', () => {
    // «Новый → Подтверждён → В работе → Готов → Выдан» плюс отмена
    // из любого состояния, кроме выдачи.
    expect(ORDER_STATUS_TRANSITIONS.new).toEqual(['confirmed', 'cancelled']);
    expect(ORDER_STATUS_TRANSITIONS.confirmed).toEqual(['in_progress', 'cancelled']);
    expect(ORDER_STATUS_TRANSITIONS.in_progress).toEqual(['ready', 'cancelled']);
    expect(ORDER_STATUS_TRANSITIONS.ready).toEqual(['delivered', 'cancelled']);
  });

  it('не выпускает из выданного заказа', () => {
    // Выдача — факт, который уже повлиял на деньги: отменить его нельзя,
    // можно только оформить возврат отдельной записью.
    expect(ORDER_STATUS_TRANSITIONS.delivered).toEqual([]);
  });

  it('не выпускает из отменённого заказа', () => {
    // Воскресить отменённый заказ — значит вернуть его в статистику
    // и отчёты задним числом.
    expect(ORDER_STATUS_TRANSITIONS.cancelled).toEqual([]);
  });

  it('разрешает отмену из каждого незавершённого состояния', () => {
    for (const status of CANCELLABLE_FROM) {
      expect({ status, cancellable: canTransition(status, 'cancelled') }).toEqual({
        status,
        cancellable: true,
      });
    }
  });

  it('запрещает отмену выданного заказа', () => {
    expect(canTransition('delivered', 'cancelled')).toBe(false);
  });
});

describe('canTransition', () => {
  it('разрешает шаг вперёд по потоку', () => {
    expect(canTransition('new', 'confirmed')).toBe(true);
    expect(canTransition('confirmed', 'in_progress')).toBe(true);
    expect(canTransition('in_progress', 'ready')).toBe(true);
    expect(canTransition('ready', 'delivered')).toBe(true);
  });

  it('запрещает перепрыгивать шаги', () => {
    // Пропуск «в работе» ломает картину загрузки: заказ выглядит готовым,
    // хотя работа над ним не начиналась.
    expect(canTransition('new', 'in_progress')).toBe(false);
    expect(canTransition('new', 'ready')).toBe(false);
    expect(canTransition('new', 'delivered')).toBe(false);
    expect(canTransition('confirmed', 'delivered')).toBe(false);
  });

  it('запрещает движение назад', () => {
    expect(canTransition('confirmed', 'new')).toBe(false);
    expect(canTransition('ready', 'in_progress')).toBe(false);
    expect(canTransition('delivered', 'ready')).toBe(false);
  });

  it('запрещает переход в то же состояние', () => {
    for (const status of ORDER_STATUSES) {
      expect({ status, allowed: canTransition(status, status) }).toEqual({
        status,
        allowed: false,
      });
    }
  });

  it('разрешает ровно свои переходы и ничего сверх', () => {
    for (const from of ORDER_STATUSES) {
      for (const to of ORDER_STATUSES) {
        const expected = from !== to && ORDER_STATUS_TRANSITIONS[from].includes(to);
        expect({ from, to, allowed: canTransition(from, to) }).toEqual({
          from,
          to,
          allowed: expected,
        });
      }
    }
  });
});

describe('availableTransitions', () => {
  it('возвращает переходы только для незавершённых заказов', () => {
    expect(availableTransitions('new')).toEqual(['confirmed', 'cancelled']);
    expect(availableTransitions('ready')).toEqual(['delivered', 'cancelled']);
  });

  it('пуст для завершённых заказов', () => {
    expect(availableTransitions('delivered')).toEqual([]);
    expect(availableTransitions('cancelled')).toEqual([]);
  });

  it('возвращает новый массив, который нельзя испортить извне', () => {
    // Экран не должен иметь возможности изменить правила автомата.
    const transitions = availableTransitions('new');
    transitions.push('delivered');

    expect(availableTransitions('new')).toEqual(['confirmed', 'cancelled']);
  });
});

describe('nextStatus', () => {
  it('ведёт по рабочей последовательности', () => {
    expect(nextStatus('new')).toBe('confirmed');
    expect(nextStatus('confirmed')).toBe('in_progress');
    expect(nextStatus('in_progress')).toBe('ready');
    expect(nextStatus('ready')).toBe('delivered');
  });

  it('не предлагает следующий шаг для завершённых заказов', () => {
    expect(nextStatus('delivered')).toBeNull();
    expect(nextStatus('cancelled')).toBeNull();
  });

  it('совпадает с первым рабочим переходом в матрице', () => {
    // Главная кнопка карточки и кнопки выбора не должны расходиться.
    for (const status of ORDER_STATUS_FLOW) {
      const next = nextStatus(status);
      const transitions = availableTransitions(status);

      if (next === null) {
        expect(transitions).toEqual([]);
      } else {
        expect(transitions).toContain(next);
      }
    }
  });
});

describe('терминальные состояния', () => {
  it('выданный и отменённый заказы завершены', () => {
    for (const status of TERMINAL) {
      expect({ status, terminal: isTerminalStatus(status) }).toEqual({ status, terminal: true });
      expect({ status, active: isActiveStatus(status) }).toEqual({ status, active: false });
    }
  });

  it('остальные состояния активны', () => {
    const active = ORDER_STATUSES.filter((status) => !TERMINAL.includes(status));

    for (const status of active) {
      expect({ status, active: isActiveStatus(status) }).toEqual({ status, active: true });
      expect({ status, terminal: isTerminalStatus(status) }).toEqual({ status, terminal: false });
    }
  });

  it('у завершённых заказов нет ни одного перехода', () => {
    for (const status of TERMINAL) {
      expect({ status, transitions: availableTransitions(status).length }).toEqual({
        status,
        transitions: 0,
      });
    }
  });
});

describe('isOrderStatus', () => {
  it('принимает все известные статусы', () => {
    for (const status of ORDER_STATUSES) {
      expect(isOrderStatus(status)).toBe(true);
    }
  });

  it('отвергает неизвестные значения', () => {
    // Значение приходит из базы и из бандла при обновлении приложения:
    // неизвестный статус должен быть пойман, а не нарисован как пустой.
    expect(isOrderStatus('archived')).toBe(false);
    expect(isOrderStatus('')).toBe(false);
    expect(isOrderStatus(undefined)).toBe(false);
    expect(isOrderStatus(null)).toBe(false);
    expect(isOrderStatus(42)).toBe(false);
  });
});

describe('checkTransition', () => {
  it('разрешает шаг вперёд без предупреждений', () => {
    expect(checkTransition('new', 'confirmed')).toEqual({ allowed: true });
  });

  it('запрещает недопустимый переход и объясняет причину', () => {
    const check = checkTransition('new', 'delivered');

    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('Новый');
    expect(check.reason).toContain('Выдан');
  });

  it('запрещает переход в то же состояние', () => {
    const check = checkTransition('ready', 'ready');

    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('уже в статусе');
  });

  it('предупреждает о выдаче неоплаченного заказа, но не запрещает', () => {
    // Жизнь бывает разной: кондитер знает свои договорённости с клиентом,
    // и запрет заставил бы его обходить приложение.
    const check = checkTransition('ready', 'delivered', { remainingKopecks: 150000 });

    expect(check.allowed).toBe(true);
    // Ожидаемая сумма берётся из форматтера, а не из литерала: иначе тест
    // зафиксирует конкретный разделитель разрядов и сломается при смене формата.
    expect(check.warning).toContain(formatKopecks(150000));
    expect(check.warning).toContain('остаток');
  });

  it('не предупреждает, если заказ оплачен полностью', () => {
    expect(checkTransition('ready', 'delivered', { remainingKopecks: 0 })).toEqual({
      allowed: true,
    });
  });

  it('предупреждает об отмене оплаченного заказа', () => {
    const check = checkTransition('confirmed', 'cancelled', { paidKopecks: 500000 });

    expect(check.allowed).toBe(true);
    expect(check.warning).toContain(formatKopecks(500000));
    expect(check.warning).toContain('вернуть');
  });

  it('не предупреждает об отмене неоплаченного заказа', () => {
    expect(checkTransition('confirmed', 'cancelled', { paidKopecks: 0 })).toEqual({
      allowed: true,
    });
  });

  it('работает без данных о балансе', () => {
    // Пока расчёт баланса не подключён, переходы должны работать:
    // лучше без предупреждения, чем с неверным.
    expect(checkTransition('new', 'confirmed', {})).toEqual({ allowed: true });
    expect(checkTransition('ready', 'delivered', {})).toEqual({ allowed: true });
  });

  it('не предупреждает, если предупреждать не о чем', () => {
    const check = checkTransition('new', 'cancelled', { paidKopecks: 0, remainingKopecks: 0 });

    expect(check).toEqual({ allowed: true });
  });
});

describe('assertTransitionAllowed', () => {
  it('пропускает допустимый переход', () => {
    expect(() => assertTransitionAllowed('new', 'confirmed')).not.toThrow();
  });

  it('бросает ошибку на недопустимом переходе', () => {
    // Правило должно работать на уровне данных, а не только в интерфейсе:
    // экран можно обойти, репозиторий — нет.
    expect(() => assertTransitionAllowed('new', 'delivered')).toThrow('нельзя перейти');
  });

  it('бросает ошибку на переходе в то же состояние', () => {
    expect(() => assertTransitionAllowed('delivered', 'delivered')).toThrow('уже в статусе');
  });

  it('не мешает переходам с предупреждением', () => {
    expect(() =>
      assertTransitionAllowed('ready', 'delivered', { remainingKopecks: 100 }),
    ).not.toThrow();
  });
});

describe('связь с балансом', () => {
  it('строит контекст перехода из баланса заказа', () => {
    // Экран передаёт результат расчёта баланса, а не выковыривает поля вручную:
    // иначе предупреждение и карточка заказа могли бы разойтись в числах.
    const context = transitionContextFromBalance({ paid: 300_000, due: 700_000 });

    expect(context).toEqual({ paidKopecks: 300_000, remainingKopecks: 700_000 });
  });

  it('предупреждает о выдаче неоплаченного заказа по данным баланса', () => {
    const context = transitionContextFromBalance({ paid: 500_000, due: 500_000 });
    const check = checkTransition('ready', 'delivered', context);

    expect(check.allowed).toBe(true);
    expect(check.warning).toContain(formatKopecks(500_000));
  });

  it('не предупреждает, когда баланс закрыт', () => {
    const context = transitionContextFromBalance({ paid: 1_000_000, due: 0 });

    expect(checkTransition('ready', 'delivered', context)).toEqual({ allowed: true });
  });

  it('предупреждает об отмене оплаченного заказа по данным баланса', () => {
    const context = transitionContextFromBalance({ paid: 400_000, due: 600_000 });
    const check = checkTransition('confirmed', 'cancelled', context);

    expect(check.allowed).toBe(true);
    expect(check.warning).toContain('вернуть');
  });

  it('переход без предупреждений не получает лишнего поля', () => {
    // Экран различает «разрешено молча» и «разрешено с предупреждением»
    // по наличию поля, поэтому пустое предупреждение недопустимо.
    const check = checkTransition(
      'new',
      'confirmed',
      transitionContextFromBalance({ paid: 0, due: 0 }),
    );

    expect(check.warning).toBeUndefined();
  });
});

describe('формат значений статусов', () => {
  it('записаны в нижнем регистре латиницей, без пробелов и дефисов', () => {
    // Это значения в базе, а не подписи: перевод строки в интерфейсе делает
    // `ORDER_STATUS_LABELS`. Кириллица усложнила бы поиск и сравнение при
    // отладке, а дефис требует экранирования в некоторых контекстах SQL.
    // Подчёркивание допустимо и уже используется в `in_progress`.
    for (const status of ORDER_STATUSES) {
      expect(status).toBe(status.toLowerCase());
      expect(status).not.toContain(' ');
      expect(status).not.toContain('-');
      expect(status).toMatch(/^[a-z_]+$/);
    }
  });

  it('не начинается и не заканчивается подчёркиванием', () => {
    // Такой статус выглядел бы как опечатка и путался бы при чтении кода.
    for (const status of ORDER_STATUSES) {
      expect(status.startsWith('_')).toBe(false);
      expect(status.endsWith('_')).toBe(false);
    }
  });
});

describe('простой режим статусов', () => {
  it('видимый набор — три статуса рабочего цикла кондитера', () => {
    expect(SIMPLE_VISIBLE_STATUSES).toEqual(['in_progress', 'delivered', 'cancelled']);
    expect(SIMPLE_VISIBLE_STATUSES).toHaveLength(3);
  });

  it('маппит сохранённые значения на видимые и не трогает терминальные', () => {
    // Показ не является записью: значения в базе остаются прежними.
    expect(toSimpleStatus('new')).toBe('in_progress');
    expect(toSimpleStatus('confirmed')).toBe('in_progress');
    expect(toSimpleStatus('ready')).toBe('in_progress');
    expect(toSimpleStatus('in_progress')).toBe('in_progress');
    expect(toSimpleStatus('delivered')).toBe('delivered');
    expect(toSimpleStatus('cancelled')).toBe('cancelled');
  });

  it('распознаёт видимые и скрытые статусы', () => {
    for (const status of SIMPLE_VISIBLE_STATUSES) {
      expect(isSimpleVisibleStatus(status)).toBe(true);
    }
    for (const status of ['new', 'confirmed', 'ready'] as const) {
      expect(isSimpleVisibleStatus(status)).toBe(false);
    }
  });

  it('«В работе» выдаётся и отменяется напрямую; терминальные пусты', () => {
    // Шага «Готов» в простом режиме нет: из работы заказ выдаётся сразу.
    expect(simpleTransitions('in_progress')).toEqual(['delivered', 'cancelled']);
    expect(simplePrimaryTransition('in_progress')).toBe('delivered');
    expect(simpleTransitions('delivered')).toEqual([]);
    expect(simpleTransitions('cancelled')).toEqual([]);
    expect(simplePrimaryTransition('delivered')).toBeNull();
    expect(simplePrimaryTransition('cancelled')).toBeNull();
  });

  it('обслуживает сохранённые new/confirmed/ready без потери шага цикла', () => {
    // Старый заказ можно довести до работы: шаг открыт, значение не потеряно.
    expect(simpleTransitions('new')).toEqual(['confirmed', 'delivered', 'cancelled']);
    expect(simpleTransitions('confirmed')).toEqual(['in_progress', 'delivered', 'cancelled']);
    expect(simpleTransitions('ready')).toEqual(['delivered', 'cancelled']);
    expect(simplePrimaryTransition('new')).toBe('confirmed');
    expect(simplePrimaryTransition('ready')).toBe('delivered');
  });

  it('разрешает и не бросает на выдаче из работы', () => {
    expect(checkSimpleTransition('in_progress', 'delivered')).toEqual({ allowed: true });
    expect(checkSimpleTransition('in_progress', 'cancelled')).toEqual({ allowed: true });
    expect(() => assertSimpleTransitionAllowed('in_progress', 'delivered')).not.toThrow();
  });

  it('запрещает переход в невидимый статус, в себя и из терминального', () => {
    const toReady = checkSimpleTransition('in_progress', 'ready');
    expect(toReady.allowed).toBe(false);
    expect(toReady.reason).toContain('простом режиме');

    expect(checkSimpleTransition('delivered', 'delivered').allowed).toBe(false);
    expect(checkSimpleTransition('cancelled', 'cancelled').allowed).toBe(false);
    expect(() => assertSimpleTransitionAllowed('delivered', 'in_progress')).toThrow();
  });

  it('сохраняет предупреждения по деньгам из полного домена', () => {
    const delivery = checkSimpleTransition('in_progress', 'delivered', {
      remainingKopecks: 60_000,
    });
    expect(delivery.allowed).toBe(true);
    expect(delivery.warning).toContain(formatKopecks(60_000));

    const cancel = checkSimpleTransition('in_progress', 'cancelled', { paidKopecks: 40_000 });
    expect(cancel.allowed).toBe(true);
    expect(cancel.warning).toContain('вернуть');
  });

  it('не расширяет полный автомат: значения и переходы прежние', () => {
    // Слой политики не меняет матрицу: перепрыгнуть `ready` в доменном автомате
    // по-прежнему нельзя, а добавляет шаг только простой режим.
    expect(canTransition('in_progress', 'delivered')).toBe(false);
    expect(ORDER_STATUS_TRANSITIONS.in_progress).toEqual(['ready', 'cancelled']);
    expect(ORDER_STATUSES).toHaveLength(6);
  });
});

describe('политика редактирования заказа (правка №1, правка №6)', () => {
  /** Все поля невыданного заказа в детерминированном порядке §3. */
  const ALL: OrderEditField[] = [
    'due',
    'reason',
    'note',
    'delivery',
    'items',
    'discount',
    'reminders',
  ];

  it('невыданные статусы дают все семь полей, включая reminders', () => {
    for (const status of ['new', 'confirmed', 'in_progress', 'ready'] as const) {
      const policy = orderEditPolicy(status);
      expect({ status, fields: policy.fields }).toEqual({ status, fields: ALL });
      expect(policy.editable).toBe(true);
      expect(policy.reason).toBeUndefined();
      expect(canEditField(policy, 'reminders')).toBe(true);
    }
  });

  it('«Выдан» открывает только повод и заметку (reminders скрыт)', () => {
    const policy = orderEditPolicy('delivered');
    expect(policy.fields).toEqual(['reason', 'note']);
    expect(policy.editable).toBe(true);
    expect(canEditField(policy, 'reminders')).toBe(false);
  });

  it('«Отменён» скрывает reminders', () => {
    expect(canEditField(orderEditPolicy('cancelled'), 'reminders')).toBe(false);
  });

  it('«Отменён» закрыт и объясняет причину', () => {
    const policy = orderEditPolicy('cancelled');
    expect(policy.fields).toEqual([]);
    expect(policy.editable).toBe(false);
    expect(policy.reason).toBeTruthy();
  });

  it('canEditField согласован с полями политики', () => {
    const policy = orderEditPolicy('delivered');
    expect(canEditField(policy, 'reason')).toBe(true);
    expect(canEditField(policy, 'note')).toBe(true);
    for (const field of ['due', 'delivery', 'items', 'discount'] as const) {
      expect({ field, allowed: canEditField(policy, field) }).toEqual({ field, allowed: false });
    }
    // То, что в `fields`, разрешено; остальное — нет, для каждого статуса.
    for (const status of ORDER_STATUSES) {
      const current = orderEditPolicy(status);
      for (const field of ALL) {
        expect({ status, field, allowed: canEditField(current, field) }).toEqual({
          status,
          field,
          allowed: current.fields.includes(field),
        });
      }
    }
  });

  it('isOrderEditable согласован с editable', () => {
    for (const status of ORDER_STATUSES) {
      expect({ status, editable: isOrderEditable(status) }).toEqual({
        status,
        editable: orderEditPolicy(status).editable,
      });
    }
    expect(isOrderEditable('in_progress')).toBe(true);
    expect(isOrderEditable('delivered')).toBe(true);
    expect(isOrderEditable('cancelled')).toBe(false);
  });

  it('политика не мутирует доменный автомат', () => {
    // Правило редактирования — отдельный слой: значения и переходы статусов те же.
    const transitionsBefore = JSON.parse(JSON.stringify(ORDER_STATUS_TRANSITIONS));
    const statusesBefore = [...ORDER_STATUSES];

    for (const status of ORDER_STATUSES) orderEditPolicy(status);

    expect(ORDER_STATUSES).toEqual(statusesBefore);
    expect(ORDER_STATUS_TRANSITIONS).toEqual(transitionsBefore);
    expect(canTransition('in_progress', 'delivered')).toBe(false);
  });
});

describe('правка №29 EDIT-29: группа статуса для видимости в календаре', () => {
  it('выводит активные, выданные и отменённые группы из домена', () => {
    expect(calendarStatusGroup('new')).toBe('active');
    expect(calendarStatusGroup('confirmed')).toBe('active');
    expect(calendarStatusGroup('in_progress')).toBe('active');
    expect(calendarStatusGroup('ready')).toBe('active');
    expect(calendarStatusGroup('delivered')).toBe('delivered');
    expect(calendarStatusGroup('cancelled')).toBe('cancelled');
  });

  it('согласован с isActiveStatus/isTerminalStatus для всех статусов', () => {
    for (const status of ORDER_STATUSES) {
      // Единственная группа без терминальности — активная.
      expect({ status, active: calendarStatusGroup(status) === 'active' }).toEqual({
        status,
        active: isActiveStatus(status),
      });
      // Выданный и отменённый — терминальны и разведены по группам.
      expect({ status, terminal: calendarStatusGroup(status) !== 'active' }).toEqual({
        status,
        terminal: isTerminalStatus(status),
      });
    }
    // Второго словаря статусов нет: групп ровно три, и они из домена.
    expect(new Set(ORDER_STATUSES.map((status) => calendarStatusGroup(status)))).toEqual(
      new Set(['active', 'delivered', 'cancelled']),
    );
  });
});

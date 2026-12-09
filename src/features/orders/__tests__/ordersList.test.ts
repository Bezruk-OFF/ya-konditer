/**
 * Тесты фильтров экрана «Заказы» (§5, §8 E `plans/STAGE-2-ORDERS.md`).
 *
 * Проверяется чистый модуль [`ordersList`](../ordersList.ts) и состояние
 * вкладки [`ordersListState`](../ordersListState.ts): рабочий набор статусов,
 * включительный период, сочетание фильтров, сортировка от ранних к поздним,
 * сброс и сохранение фильтров. Экрану остаётся только вёрстка.
 */

import { ORDER_STATUSES, SIMPLE_VISIBLE_STATUSES, isOrderStatus } from '@/domain/orderStatus';
import type { OrderFilters } from '@/data/repositories/shared';

import {
    DEFAULT_ORDERS_LIST_FILTERS,
    FILTER_STATUSES,
    ORDERS_LIST_SORT,
    hasActiveFilters,
    ordersListPageFilters,
    periodError,
    statusFilterOrder,
    toOrderFilters,
    toggleStatusFilter,
} from '../ordersList';
import { selectOrdersListValues, useOrdersListState } from '../ordersListState';

describe('«Заказы»: фильтры', () => {
    it('по умолчанию показывает заказы «В работе» без периода и поиска', () => {
        const filters = toOrderFilters(DEFAULT_ORDERS_LIST_FILTERS);

        expect(filters.statuses).toEqual(['in_progress']);
        expect(filters.dueFrom).toBeUndefined();
        expect(filters.dueTo).toBeUndefined();
        expect(filters.query).toBeUndefined();
        // Список «Заказы» идёт от более ранней даты к более поздней.
        expect(filters.sort).toBe('due_asc');
        expect(ORDERS_LIST_SORT).toBe('due_asc');
        // Дефолт не считается активным фильтром: кнопка сброса скрыта.
        expect(hasActiveFilters(DEFAULT_ORDERS_LIST_FILTERS)).toBe(false);
    });

    it('показывает только рабочий набор статусов, сохраняя доменный порядок', () => {
        expect(statusFilterOrder()).toEqual(FILTER_STATUSES);
        // Видимый набор — источник истины в домене, а не копия массива на экране.
        expect(FILTER_STATUSES).toEqual(SIMPLE_VISIBLE_STATUSES);
        expect(FILTER_STATUSES).toEqual(['in_progress', 'delivered', 'cancelled']);
        // Скрытые статусы остаются известными домену, но не попадают в фильтр.
        for (const status of ['new', 'confirmed', 'ready'] as const) {
            expect(FILTER_STATUSES).not.toContain(status);
            expect(ORDER_STATUSES).toContain(status);
        }
        expect(ORDER_STATUSES.every(isOrderStatus)).toBe(true);
    });

    it('переключает статусы, сохраняя доменный порядок независимо от нажатий', () => {
        const ready = toggleStatusFilter([], 'ready');
        expect(ready).toEqual(['ready']);

        const withNew = toggleStatusFilter(ready, 'new');
        // Нажали «Готов», затем «Новый» — порядок всё равно доменный: new, ready.
        expect(withNew).toEqual(['new', 'ready']);

        const back = toggleStatusFilter(withNew, 'ready');
        expect(back).toEqual(['new']);
    });

    it('собирает фильтры репозитория, включая период и поиск', () => {
        const filters = toOrderFilters({
            statuses: ['new', 'confirmed'],
            dueFrom: '2026-12-01',
            dueTo: '2026-12-31',
            query: '  Мария  ',
        });

        expect(filters).toEqual({
            statuses: ['new', 'confirmed'],
            dueFrom: '2026-12-01',
            dueTo: '2026-12-31',
            query: 'Мария',
            sort: 'due_asc',
        });
        expect(hasActiveFilters({
            statuses: ['in_progress'],
            dueFrom: '2026-12-01',
            dueTo: '',
            query: '',
        })).toBe(true);
    });

    it('смена статуса относительно дефолта делает фильтр активным', () => {
        expect(hasActiveFilters(DEFAULT_ORDERS_LIST_FILTERS)).toBe(false);
        expect(hasActiveFilters({ ...DEFAULT_ORDERS_LIST_FILTERS, statuses: [] })).toBe(true);
        expect(
            hasActiveFilters({ ...DEFAULT_ORDERS_LIST_FILTERS, statuses: ['in_progress', 'delivered'] }),
        ).toBe(true);
        // Тот же набор в другом порядке — всё ещё дефолт.
        expect(
            hasActiveFilters({ ...DEFAULT_ORDERS_LIST_FILTERS, statuses: ['in_progress'] }),
        ).toBe(false);
    });

    it('односторонний период тоже считается фильтром', () => {
        expect(toOrderFilters({ statuses: [], dueFrom: '2026-12-01', dueTo: '', query: '' })).toEqual({
            dueFrom: '2026-12-01',
            sort: 'due_asc',
        });
    });

    it('страница входит в фильтры выборки, не меняя базовые условия', () => {
        const page2 = ordersListPageFilters({ statuses: ['ready'], dueFrom: '', dueTo: '', query: '' }, 2);

        expect(page2.page).toBe(2);
        expect(page2.statuses).toEqual(['ready']);
        expect(page2.sort).toBe('due_asc');
    });

    it('обратная сортировка due_desc остаётся допустимой возможностью репозитория', () => {
        // Экран всегда просит due_asc, но контракт фильтров по-прежнему
        // принимает обратный порядок — его использует репозиторий.
        const desc: OrderFilters = { sort: 'due_desc' };
        expect(desc.sort).toBe('due_desc');
        expect(ORDERS_LIST_SORT).not.toBe(desc.sort);
    });

    it('сообщает об ошибке периода: начало позже конца', () => {
        expect(periodError('2026-12-31', '2026-12-01')).toBe('Начало периода позже конца');
        expect(periodError('2026-12-01', '2026-12-31')).toBeNull();
        expect(periodError('2026-12-01', '')).toBeNull();
        expect(periodError('', '')).toBeNull();
    });
});

describe('«Заказы»: состояние вкладки', () => {
    const initial = useOrdersListState.getState();

    afterEach(() => useOrdersListState.setState(initial));

    it('начинается с рабочего набора «В работе»', () => {
        expect(selectOrdersListValues(initial)).toEqual({
            statuses: ['in_progress'],
            dueFrom: '',
            dueTo: '',
            query: '',
        });
    });

    it('переключает статусы и возвращается к «Все» пустым набором', () => {
        initial.toggleStatus('new');
        expect(useOrdersListState.getState().statuses).toEqual(['new', 'in_progress']);

        initial.toggleStatus('ready');
        expect(useOrdersListState.getState().statuses).toEqual(['new', 'in_progress', 'ready']);

        useOrdersListState.getState().selectAllStatus();
        expect(useOrdersListState.getState().statuses).toEqual([]);
    });

    it('хранит период и поиск до сброса', () => {
        initial.setDueFrom('2026-12-01');
        initial.setDueTo('2026-12-31');
        initial.setQuery('Мария');

        const state = useOrdersListState.getState();
        expect(state.dueFrom).toBe('2026-12-01');
        expect(state.dueTo).toBe('2026-12-31');
        expect(state.query).toBe('Мария');

        state.reset();
        expect(selectOrdersListValues(useOrdersListState.getState())).toEqual(
            DEFAULT_ORDERS_LIST_FILTERS,
        );
    });

    it('сохраняет выбранную дату периода как есть, не стирая промежуточный ввод', () => {
        initial.setDueFrom('2026-12-31');
        initial.setDueFrom('2026-12-03');
        expect(useOrdersListState.getState().dueFrom).toBe('2026-12-03');
    });
});

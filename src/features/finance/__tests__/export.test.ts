/**
 * Тесты чистых функций экспорта (этап 5, фаза 5.5, §8 `plans/STAGE-5-FINANCE.md`).
 *
 * Стенд — без React, БД и файловой системы: проверяются формат CSV (заголовок,
 * разделитель `;`, BOM, экранирование, суммы) и состав JSON-бэкапа (все таблицы,
 * включая `expenses`; снимки заказов как есть; стабильный порядок).
 */

import {
  BACKUP_FORMAT,
  BACKUP_TABLE_NAMES,
  CSV_BOM,
  CSV_DELIMITER,
  ORDERS_CSV_HEADER,
  buildBackupJson,
  buildOrdersCsv,
  escapeCsvField,
  formatKopecksForCsv,
  type OrderExportRow,
} from '../export';

/** Строка заказа с разумными значениями по умолчанию. */
function orderRow(overrides: Partial<OrderExportRow> & { id: string }): OrderExportRow {
  return {
    clientName: 'Мария',
    dueDate: '2026-12-05',
    status: 'in_progress',
    items: [{ name: 'Торт', qty: 2 }],
    deliveryCost: 0,
    totalAmount: 100_000,
    paid: 30_000,
    due: 70_000,
    ...overrides,
  };
}

/** Разбивает CSV на строки без завершающего перевода строки. */
function csvLines(csv: string): string[] {
  const body = csv.startsWith(CSV_BOM) ? csv.slice(CSV_BOM.length) : csv;
  return body.replace(/\r\n$/, '').split('\r\n');
}

describe('formatKopecksForCsv', () => {
  it('пишет рубли с запятой и двумя знаками после неё', () => {
    expect(formatKopecksForCsv(125_000)).toBe('1250,00');
    expect(formatKopecksForCsv(125_050)).toBe('1250,50');
    expect(formatKopecksForCsv(5)).toBe('0,05');
  });

  it('не разделяет разряды: столбец должен оставаться числовым для Excel', () => {
    expect(formatKopecksForCsv(1_000_000)).toBe('10000,00');
  });

  it('сохраняет знак для отрицательных сумм и считает мусор нулём', () => {
    expect(formatKopecksForCsv(-12_345)).toBe('-123,45');
    // Некорректная сумма на границе сворачивается к нулю, а не печатает «NaN».
    expect(formatKopecksForCsv(Number.NaN)).toBe('0,00');
  });
});

describe('escapeCsvField', () => {
  it('не трогает простое поле', () => {
    expect(escapeCsvField('Торт')).toBe('Торт');
  });

  it('экранирует разделитель, кавычки и переводы строк', () => {
    expect(escapeCsvField('Торт; большой')).toBe('"Торт; большой"');
    expect(escapeCsvField('Торт "Наполеон"')).toBe('"Торт ""Наполеон"""');
    expect(escapeCsvField('строка1\nстрока2')).toBe('"строка1\nстрока2"');
    expect(escapeCsvField('строка1\r\nстрока2')).toBe('"строка1\r\nстрока2"');
  });

  it('пустое поле остаётся пустым', () => {
    expect(escapeCsvField('')).toBe('');
  });
});

describe('buildOrdersCsv', () => {
  it('начинается с BOM и заголовка с русскими подписями через `;`', () => {
    const csv = buildOrdersCsv([]);

    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csvLines(csv)[0]).toBe(ORDERS_CSV_HEADER.join(CSV_DELIMITER));
    expect(ORDERS_CSV_HEADER.join(CSV_DELIMITER)).toBe(
      'Заказ;Клиент;Срок;Статус;Изделия;Доставка;Итог;Оплачено;Остаток',
    );
  });

  it('пустой список даёт файл с одним заголовком', () => {
    expect(csvLines(buildOrdersCsv([]))).toHaveLength(1);
  });

  it('пишет строку на каждый заказ в стабильном порядке по сроку и ID', () => {
    const csv = buildOrdersCsv([
      orderRow({ id: 'b', dueDate: '2026-12-10' }),
      orderRow({ id: 'a', dueDate: '2026-12-01' }),
      orderRow({ id: 'c', dueDate: '2026-12-01' }),
    ]);
    const lines = csvLines(csv);

    expect(lines).toHaveLength(4);
    // Срок 2026-12-01 у `a` и `c`: при равных сроках порядок задаёт ID.
    expect(lines[1]?.split(CSV_DELIMITER)[0]).toBe('a');
    expect(lines[2]?.split(CSV_DELIMITER)[0]).toBe('c');
    expect(lines[3]?.split(CSV_DELIMITER)[0]).toBe('b');
  });

  it('раскладывает суммы по колонкам без искажений', () => {
    const csv = buildOrdersCsv([
      orderRow({
        id: 'o1',
        items: [{ name: 'Торт', qty: 2 }],
        deliveryCost: 30_000,
        totalAmount: 130_000,
        paid: 50_000,
        due: 80_000,
      }),
    ]);
    const cells = csvLines(csv)[1]?.split(CSV_DELIMITER) ?? [];

    expect(cells[0]).toBe('o1');
    expect(cells[1]).toBe('Мария');
    expect(cells[2]).toBe('2026-12-05');
    expect(cells[3]).toBe('В работе');
    expect(cells[4]).toBe('Торт ×2');
    expect(cells[5]).toBe('300,00');
    expect(cells[6]).toBe('1300,00');
    expect(cells[7]).toBe('500,00');
    expect(cells[8]).toBe('800,00');
  });

  it('экранирует клиента с разделителем и перечисляет несколько изделий', () => {
    const csv = buildOrdersCsv([
      orderRow({
        id: 'o2',
        clientName: 'ООО "Сладкое"; филиал',
        items: [
          { name: 'Торт', qty: 1 },
          { name: 'Макарон', qty: 12 },
        ],
      }),
    ]);
    const line = csvLines(csv)[1] ?? '';

    expect(line).toContain('"ООО ""Сладкое""; филиал"');
    expect(line).toContain('Торт ×1, Макарон ×12');
  });

  it('рвёт строку корректно: число строк равно числу заказов плюс заголовок', () => {
    const rows = [
      orderRow({ id: 'a', dueDate: '2026-12-01' }),
      orderRow({ id: 'b', dueDate: '2026-12-02' }),
      orderRow({ id: 'c', dueDate: '2026-12-03' }),
    ];

    expect(csvLines(buildOrdersCsv(rows))).toHaveLength(rows.length + 1);
  });

  it('детерминирован: одинаковый вход даёт одинаковый файл', () => {
    const rows = [orderRow({ id: 'a' }), orderRow({ id: 'b', dueDate: '2026-12-02' })];
    expect(buildOrdersCsv(rows)).toBe(buildOrdersCsv(rows));
  });
});

describe('buildBackupJson', () => {
  it('содержит все таблицы схемы, включая expenses', () => {
    const parsed = JSON.parse(buildBackupJson({ tables: {} })) as {
      tables: Record<string, unknown[]>;
    };
    const names = Object.keys(parsed.tables);

    expect(names).toEqual([...BACKUP_TABLE_NAMES]);
    expect(names).toContain('expenses');
    expect(names).toContain('orders');
    expect(names).toContain('order_items');
  });

  it('таблицы без данных идут пустыми массивами, а не пропускаются', () => {
    const parsed = JSON.parse(buildBackupJson({ tables: {} })) as {
      tables: Record<string, unknown[]>;
    };

    for (const name of BACKUP_TABLE_NAMES) {
      expect(Array.isArray(parsed.tables[name])).toBe(true);
      expect(parsed.tables[name]).toHaveLength(0);
    }
  });

  it('сохраняет строки, включая расходы и снимки заказов, как есть', () => {
    const expense = { id: 'e1', date: '2026-12-05', category: 'packaging', amount: 10_000 };
    const order = { id: 'o1', cost_snapshot: 40_000, total_amount: 100_000 };

    const parsed = JSON.parse(
      buildBackupJson({
        tables: { expenses: [expense], orders: [order] },
      }),
    ) as { tables: Record<string, unknown[]> };

    expect(parsed.tables['expenses']).toEqual([expense]);
    // Снимок себестоимости переносится без пересчёта (§1.2).
    expect(parsed.tables['orders']).toEqual([order]);
  });

  it('пишет формат, версию и момент выгрузки', () => {
    const parsed = JSON.parse(
      buildBackupJson({ tables: {} }, { exportedAt: '2026-12-15T00:00:00.000Z', version: 1 }),
    ) as { format: string; version: number; exportedAt: string };

    expect(parsed.format).toBe(BACKUP_FORMAT);
    expect(parsed.version).toBe(1);
    expect(parsed.exportedAt).toBe('2026-12-15T00:00:00.000Z');
  });

  it('стабильный порядок таблиц не зависит от порядка переданных данных', () => {
    const first = buildBackupJson(
      { tables: { orders: [{ id: 'o1' }], expenses: [{ id: 'e1' }] } },
      { exportedAt: '2026-12-15T00:00:00.000Z' },
    );
    const second = buildBackupJson(
      { tables: { expenses: [{ id: 'e1' }], orders: [{ id: 'o1' }] } },
      { exportedAt: '2026-12-15T00:00:00.000Z' },
    );

    expect(first).toBe(second);
  });
});

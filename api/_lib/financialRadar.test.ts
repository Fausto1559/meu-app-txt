import { describe, expect, it, vi } from 'vitest';
import { detectFinancialLeaks, fetchAllRows, handleFinancialRadarAction, handleFinancialRadarRead, mapLegacyCashbookRecords } from './financialRadar';

function localToday(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function shiftDay(day: string, offset: number): string {
  const value = new Date(day + 'T12:00:00-03:00');
  value.setDate(value.getDate() + offset);
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(value);
}
function byCategory(rows: any[], category: string) {
  const row = rows.find((item) => item.category === category);
  if (!row) throw new Error('Detector not returned: ' + category);
  return row;
}


describe('legacy cashbook adapter for the P.E.R. Radar', () => {
  it('maps only real receivables and expenses while keeping confirmed and pending balances distinct', () => {
    const mapped = mapLegacyCashbookRecords([
      { id: 'sale-demo', type: 'vendas', status: 'confirmado', grossAmount: 999, isDemo: true },
      { id: 'receive-demo', type: 'receber', status: 'pendente', grossAmount: 888, isDemo: true },
      { id: 'receive-pending', type: 'receber', title: 'Pix a receber', entityName: 'Cliente A', grossAmount: 150, feeAmount: 2.5, netAmount: 147.5, date: '2026-12-16', time: '10:30', paymentMethod: 'pix', status: 'pendente', isDemo: false },
      { id: 'receive-paid', type: 'receber', title: 'Venda recebida', grossAmount: 200, feeAmount: 4, netAmount: 196, date: '2026-12-15', time: '09:15', paymentMethod: 'credito_vista', status: 'confirmado' },
      { id: 'expense-open', type: 'pagar', title: 'Aluguel', entityName: 'Imobiliária', grossAmount: 800, feeAmount: 0, netAmount: 800, date: '2026-12-10', time: '08:00', paymentMethod: 'transferencia', status: 'atrasado' },
      { id: 'expense-paid', type: 'pagar', title: 'Internet', grossAmount: 100, feeAmount: 0, netAmount: 100, date: '2026-12-11', time: '08:00', paymentMethod: 'pix', status: 'confirmado' },
      { id: 'invalid-net', type: 'receber', grossAmount: 100, feeAmount: 10, netAmount: 95, date: '2026-12-16', status: 'pendente' },
    ]);

    expect(mapped.receivables).toHaveLength(2);
    expect(mapped.receivables[0]).toMatchObject({ id: 'legacy-cashbook:receive-pending', status: 'open', amount_due: 150, balance: { open_balance: 150, confirmed_gross_received: 0 } });
    expect(mapped.receivables[1]).toMatchObject({ id: 'legacy-cashbook:receive-paid', status: 'settled', balance: { open_balance: 0, confirmed_gross_received: 200, confirmed_net_received: 196 } });
    expect(mapped.payments).toHaveLength(1);
    expect(mapped.expenses).toHaveLength(2);
    expect(mapped.expenses[0]).toMatchObject({ id: 'legacy-cashbook:expense-open', status: 'open', balance: { open_balance: 800, confirmed_paid: 0 } });
    expect(mapped.expenses[1]).toMatchObject({ id: 'legacy-cashbook:expense-paid', status: 'paid', balance: { open_balance: 0, confirmed_paid: 100 } });
    expect(mapped.expensePayments).toHaveLength(1);
    expect(mapped.receivables.every((row) => row.legacy_cashbook)).toBe(true);
  });

  it('returns an empty safe result for non-arrays and ignores malformed, demo and unsupported sales rows', () => {
    expect(mapLegacyCashbookRecords(null).receivables).toHaveLength(0);
    const mapped = mapLegacyCashbookRecords([
      { id: 'demo', type: 'pagar', status: 'confirmado', grossAmount: 100, isDemo: true },
      { id: 'sale', type: 'vendas', status: 'confirmado', grossAmount: 100 },
      { id: 'bad-date', type: 'receber', status: 'pendente', grossAmount: 100, date: '16/12/2026' },
      { id: 'bad-method', type: 'receber', status: 'pendente', grossAmount: 100, feeAmount: 120, date: '2026-12-16' },
    ]);
    expect(mapped.receivables).toHaveLength(0);
    expect(mapped.expenses).toHaveLength(0);
  });
});


describe('P.E.R. seven financial detectors', () => {
  it('detects seven review signals from real account records without claiming recovered money', () => {
    const today = localToday();
    const recent = shiftDay(today, -4);
    const detectors = detectFinancialLeaks({
      receivables: [
        { id: 'overdue-1', status: 'open', due_date: shiftDay(today, -1), amount_due: 100 },
      ],
      balances: [
        { receivable_id: 'overdue-1', open_balance: 75 },
      ],
      payments: [
        { id: 'card-1', status: 'confirmed', payment_method: 'credito_vista', fee_withheld: 45.90 },
      ],
      cardStatementOperations: [
        { id: 'card-over', comparison_status: 'overcharged', fee_difference: 5 },
        { id: 'card-normal', comparison_status: 'within_contract', fee_difference: 0 },
        { id: 'card-under', comparison_status: 'below_contract', fee_difference: -2 },
        { id: 'card-no-contract', comparison_status: 'contract_missing', fee_difference: null },
      ],
      adjustments: [
        { id: 'discount-1', status: 'confirmed', adjustment_type: 'discount', amount: 20 },
      ],
      expenses: [
        { id: 'tariff-1', status: 'open', category: 'Tarifas bancárias', description: 'Pacote de serviços', supplier_name: 'Banco A', amount: 20, competence_date: recent },
        { id: 'interest-1', status: 'open', category: 'Juros', description: 'Juros rotativo', supplier_name: 'Banco B', amount: 10, competence_date: recent },
        { id: 'repeat-1', status: 'open', category: 'Assinaturas', description: 'Software', supplier_name: 'Fornecedor C', amount: 30, competence_date: recent },
        { id: 'repeat-2', status: 'open', category: 'Assinaturas', description: 'Armazenamento', supplier_name: 'Fornecedor C', amount: 15, competence_date: today },
        { id: 'duplicate-1', status: 'open', category: 'Serviços', description: 'Mensalidade', supplier_name: 'Fornecedor D', amount: 40, competence_date: recent },
        { id: 'duplicate-2', status: 'open', category: 'Serviços', description: 'Mensalidade', supplier_name: 'Fornecedor D', amount: 40, competence_date: today },
        { id: 'disputed-1', status: 'disputed', category: 'Serviços', description: 'Lançamento contestado', supplier_name: 'Fornecedor E', amount: 12, competence_date: recent },
        { id: 'old-tariff', status: 'open', category: 'Tarifa bancária', description: 'Tarifa antiga', supplier_name: 'Banco F', amount: 99, competence_date: shiftDay(today, -120) },
      ],
    });

    expect(detectors).toHaveLength(7);
    expect(byCategory(detectors, 'inadimplencia')).toMatchObject({ status: 'review', count: 1, observedAmount: 75 });
    expect(byCategory(detectors, 'descontos_excessivos')).toMatchObject({ status: 'review', count: 1, observedAmount: 20 });
    expect(byCategory(detectors, 'taxas_cartao')).toMatchObject({ status: 'review', count: 1, observedAmount: 5 });
    expect(byCategory(detectors, 'tarifas_bancarias')).toMatchObject({ status: 'review', count: 1, observedAmount: 20 });
    expect(byCategory(detectors, 'juros_encargos')).toMatchObject({ status: 'review', count: 1, observedAmount: 10 });
    expect(byCategory(detectors, 'gastos_desnecessarios')).toMatchObject({ status: 'review', count: 2, observedAmount: 125 });
    expect(byCategory(detectors, 'desperdicios_financeiros')).toMatchObject({ status: 'review', count: 2, observedAmount: 52 });

    for (const item of detectors) {
      expect(item.evidenceBasis).toBeTruthy();
      expect(item.status).not.toBe('recovered');
      expect(item.items.length).toBeGreaterThan(0);
    }
  });

  it('returns seven no-data results for an empty account', () => {
    const detectors = detectFinancialLeaks({
      receivables: [], balances: [], payments: [], adjustments: [], expenses: [],
    });
    expect(detectors).toHaveLength(7);
    expect(detectors.every((item) => item.status === 'no_data' && item.count === 0 && item.observedAmount === 0)).toBe(true);
  });

  it('does not count canceled expenses, stale expenses or non-confirmed card fees', () => {
    const today = localToday();
    const detectors = detectFinancialLeaks({
      receivables: [],
      balances: [],
      payments: [
        { id: 'card-pending', status: 'reported', payment_method: 'credito_vista', fee_withheld: 50 },
      ],
      adjustments: [],
      expenses: [
        { id: 'cancelled-tariff', status: 'canceled', category: 'Tarifa bancária', supplier_name: 'Banco', amount: 80, competence_date: today },
        { id: 'old-tariff', status: 'open', category: 'Tarifa bancária', supplier_name: 'Banco', amount: 80, competence_date: shiftDay(today, -120) },
      ],
    });
    expect(byCategory(detectors, 'taxas_cartao')).toMatchObject({ status: 'no_data', count: 0, observedAmount: 0 });
    expect(byCategory(detectors, 'tarifas_bancarias')).toMatchObject({ status: 'no_data', count: 0, observedAmount: 0 });
  });
});


function responseMock() {
  const response: any = {
    statusCode: 200,
    payload: undefined,
    status: vi.fn(function (this: any, code: number) { this.statusCode = code; return this; }),
    json: vi.fn(function (this: any, value: unknown) { this.payload = value; return this; }),
  };
  return response;
}

describe('financial Radar API tenant access', () => {
  it('scopes every radar table query to the authenticated user id', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const filters: Array<{ table: string; column: string; value: unknown }> = [];
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn((column: string, value: unknown) => { filters.push({ table, column, value }); return builder; }),
          neq: vi.fn(() => builder),
          order: vi.fn(() => builder),
          limit: vi.fn(() => builder),
          range: vi.fn(async () => ({ data: [], error: null })),
          is: vi.fn(() => builder),
          in: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts'
              ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null }
              : null,
            error: null,
          })),
          then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
            Promise.resolve({ data: [], error: null }).then(resolve, reject),
        };
        return builder;
      }),
    };
    const response = responseMock();

    await handleFinancialRadarRead({ method: 'GET' } as any, response, {
      supabase,
      user: { id: userId },
    });

    expect(response.statusCode).toBe(200);
    expect(response.payload.ok).toBe(true);
    expect(response.payload.detectors).toHaveLength(7);
    const queriedTables = [...new Set(filters.map((filter) => filter.table))];
    expect(queriedTables.length).toBeGreaterThanOrEqual(13);
    for (const table of queriedTables) {
      expect(filters.some((filter) => filter.table === table && filter.column === 'user_id' && filter.value === userId)).toBe(true);
    }
  });

  it('uses the authenticated identity, not a client-supplied user id, for writes', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: { receivable_id: 'receivable-a' }, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const response = responseMock();
    const handled = await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_create_expected_receivable',
      userId: '20000000-0000-4000-8000-000000000002',
      receivableType: 'pix_pending',
      payerLabel: 'Cliente A',
      paymentMethod: 'pix',
      description: 'Pix previsto',
      amountDue: 100,
      feeEstimated: 0,
      dueDate: '2026-12-30',
      idempotencyKey: 'radar-write-key-001',
    });

    expect(handled).toBe(true);
    expect(response.statusCode).toBe(201);
    expect(rpc).toHaveBeenCalledWith('finance_create_nonfiado_receivable', expect.objectContaining({
      p_user_id: userId,
      p_receivable_type: 'pix_pending',
    }));
    expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_user_id', '20000000-0000-4000-8000-000000000002');
  });

  it('blocks financial writes after trial expiration', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: { id: 'must-not-run' }, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? {
              access_status: 'trial',
              trial_ends_at: '2020-01-01T00:00:00.000Z',
              current_subscription_id: null,
            } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const response = responseMock();
    await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_create_expected_receivable',
      receivableType: 'pix_pending',
      payerLabel: 'Cliente',
      paymentMethod: 'pix',
      description: 'Pix previsto',
      amountDue: 100,
      feeEstimated: 0,
      dueDate: '2026-12-30',
      idempotencyKey: 'radar-write-key-002',
    });

    expect(response.statusCode).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('updates a task with a responsible label using only the authenticated identity', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: { action_id: 'action-a', responsible_label: 'Ana' }, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const response = responseMock();
    const handled = await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_update_per_action_with_responsible',
      actionId: 'action-a',
      status: 'in_progress',
      dueAt: '2026-12-15T12:00:00.000Z',
      nextStep: 'Conferir extrato',
      responsibleLabel: 'Ana',
      userId: '20000000-0000-4000-8000-000000000002',
    });

    expect(handled).toBe(true);
    expect(response.statusCode).toBe(200);
    expect(rpc).toHaveBeenCalledWith('finance_update_per_action_with_responsible', expect.objectContaining({
      p_user_id: userId,
      p_action_id: 'action-a',
      p_responsible_label: 'Ana',
    }));
    expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_user_id', '20000000-0000-4000-8000-000000000002');
  });

  it('rejects responsible labels longer than 120 characters before the RPC', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: {}, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const response = responseMock();
    await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_update_per_action_with_responsible',
      actionId: 'action-a',
      status: 'to_do',
      responsibleLabel: 'A'.repeat(121),
    });

    expect(response.statusCode).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });


  it('imports a validated CSV statement and computes file and line hashes server-side', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: { import_id: 'import-a', rows_received: 1, rows_inserted: 1, duplicates_count: 0 }, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const csv = 'Data;Descrição;Valor;Referência\n14/12/2026;PIX cliente;150,00;TX-900';
    const bytes = Buffer.from(csv, 'utf8');
    const response = responseMock();

    await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_import_bank_statement',
      userId: '20000000-0000-4000-8000-000000000002',
      fileName: 'extrato.csv',
      fileSize: bytes.length,
      contentBase64: bytes.toString('base64'),
    });

    expect(response.statusCode, JSON.stringify(response.payload)).toBe(201);
    expect(rpc).toHaveBeenCalledOnce();
    const [rpcName, args] = rpc.mock.calls[0];
    expect(rpcName).toBe('finance_import_bank_statement');
    expect(args.p_user_id).toBe(userId);
    expect(args.p_source_format).toBe('csv');
    expect(args.p_source_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(args.p_lines).toHaveLength(1);
    expect(args.p_lines[0]).toMatchObject({
      transactionDate: '2026-12-14',
      amount: 150,
      direction: 'credit',
      description: 'PIX cliente',
      externalReference: 'TX-900',
    });
    expect(args.p_lines[0].fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(args.p_user_id).not.toBe('20000000-0000-4000-8000-000000000002');
  });

  it('rejects statement files whose declared size does not match their base64 content', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: {}, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const bytes = Buffer.from('Data;Descrição;Valor\n14/12/2026;PIX;10,00', 'utf8');
    const response = responseMock();

    await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_import_bank_statement',
      fileName: 'extrato.csv',
      fileSize: bytes.length + 1,
      contentBase64: bytes.toString('base64'),
    });

    expect(response.statusCode).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects expense reconciliation that declares a gross amount or withheld fee', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: {}, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const response = responseMock();

    await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_reconcile_bank_statement_line',
      lineId: 'line-a',
      targetType: 'expense',
      targetId: 'expense-a',
      grossAmountReceived: 100,
      feeWithheld: 2,
    });

    expect(response.statusCode).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

});


describe('card acquirer statement import API', () => {
  it('re-parses real operation rows on the server and derives hashes and identity there', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: { import_id: 'card-import-a', rows_received: 2, rows_inserted: 2, duplicates_count: 0 }, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const csv = [
      'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido',
      '14/12/2026;Stone;NSU-101;Débito;1;100,00;2,39;97,61',
      '14/12/2026;Stone;NSU-102;Crédito à vista;1;200,00;6,18;193,82',
    ].join('\n');
    const bytes = Buffer.from(csv, 'utf8');
    const response = responseMock();

    await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_import_card_statement',
      userId: '20000000-0000-4000-8000-000000000002',
      fileName: 'operacoes.csv',
      fileSize: bytes.length,
      contentBase64: bytes.toString('base64'),
    });

    expect(response.statusCode, JSON.stringify(response.payload)).toBe(201);
    expect(rpc).toHaveBeenCalledOnce();
    const [rpcName, args] = rpc.mock.calls[0];
    expect(rpcName).toBe('finance_import_card_statement');
    expect(args.p_user_id).toBe(userId);
    expect(args.p_user_id).not.toBe('20000000-0000-4000-8000-000000000002');
    expect(args.p_source_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(args.p_operations).toHaveLength(2);
    expect(args.p_operations[0]).toMatchObject({
      transactionDate: '2026-12-14',
      machineName: 'Stone',
      externalReference: 'NSU-101',
      paymentMethod: 'debito',
      installmentCount: 1,
      grossAmount: 100,
      feeAmount: 2.39,
      netAmount: 97.61,
      effectiveRatePercent: 2.39,
    });
    expect(args.p_operations[1].effectiveRatePercent).toBe(3.09);
    expect(args.p_operations.every((row: any) => /^[0-9a-f]{64}$/.test(row.fingerprint))).toBe(true);
  });

  it('rejects inconsistent operation amounts before any database write', async () => {
    const userId = '10000000-0000-4000-8000-000000000001';
    const rpc = vi.fn(async () => ({ data: {}, error: null }));
    const supabase = {
      from: vi.fn((table: string) => {
        const builder: any = {
          select: vi.fn(() => builder),
          eq: vi.fn(() => builder),
          maybeSingle: vi.fn(async () => ({
            data: table === 'billing_accounts' ? { access_status: 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: null } : null,
            error: null,
          })),
        };
        return builder;
      }),
      rpc,
    };
    const csv = [
      'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido',
      '14/12/2026;Stone;NSU-201;Débito;1;100,00;2,39;98,00',
    ].join('\n');
    const bytes = Buffer.from(csv, 'utf8');
    const response = responseMock();

    await handleFinancialRadarAction({ method: 'POST' } as any, response, supabase, userId, {
      action: 'finance_import_card_statement',
      fileName: 'operacoes-invalidas.csv',
      fileSize: bytes.length,
      contentBase64: bytes.toString('base64'),
    });

    expect(response.statusCode).toBe(400);
    expect(response.payload.error).toMatch(/não corresponde ao líquido na operação 1/i);
    expect(rpc).not.toHaveBeenCalled();
  });
});


describe('financial radar pagination', () => {
  it('loads every page in a deterministic range until the final partial page', async () => {
    const rows = Array.from({ length: 1207 }, (_, index) => ({ id: index + 1 }));
    const query: any = {
      range: vi.fn(async (from: number, to: number) => ({
        data: rows.slice(from, to + 1),
        error: null,
      })),
    };
    const result = await fetchAllRows(query, 500);
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(1207);
    expect(result.data?.[0].id).toBe(1);
    expect(result.data?.[1206].id).toBe(1207);
    expect(query.range.mock.calls).toEqual([[0,499],[500,999],[1000,1499]]);
  });

  it('stops immediately on a page error and does not present partial data as complete', async () => {
    const query: any = {
      range: vi.fn()
        .mockResolvedValueOnce({ data: Array.from({length:500},(_,i)=>({id:i})), error: null })
        .mockResolvedValueOnce({ data: null, error: { message: 'permission denied' } }),
    };
    const result = await fetchAllRows(query,500);
    expect(result.data).toBeNull();
    expect(result.error).toMatchObject({ message: 'permission denied' });
    expect(query.range).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid page sizes instead of issuing an unbounded query', async () => {
    const query: any = { range: vi.fn() };
    const result = await fetchAllRows(query,0);
    expect(result.data).toBeNull();
    expect(result.error).toBeInstanceOf(Error);
    expect(query.range).not.toHaveBeenCalled();
  });
});

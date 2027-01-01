import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FinancialRadarPanel } from './FinancialRadarPanel';

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    auth: { getSession: mockGetSession },
  },
}));

const USER_ID = '0d995f92-6d8f-4111-b8a6-a0c92e1eb596';

function radarSnapshot(bankStatementLines: any[] = [], bankStatementImports: any[] = [], overrides: Record<string, unknown> = {}) {
  return {
    today: '2026-12-14',
    summary: {
      expectedReceivables: 0,
      confirmedReceived: 0,
      openReceivables: 0,
      confirmedCardFees: 0,
      openExpenses: 0,
    },
    receivables: [],
    expenses: [],
    detectors: [],
    occurrences: [],
    actions: [],
    promises: [],
    schedules: [],
    machines: [],
    payments: [],
    reversals: [],
    adjustments: [],
    expensePayments: [],
    results: [],
    bankStatementImports,
    bankStatementLines,
    proven: {
      recovered: 0,
      confirmedSavings: 0,
      avoidedLoss: 0,
      total: 0,
      note: 'Somente resultados financeiros com comprovante vinculado entram nos totais.',
    },
    ...overrides,
  };
}

function response(payload: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

describe('FinancialRadarPanel — bank statement flow', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'test-access-token',
          user: { id: USER_ID },
        },
      },
      error: null,
    });
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('renders the CSV/OFX import panel only after the authenticated Radar snapshot loads', async () => {
    fetchMock.mockResolvedValueOnce(response({ ok: true, ...radarSnapshot() }));

    render(<FinancialRadarPanel userId={USER_ID} />);

    expect(await screen.findByTestId('bank-statement-reconciliation')).toBeTruthy();
    expect(screen.getByText('Importar extrato bancário · CSV ou OFX')).toBeTruthy();
    expect(screen.getByText(/Nada é lançado automaticamente/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/billing/status?resource=finance-radar',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer test-access-token' },
      }),
    );
  });

  it('uploads a selected CSV to the authenticated endpoint and refreshes the statement review list', async () => {
    const csv = 'Data;Descrição;Valor;Referência\n14/12/2026;PIX cliente;150,00;TX-900';
    const file = new File([csv], 'extrato-dezembro.csv', { type: 'text/csv' });
    const importedLine = {
      id: 'line-900',
      transaction_date: '2026-12-14',
      amount: 150,
      direction: 'credit',
      description: 'PIX cliente',
      external_reference: 'TX-900',
      status: 'pending',
      matched_gross_amount: null,
      matched_fee_withheld: null,
      ignored_reason: null,
    };

    fetchMock
      .mockResolvedValueOnce(response({ ok: true, ...radarSnapshot() }))
      .mockResolvedValueOnce(response({
        ok: true,
        result: { import_id: 'import-900', rows_received: 1, rows_inserted: 1, duplicates_count: 0 },
      }, 201))
      .mockResolvedValueOnce(response({
        ok: true,
        ...radarSnapshot([importedLine], [{
          id: 'import-900',
          source_format: 'csv',
          file_name: 'extrato-dezembro.csv',
          rows_received: 1,
          rows_inserted: 1,
          duplicates_count: 0,
          imported_at: '2026-12-14T12:00:00.000Z',
        }]),
      }));

    const user = userEvent.setup();
    render(<FinancialRadarPanel userId={USER_ID} />);

    const fileInput = await screen.findByLabelText(/Arquivo do extrato/);
    const importButton = screen.getByRole('button', { name: 'Importar para revisão' });
    await waitFor(() => expect(importButton).toBeEnabled());
    await user.upload(fileInput, file);
    expect((fileInput as HTMLInputElement).files?.[0]).toBe(file);

    class TestFileReader {
      result: string | ArrayBuffer | null = null;
      error: DOMException | null = null;
      onload: ((this: FileReader, ev: ProgressEvent<FileReader>) => any) | null = null;
      onerror: ((this: FileReader, ev: ProgressEvent<FileReader>) => any) | null = null;
      readAsText(_file: Blob, _encoding?: string) {
        this.result = csv;
        queueMicrotask(() => this.onload?.call(this as unknown as FileReader, new ProgressEvent('load') as ProgressEvent<FileReader>));
      }
    }
    vi.stubGlobal('FileReader', TestFileReader);

    class TestFormData {
      get(name: string) {
        return name === 'statement' ? file : null;
      }
    }
    vi.stubGlobal('FormData', TestFormData);

    const form = fileInput.closest('form');
    expect(form).toBeTruthy();
    fireEvent.submit(form!);

    await waitFor(() => {
      const alertText = screen.queryByRole('alert')?.textContent || '';
      expect(fetchMock.mock.calls.length, `Importação: ${alertText || 'sem alerta; verifique o envio'}`).toBe(3);
    }, { timeout: 2500 });

    const uploadCall = fetchMock.mock.calls[1];
    expect(uploadCall[0]).toBe('/api/billing/status?resource=finance-radar');
    expect(uploadCall[1].method).toBe('POST');
    expect(uploadCall[1].headers.Authorization).toBe('Bearer test-access-token');

    const body = JSON.parse(uploadCall[1].body);
    expect(body).toMatchObject({
      action: 'finance_import_bank_statement',
      fileName: 'extrato-dezembro.csv',
      fileSize: new TextEncoder().encode(csv).length,
    });
    expect(body.contentBase64).toBe(btoa(unescape(encodeURIComponent(csv))));

    expect(await screen.findByText('PIX cliente')).toBeTruthy();
    expect(screen.getByText('Pendente')).toBeTruthy();
    expect(screen.getByText(/Conciliar lançamento/)).toBeTruthy();
    expect(screen.getByText(/1 novo\(s\)/)).toBeTruthy();
  });

  it('does not upload a CSV when the authenticated session belongs to another user', async () => {
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'wrong-user-token',
          user: { id: '8f8c0677-2273-4795-a26a-eefec5c4afdd' },
        },
      },
      error: null,
    });
    fetchMock.mockResolvedValueOnce(response({ ok: true, ...radarSnapshot() }, 401));

    render(<FinancialRadarPanel userId={USER_ID} />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('allows each acquirer CSV to be imported before optional contracted rates are registered', async () => {
    fetchMock.mockResolvedValueOnce(response({ ok: true, ...radarSnapshot() }));

    render(<FinancialRadarPanel userId={USER_ID} />);

    const audit = await screen.findByTestId('card-fee-audit');
    expect(audit).toBeTruthy();
    expect(screen.getByText(/O cadastro da taxa é opcional: importe primeiro, se preferir/)).toBeTruthy();

    const csvInput = screen.getByLabelText(/CSV de operações da maquininha/);
    const csvForm = csvInput.closest('form');
    expect(csvForm).toBeTruthy();
    expect(csvForm?.querySelector('[name="contractedRatePercent"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Importar e comparar operação por operação' })).toBeTruthy();
    expect(screen.getByLabelText(/Taxa contratada \(%\)/)).toBeTruthy();
  });

  it('salva taxa contratada com modalidade, parcelas, vigência e referência do contrato', async () => {
    const savedRate = {
      id: 'rate-1',
      machine_name: 'Stone',
      payment_method: 'debito',
      installment_count: 1,
      contracted_rate_percent: 1.39,
      fixed_fee_amount: 0,
      valid_from: '2027-01-01',
      valid_until: null,
    };
    let postCount = 0;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        postCount += 1;
        return response({ ok: true });
      }
      return response({ ok: true, ...radarSnapshot([], [], { cardContractRates: postCount ? [savedRate] : [] }) });
    });
    render(<FinancialRadarPanel userId={USER_ID} />);

    const audit = await screen.findByTestId('card-fee-audit');
    const form = screen.getByRole('heading', { name: 'Cadastrar condição contratada' }).closest('form');
    expect(form).toBeTruthy();
    fireEvent.change(within(form!).getByLabelText(/Operadora/), { target: { value: 'Stone' } });
    fireEvent.change(within(form!).getByLabelText('Modalidade'), { target: { value: 'debito' } });
    fireEvent.change(within(form!).getByLabelText('Número de parcelas'), { target: { value: '1' } });
    fireEvent.change(within(form!).getByLabelText(/Taxa contratada/), { target: { value: '1.39' } });
    fireEvent.change(within(form!).getByLabelText(/Tarifa fixa/), { target: { value: '0' } });
    fireEvent.change(within(form!).getByLabelText(/Vigente desde/), { target: { value: '2027-01-01' } });
    fireEvent.change(within(form!).getByLabelText(/Referência do contrato/), { target: { value: 'Contrato homologação 001' } });
    fireEvent.submit(form!);

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(post).toBeTruthy();
      expect(JSON.parse(post![1].body as string)).toMatchObject({
        action: 'finance_upsert_card_contract_rate',
        machineKey: 'Stone',
        machineName: 'Stone',
        paymentMethod: 'debito',
        installmentCount: 1,
        contractedRatePercent: '1.39',
        fixedFeeAmount: '0',
        validFrom: '2027-01-01',
        evidenceNote: 'Contrato homologação 001',
      });
    });
    expect(await screen.findByText(/Stone · debito · 1x · contrato 1\.3900%/)).toBeInTheDocument();
    expect(audit).toBeInTheDocument();
  });

  it('imports the acquirer CSV, sends its bytes to the authenticated API and refreshes operations', async () => {
    const csv = 'Data;Maquininha;NSU;Forma;Parcelas;Valor bruto;Taxa cobrada;Valor líquido\n01/01/2027;Stone;CARD-900;Débito;1;100,00;1,39;98,61';
    const file = new File([csv], 'stone-janeiro.csv', { type: 'text/csv' });
    const operation = {
      id: 'card-op-900',
      transaction_date: '2027-01-01',
      machine_name: 'Stone',
      external_reference: 'CARD-900',
      payment_method: 'debito',
      installment_count: 1,
      gross_amount: 100,
      fee_amount: 1.39,
      net_amount: 98.61,
      effective_rate_percent: 1.39,
      contracted_rate_percent: 1.2,
      fee_difference: 0.19,
      comparison_status: 'overcharged',
    };
    let postCount = 0;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        postCount += 1;
        return response({ ok: true, result: { import_id: 'card-import-900', rows_received: 1, rows_inserted: 1, duplicates_count: 0 } }, 201);
      }
      return response({
        ok: true,
        ...radarSnapshot([], [], {
          cardStatementImports: postCount ? [{ id: 'card-import-900', file_name: 'stone-janeiro.csv', rows_inserted: 1, duplicates_count: 0, imported_at: '2027-01-01T12:00:00.000Z' }] : [],
          cardStatementOperations: postCount ? [operation] : [],
        }),
      });
    });
    const user = userEvent.setup();
    render(<FinancialRadarPanel userId={USER_ID} />);
    const input = await screen.findByLabelText(/CSV de operações da maquininha/);
    await user.upload(input, file);

    class TestFileReader {
      result: string | ArrayBuffer | null = null;
      error: DOMException | null = null;
      onload: ((this: FileReader, ev: ProgressEvent<FileReader>) => any) | null = null;
      onerror: ((this: FileReader, ev: ProgressEvent<FileReader>) => any) | null = null;
      readAsText(_file: Blob, _encoding?: string) {
        this.result = csv;
        queueMicrotask(() => this.onload?.call(this as unknown as FileReader, new ProgressEvent('load') as ProgressEvent<FileReader>));
      }
    }
    vi.stubGlobal('FileReader', TestFileReader);
    class TestFormData {
      get(name: string) { return name === 'cardStatement' ? file : null; }
    }
    vi.stubGlobal('FormData', TestFormData);

    fireEvent.submit(input.closest('form')!);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    const body = JSON.parse(post[1].body as string);
    expect(body).toMatchObject({
      action: 'finance_import_card_statement',
      fileName: 'stone-janeiro.csv',
      fileSize: new TextEncoder().encode(csv).length,
    });
    expect(body.contentBase64).toBe(btoa(unescape(encodeURIComponent(csv))));
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'GET')).toHaveLength(2));
    expect(screen.getByText(/CARD-900/)).toBeInTheDocument();
    expect(screen.getByText(/1 operação\(ões\) nova\(s\)/)).toBeInTheDocument();
    expect(screen.getAllByText(/acima do contrato/i).length).toBeGreaterThanOrEqual(2);
  });

  it('reconciles a pending bank credit only after selecting its receivable and refreshes the matched row', async () => {
    const line = {
      id: 'bank-line-900',
      transaction_date: '2027-01-01',
      amount: 98.61,
      direction: 'credit',
      description: 'Repasse Stone CARD-900',
      external_reference: 'CARD-900',
      status: 'pending',
      matched_gross_amount: null,
      matched_fee_withheld: null,
      ignored_reason: null,
    };
    const receivable = {
      id: 'receivable-900',
      status: 'open',
      receivable_type: 'card_settlement',
      origin_description: 'Lote Stone 900',
      due_date: '2027-01-01',
      payment_method: 'credito_vista',
      amount_due: 100,
      fee_estimated: 1.39,
      net_estimated: 98.61,
      customer: null,
      payer_label: 'Stone',
      balance: { open_balance: 100, confirmed_gross_received: 0 },
      payments: [],
    };
    let postCount = 0;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') { postCount += 1; return response({ ok: true }); }
      const matched = postCount > 0 ? [{ ...line, status: 'matched', matched_gross_amount: 100, matched_fee_withheld: 1.39 }] : [line];
      return response({ ok: true, ...radarSnapshot(matched, [], { receivables: [receivable] }) });
    });
    render(<FinancialRadarPanel userId={USER_ID} />);

    const reconciliation = await screen.findByTestId('bank-statement-reconciliation');
    const form = Array.from(reconciliation.querySelectorAll('form')).find((candidate) => candidate.querySelector('[name="targetId"]'))!;
    fireEvent.change(within(form).getByLabelText('Recebível'), { target: { value: 'receivable-900' } });
    fireEvent.change(within(form).getByLabelText('Bruto recebido (R$)'), { target: { value: '100' } });
    fireEvent.change(within(form).getByLabelText('Taxa retida (R$)'), { target: { value: '1.39' } });
    fireEvent.submit(form);

    await waitFor(() => {
      const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(post).toBeTruthy();
      expect(JSON.parse(post![1].body as string)).toMatchObject({
        action: 'finance_reconcile_bank_statement_line',
        lineId: 'bank-line-900',
        targetType: 'receivable',
        targetId: 'receivable-900',
        grossAmountReceived: '100',
        feeWithheld: '1.39',
      });
    });
    expect(await screen.findByText(/Conciliado · bruto/)).toBeInTheDocument();
    expect(screen.getAllByText(/R\$\s*100,00/).length).toBeGreaterThan(0);
  });

});

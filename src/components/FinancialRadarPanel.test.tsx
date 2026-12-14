import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function radarSnapshot(bankStatementLines: any[] = [], bankStatementImports: any[] = []) {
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

});

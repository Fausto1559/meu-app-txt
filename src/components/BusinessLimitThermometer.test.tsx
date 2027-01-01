import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FinancialRecord } from '../types/finance';
import { BusinessLimitThermometer } from './BusinessLimitThermometer';

const { mockGetUser, mockUpdateUser } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockUpdateUser: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    auth: {
      getUser: mockGetUser,
      updateUser: mockUpdateUser,
    },
  },
}));

const USER_A = '0d995f92-6d8f-4111-b8a6-a0c92e1eb596';
const USER_B = '8f8c0677-2273-4795-a26a-eefec5c4afdd';
const referenceDate = '2027-01-01';
const records: FinancialRecord[] = [];

function session(userId: string, metadata: Record<string, unknown> = {}) {
  return {
    data: { user: { id: userId, user_metadata: metadata } },
    error: null,
  };
}

function renderThermometer(userId: string | null = USER_A) {
  return render(
    <BusinessLimitThermometer
      records={records}
      userId={userId}
      referenceDate={referenceDate}
    />,
  );
}

const storageKey = (userId: string) => 'copiloto_business_limit_monitor_v1:' + userId;

describe('BusinessLimitThermometer — account isolation and aggregate consent', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockGetUser.mockReset();
    mockUpdateUser.mockReset();
    mockGetUser.mockResolvedValue(session(USER_A));
    mockUpdateUser.mockResolvedValue({ data: { user: { id: USER_A } }, error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('hydrates the current account profile while keeping individual values local', async () => {
    window.localStorage.setItem(storageKey(USER_A), JSON.stringify({
      classification: 'mei',
      businessStartDate: '2027-03-01',
      externalGrossRevenue: '1250.50',
      shareAggregate: false,
    }));
    mockGetUser.mockResolvedValue(session(USER_A, {
      business_limit_monitor: {
        version: 1,
        year: 2027,
        classification: 'epp',
        shareAggregate: true,
        actualBand: '80to89',
        projectedBand: '90to99',
      },
    }));

    renderThermometer();

    expect(await screen.findByLabelText('Seu enquadramento')).toHaveValue('mei');
    expect(screen.getByLabelText('Início da atividade (limite proporcional no primeiro ano)')).toHaveValue('2027-03-01');
    expect(screen.getByLabelText('Faturamento bruto fora dos lançamentos do app · 2027 (R$)')).toHaveValue(1250.5);
    expect(screen.getByRole('checkbox')).toBeChecked();
    await waitFor(() => expect(screen.getByText(/Valores individuais permanecem neste navegador/)).toBeInTheDocument());

    const savedLocal = JSON.parse(window.localStorage.getItem(storageKey(USER_A)) || '{}');
    expect(savedLocal).toMatchObject({
      businessStartDate: '2027-03-01',
      externalGrossRevenue: '1250.50',
    });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('shares only classification and threshold bands after explicit opt-in', async () => {
    window.localStorage.setItem(storageKey(USER_A), JSON.stringify({
      classification: 'mei',
      businessStartDate: '2027-01-01',
      externalGrossRevenue: '100000',
      shareAggregate: false,
    }));
    mockGetUser.mockResolvedValue(session(USER_A));

    renderThermometer();
    const consent = await screen.findByRole('checkbox');
    fireEvent.click(consent);

    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalled(), { timeout: 3000 });
    const update = mockUpdateUser.mock.calls.at(-1)?.[0] as any;
    const monitor = update.data.business_limit_monitor;
    expect(monitor).toMatchObject({
      version: 1,
      year: 2027,
      classification: 'mei',
      shareAggregate: true,
    });
    expect(monitor.actualBand).toBe('90to99');
    expect(monitor.actualAtOrAbove80).toBe(true);
    expect(monitor).not.toHaveProperty('externalGrossRevenue');
    expect(monitor).not.toHaveProperty('businessStartDate');
    expect(JSON.stringify(monitor)).not.toContain('90000');
  });

  it('revokes the aggregate opt-in by clearing only the portfolio metadata', async () => {
    mockGetUser.mockResolvedValue(session(USER_A, {
      business_limit_monitor: {
        version: 1,
        year: 2027,
        classification: 'mei',
        shareAggregate: true,
        actualBand: 'below60',
        projectedBand: 'below60',
        consentedAt: '2027-01-01T10:00:00.000Z',
      },
    }));

    renderThermometer();
    const consent = await screen.findByRole('checkbox');
    expect(consent).toBeChecked();
    fireEvent.click(consent);

    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalled(), { timeout: 3000 });
    const update = mockUpdateUser.mock.calls.at(-1)?.[0] as any;
    expect(update.data.business_limit_monitor).toBeNull();
  });

  it('shows only account B local values immediately and never writes account A values into B', async () => {
    let activeUser = USER_A;
    let resolveUserB!: (value: ReturnType<typeof session>) => void;
    const pendingUserB = new Promise<ReturnType<typeof session>>((resolve) => { resolveUserB = resolve; });
    mockGetUser.mockImplementation(() => activeUser === USER_A
      ? Promise.resolve(session(USER_A, {
          business_limit_monitor: { version: 1, year: 2027, classification: 'mei', shareAggregate: true },
        }))
      : pendingUserB);
    mockUpdateUser.mockClear();

    window.localStorage.setItem(storageKey(USER_A), JSON.stringify({
      classification: 'mei',
      businessStartDate: '2027-01-01',
      externalGrossRevenue: '99000',
      shareAggregate: true,
    }));
    window.localStorage.setItem(storageKey(USER_B), JSON.stringify({
      classification: 'epp',
      businessStartDate: '2027-04-01',
      externalGrossRevenue: '700',
      shareAggregate: false,
    }));

    const view = renderThermometer(USER_A);
    expect(await screen.findByLabelText('Seu enquadramento')).toHaveValue('mei');

    activeUser = USER_B;
    view.rerender(
      <BusinessLimitThermometer
        records={records}
        userId={USER_B}
        referenceDate={referenceDate}
      />,
    );

    expect(screen.getByLabelText('Seu enquadramento')).toHaveValue('epp');
    expect(screen.getByLabelText('Início da atividade (limite proporcional no primeiro ano)')).toHaveValue('2027-04-01');
    expect(screen.getByLabelText('Faturamento bruto fora dos lançamentos do app · 2027 (R$)')).toHaveValue(700);
    expect(screen.getByRole('checkbox')).not.toBeChecked();

    await new Promise((resolve) => window.setTimeout(resolve, 800));
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(JSON.parse(window.localStorage.getItem(storageKey(USER_B)) || '{}')).toMatchObject({
      classification: 'epp',
      businessStartDate: '2027-04-01',
      externalGrossRevenue: '700',
    });

    resolveUserB(session(USER_B, {
      business_limit_monitor: {
        version: 1,
        year: 2027,
        classification: 'mei',
        shareAggregate: false,
      },
    }));
    await waitFor(() => expect(screen.getByText(/Valores individuais permanecem neste navegador/)).toBeInTheDocument());
    expect(screen.getByLabelText('Seu enquadramento')).toHaveValue('epp');
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });
});

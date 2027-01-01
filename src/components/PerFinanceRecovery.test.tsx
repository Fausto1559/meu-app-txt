import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PerFinanceRecovery } from './PerFinanceRecovery';

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    auth: { getSession: mockGetSession },
  },
}));

vi.mock('./BusinessLimitThermometer', () => ({
  BusinessLimitThermometer: () => <div data-testid="business-limit-thermometer-mock" />,
}));

const USER_ID = '0d995f92-6d8f-4111-b8a6-a0c92e1eb596';
const ACCESS_TOKEN = 'per-sync-test-access-token';

function response(payload: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

function renderPer(userId: string | null = USER_ID) {
  return render(
    <PerFinanceRecovery
      records={[]}
      referenceDate="2027-01-01"
      userId={userId}
      onNavigateToField={vi.fn()}
    />,
  );
}

describe('PerFinanceRecovery — account settings synchronization', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.clear();
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: ACCESS_TOKEN,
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
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('hydrates fixed costs and contribution from the authenticated account', async () => {
    fetchMock.mockResolvedValue(response({
      ok: true,
      perSettings: {
        fixedMonthlyCosts: 2750,
        contributionPerSale: 55,
      },
    }));

    renderPer();

    expect(await screen.findByRole('spinbutton', { name: 'Custos fixos mensais' })).toHaveValue(2750);
    expect(screen.getByRole('spinbutton', { name: 'Contribuição média por venda' })).toHaveValue(55);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/billing/status?resource=finance-recovery',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer ' + ACCESS_TOKEN },
      }),
    );

    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('copiloto_per_settings_v1:' + USER_ID) || '{}')).toEqual({
        fixedMonthlyCosts: '2750',
        contributionPerSale: '55',
      });
    });
  });

  it('saves edited parameters to the same authenticated account after the debounce', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'GET') {
        return response({
          ok: true,
          perSettings: {
            fixedMonthlyCosts: 2750,
            contributionPerSale: 55,
          },
        });
      }
      return response({ ok: true });
    });

    renderPer();

    const fixedCosts = await screen.findByRole('spinbutton', { name: 'Custos fixos mensais' });
    fireEvent.change(fixedCosts, { target: { value: '3100' } });

    await waitFor(() => {
      const saved = fetchMock.mock.calls.find(([, init]) => {
        if (init?.method !== 'POST' || typeof init.body !== 'string') return false;
        const body = JSON.parse(init.body);
        return body.action === 'finance_save_per_settings'
          && body.fixedMonthlyCosts === '3100'
          && body.contributionPerSale === '55';
      });
      expect(saved).toBeTruthy();
    }, { timeout: 3000 });

    const saveCall = fetchMock.mock.calls.find(([, init]) => {
      if (init?.method !== 'POST' || typeof init.body !== 'string') return false;
      return JSON.parse(init.body).fixedMonthlyCosts === '3100';
    });
    expect(saveCall?.[0]).toBe('/api/billing/status?resource=finance-recovery');
    expect(saveCall?.[1]).toMatchObject({
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + ACCESS_TOKEN,
        'Content-Type': 'application/json',
      },
    });
  });

  it('keeps only this user local fallback and does not write after the server denies access', async () => {
    window.localStorage.setItem(
      'copiloto_per_settings_v1:' + USER_ID,
      JSON.stringify({ fixedMonthlyCosts: '1800', contributionPerSale: '30' }),
    );
    window.localStorage.setItem(
      'copiloto_per_settings_v1:another-user',
      JSON.stringify({ fixedMonthlyCosts: '9900', contributionPerSale: '900' }),
    );
    fetchMock.mockResolvedValue(response({
      ok: false,
      error: 'Seu período de acesso financeiro terminou.',
    }, 403));

    renderPer();

    expect(await screen.findByRole('spinbutton', { name: 'Custos fixos mensais' })).toHaveValue(1800);
    expect(screen.getByRole('spinbutton', { name: 'Contribuição média por venda' })).toHaveValue(30);
    expect(await screen.findByRole('status')).toHaveTextContent(/Sincronização temporariamente indisponível/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/billing/status?resource=finance-recovery',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('does not send a request when the Supabase session belongs to another user', async () => {
    window.localStorage.setItem(
      'copiloto_per_settings_v1:' + USER_ID,
      JSON.stringify({ fixedMonthlyCosts: '1600', contributionPerSale: '40' }),
    );
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'wrong-user-token',
          user: { id: '8f8c0677-2273-4795-a26a-eefec5c4afdd' },
        },
      },
      error: null,
    });

    renderPer();

    expect(await screen.findByRole('spinbutton', { name: 'Custos fixos mensais' })).toHaveValue(1600);
    expect(await screen.findByRole('status')).toHaveTextContent(/Sincronização temporariamente indisponível/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('never copies account A settings to account B while the second account is still loading', async () => {
    const USER_B = '8f8c0677-2273-4795-a26a-eefec5c4afdd';
    let activeUserId = USER_ID;
    let resolveSecondRead!: (value: Response) => void;
    const secondRead = new Promise<Response>((resolve) => { resolveSecondRead = resolve; });

    mockGetSession.mockImplementation(async () => ({
      data: {
        session: {
          access_token: 'token-' + activeUserId,
          user: { id: activeUserId },
        },
      },
      error: null,
    }));
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'GET') {
        if (activeUserId === USER_B) return secondRead;
        return response({ ok: true, perSettings: { fixedMonthlyCosts: 2750, contributionPerSale: 55 } });
      }
      return response({ ok: true });
    });

    const view = renderPer(USER_ID);
    expect(await screen.findByRole('spinbutton', { name: 'Custos fixos mensais' })).toHaveValue(2750);
    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true);
    });

    fetchMock.mockClear();
    activeUserId = USER_B;
    window.localStorage.setItem(
      'copiloto_per_settings_v1:' + USER_B,
      JSON.stringify({ fixedMonthlyCosts: '700', contributionPerSale: '14' }),
    );

    view.rerender(
      <PerFinanceRecovery
        records={[]}
        referenceDate="2027-01-01"
        userId={USER_B}
        onNavigateToField={vi.fn()}
      />,
    );

    expect(screen.getByRole('spinbutton', { name: 'Custos fixos mensais' })).toHaveValue(700);
    expect(screen.getByRole('spinbutton', { name: 'Contribuição média por venda' })).toHaveValue(14);
    await new Promise((resolve) => window.setTimeout(resolve, 600));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    expect(JSON.parse(window.localStorage.getItem('copiloto_per_settings_v1:' + USER_B) || '{}')).toEqual({
      fixedMonthlyCosts: '700',
      contributionPerSale: '14',
    });

    resolveSecondRead(response({
      ok: true,
      perSettings: { fixedMonthlyCosts: 1200, contributionPerSale: 24 },
    }));
    expect(await screen.findByRole('spinbutton', { name: 'Custos fixos mensais' })).toHaveValue(1200);
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem('copiloto_per_settings_v1:' + USER_B) || '{}')).toEqual({
        fixedMonthlyCosts: '1200',
        contributionPerSale: '24',
      });
    });
    await waitFor(() => {
      const pendingPostCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
      expect(pendingPostCalls).toHaveLength(1);
    }, { timeout: 3000 });
    const postCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(postCalls[0][1].headers).toMatchObject({ Authorization: 'Bearer token-' + USER_B });
  });

});

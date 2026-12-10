import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PerFinanceRecovery } from './PerFinanceRecovery';

const perSettingsMocks = vi.hoisted(() => {
  const query: any = {};
  query.select = vi.fn(() => query);
  query.eq = vi.fn(() => query);
  query.maybeSingle = vi.fn();
  query.upsert = vi.fn();
  return {
    query,
    from: vi.fn(() => query),
  };
});

vi.mock('../supabaseClient', () => ({
  supabase: { from: perSettingsMocks.from },
  supabaseConfigurationReady: true,
}));

describe('PerFinanceRecovery account settings synchronization', () => {
  const baseProps = {
    records: [],
    referenceDate: '2026-12-10',
    onNavigateToField: vi.fn(),
  };

  beforeEach(() => {
    window.localStorage.clear();
    perSettingsMocks.from.mockClear();
    perSettingsMocks.query.select.mockClear();
    perSettingsMocks.query.eq.mockClear();
    perSettingsMocks.query.maybeSingle.mockReset();
    perSettingsMocks.query.upsert.mockReset();
    perSettingsMocks.query.maybeSingle.mockResolvedValue({ data: null, error: null });
    perSettingsMocks.query.upsert.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('loads numeric assumptions from the authenticated account and syncs the normalized values', async () => {
    perSettingsMocks.query.maybeSingle.mockResolvedValue({
      data: {
        fixed_monthly_costs: 1250.5,
        contribution_per_sale: 62.5,
      },
      error: null,
    });

    render(<PerFinanceRecovery {...baseProps} userId="user-a" />);

    expect(await screen.findByDisplayValue('1250.5')).toBeInTheDocument();
    expect(screen.getByDisplayValue('62.50')).toBeInTheDocument();

    await waitFor(() => {
      expect(perSettingsMocks.query.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-a',
          fixed_monthly_costs: 1250.5,
          contribution_per_sale: 62.5,
        }),
        { onConflict: 'user_id' },
      );
    });

    expect(window.localStorage.getItem('copiloto_per_settings_v1:user-a')).toContain('1250.5');
  });

  it('keeps local values when cloud loading fails and offers a retry', async () => {
    window.localStorage.setItem('copiloto_per_settings_v1:user-a', JSON.stringify({
      fixedMonthlyCosts: '3000',
      contributionPerSale: '75',
    }));
    perSettingsMocks.query.maybeSingle
      .mockResolvedValueOnce({ data: null, error: { message: 'temporary network error' } })
      .mockResolvedValueOnce({
        data: { fixed_monthly_costs: '3200', contribution_per_sale: '80' },
        error: null,
      });

    render(<PerFinanceRecovery {...baseProps} userId="user-a" />);

    expect(await screen.findByText(/Não foi possível confirmar a sincronização/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('3000')).toBeInTheDocument();
    expect(screen.getByDisplayValue('75')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tentar sincronizar novamente/i }));

    expect(await screen.findByDisplayValue('3200')).toBeInTheDocument();
    expect(screen.getByDisplayValue('80')).toBeInTheDocument();
    expect(await screen.findByText(/Premissas salvas na sua conta/i)).toBeInTheDocument();
  });

  it('keeps each account cache isolated by user id', async () => {
    perSettingsMocks.query.maybeSingle
      .mockResolvedValueOnce({
        data: { fixed_monthly_costs: '1000', contribution_per_sale: '50' },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { fixed_monthly_costs: '9000', contribution_per_sale: '450' },
        error: null,
      });

    const first = render(<PerFinanceRecovery {...baseProps} userId="user-a" />);
    expect(await screen.findByDisplayValue('1000')).toBeInTheDocument();
    first.unmount();

    render(<PerFinanceRecovery {...baseProps} userId="user-b" />);
    expect(await screen.findByDisplayValue('9000')).toBeInTheDocument();

    expect(window.localStorage.getItem('copiloto_per_settings_v1:user-a')).toContain('1000');
    expect(window.localStorage.getItem('copiloto_per_settings_v1:user-b')).toContain('9000');
    expect(window.localStorage.getItem('copiloto_per_settings_v1:user-b')).not.toContain('1000');
  });

  it('stores blank numeric assumptions as SQL null, not invalid empty strings', async () => {
    perSettingsMocks.query.maybeSingle.mockResolvedValue({
      data: null,
      error: null,
    });

    render(<PerFinanceRecovery {...baseProps} userId="user-a" />);

    await waitFor(() => {
      expect(perSettingsMocks.query.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-a',
          fixed_monthly_costs: null,
          contribution_per_sale: null,
        }),
        { onConflict: 'user_id' },
      );
    });
  });

  it('does not write negative numeric assumptions to the database', async () => {
    perSettingsMocks.query.maybeSingle.mockResolvedValue({
      data: { fixed_monthly_costs: 1200, contribution_per_sale: 60 },
      error: null,
    });

    render(<PerFinanceRecovery {...baseProps} userId="user-a" />);
    const fixedCosts = await screen.findByLabelText('Custos fixos mensais');
    fireEvent.change(fixedCosts, { target: { value: '-1' } });

    await waitFor(() => {
      expect(screen.getByText(/valores numéricos iguais ou maiores que zero/i)).toBeInTheDocument();
    });
    expect(perSettingsMocks.query.upsert).not.toHaveBeenCalledWith(
      expect.objectContaining({ fixed_monthly_costs: -1 }),
      expect.anything(),
    );
  });

  it('persists edited assumptions to the matching authenticated account', async () => {
    perSettingsMocks.query.maybeSingle.mockResolvedValue({
      data: { fixed_monthly_costs: '1200', contribution_per_sale: 60 },
      error: null,
    });

    render(<PerFinanceRecovery {...baseProps} userId="user-a" />);
    const fixedCosts = await screen.findByLabelText('Custos fixos mensais');
    fireEvent.change(fixedCosts, { target: { value: '1500' } });

    await waitFor(() => {
      expect(perSettingsMocks.query.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-a',
          fixed_monthly_costs: 1500,
          contribution_per_sale: 60,
        }),
        { onConflict: 'user_id' },
      );
    }, { timeout: 2500 });
  });
});

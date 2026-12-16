import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PerExperienceDemo } from './PerExperienceDemo';

function expectMetric(label: string, value: string) {
  const labelElement = screen.getByText(label);
  const card = labelElement.closest('article');
  expect(card).not.toBeNull();
  const text = (card?.textContent || '').replace(/[\u00a0\u202f]/g, ' ');
  expect(text).toContain(value);
}

describe('P.E.R. integrated sample experience', () => {
  it('shows a clearly isolated fictional dataset in Monitorar', () => {
    render(<PerExperienceDemo />);

    expect(screen.getByTestId('per-experience-demo')).toBeInTheDocument();
    expect(screen.getByText(/DADOS FICTÍCIOS · DEMONSTRAÇÃO/)).toBeInTheDocument();
    expect(screen.getByText(/não é gravada na sua conta/)).toBeInTheDocument();
    expectMetric('Vendas brutas do período', '12.400,00');
    expectMetric('Crédito líquido recebido', '9.785,00');
    expectMetric('Fluxo líquido confirmado', '2.635,00');
  });

  it('carries the same open receivables into Recover and does not claim recovery', () => {
    render(<PerExperienceDemo />);
    fireEvent.click(screen.getByRole('tab', { name: /02 · Recuperar/ }));

    expectMetric('Total em aberto', '2.250,00');
    expectMetric('Parte vencida', '950,00');
    expectMetric('Recuperado e confirmado', '0,00');
    expect(screen.getByText(/diferença contratual ainda não foi apurada/i)).toBeInTheDocument();
  });

  it('shows owners, deadlines and evidence while keeping unproven outcomes at zero', () => {
    render(<PerExperienceDemo />);
    fireEvent.click(screen.getByRole('tab', { name: /03 · Agir Agora/ }));

    expect(screen.getByText(/Responsável: proprietário/)).toBeInTheDocument();
    expect(screen.getAllByText(/Responsável: financeiro/)).toHaveLength(2);
    expectMetric('Valor recuperado', '0,00');
    expectMetric('Economia confirmada', '0,00');
    expectMetric('Perda evitada comprovada', '0,00');
    expect(screen.getByText(/só altera os resultados quando a execução e a evidência forem confirmadas/i)).toBeInTheDocument();
  });
});

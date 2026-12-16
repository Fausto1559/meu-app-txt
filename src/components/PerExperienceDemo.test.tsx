import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PerExperienceDemo } from './PerExperienceDemo';

describe('P.E.R. integrated sample experience', () => {
  it('shows a clearly isolated fictional dataset in Monitorar', () => {
    render(<PerExperienceDemo />);

    expect(screen.getByTestId('per-experience-demo')).toBeInTheDocument();
    expect(screen.getByText(/DADOS FICTÍCIOS · DEMONSTRAÇÃO/)).toBeInTheDocument();
    expect(screen.getByText(/não é gravada na sua conta/)).toBeInTheDocument();
    expect(screen.getByText(/12[.]400,00/)).toBeInTheDocument();
    expect(screen.getByText(/9[.]785,00/)).toBeInTheDocument();
    expect(screen.getByText(/2[.]635,00/)).toBeInTheDocument();
  });

  it('carries the same open receivables into Recover and does not claim recovery', () => {
    render(<PerExperienceDemo />);
    fireEvent.click(screen.getByRole('tab', { name: /02 · Recuperar/ }));

    expect(screen.getByText(/2[.]250,00/)).toBeInTheDocument();
    expect(screen.getByText(/950,00/)).toBeInTheDocument();
    expect(screen.getByText(/1[.]300,00/)).toBeInTheDocument();
    expect(screen.getByText(/R[$]\\s*0,00/)).toBeInTheDocument();
    expect(screen.getByText(/diferença contratual ainda não foi apurada/i)).toBeInTheDocument();
  });

  it('shows owners, deadlines and evidence while keeping unproven outcomes at zero', () => {
    render(<PerExperienceDemo />);
    fireEvent.click(screen.getByRole('tab', { name: /03 · Agir Agora/ }));

    expect(screen.getByText(/Responsável: proprietário/)).toBeInTheDocument();
    expect(screen.getAllByText(/Responsável: financeiro/)).toHaveLength(2);
    expect(screen.getAllByText(/R[$]\\s*0,00/)).toHaveLength(3);
    expect(screen.getByText(/só altera os resultados quando a execução e a evidência forem confirmadas/i)).toBeInTheDocument();
  });
});

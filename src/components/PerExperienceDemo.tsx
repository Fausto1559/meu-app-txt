import React, { useState } from 'react';

type Stage = 'monitorar' | 'recuperar' | 'agir';

const money = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

const SAMPLE = Object.freeze({
  business: 'Comércio de bairro — exemplo fictício',
  reference: '16/12/2026',
  grossSales: 12400,
  grossReceived: 10150,
  cardFees: 365,
  netReceived: 9785,
  paidExpenses: 7150,
  openReceivables: 2250,
  overdueReceivables: 950,
  fixedCosts: 4800,
  contributionPerSale: 80,
  confirmedSales: 45,
  breakEvenSales: 60,
  recovered: 0,
  confirmedSavings: 0,
  avoidedLoss: 0,
});

const STAGES: Array<{ id: Stage; number: string; label: string; description: string }> = [
  { id: 'monitorar', number: '01', label: 'Monitorar', description: 'Caixa, vendas, recebimentos, despesas e sinais.' },
  { id: 'recuperar', number: '02', label: 'Recuperar', description: 'Pendências, fiado e conferência de taxas.' },
  { id: 'agir', number: '03', label: 'Agir Agora', description: 'Responsável, prazo, evidência e resultado.' },
];

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-3">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-extrabold text-white">{value}</p>
      {detail && <p className="mt-1 text-[10px] leading-relaxed text-slate-500">{detail}</p>}
    </article>
  );
}

export const PerExperienceDemo: React.FC = () => {
  const [stage, setStage] = useState<Stage>('monitorar');
  const current = STAGES.find((item) => item.id === stage)!;

  return (
    <section
      data-testid="per-experience-demo"
      aria-labelledby="per-experience-demo-title"
      className="space-y-4 rounded-2xl border border-sky-400/30 bg-[#101a2d] p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-sky-200">Experiência integrada · P.E.R.</p>
          <h2 id="per-experience-demo-title" className="mt-1 text-lg font-extrabold text-white">Veja o mesmo negócio atravessar os três passos</h2>
          <p className="mt-1 text-xs text-slate-400">{SAMPLE.business} · Data-base: {SAMPLE.reference}</p>
        </div>
        <span className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11px] font-extrabold text-amber-100">
          DADOS FICTÍCIOS · DEMONSTRAÇÃO
        </span>
      </header>

      <div className="rounded-xl border border-amber-400/25 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-100">
        Esta amostra é isolada: não é gravada na sua conta, não altera lançamentos, não aciona clientes e não conta como dinheiro recuperado. Os mesmos valores são usados nas três etapas.
      </div>

      <div role="tablist" aria-label="Etapas da demonstração P.E.R." className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {STAGES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={'per-demo-tab-' + item.id}
            aria-selected={stage === item.id}
            aria-controls="per-demo-stage-panel"
            onClick={() => setStage(item.id)}
            className={
              'rounded-xl border p-3 text-left transition-colors ' +
              (stage === item.id
                ? 'border-sky-300/60 bg-sky-500/15'
                : 'border-[#344663] bg-[#0b1120] hover:bg-[#17233d]')
            }
          >
            <span className="block text-[11px] font-extrabold uppercase tracking-wide text-sky-200">{item.number} · {item.label}</span>
            <span className="mt-1 block text-[11px] leading-relaxed text-slate-300">{item.description}</span>
          </button>
        ))}
      </div>

      <div
        id="per-demo-stage-panel"
        role="tabpanel"
        aria-labelledby={'per-demo-tab-' + stage}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-white">{current.number} · {current.label}</h3>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Uma base · uma história · valores conciliáveis</span>
        </div>

        {stage === 'monitorar' && (
          <>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Vendas brutas do período" value={money(SAMPLE.grossSales)} detail="45 vendas confirmadas na amostra." />
              <Metric label="Recebido bruto confirmado" value={money(SAMPLE.grossReceived)} detail="Parte das vendas já liquidada." />
              <Metric label="Taxas descontadas no extrato" value={money(SAMPLE.cardFees)} detail="Desconto observado; ainda não significa cobrança indevida." />
              <Metric label="Crédito líquido recebido" value={money(SAMPLE.netReceived)} detail="Recebido bruto menos taxas descontadas." />
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <Metric label="Despesas efetivamente pagas" value={money(SAMPLE.paidExpenses)} />
              <Metric label="Fluxo líquido confirmado" value={money(SAMPLE.netReceived - SAMPLE.paidExpenses)} detail="Créditos líquidos recebidos menos despesas pagas." />
              <Metric label="A receber em aberto" value={money(SAMPLE.openReceivables)} detail={money(SAMPLE.overdueReceivables) + ' vencidos; restante com vencimento futuro.'} />
            </div>
            <div className="rounded-xl border border-[#263653] bg-[#0b1120] p-3 text-xs leading-relaxed text-slate-300">
              <p className="font-bold text-white">Conferência da base</p>
              <p className="mt-1">{money(SAMPLE.grossReceived)} recebidos brutos + {money(SAMPLE.openReceivables)} em aberto = {money(SAMPLE.grossSales)} em vendas brutas.</p>
              <p>{money(SAMPLE.grossReceived)} recebidos brutos − {money(SAMPLE.cardFees)} em taxas = {money(SAMPLE.netReceived)} creditados.</p>
              <p>O ponto de equilíbrio usa parâmetros fictícios informados para esta empresa: {money(SAMPLE.fixedCosts)} de custos fixos ÷ {money(SAMPLE.contributionPerSale)} de contribuição por venda = {SAMPLE.breakEvenSales} vendas. Foram confirmadas {SAMPLE.confirmedSales}; faltam {SAMPLE.breakEvenSales - SAMPLE.confirmedSales} para essa referência.</p>
            </div>
            <a href="#per-monitorar" className="inline-flex rounded-lg border border-sky-400/40 px-3 py-2 text-xs font-bold text-sky-100 hover:bg-sky-500/10">
              Abrir Radar real: caixa, extratos e taxas
            </a>
          </>
        )}

        {stage === 'recuperar' && (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              <Metric label="Total em aberto" value={money(SAMPLE.openReceivables)} />
              <Metric label="Parte vencida" value={money(SAMPLE.overdueReceivables)} detail="Fiado da Oficina Horizonte." />
              <Metric label="Recuperado e confirmado" value={money(SAMPLE.recovered)} detail="Nenhum recebimento novo foi comprovado nesta amostra." />
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-3">
                <p className="text-xs font-extrabold text-white">Oficina Horizonte · fiado</p>
                <p className="mt-1 text-lg font-extrabold text-amber-200">{money(950)}</p>
                <p className="text-[11px] text-slate-400">Vencido em 13/12/2026 · saldo ainda não recebido.</p>
                <p className="mt-2 text-[10px] text-slate-500">Ação: revisar venda, combinar pagamento e registrar cada parcela somente após confirmação.</p>
              </article>
              <article className="rounded-xl border border-[#263653] bg-[#0b1120] p-3">
                <p className="text-xs font-extrabold text-white">Repasse da adquirente · cartão</p>
                <p className="mt-1 text-lg font-extrabold text-amber-200">{money(1300)}</p>
                <p className="text-[11px] text-slate-400">Previsto para 20/12/2026 · ainda não creditado.</p>
                <p className="mt-2 text-[10px] text-slate-500">Ação: conferir o lote no CSV da operadora e no extrato bancário.</p>
              </article>
            </div>
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/5 p-3 text-xs leading-relaxed text-amber-100">
              As taxas de {money(SAMPLE.cardFees)} foram descontadas, mas a diferença contratual ainda não foi apurada. É necessário comparar o contrato vigente com as operações reais do CSV. Nenhum excedente ou recuperação é presumido.
            </div>
            <a href="#per-recuperar" className="inline-flex rounded-lg border border-amber-400/40 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-500/10">
              Abrir recuperação real: fiado, recebíveis e taxas
            </a>
          </>
        )}

        {stage === 'agir' && (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              <Metric label="Valor recuperado" value={money(SAMPLE.recovered)} detail="Somente após entrada efetiva e comprovada." />
              <Metric label="Economia confirmada" value={money(SAMPLE.confirmedSavings)} detail="Somente após alteração comprovada de custo." />
              <Metric label="Perda evitada comprovada" value={money(SAMPLE.avoidedLoss)} detail="Sem evidência, permanece em zero." />
            </div>
            <div className="space-y-2">
              {[
                { title: 'Confirmar o fiado com a Oficina Horizonte', detail: 'Responsável: proprietário · prazo: 16/12/2026 · evidência: venda e confirmação do recebimento.', amount: money(950) },
                { title: 'Conciliar o repasse da adquirente', detail: 'Responsável: financeiro · prazo: 17/12/2026 · evidência: CSV da operadora e crédito no extrato.', amount: money(1300) },
                { title: 'Auditar as taxas de cartão', detail: 'Responsável: financeiro · prazo: 18/12/2026 · evidência: contrato vigente e arquivo detalhado de operações.', amount: 'Diferença ainda desconhecida' },
              ].map((action) => (
                <article key={action.title} className="rounded-xl border border-[#263653] bg-[#0b1120] p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-xs font-extrabold text-white">{action.title}</p>
                    <span className="text-xs font-bold text-emerald-200">{action.amount}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{action.detail}</p>
                </article>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">Abrir WhatsApp, criar lembrete ou marcar uma tarefa não significa que o cliente pagou. O P.E.R. só altera os resultados quando a execução e a evidência forem confirmadas.</p>
            <a href="#per-agir" className="inline-flex rounded-lg border border-emerald-400/40 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-500/10">
              Abrir Central real de Ações P.E.R.
            </a>
          </>
        )}
      </div>
    </section>
  );
};

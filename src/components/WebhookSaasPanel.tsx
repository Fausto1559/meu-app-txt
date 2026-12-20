import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { FinancialRecord } from '../types/finance';

interface WebhookSaasPanelProps {
  todayISO: string;
  onAddRecord: (rec: Omit<FinancialRecord, 'id'>) => void;
  onNotify: (msg: string) => void;
}

/**
 * Painel temporariamente informativo: não gera cobranças, eventos sintéticos
 * nem lançamentos financeiros. A confirmação de pagamentos depende do webhook
 * Asaas autenticado e de persistência server-side efetivamente configurada.
 */
export const WebhookSaasPanel: React.FC<WebhookSaasPanelProps> = () => (
  <section
    aria-labelledby="webhook-security-title"
    className="rounded-2xl border border-amber-500/30 bg-slate-950/70 p-5 space-y-3"
  >
    <div className="flex items-center gap-2 text-amber-300">
      <ShieldCheck className="h-5 w-5" aria-hidden="true" />
      <span className="text-xs font-bold uppercase tracking-wider">Integração protegida</span>
    </div>
    <h3 id="webhook-security-title" className="text-base font-bold text-white">
      Painel de webhooks em validação operacional
    </h3>
    <p className="text-sm leading-relaxed text-slate-300">
      As simulações antigas foram desativadas. Este painel não cria cobranças,
      não inventa pagamentos e não registra lançamentos financeiros fictícios.
    </p>
    <p className="text-sm leading-relaxed text-slate-400">
      A confirmação automática só deve ser considerada ativa depois que o
      token do Asaas e a chave administrativa do Supabase estiverem configurados
      no servidor e um evento real de homologação tiver sido recebido,
      persistido e conciliado com sucesso.
    </p>
    <p className="text-xs text-slate-500">
      Até essa validação, pagamentos e liberações de acesso não devem ser
      presumidos a partir de mensagens ou exemplos exibidos nesta tela.
    </p>
  </section>
);

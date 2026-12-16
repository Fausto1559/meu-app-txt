export function buildManualWhatsAppReminderUrl(input: {
  phone: string | null | undefined;
  customerName: string;
  description: string;
  dueDate: string;
  openBalanceLabel: string;
}): string | null {
  const digits = String(input.phone ?? '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) return null;

  const international = digits.length <= 11 ? '55' + digits : digits;
  if (!/^55\d{10,11}$/.test(international)) return null;

  const name = input.customerName.trim() || 'Olá';
  const description = input.description.trim() || 'seu recebimento';
  const message = [
    'Olá, ' + name + '! Tudo bem?',
    'Estou conferindo os recebimentos de ' + description + ', com vencimento em ' + input.dueDate + '.',
    'O saldo em aberto é ' + input.openBalanceLabel + '.',
    'Quando puder, poderia me informar uma previsão de pagamento? Se já realizou, por favor desconsidere esta mensagem.',
  ].join('\n');

  return 'https://wa.me/' + international + '?text=' + encodeURIComponent(message);
}

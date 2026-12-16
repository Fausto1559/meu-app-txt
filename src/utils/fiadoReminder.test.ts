import { describe, expect, it } from 'vitest';
import { buildManualWhatsAppReminderUrl } from './fiadoReminder';

describe('manual WhatsApp reminder', () => {
  it('prepares a message without sending it and normalizes a Brazilian phone', () => {
    const url = buildManualWhatsAppReminderUrl({
      phone: '(11) 99999-0000',
      customerName: 'Ana',
      description: 'Pedido 123',
      dueDate: '16/12/2026',
      openBalanceLabel: 'R$ 120,00',
    });
    expect(url).not.toBeNull();
    expect(url!).toContain('https://wa.me/5511999990000?text=');
    expect(decodeURIComponent(url!.split('?text=')[1])).toContain('saldo em aberto é R$ 120,00');
    expect(decodeURIComponent(url!.split('?text=')[1])).toContain('\\n');
  });

  it('does not create a contact link for an invalid or missing phone', () => {
    expect(buildManualWhatsAppReminderUrl({
      phone: '123',
      customerName: 'Ana',
      description: 'Pedido',
      dueDate: '16/12/2026',
      openBalanceLabel: 'R$ 10,00',
    })).toBeNull();
    expect(buildManualWhatsAppReminderUrl({
      phone: null,
      customerName: 'Ana',
      description: 'Pedido',
      dueDate: '16/12/2026',
      openBalanceLabel: 'R$ 10,00',
    })).toBeNull();
  });
});

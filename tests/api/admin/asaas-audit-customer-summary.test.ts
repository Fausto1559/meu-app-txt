import { describe, expect, it } from 'vitest';
import { summarizeAsaasCustomerRelationship } from '../../../api/_lib/asaasAuditCustomerSummary';

describe('summarizeAsaasCustomerRelationship', () => {
  it('confirms the existing local customer using the exact local link', () => {
    const result = summarizeAsaasCustomerRelationship({
      customer: { id: 'cus-linked', externalReference: 'user-1', email: 'owner@example.com' },
      subscriptions: [{ id: 'sub-1', customer: 'cus-linked', status: 'ACTIVE' }],
      payments: [{ id: 'pay-1', customer: 'cus-linked', status: 'RECEIVED' }],
      userId: 'user-1', email: 'owner@example.com', localCustomerId: 'cus-linked',
    });
    expect(result).toMatchObject({
      relationship: 'local_linked', localLinked: true, externalReferenceMatches: true,
      subscriptionCount: 1, activeSubscriptionCount: 1, paymentCount: 1, paidPaymentCount: 1,
      paymentStatuses: ['RECEIVED'],
    });
  });

  it('does not link a same-email candidate without exact reference or local link', () => {
    const result = summarizeAsaasCustomerRelationship({
      customer: { id: 'cus-extra', email: ' OWNER@example.com ' },
      subscriptions: [], payments: [],
      userId: 'user-1', email: 'owner@example.com', localCustomerId: 'cus-linked',
    });
    expect(result).toMatchObject({
      relationship: 'email_only_candidate', localLinked: false, externalReferenceMatches: false,
      emailMatches: true, subscriptionCount: 0, paymentCount: 0, paymentStatuses: [],
    });
  });

  it('shows a candidate’s own financial history without auto-linking it', () => {
    const result = summarizeAsaasCustomerRelationship({
      customer: { id: 'cus-extra', email: 'owner@example.com' },
      subscriptions: [{ id: 'sub-extra', customer: 'cus-extra', status: 'INACTIVE' }],
      payments: [
        { id: 'pay-extra-1', customer: 'cus-extra', status: 'RECEIVED' },
        { id: 'pay-extra-2', customer: 'cus-extra', status: 'PENDING' },
      ],
      userId: 'user-1', email: 'owner@example.com', localCustomerId: 'cus-linked',
    });
    expect(result).toMatchObject({
      relationship: 'email_only_candidate', localLinked: false,
      subscriptionCount: 1, activeSubscriptionCount: 0, paymentCount: 2, paidPaymentCount: 1,
      paymentStatuses: ['PENDING', 'RECEIVED'],
    });
  });
});

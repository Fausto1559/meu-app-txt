export type AsaasAuditCustomerCandidate = { id?: string; externalReference?: string; email?: string };
export type AsaasAuditSubscriptionCandidate = { id?: string; customer?: string; status?: string };
export type AsaasAuditPaymentCandidate = { id?: string; customer?: string; status?: string };

export function summarizeAsaasCustomerRelationship(input: {
  customer: AsaasAuditCustomerCandidate;
  subscriptions: AsaasAuditSubscriptionCandidate[];
  payments: AsaasAuditPaymentCandidate[];
  userId: string;
  email: string;
  localCustomerId: string | null;
}) {
  const customerId = input.customer.id ?? null;
  const externalReferenceMatches = Boolean(customerId) && input.customer.externalReference === input.userId;
  const emailMatches = (input.customer.email ?? '').trim().toLowerCase() === input.email.trim().toLowerCase();
  const localLinked = Boolean(customerId) && customerId === input.localCustomerId;
  const subscriptions = input.subscriptions.filter(item => item.customer === customerId);
  const payments = input.payments.filter(item => item.customer === customerId);
  const paymentStatuses = [...new Set(payments.map(item => (item.status ?? '').trim().toUpperCase()).filter(Boolean))].sort();

  return {
    id: customerId,
    externalReferenceMatches,
    emailMatches,
    localLinked,
    relationship: localLinked ? 'local_linked' as const
      : externalReferenceMatches ? 'exact_reference' as const
      : emailMatches ? 'email_only_candidate' as const
      : 'unconfirmed' as const,
    subscriptionCount: subscriptions.length,
    activeSubscriptionCount: subscriptions.filter(item => (item.status ?? '').toUpperCase() === 'ACTIVE').length,
    paymentCount: payments.length,
    paidPaymentCount: payments.filter(item => ['RECEIVED', 'CONFIRMED'].includes((item.status ?? '').toUpperCase())).length,
    paymentStatuses,
  };
}

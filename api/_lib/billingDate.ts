/** Shared first-charge date rule for preview and final checkout. Dates are calendar dates in UTC. */
export function getFirstChargeDate(trialEndsAt: string, now: Date = new Date()): string {
  const trialEnd = new Date(trialEndsAt);
  if (!Number.isFinite(trialEnd.getTime())) {
    throw new Error('Data final do período gratuito inválida.');
  }
  const dueDate = trialEnd.getTime() > now.getTime()
    ? trialEnd
    : new Date(now.getTime() + 86400000);
  return dueDate.toISOString().slice(0, 10);
}

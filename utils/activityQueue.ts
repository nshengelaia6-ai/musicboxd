export type QueueActivity = {
  id: string;
  user_id: string;
  activity_type: string;
  item_key: string;
  data: Record<string, unknown>;
};

export function pendingActivityKey(userId: string): string {
  return `pending_activity_sync_${userId}`;
}

export function normalizePendingActivities(
  parsed: unknown,
  createId: () => string
): QueueActivity[] {
  if (!Array.isArray(parsed)) {
    throw new Error('Pending activity queue has invalid format.');
  }

  return parsed.map((item) => {
    if (!item || typeof item !== 'object') {
      throw new Error('Pending activity queue contains an invalid item.');
    }

    const activity = item as Partial<QueueActivity>;

    return {
      ...activity,
      id: typeof activity.id === 'string' && activity.id
        ? activity.id
        : createId(),
    } as QueueActivity;
  });
}

export function getRemainingActivities(
  pending: QueueActivity[],
  sent: number
): QueueActivity[] {
  return pending.slice(sent);
}

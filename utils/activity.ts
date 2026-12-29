import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { supabase } from '@/utils/supabase';
import {
  pendingActivityKey,
  normalizePendingActivities,
  getRemainingActivities,
} from '@/utils/activityQueue';

export type ActivityType =
  | 'listened'
  | 'liked'
  | 'wants_to_listen'
  | 'reviewed'
  | 'created_list'
  | 'liked_list'
  | 'followed_artist';

type PendingActivity = {
  id: string;
  user_id: string;
  activity_type: ActivityType;
  item_key: string;
  data: Record<string, any>;
};

let queueOperation: Promise<void> = Promise.resolve();

async function withQueueLock<T>(operation: () => Promise<T>): Promise<T> {
  const previous = queueOperation;
  let release!: () => void;
  queueOperation = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

const pendingKey = pendingActivityKey;

export async function getPendingActivityCount(): Promise<number> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError) throw userError;
  if (!user) return 0;

  return withQueueLock(async () => (await readPending(user.id)).length);
}

async function readPending(userId: string): Promise<PendingActivity[]> {
  try {
    const raw = await AsyncStorage.getItem(pendingKey(userId));
    if (!raw) return [];

    const parsed = JSON.parse(raw);
    const normalized = normalizePendingActivities(
      parsed,
      () => Crypto.randomUUID()
    ) as PendingActivity[];

    await AsyncStorage.setItem(
      pendingKey(userId),
      JSON.stringify(normalized)
    );

    return normalized;
  } catch (error) {
    console.error('Could not read pending activity queue:', error);
    throw error;
  }
}
/**
 * Retries activity rows that could not be sent earlier.
 * Returns the number of rows still waiting to sync.
 */
export async function flushPendingActivities(expectedUserId?: string): Promise<number> {
  try {
    return await withQueueLock(async () => {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user || (expectedUserId && user.id !== expectedUserId)) return 0;

      const key = pendingKey(user.id);
      const pending = await readPending(user.id);
      if (!pending.length) return 0;

      let sent = 0;

      for (const item of pending) {
        const { error } = await supabase
          .from('user_activity')
          .upsert(item, { onConflict: 'id' });

        if (error) {
          console.error('Pending activity sync failed:', error);
          break;
        }

        sent += 1;
      }

      const remaining = getRemainingActivities(pending, sent);

      if (remaining.length) {
        await AsyncStorage.setItem(key, JSON.stringify(remaining));
      } else {
        await AsyncStorage.removeItem(key);
      }

      return remaining.length;
    });
  } catch (error) {
    console.error('Could not sync pending activity:', error);
    throw error;
  }
}

export async function recordActivity(
  activityType: ActivityType,
  itemKey: string,
  data: Record<string, any>
): Promise<boolean> {
  try {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError) throw userError;
    if (!user) return false;

    const activity: PendingActivity = {
      id: Crypto.randomUUID(),
      user_id: user.id,
      activity_type: activityType,
      item_key: String(itemKey),
      data,
    };

    await withQueueLock(async () => {
      const pending = await readPending(user.id);
      pending.push(activity);
      await AsyncStorage.setItem(
        pendingKey(user.id),
        JSON.stringify(pending)
      );
    });

    await flushPendingActivities(user.id);

    return await withQueueLock(async () => {
      const pending = await readPending(user.id);
      return !pending.some((item) => item.id === activity.id);
    });
  } catch (error) {
    console.error('Activity recording failed:', error);
    return false;
  }
}

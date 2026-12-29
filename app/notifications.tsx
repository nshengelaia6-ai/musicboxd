
import { useAppTheme } from '@/context/ThemeContext';
import { supabase } from '@/utils/supabase';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

type NotificationRow = {
  id: string;
  notification_type: string;
  actor_id: string | null;
  entity_id: string | null;
  data: Record<string, any>;
  created_at: string;
  read_at: string | null;
  actor?: { username?: string; avatar_url?: string | null } | null;
};

const copy: Record<string, string> = {
  new_follower: 'started following you',
  review_like: 'liked your review',
  review_reply: 'replied to your review',
  list_like: 'liked your list',
};

function timeAgo(value: string) {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 60000)
  );

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { backgroundColor, accentColor } = useAppTheme();

  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (!sessionData.session) {
        setItems([]);
        return;
      }

      const { data: auth, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;

      if (!auth.user) {
        setItems([]);
        return;
      }

      const { data, error: queryError } = await supabase
        .from('notifications')
        .select(
          'id,notification_type,actor_id,entity_id,data,created_at,read_at,actor:users!notifications_actor_id_fkey(username,avatar_url)'
        )
        .eq('recipient_id', auth.user.id)
        .order('created_at', { ascending: false })
        .limit(100);

      if (queryError) throw queryError;

      setItems((data || []) as NotificationRow[]);
    } catch (e) {
      console.error('Notifications load failed:', e);
      setError('Could not load notifications. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();

      const channel = supabase
        .channel('my-notifications')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'notifications',
          },
          () => {
            void load();
          }
        )
        .subscribe();

      return () => {
        void supabase.removeChannel(channel);
      };
    }, [load])
  );

  const openNotification = async (item: NotificationRow) => {
    if (!item.read_at) {
      const now = new Date().toISOString();

      setItems(current =>
        current.map(row =>
          row.id === item.id ? { ...row, read_at: now } : row
        )
      );

      const { error: updateError } = await supabase
        .from('notifications')
        .update({ read_at: now })
        .eq('id', item.id);

      if (updateError) {
        console.error('Notification update failed:', updateError);
      }
    }

    if (item.notification_type === 'new_follower' && item.actor_id) {
      router.push(`/user/${item.actor_id}` as any);
    } else if (
      item.notification_type === 'review_like' ||
      item.notification_type === 'review_reply'
    ) {
      if (item.entity_id) {
        router.push(`/review/${item.entity_id}` as any);
      }
    } else if (item.notification_type === 'list_like' && item.actor_id) {
      router.push({
        pathname: '/lists',
        params: { userId: item.actor_id },
      } as any);
    }
  };

  const unreadCount = items.filter(item => !item.read_at).length;

  return (
    <View style={[styles.container, { backgroundColor }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Notifications</Text>
        {unreadCount > 0 && (
          <Text style={[styles.unreadCount, { color: accentColor }]}>
            {unreadCount} new
          </Text>
        )}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={accentColor} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.message}>{error}</Text>
          <TouchableOpacity onPress={() => void load()}>
            <Text style={[styles.retry, { color: accentColor }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : items.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.message}>You&apos;re all caught up.</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor={accentColor}
            />
          }
        >
          {items.map(item => (
            <TouchableOpacity
              key={item.id}
              style={[
                styles.notification,
                !item.read_at && styles.unread,
              ]}
              onPress={() => void openNotification(item)}
            >
              {item.actor?.avatar_url ? (
                <Image
                  source={{ uri: item.actor.avatar_url }}
                  style={styles.avatar}
                />
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Text style={styles.avatarText}>
                    {(item.actor?.username || '?').charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}

              <View style={styles.content}>
                <Text style={styles.description}>
                  <Text style={styles.username}>
                    {item.actor?.username || 'Someone'}
                  </Text>
                  {' '}
                  {copy[item.notification_type] || 'interacted with you'}
                </Text>
                <Text style={styles.time}>{timeAgo(item.created_at)}</Text>
              </View>

              {!item.read_at && <View style={styles.dot} />}
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '700',
  },
  unreadCount: {
    fontSize: 13,
    fontWeight: '600',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  message: {
    color: '#999999',
    fontSize: 14,
    textAlign: 'center',
  },
  retry: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: '600',
  },
  list: {
    paddingHorizontal: 16,
    paddingBottom: 30,
  },
  notification: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#333333',
    gap: 12,
  },
  unread: {
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  avatarPlaceholder: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#333333',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  content: {
    flex: 1,
  },
  description: {
    color: '#CCCCCC',
    fontSize: 14,
    lineHeight: 20,
  },
  username: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  time: {
    color: '#777777',
    fontSize: 12,
    marginTop: 4,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#00E054',
  },
});

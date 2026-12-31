import { useAppTheme } from '@/context/ThemeContext';
import { supabase } from '@/utils/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

function getMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getMonthlyFavStorageKey(userId: string | null) {
  return `monthly_fav_${userId || 'guest'}_${getMonthKey()}`;
}

function isValidLegacyMonthlyFavData(raw: string | null): boolean {
  if (raw === null) return false;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length <= 3;
  } catch {
    return false;
  }
}

async function readPendingMonthlyFavSlots(
  userId: string,
  monthKey = getMonthKey()
): Promise<number[]> {
  const raw = await AsyncStorage.getItem(`monthly_fav_pending_${userId}_${monthKey}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? [...new Set(parsed.map(Number).filter((slot) => Number.isInteger(slot) && slot >= 0 && slot <= 2))]
      : [];
  } catch {
    return [];
  }
}

async function markMonthlyFavSlotPending(
  slot: number,
  userId: string,
  monthKey = getMonthKey()
) {
  const slots = await readPendingMonthlyFavSlots(userId, monthKey);
  if (!slots.includes(slot)) slots.push(slot);
  await AsyncStorage.setItem(
    `monthly_fav_pending_${userId}_${monthKey}`,
    JSON.stringify(slots)
  );
}

async function clearMonthlyFavSlotPending(
  slot: number,
  userId: string,
  monthKey = getMonthKey()
) {
  const slots = (await readPendingMonthlyFavSlots(userId, monthKey)).filter((item) => item !== slot);
  const key = `monthly_fav_pending_${userId}_${monthKey}`;
  if (slots.length) {
    await AsyncStorage.setItem(key, JSON.stringify(slots));
  } else {
    await AsyncStorage.removeItem(key);
  }
}

async function loadFriendActivityRows(friendIds: string[]) {
  if (friendIds.length === 0) return [];

  // The home feed only displays the newest 12 cards. Bound the query so a
  // large friend network cannot trigger an unbounded pagination loop.
  const { data, error } = await supabase
    .from('user_activity')
    .select('id,user_id,activity_type,item_key,data,created_at')
    .in('user_id', friendIds)
    .in('activity_type', ['listened', 'reviewed'])
    .order('created_at', { ascending: false })
    .limit(300);

  if (error) throw error;
  const loggedKeys = new Set(
    (data || [])
      .filter((entry: any) => entry.activity_type === 'listened' && entry.data?.source === 'review_log')
      .map((entry: any) => `${entry.user_id}:${entry.data?.type || 'album'}:${entry.item_key}`)
  );
  return (data || []).filter((entry: any) => {
    if (entry.activity_type === 'listened') return entry.data?.source === 'review_log';
    if (entry.activity_type === 'reviewed') {
      const key = `${entry.user_id}:${entry.data?.type || 'album'}:${entry.item_key}`;
      return !loggedKeys.has(key);
    }
    return true;
  });
}

export default function Home() {
  const router = useRouter();
  const { backgroundColor, accentColor } = useAppTheme();

  const [displayName, setDisplayName] = useState('');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [, setUnreadNotificationCount] = useState(0);

  const [newFromFriends, setNewFromFriends] = useState<any[]>([]);
  const [popularThisWeek, setPopularThisWeek] = useState<any[]>([]);
  const [friendFeedLoading, setFriendFeedLoading] = useState(true);
  const [friendFeedError, setFriendFeedError] = useState('');
  const [popularThisWeekLoading, setPopularThisWeekLoading] = useState(true);
  const [popularThisWeekError, setPopularThisWeekError] = useState('');
  const friendIdsRef = useRef<Set<string>>(new Set());

  // Monthly Favs
  const [monthlyFavs, setMonthlyFavs] = useState<any[]>([]);
  const [friendsMonthlyFavs, setFriendsMonthlyFavs] = useState<any[]>([]);
  const [friendsMonthlyHasFriends, setFriendsMonthlyHasFriends] = useState(false);
  const [friendsMonthlyLoading, setFriendsMonthlyLoading] = useState(true);
  const [friendsMonthlyError, setFriendsMonthlyError] = useState('');

  const [pickerVisible, setPickerVisible] = useState(false);
  const [detailVisible, setDetailVisible] = useState(false);
  const [activeFavIndex, setActiveFavIndex] = useState(0);

  // Spotify song search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searchingTracks, setSearchingTracks] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<any>(null);
  const [comment, setComment] = useState('');
  const [editingCommentOnly, setEditingCommentOnly] = useState(false);
  const [savingFavorite, setSavingFavorite] = useState(false);
  const [formError, setFormError] = useState('');
  const [sessionVersion, setSessionVersion] = useState(0);

  // Re-load Monthly Favs whenever the authenticated Supabase account changes.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        setSessionVersion((version) => version + 1);
      }
    });
    return () => {
      data.subscription.unsubscribe();
    };
  }, []);

  // Load Monthly Favs shared by friends only.
  const loadPublicMonthlyFavs = useCallback(async (userId: string | null) => {
    setFriendsMonthlyLoading(true);
    setFriendsMonthlyError('');

    try {
      if (!userId) {
        setFriendsMonthlyFavs([]);
        setFriendsMonthlyHasFriends(false);
        return;
      }

      const [
        { data: outgoingRows, error: outgoingError },
        { data: incomingRows, error: incomingError },
      ] = await Promise.all([
        supabase
          .from('friendships')
          .select('friend_id')
          .eq('user_id', userId),
        supabase
          .from('friendships')
          .select('user_id')
          .eq('friend_id', userId),
      ]);

      if (outgoingError) throw outgoingError;
      if (incomingError) throw incomingError;

      const incomingIds = new Set(
        (incomingRows || []).map((row: any) => row.user_id).filter(Boolean)
      );
      const friendIds = [
        ...new Set(
          (outgoingRows || [])
            .map((row: any) => row.friend_id)
            .filter((id: string) => id && incomingIds.has(id))
        ),
      ];

      if (friendIds.length === 0) {
        setFriendsMonthlyFavs([]);
        setFriendsMonthlyHasFriends(false);
        return;
      }

      setFriendsMonthlyHasFriends(true);

      const { data, error } = await supabase
        .from('monthly_favorites')
        .select(
          'id,user_id,username,month_key,slot_index,track_id,track_name,artist_name,cover_url,spotify_url,comment,picked_at'
        )
        .eq('month_key', getMonthKey())
        .in('user_id', friendIds)
        .order('picked_at', { ascending: false });

      if (error) throw error;

      const { data: friendProfiles, error: profilesError } = await supabase
        .from('users')
        .select('id,username')
        .in('id', friendIds);
      if (profilesError) throw profilesError;

      const usernamesById = new Map(
        (friendProfiles || []).map((profile: any) => [profile.id, profile.username || 'User'])
      );
      setFriendsMonthlyFavs((data || []).map((favorite: any) => ({
        ...favorite,
        username: usernamesById.get(favorite.user_id) || 'User',
      })));
    } catch (error) {
      console.log('Public Monthly Favs failed:', error);
      setFriendsMonthlyFavs([]);
      setFriendsMonthlyError(
        'Monthly favorites are temporarily unavailable.'
      );
    } finally {
      setFriendsMonthlyLoading(false);
    }
  }, []);


  // Load own favorites, profile and authenticated user
  useFocusEffect(
    useCallback(() => {
      // This value intentionally recreates the focus callback after an auth change.
      void sessionVersion;
      let active = true;

      async function loadData() {
        try {
          const [profileRaw, userId] = await Promise.all([
            AsyncStorage.getItem('profile'),
            AsyncStorage.getItem('supabase_user_id'),
          ]);

          const {
            data: { session },
          } = await supabase.auth.getSession();
          const user = session?.user ?? null;
          const storageKey = getMonthlyFavStorageKey(user?.id || null);

          // Migrate the legacy unscoped current-month key only when the last
          // stored account marker confirms ownership. Otherwise leave it
          // untouched rather than risk exposing another account's data.
          if (user?.id && userId === user.id) {
            const accountData = await AsyncStorage.getItem(storageKey);
            const legacyKey = `monthly_fav_${getMonthKey()}`;
            const legacyData = await AsyncStorage.getItem(legacyKey);
            if (accountData === null && isValidLegacyMonthlyFavData(legacyData)) {
              await AsyncStorage.setItem(storageKey, legacyData as string);
              await AsyncStorage.removeItem(legacyKey);
            }
          }

          const rawFavorite = await AsyncStorage.getItem(storageKey);

          if (!active) return;

          const parsedLocal = rawFavorite ? JSON.parse(rawFavorite) : [];
          const localFavorites = (Array.isArray(parsedLocal)
            ? parsedLocal
            : parsedLocal
              ? [parsedLocal]
              : []).slice(0, 3);

          let favorites = localFavorites;

          // Upgrade legacy unscoped pending markers and local month data only
          // when the cached account marker confirms the signed-in owner.
          if (user?.id && userId === user.id) {
            const allStorageKeys = await AsyncStorage.getAllKeys();
            for (const legacyPendingKey of allStorageKeys) {
              const match = legacyPendingKey.match(/^monthly_fav_pending_(\d{4}-(?:0[1-9]|1[0-2]))$/);
              if (!match) continue;
              const month = match[1];
              const scopedPendingKey = `monthly_fav_pending_${user.id}_${month}`;
              const existingScopedPending = await AsyncStorage.getItem(scopedPendingKey);
              const legacyPending = await AsyncStorage.getItem(legacyPendingKey);
              if (legacyPending !== null) {
                try {
                  const legacySlots = JSON.parse(legacyPending);
                  if (Array.isArray(legacySlots)) {
                    const validLegacySlots = legacySlots
                      .map(Number)
                      .filter((slot: number) => Number.isInteger(slot) && slot >= 0 && slot <= 2);
                    let existingSlots: number[] = [];
                    if (existingScopedPending !== null) {
                      const parsedExisting = JSON.parse(existingScopedPending);
                      if (Array.isArray(parsedExisting)) {
                        existingSlots = parsedExisting
                          .map(Number)
                          .filter((slot: number) => Number.isInteger(slot) && slot >= 0 && slot <= 2);
                      }
                    }
                    const mergedSlots = [...new Set([...existingSlots, ...validLegacySlots])];
                    if (mergedSlots.length) {
                      await AsyncStorage.setItem(scopedPendingKey, JSON.stringify(mergedSlots));
                    }
                    await AsyncStorage.removeItem(legacyPendingKey);
                  }
                } catch {
                  // Keep malformed legacy markers untouched for manual recovery.
                }
              }

              const legacyMonthKey = `monthly_fav_${month}`;
              const scopedMonthKey = `monthly_fav_${user.id}_${month}`;
              const scopedMonthData = await AsyncStorage.getItem(scopedMonthKey);
              const legacyMonthData = await AsyncStorage.getItem(legacyMonthKey);
              if (scopedMonthData === null && isValidLegacyMonthlyFavData(legacyMonthData)) {
                await AsyncStorage.setItem(scopedMonthKey, legacyMonthData as string);
                await AsyncStorage.removeItem(legacyMonthKey);
              }
            }
          }

          // Retry every pending month for this account. A pending deletion from
          // a previous month must not be stranded when the calendar changes.
          if (user?.id) {
            const pendingPrefix = `monthly_fav_pending_${user.id}_`;
            const pendingKeys = (await AsyncStorage.getAllKeys())
              .filter((key) => key.startsWith(pendingPrefix));
            for (const pendingKey of pendingKeys) {
              const pendingMonth = pendingKey.slice(pendingPrefix.length);
              if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(pendingMonth)) continue;
              const pendingSlots = await readPendingMonthlyFavSlots(user.id, pendingMonth);
              const pendingStorageKey = `monthly_fav_${user.id}_${pendingMonth}`;
              const pendingRaw = await AsyncStorage.getItem(pendingStorageKey);
              let pendingFavorites: any[];
              try {
                // A missing or malformed local snapshot is not proof that a
                // pending slot was intentionally deleted. Preserve the marker
                // rather than accidentally deleting valid cloud data.
                if (pendingRaw === null) continue;
                const parsed = JSON.parse(pendingRaw);
                if (!Array.isArray(parsed) || parsed.length > 3) continue;
                pendingFavorites = parsed;
              } catch {
                continue;
              }

              for (const slot of pendingSlots) {
                const localFavorite = pendingFavorites[slot] ?? null;
                let syncError: any = null;
                if (localFavorite) {
                  const { error } = await supabase
                    .from('monthly_favorites')
                    .upsert({
                      user_id: user.id,
                      username: displayName || user.user_metadata?.username || 'Music lover',
                      month_key: pendingMonth,
                      slot_index: slot,
                      track_id: localFavorite.id,
                      track_name: localFavorite.name,
                      artist_name: localFavorite.artist || '',
                      cover_url: localFavorite.cover || '',
                      spotify_url: localFavorite.spotifyUrl || '',
                      comment: localFavorite.comment || '',
                      picked_at: localFavorite.pickedAt || new Date().toISOString(),
                    }, { onConflict: 'user_id,month_key,slot_index' });
                  syncError = error;
                } else {
                  const { error } = await supabase
                    .from('monthly_favorites')
                    .delete()
                    .eq('user_id', user.id)
                    .eq('month_key', pendingMonth)
                    .eq('slot_index', slot);
                  syncError = error;
                }

                if (!syncError) {
                  await clearMonthlyFavSlotPending(slot, user.id, pendingMonth);
                } else {
                  console.log('Monthly Favs pending sync will retry:', syncError);
                }
              }
            }

            if (!active) return;

            const { data: cloudFavorites, error: cloudError } = await supabase
              .from('monthly_favorites')
              .select('slot_index,track_id,track_name,artist_name,cover_url,spotify_url,comment,picked_at')
              .eq('user_id', user.id)
              .eq('month_key', getMonthKey())
              .order('slot_index', { ascending: true });

            if (cloudError) {
              console.log('Could not restore Monthly Favs from cloud:', cloudError);
            } else {
              if (!active) return;
              const cloudSnapshot: any[] = [null, null, null];
              (cloudFavorites || []).forEach((item: any) => {
                const slot = Number(item.slot_index);
                if (!Number.isInteger(slot) || slot < 0 || slot > 2) return;
                cloudSnapshot[slot] = {
                  id: item.track_id,
                  name: item.track_name,
                  artist: item.artist_name || '',
                  cover: item.cover_url || '',
                  spotifyUrl: item.spotify_url || '',
                  comment: item.comment || '',
                  pickedAt: item.picked_at,
                };
              });

              const stillPending = new Set(await readPendingMonthlyFavSlots(user.id));
              stillPending.forEach((slot) => {
                cloudSnapshot[slot] = localFavorites[slot] ?? null;
              });
              favorites = cloudSnapshot;
              await AsyncStorage.setItem(storageKey, JSON.stringify(favorites));
            }
          }

          if (active) setMonthlyFavs(favorites);

          setCurrentUserId(user?.id || userId);
          const activeUserId = user?.id || userId;
          if (activeUserId) {
            const { count, error: notificationCountError } = await supabase
              .from('notifications')
              .select('id', { count: 'exact', head: true })
              .eq('recipient_id', activeUserId)
              .is('read_at', null);
            if (!notificationCountError && active) setUnreadNotificationCount(count || 0);
          }

          let savedUsername = '';
          if (user?.id) {
            const { data: ownProfile, error: ownProfileError } = await supabase
              .from('users')
              .select('username')
              .eq('id', user.id)
              .maybeSingle();
            if (ownProfileError) {
              console.log('Could not refresh current username:', ownProfileError);
            } else {
              savedUsername = ownProfile?.username?.trim() || '';
            }
          }

          let cachedUsername = '';
          try {
            cachedUsername = profileRaw ? JSON.parse(profileRaw)?.username || '' : '';
          } catch {
            cachedUsername = '';
          }
          setDisplayName(
            savedUsername ||
            user?.user_metadata?.username ||
            cachedUsername ||
            ''
          );

          await loadPublicMonthlyFavs(user?.id || null);
        } catch (error) {
          console.log('Failed to load Monthly Favs data', error);
        }
      }

      loadData();

      return () => {
        active = false;
      };
    }, [loadPublicMonthlyFavs, displayName, sessionVersion])
  );

  useFocusEffect(
    useCallback(() => {
      if (!currentUserId) return;
      const refreshUnreadCount = async () => {
        const { count, error } = await supabase
          .from('notifications')
          .select('id', { count: 'exact', head: true })
          .eq('recipient_id', currentUserId)
          .is('read_at', null);
        if (!error) setUnreadNotificationCount(count || 0);
      };
      const channel = supabase
        .channel(`home-notifications-${currentUserId}`)
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'notifications',
          filter: `recipient_id=eq.${currentUserId}`,
        }, () => { void refreshUnreadCount(); })
        .subscribe();
      return () => { void supabase.removeChannel(channel); };
    }, [currentUserId])
  );

  // Load globally aggregated track popularity from the last seven days.
  // The database function returns counts only, never individual listening activity.
  const loadPopularThisWeek = useCallback(async () => {
    setPopularThisWeekLoading(true);
    setPopularThisWeekError('');

    try {
      const { data, error } = await supabase.rpc('get_popular_tracks_this_week');
      if (error) throw error;
      setPopularThisWeek(data || []);
    } catch (error) {
      console.log('Popular This Week failed', error);
      setPopularThisWeek([]);
      setPopularThisWeekError('Popular tracks are temporarily unavailable.');
    } finally {
      setPopularThisWeekLoading(false);
    }
  }, []);

  // Load friends activity from user_activity
  const loadFriendsActivity = useCallback(async (userId: string) => {
    setFriendFeedLoading(true);
    setFriendFeedError('');

    try {
      const { data: friendships, error: friendshipsError } = await supabase
        .from('friendships')
        .select('friend_id')
        .eq('user_id', userId);

      if (friendshipsError) throw friendshipsError;

      const friendIds = [
        ...new Set(
          (friendships || [])
            .map((friend: any) => friend.friend_id)
            .filter(Boolean)
        ),
      ];

      friendIdsRef.current = new Set(friendIds);

      if (friendIds.length === 0) {
        setNewFromFriends([]);
        return;
      }

      const [activities, usersResult] = await Promise.all([
        loadFriendActivityRows(friendIds),
        supabase
          .from('users')
          .select('id,username,avatar_url')
          .in('id', friendIds),
      ]);

      if (usersResult.error) throw usersResult.error;
      const users = usersResult.data;

      const usersById = new Map(
        (users || []).map((user: any) => [user.id, user])
      );

      // Both album and track activity belong in the feed. Keep the newest
      // event for each friend + item type + item ID, without hiding albums.
      const seenFriendItems = new Set<string>();
      const recentItems = (activities || [])
        .filter((activity: any) => {
          const itemType = activity.data?.type || 'album';
          const itemId = activity.item_key || activity.data?.id;
          return (
            (itemType === 'track' || itemType === 'album') &&
            !!itemId &&
            !!(activity.data?.name || activity.data?.albumName || itemId)
          );
        })
        .filter((activity: any) => {
          const itemType = activity.data?.type || 'album';
          const itemId = activity.item_key || activity.data?.id;
          const key = `${activity.user_id}:${itemType}:${itemId}`;
          if (seenFriendItems.has(key)) return false;
          seenFriendItems.add(key);
          return true;
        })
        .map((activity: any) => {
          const itemType = activity.data?.type || 'album';
          const itemId = activity.item_key || activity.data?.id;
          const user = usersById.get(activity.user_id);

          return {
            id: activity.id,
            item_id: itemId,
            item_type: itemType,
            activity_type: activity.activity_type,
            album_id: itemType === 'track'
              ? activity.data?.albumId || activity.data?.parentAlbumId || null
              : itemId,
            item_name:
              activity.data?.name ||
              activity.data?.albumName ||
              activity.data?.item_name ||
              (itemType === 'album' ? 'Unknown album' : 'Unknown track'),
            artist_name:
              activity.data?.artist_name ||
              activity.data?.artistName ||
              activity.data?.artist ||
              activity.data?.albumArtist ||
              activity.data?.artists ||
              '',
            cover_url:
              activity.data?.cover ||
              activity.data?.cover_url ||
              activity.data?.albumCover ||
              '',
            users: {
              username: user?.username || 'User',
              avatar_url: user?.avatar_url || null,
            },
            rating: activity.data?.rating ?? '',
            liked: Boolean(
              activity.data?.liked ||
              activity.data?.is_liked ||
              Number(activity.data?.likes_count) > 0
            ),
            review:
              typeof activity.data?.review === 'string'
                ? activity.data.review
                : typeof activity.data?.review_text === 'string'
                  ? activity.data.review_text
                  : '',
            created_at: activity.created_at,
          };
        });

      setNewFromFriends(recentItems);

    } catch (error) {
      console.log('Friends feed failed', error);
      setNewFromFriends([]);
      setFriendFeedError('Friends activity is temporarily unavailable.');
    } finally {
      setFriendFeedLoading(false);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (!currentUserId) {
        setFriendFeedLoading(false);
        return;
      }

      loadFriendsActivity(currentUserId);
      loadPopularThisWeek();

      const channel = supabase
        .channel(`friends-feed-${currentUserId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'music_review_likes',
          },
          () => {
            // A new review like changes the platform-wide weekly ranking.
            loadPopularThisWeek();
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'user_activity',
          },
          (payload) => {
            const activity = payload.new as any;
            const previousActivity = payload.old as any;
            const activityUserId = activity?.user_id || previousActivity?.user_id;

            // Friend activity and platform popularity have separate refresh
            // conditions so unrelated events do not cause extra RPC requests.
            if (
              !activityUserId ||
              (activityUserId !== currentUserId &&
                friendIdsRef.current.has(activityUserId))
            ) {
              loadFriendsActivity(currentUserId);
            }

            const popularityRows = [activity, previousActivity].filter(Boolean);
            const isUnidentifiedDelete =
              payload.eventType === 'DELETE' &&
              !previousActivity?.activity_type;
            const affectsTrackPopularity =
              popularityRows.some((row: any) =>
                ['listened', 'reviewed'].includes(row?.activity_type) &&
                row?.data?.type === 'track'
              ) || isUnidentifiedDelete;

            if (affectsTrackPopularity) {
              loadPopularThisWeek();
            }
          }
        )
        .subscribe();

      return () => {
        void supabase.removeChannel(channel);
      };
    }, [currentUserId, loadFriendsActivity, loadPopularThisWeek])
  );

  // Spotify track search
  useEffect(() => {
    if (
      !pickerVisible ||
      selectedTrack ||
      searchQuery.trim().length < 2
    ) {
      setSearchResults([]);
      setSearchingTracks(false);
      return;
    }

    let cancelled = false;

    const timer = setTimeout(async () => {
      setSearchingTracks(true);
      setFormError('');

      try {
        const { data, error } = await supabase.functions.invoke(
          'spotify-search',
          {
            body: {
              action: 'search',
              query: searchQuery.trim(),
              type: 'track',
            },
          }
        );

        if (error) throw error;

        if (!cancelled) {
          setSearchResults(data?.tracks?.items ?? []);
        }
      } catch (error) {
        console.log('Spotify track search failed:', error);

        if (!cancelled) {          setSearchResults([]);
          setFormError('Search failed. Please try again.');
        }
      } finally {
        if (!cancelled) {
          setSearchingTracks(false);
        }
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, pickerVisible, selectedTrack]);

  function openPicker(index: number) {
    setEditingCommentOnly(false);
    setActiveFavIndex(index);
    setSearchQuery('');
    setSearchResults([]);
    setSelectedTrack(null);
    setComment('');
    setFormError('');
    setPickerVisible(true);
  }

  function closePicker() {
    setPickerVisible(false);
    setFormError('');
    setSelectedTrack(null);
  }

  // Save selected song locally and, if logged in, publicly
  async function saveFavorite() {
    if (!selectedTrack) {
      setFormError('Please select a song first.');
      return;
    }

    const favorite = {
      id: selectedTrack.id,
      name: selectedTrack.name,
      artist:
        selectedTrack.artists
          ?.map((artist: any) => artist.name)
          .join(', ') || 'Unknown artist',
      cover: selectedTrack.album?.images?.[0]?.url || '',
      spotifyUrl: selectedTrack.external_urls?.spotify || '',
      comment: comment.trim(),
      pickedAt: editingCommentOnly
        ? monthlyFavs[activeFavIndex]?.pickedAt || new Date().toISOString()
        : new Date().toISOString(),
    };

    setSavingFavorite(true);
    setFormError('');

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const user = session?.user ?? null;
      const storageKey = getMonthlyFavStorageKey(user?.id || null);

      if (user) await markMonthlyFavSlotPending(activeFavIndex, user.id);

      const updatedFavorites = [...monthlyFavs];
      updatedFavorites[activeFavIndex] = favorite;

      // Keep the three positions stable.
      const finalFavorites = updatedFavorites.slice(0, 3);

      await AsyncStorage.setItem(
        storageKey,
        JSON.stringify(finalFavorites)
      );

      setMonthlyFavs(finalFavorites);

      // Public sync requires a real authenticated Supabase account.
      if (user) {
        const username =
          displayName ||
          user.user_metadata?.username ||
          'Music lover';

        const { error: saveError } = await supabase
          .from('monthly_favorites')
          .upsert(
            {
              user_id: user.id,
              username,
              month_key: getMonthKey(),
              slot_index: activeFavIndex,
              track_id: favorite.id,
              track_name: favorite.name,
              artist_name: favorite.artist,
              cover_url: favorite.cover,
              spotify_url: favorite.spotifyUrl,
              comment: favorite.comment,
              picked_at: favorite.pickedAt,
            },
            {
              onConflict: 'user_id,month_key,slot_index',
            }
          );

        if (saveError) {
          console.log('Public favorite sync failed:', saveError);
          setFormError(
            'Saved on this device. Sync will retry when your connection is available.'
          );
          return;
        }

        await clearMonthlyFavSlotPending(activeFavIndex, user.id);
        await loadPublicMonthlyFavs(user.id);
      }

      setPickerVisible(false);
      setSelectedTrack(null);
      setSearchQuery('');
      setSearchResults([]);
      setComment('');
      setEditingCommentOnly(false);
    } catch (error) {
      console.log('Failed to save monthly favorite', error);
      setFormError('Could not save your favorite. Please try again.');
    } finally {
      setSavingFavorite(false);
    }
  }

  function editFavoriteComment() {
    const favorite = monthlyFavs[activeFavIndex];
    if (!favorite) return;
    setSelectedTrack({
      id: favorite.id,
      name: favorite.name,
      artists: [{ name: favorite.artist || '' }],
      album: { images: favorite.cover ? [{ url: favorite.cover }] : [] },
      external_urls: { spotify: favorite.spotifyUrl || '' },
    });
    setSearchQuery('');
    setSearchResults([]);
    setComment(favorite.comment || '');
    setFormError('');
    setEditingCommentOnly(true);
    setDetailVisible(false);
    setPickerVisible(true);
  }

  function changeFavorite() {
    setDetailVisible(false);
    openPicker(activeFavIndex);
  }

  async function removeFavorite() {
    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;
      const user = session?.user ?? null;
      const storageKey = getMonthlyFavStorageKey(user?.id || null);

      if (user) await markMonthlyFavSlotPending(activeFavIndex, user.id);

      const updatedFavorites = [...monthlyFavs];
      updatedFavorites[activeFavIndex] = null;

      await AsyncStorage.setItem(storageKey, JSON.stringify(updatedFavorites));
      setMonthlyFavs(updatedFavorites);
      setDetailVisible(false);

      if (user) {
        const { error: deleteError } = await supabase
          .from('monthly_favorites')
          .delete()
          .eq('user_id', user.id)
          .eq('month_key', getMonthKey())
          .eq('slot_index', activeFavIndex);

        if (deleteError) {
          console.log('Monthly Favs deletion queued for retry:', deleteError);
          Alert.alert(
            'Removed on this device',
            'The change will sync when your connection is available.'
          );
          return;
        }

        await clearMonthlyFavSlotPending(activeFavIndex, user.id);
        await loadPublicMonthlyFavs(user.id);
      }
    } catch (error) {
      console.log('Failed to remove favorite:', error);
      Alert.alert(
        'Could not remove favorite',
        'Your favorite was not changed. Please try again.'
      );
    }
  }

  async function openFriendTrack(item: any) {
    const trackId = item.item_id ?? item.track_id;
    const trackName = item.item_name ?? item.track_name;
    const artistName = item.artist_name || "";

    if (!trackId || !trackName) return;

    const knownAlbumId = item.album_id || item.parentAlbumId;
    if (knownAlbumId) {
      router.push({
        pathname: '/album/[id]',
        params: {
          id: String(knownAlbumId),
          highlightTrackId: String(trackId),
        },
      } as any);
      return;
    }

    try {
      const { data, error } = await supabase.functions.invoke(
        'spotify-search',
        {
          body: {
            action: 'search',
            query: `${trackName} ${artistName}`.trim(),
            type: 'track',
          },
        }
      );

      if (error) throw error;

      const track = (data?.tracks?.items ?? []).find(
        (result: any) => result.id === trackId
      );

      const albumId = track?.album?.id;

      if (!albumId) {
        console.log('Could not find the track album');
        return;
      }

      router.push({
        pathname: '/album/[id]',
        params: {
          id: albumId,
          highlightTrackId: trackId,
        },
      } as any);
    } catch (error) {
      console.log('Could not open friend track:', error);
    }
  }
  function openFriendActivity(item: any) {
    if (item.item_type === 'album') {
      const albumId = item.album_id || item.item_id;
      if (!albumId) return;
      router.push({
        pathname: '/album/[id]',
        params: { id: String(albumId) },
      } as any);
      return;
    }

    void openFriendTrack(item);
  }

  const activeFavorite = monthlyFavs[activeFavIndex];

  return (
    <>
      <ScrollView
        style={[styles.container, { backgroundColor }]}
        contentContainerStyle={[styles.content, { paddingBottom: 180 }]}
        showsVerticalScrollIndicator
        directionalLockEnabled
        nestedScrollEnabled
      >
        <View style={styles.header}>
          <Text style={styles.pageTitle}>Musicboxd</Text>
        </View>
        <View style={styles.homeNav}>
          <View style={[styles.homeNavTab, styles.homeNavTabActive]}>
            <Text style={[styles.homeNavText, styles.homeNavActive]}>Songs</Text>
          </View>
          <TouchableOpacity style={styles.homeNavTab} onPress={() => router.push('/friends-reviews' as any)}>
            <Text style={styles.homeNavText}>Reviews</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.homeNavTab} onPress={() => router.push('/friends-lists' as any)}>
            <Text style={styles.homeNavText}>Lists</Text>
          </TouchableOpacity>
        </View>

        {/* MY MONTHLY FAVS */}
        <View style={styles.headingRow}>
          <Text style={styles.headingInline}>Monthly Favs</Text>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.favoritesRow}
        >
          {[0, 1, 2].map((index) => {
            const favorite = monthlyFavs[index];

            return (
              <View key={index} style={styles.favItem}>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => {
                    if (favorite) {
                      setActiveFavIndex(index);
                      setDetailVisible(true);
                    } else {
                      openPicker(index);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={
                    favorite
                      ? `Open monthly favorite ${index + 1}`
                      : `Add monthly favorite ${index + 1}`
                  }
                >
                  {favorite?.cover ? (
                    <Image
                      source={{ uri: favorite.cover }}
                      style={styles.favCover}
                    />
                  ) : favorite ? (
                    <View style={[styles.favCover, styles.noCover]}>
                      <Text style={styles.noCoverText}>♪</Text>
                    </View>
                  ) : (
                    <View style={[styles.favCover, styles.favPlus]}>
                      <Text style={styles.favPlusText}>+</Text>
                    </View>
                  )}
                </TouchableOpacity>

                {favorite ? (
                  <>
                    <Text style={styles.favSongName} numberOfLines={1}>
                      {favorite.name}
                    </Text>

                    {!!favorite.comment && (
                      <Text style={styles.monthlyComment}>
                        {favorite.comment}
                      </Text>
                    )}
                  </>
                ) : (
                  <Text style={styles.addSongLabel}>Add song</Text>
                )}
              </View>
            );
          })}
        </ScrollView>

        {/* NEW FROM FRIENDS */}
        <View style={styles.headingRow}>
          <Text style={styles.headingInline}>New from Friends</Text>
          <TouchableOpacity
            onPress={() => router.push({ pathname: '/friends-music', params: { type: 'new' } } as any)}
            accessibilityRole="button"
            hitSlop={10}
          >
            <Text style={{ color: '#888888', fontSize: 25, fontWeight: '400' }}>›</Text>
          </TouchableOpacity>
        </View>
        {friendFeedLoading ? (
          <ActivityIndicator
            color={accentColor}
            style={styles.sectionLoading}
          />
        ) : friendFeedError ? (
          <Text style={styles.sectionError}>
            {friendFeedError}
          </Text>
        ) : newFromFriends.length === 0 ? (
          <View style={styles.emptySection}>
            <Text style={styles.emptyText}>
              Your friends&apos; music activity will appear here.
            </Text>

            <TouchableOpacity
              onPress={() => router.push('/find-people' as any)}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.discoverLink,
                  { color: accentColor },
                ]}
              >
                Find people
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            horizontal
            data={newFromFriends.slice(0, 12)}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.friendActivityCard}
                activeOpacity={0.8}
                onPress={() => openFriendActivity(item)}
              >
                {item.cover_url ? (
                  <Image
                    source={{ uri: item.cover_url }}
                    style={styles.friendActivityCover}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={[styles.friendActivityCover, styles.noCover]}>
                    <Text style={styles.noCoverText}>♪</Text>
                  </View>
                )}
                <View style={styles.friendActivityHeader}>
                  {item.users?.avatar_url ? (
                    <Image source={{ uri: item.users.avatar_url }} style={styles.friendActivityAvatar} />
                  ) : (
                    <View style={[styles.friendActivityAvatar, styles.friendActivityAvatarFallback]}>
                      <Text style={styles.friendActivityAvatarInitial}>
                        {(item.users?.username || 'U').charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <View style={styles.friendActivityUserInfo}>
                    <Text style={styles.friendActivityUsername} numberOfLines={1}>
                      {item.users?.username || 'User'}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {Number(item.rating) > 0 ? (
                        <Text style={styles.friendActivityRating}>
                          {'★'.repeat(Math.floor(Math.min(5, Number(item.rating))))}{Number(item.rating) % 1 ? '½' : ''}
                        </Text>
                      ) : null}
                      {item.review?.trim() ? (
                        <View style={{ width: 14, height: 14, justifyContent: 'space-between', paddingVertical: 2 }}>
                        <View style={{ height: 1.5, width: 14, backgroundColor: '#9A9A9A', borderRadius: 2 }} />
                        <View style={{ height: 1.5, width: 14, backgroundColor: '#9A9A9A', borderRadius: 2 }} />
                        <View style={{ height: 1.5, width: 14, backgroundColor: '#9A9A9A', borderRadius: 2 }} />
                      </View>
                      ) : null}
                    </View>
                  </View>
                </View>
                {item.liked ? <Text style={styles.friendActivityLike}>♥</Text> : null}

              </TouchableOpacity>
            )}
          />
        )}

              {/* FRIENDS' MONTHLY FAVS */}
        <View style={styles.headingRow}>
          <Text style={styles.headingInline}>Friends&apos; Monthly Favs</Text>
          <TouchableOpacity onPress={() => router.push('/friends-monthly-favs' as any)} accessibilityRole="button" hitSlop={10}>
            <Text style={{ color: '#888888', fontSize: 25, fontWeight: '400' }}>›</Text>
          </TouchableOpacity>
        </View>
        {friendsMonthlyLoading ? (
          <ActivityIndicator
            color={accentColor}
            style={styles.sectionLoading}
          />
        ) : friendsMonthlyError ? (
          <Text style={styles.sectionError}>
            {friendsMonthlyError}
          </Text>
        ) : friendsMonthlyFavs.length === 0 ? (
          <View style={styles.emptySection}>
            <Text style={styles.emptyText}>
              {friendsMonthlyHasFriends
                ? "Your friends haven't added their Monthly Favs yet."
                : 'Find friends to see their Monthly Favs here.'}
            </Text>
            {!friendsMonthlyHasFriends && (
              <TouchableOpacity
                onPress={() => router.push('/find-people' as any)}
                accessibilityRole="button"
              >
                <Text style={[styles.discoverLink, { color: accentColor }]}>
                  Find people
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.favoritesRow}
          >
            {friendsMonthlyFavs.map((favorite) => (
              <TouchableOpacity key={favorite.id} style={styles.friendsFavItem} activeOpacity={0.8} onPress={() => openFriendTrack(favorite)}>
                {favorite.cover_url ? (
                  <Image
                    source={{ uri: favorite.cover_url }}
                    style={styles.friendsFavCover}
                  />
                ) : (
                  <View style={[styles.friendsFavCover, styles.noCover]}>
                    <Text style={styles.noCoverText}>♪</Text>
                  </View>
                )}

                <Text style={styles.favUser} numberOfLines={1}>
                  {favorite.username || 'Music lover'}
                </Text>

                <Text style={styles.favSongName} numberOfLines={1}>
                  {favorite.track_name}
                </Text>

                <Text style={styles.favSongName} numberOfLines={1}>
                  {favorite.artist_name}
                </Text>

                {!!favorite.comment && (
                  <Text style={styles.monthlyComment}>
                    {favorite.comment}
                  </Text>
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* POPULAR THIS WEEK */}
        <View style={styles.headingRow}>
          <Text style={styles.headingInline}>Popular This Week</Text>
        </View>
        {popularThisWeekLoading ? (
          <ActivityIndicator
            color={accentColor}
            style={styles.sectionLoading}
          />
        ) : popularThisWeekError ? (
          <Text style={styles.sectionError}>
            {popularThisWeekError}
          </Text>
        ) : popularThisWeek.length === 0 ? (
          <View style={styles.emptySection}>
            <Text style={styles.emptyText}>
              Popular tracks from this week will appear here.
            </Text>
          </View>
        ) : (
          <FlatList
            horizontal
            data={popularThisWeek.slice(0, 12)}
            keyExtractor={(item: any) => item.item_id}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item }: any) => (
              <TouchableOpacity style={styles.card} activeOpacity={0.8} onPress={() => openFriendTrack(item)}>
                {item.cover_url ? (
                  <Image
                    source={{ uri: item.cover_url }}
                    style={styles.cover}
                  />
                ) : (
                  <View style={[styles.cover, styles.noCover]}>
                    <Text style={styles.noCoverText}>♪</Text>
                  </View>
                )}


              </TouchableOpacity>
            )}
          />
        )}
</ScrollView>
      {/* MONTHLY FAVORITE PICKER */}
      <Modal
        visible={pickerVisible}
        animationType="slide"
        onRequestClose={closePicker}
      >
        <View style={[styles.pickerScreen, { backgroundColor }]}>
          <View style={styles.pickerHeader}>
            <TouchableOpacity
              onPress={closePicker}
              style={styles.pickerSide}
            >
              <Text style={styles.pickerCancel}>Cancel</Text>
            </TouchableOpacity>

            <Text style={styles.pickerTitle}>
              {editingCommentOnly ? 'Edit note' : `Monthly favorite ${activeFavIndex + 1}/3`}
            </Text>

            <View style={styles.pickerSide} />
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.formContent}
          >
            {!editingCommentOnly && <TextInput
              style={styles.pickerInput}
              placeholder="Search songs..."
              placeholderTextColor="#777"
              value={searchQuery}
              onChangeText={(text) => {
                setSearchQuery(text);
                setSelectedTrack(null);
                setFormError('');
              }}
              autoCapitalize="none"
              autoCorrect={false}
            />}

            {searchingTracks && (
              <ActivityIndicator
                color={accentColor}
                style={{ marginVertical: 20 }}
              />
            )}

            {!selectedTrack &&
              searchQuery.trim().length >= 2 &&
              !searchingTracks &&
              searchResults.length === 0 &&
              !formError && (
                <Text style={styles.statusText}>
                  No songs found.
                </Text>
              )}

            {!!formError && (
              <Text style={styles.formError}>
                {formError}
              </Text>
            )}

            {!selectedTrack &&
              searchResults.map((track) => (
                <TouchableOpacity
                  key={track.id}
                  testID="monthly-fav-search-result"
                  style={styles.searchResult}
                  onPress={() => {
                    setSelectedTrack(track);
                    setSearchResults([]);
                    setFormError('');
                  }}
                >
                  {track.album?.images?.[0]?.url ? (
                    <Image
                      source={{
                        uri: track.album.images[0].url,
                      }}
                      style={styles.searchCover}
                    />
                  ) : (
                    <View
                      style={[
                        styles.searchCover,
                        styles.noCover,
                      ]}
                    >
                      <Text style={styles.noCoverText}>♪</Text>
                    </View>
                  )}

                  <View style={{ flex: 1 }}>
                    <Text
                      style={styles.searchSongName}
                      numberOfLines={1}
                    >
                      {track.name}
                    </Text>

                    <Text
                      style={styles.searchArtistName}
                      numberOfLines={1}
                    >
                      {track.artists
                        ?.map((artist: any) => artist.name)
                        .join(', ')}
                    </Text>
                  </View>

                  <Text style={styles.addTrackButton}>+</Text>
                </TouchableOpacity>
              ))}

            {selectedTrack && (
              <>
                <Text style={styles.fieldLabel}>
                  Selected song
                </Text>

                <View style={styles.selectedTrack}>
                  {selectedTrack.album?.images?.[0]?.url ? (
                    <Image
                      source={{
                        uri: selectedTrack.album.images[0].url,
                      }}
                      style={styles.searchCover}
                    />
                  ) : (
                    <View
                      style={[
                        styles.searchCover,
                        styles.noCover,
                      ]}
                    >
                      <Text style={styles.noCoverText}>♪</Text>
                    </View>
                  )}

                  <View style={{ flex: 1 }}>
                    <Text
                      style={styles.searchSongName}
                      numberOfLines={1}
                    >
                      {selectedTrack.name}
                    </Text>

                    <Text
                      style={styles.searchArtistName}
                      numberOfLines={1}
                    >
                      {selectedTrack.artists
                        ?.map((artist: any) => artist.name)
                        .join(', ')}
                    </Text>
                  </View>

                  {!editingCommentOnly && <TouchableOpacity
                    onPress={() => {
                      setSelectedTrack(null);
                      setSearchQuery('');
                      setComment('');
                      setFormError('');
                    }}
                  >
                    <Text style={styles.changeTrackText}>
                      Change
                    </Text>
                  </TouchableOpacity>}
                </View>

                <Text style={styles.fieldLabel}>
                  Your note
                </Text>

                <TextInput
                  style={styles.commentInput}
                  placeholder="Add a note about this song..."
                  placeholderTextColor="#777"
                  value={comment}
                  onChangeText={(value) => {
                    const words = value.trim().split(/\s+/).filter(Boolean).slice(0, 5);
                    if (words.length === 5) {
                      words[4] = words[4].slice(0, 15);
                    }
                    setComment(words.join(' '));
                  }}
                  multiline
                  textAlignVertical="top"
                />

                <Text style={styles.characterCount}>
                  {comment.trim() ? comment.trim().split(/\s+/).filter(Boolean).length : 0}/5 words
                </Text>
              </>
            )}

            {!!formError && selectedTrack && (
              <Text style={styles.formError}>
                {formError}
              </Text>
            )}

            {selectedTrack && (
              <TouchableOpacity
                style={[
                  styles.saveButton,
                  { backgroundColor: accentColor },
                  savingFavorite && styles.disabledButton,
                ]}
                onPress={saveFavorite}
                disabled={savingFavorite}
                accessibilityRole="button"
              >
                {savingFavorite ? (
                  <ActivityIndicator color="#000" />
                ) : (
                  <Text style={styles.saveButtonText}>
                    {editingCommentOnly ? 'Save Changes' : 'Save Favorite'}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* FAVORITE ACTION MENU */}
      <Modal
        visible={detailVisible && !!activeFavorite}
        transparent
        animationType="slide"
        onRequestClose={() => setDetailVisible(false)}
      >
        <View style={styles.favMenuOverlay}>
          <Pressable
            style={styles.favMenuBackdrop}
            onPress={() => setDetailVisible(false)}
          />
          <View style={styles.favMenuSheet}>
          <View style={styles.favMenuHandle} />

          {activeFavorite && (
            <>
              <View style={styles.favMenuHeader}>
                {activeFavorite.cover ? (
                  <Image
                    source={{ uri: activeFavorite.cover }}
                    style={styles.favMenuCover}
                  />
                ) : (
                  <View style={[styles.favMenuCover, styles.noCover]}>
                    <Text style={styles.noCoverText}>♪</Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.favMenuTitle} numberOfLines={1}>
                    {activeFavorite.name}
                  </Text>
                  <Text style={styles.favMenuArtist} numberOfLines={1}>
                    {activeFavorite.artist}
                  </Text>
                </View>
              </View>

              {!!activeFavorite.comment && (
                <View style={styles.favMenuNote}>
                  <Text style={styles.favMenuNoteLabel}>YOUR NOTE</Text>
                  <Text style={styles.favMenuNoteText}>
                    {activeFavorite.comment}
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={styles.favMenuRow}
                onPress={editFavoriteComment}
              >
                <Text style={styles.favMenuCenteredText}>{activeFavorite.comment?.trim() ? 'Edit' : 'Add note'}</Text>
                <Text style={styles.favMenuChevron}>›</Text>
              </TouchableOpacity>

              {!!activeFavorite.spotifyUrl && (
                <TouchableOpacity
                  style={styles.favMenuRow}
                  onPress={() => {
                    setDetailVisible(false);
                    router.push({
                      pathname: '/modal' as any,
                      params: { url: activeFavorite.spotifyUrl },
                    });
                  }}
                >
                  <Text style={styles.favMenuCenteredText}>Open in Spotify</Text>
                  <Text style={styles.favMenuChevron}>›</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.favMenuRow}
                onPress={changeFavorite}
              >
                <Text style={styles.favMenuCenteredText}>Replace song</Text>
                <Text style={styles.favMenuChevron}>›</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.favMenuRow}
                onPress={removeFavorite}
              >
                <Text style={styles.favMenuCenteredDanger}>Remove song</Text>
                <Text style={styles.favMenuChevron}>›</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.favMenuDone}
                onPress={() => setDetailVisible(false)}
              >
                <Text style={styles.favMenuDoneText}>Done</Text>
              </TouchableOpacity>
            </>
          )}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: 26,
    width: '100%',
    maxWidth: 1000,
    alignSelf: 'center',
  },
  content: {
    flexGrow: 1,
    paddingBottom: 124,
  },
  header: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingTop: 0,
    paddingBottom: 10,
  },
  pageTitle: {
    color: 'white',
    fontSize: 20,
    fontWeight: '600',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  homeNav: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginHorizontal: 16,
    marginBottom: 18,
    padding: 4,
    borderRadius: 8,
    backgroundColor: '#292929',
  },
  homeNavTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 6,
  },
  homeNavTabActive: {
    backgroundColor: '#555555',
  },
  homeNavText: {
    color: '#999',
    fontSize: 12,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  homeNavActive: {
    color: '#fff',
  },
  heading: {
    color: 'white',
    fontSize: 20,
    fontWeight: 'bold',
    margin: 16,
    marginBottom: 8,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 8,
  },
  headingInline: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },
  monthLabel: {
    color: '#888',
    fontSize: 13,
  },
  favoritesRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 9,
    marginBottom: 8,
  },
  favItem: {
    width: 112,
    marginBottom: 8,
  },
  friendsFavItem: {
    width: 100,
    marginBottom: 8,
  },
  friendsFavCover: {
    width: 100,
    height: 100,
    borderRadius: 5,
    backgroundColor: '#1a1a1a',
  },
  favCover: {
    width: 112,
    height: 112,
    borderRadius: 5,
    backgroundColor: '#1a1a1a',
  },
  favPlus: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#242424',
    borderWidth: 1,
    borderColor: '#444444',
  },
  favPlusText: {
    color: '#888888',
    fontSize: 34,
    fontWeight: '300',
  },
  favUser: {
    color: '#929AA3',
    marginTop: 6,
    fontSize: 10,
    fontWeight: '400',
  },
  favSongName: {
    color: '#B8BEC5',
    fontSize: 10,
    fontWeight: '400',
    marginTop: 2,
  },
  addSongLabel: {
    color: '#777',
    fontSize: 12,
    marginTop: 7,
    textAlign: 'center',
  },
  monthlyComment: {
    color: '#aaa',
    fontSize: 11,
    lineHeight: 15,
    marginTop: 4,
    fontStyle: 'italic',
  },
  noCover: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#242424',
    borderWidth: 1,
    borderColor: '#333',
  },
  noCoverText: {
    color: '#888',
    fontSize: 42,
  },
  friendActivityCard: {
    width: 126,
    minHeight: 76,
    marginLeft: 12,
    marginBottom: 8,
    padding: 0,
    backgroundColor: 'transparent',
  },
  friendActivityHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 10,
  },
  friendActivityUserInfo: {
    flex: 1,
    minWidth: 0,
  },
  friendActivityAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#303840',
  },
  friendActivityItemName: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 3,
    width: '100%',
  },
  friendActivityArtistName: {
    color: '#929AA3',
    fontSize: 10,
    marginTop: 2,
    width: '100%',
  },
  friendActivityAvatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendActivityAvatarInitial: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  friendActivityUsername: {
    color: '#D5D9DE',
    fontSize: 11,
    fontWeight: '400',
  },
  friendActivityCover: {
    width: 112,
    height: 112,
    borderRadius: 5,
    marginTop: 10,
    alignSelf: 'center',
    backgroundColor: '#242A30',
  },
  friendActivityRating: {
    color: '#929AA3',
    fontSize: 13,
    lineHeight: 14,
    marginTop: 0,
    marginLeft: 0,
  },
  friendActivityLike: {
    color: '#929AA3',
    fontSize: 14,
    marginTop: 4,
  },
  friendActivityReviewRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
    marginTop: 6,
  },
  friendActivityReviewIcon: {
    color: '#929AA3',
    fontSize: 13,
    lineHeight: 15,
  },
  friendActivityReview: {
    flex: 1,
    color: '#B8BEC5',
    fontSize: 11,
    lineHeight: 15,
  },
  card: {
    width: 112,
    marginLeft: 10,
    marginBottom: 8,
  },
  cover: {
    width: 112,
    height: 112,
    borderRadius: 5,
    backgroundColor: '#1a1a1a',
  },
  trackName: {
    color: '#D5D9DE',
    marginTop: 5,
    fontSize: 11,
    fontWeight: '400',
    letterSpacing: 0.05,
  },
  artistName: {
    color: '#929AA3',
    fontSize: 10,
    fontWeight: '400',
    marginTop: 1,
  },
  ratingText: {
    color: '#1DB954',
    fontSize: 12,
    marginTop: 2,
  },
  reviewSnippet: {
    color: '#aaa',
    fontSize: 10,
    lineHeight: 13,
    marginTop: 3,
  },
  friendName: {
    color: '#555',
    fontSize: 11,
  },
  emptySection: {
    marginHorizontal: 16,
    marginBottom: 16,
    padding: 20,
    backgroundColor: '#1a1a1a',
    borderRadius: 8,
  },
  emptyText: {
    color: '#777',
    fontSize: 14,
    textAlign: 'center',
  },
  sectionLoading: {
    marginVertical: 18,
  },
  sectionError: {
    color: '#ff8b8b',
    marginHorizontal: 16,
    marginVertical: 12,
  },
  discoverLink: {
    marginTop: 12,
    textAlign: 'center',
    fontWeight: '700',
  },
  pickerScreen: {
    flex: 1,
    paddingTop: 60,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  pickerSide: {
    width: 70,
  },
  pickerCancel: {
    color: '#aaa',
    fontSize: 16,
  },
  pickerTitle: {
    color: '#D5DADF',
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '400',
    letterSpacing: 0.35,
  },
  formContent: {
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  pickerInput: {
    backgroundColor: '#2a2a2a',
    color: 'white',
    borderRadius: 10,
    padding: 14,
    marginBottom: 12,
    fontSize: 15,
  },
  statusText: {
    color: '#888',
    fontSize: 14,
    textAlign: 'center',
    marginVertical: 20,
  },
  searchResult: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#292929',
  },
  searchCover: {
    width: 54,
    height: 54,
    borderRadius: 6,
    backgroundColor: '#242424',
  },
  searchSongName: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
  },
  searchArtistName: {
    color: '#888',
    fontSize: 12,
    marginTop: 4,
  },
  addTrackButton: {
    color: '#AAB4BF',
    fontSize: 25,
    fontWeight: '300',
    paddingHorizontal: 8,
  },
  selectedTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#202020',
    padding: 10,
    borderRadius: 10,
    marginBottom: 12,
  },
  changeTrackText: {
    color: '#1DB954',
    fontSize: 12,
    fontWeight: '600',
  },
  fieldLabel: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 12,
  },
  commentInput: {
    minHeight: 90,
    backgroundColor: '#2a2a2a',
    color: 'white',
    borderRadius: 10,
    padding: 14,
    fontSize: 15,
    marginBottom: 4,
  },
  characterCount: {
    color: '#777',
    fontSize: 11,
    textAlign: 'right',
  },
  formError: {
    color: '#ff8b8b',
    fontSize: 13,
    marginTop: 8,
    marginBottom: 12,
  },
  saveButton: {
    borderRadius: 24,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 24,
  },
  disabledButton: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: '#000',
    fontSize: 16,
    fontWeight: '700',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  sheet: {
    backgroundColor: '#1B2026',
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 32,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    alignItems: 'center',
  },
  sheetCover: {
    width: 164,
    height: 164,
    borderRadius: 5,
    marginBottom: 18,
    backgroundColor: '#242424',
  },
  sheetTitle: {
    color: '#F2F4F5',
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '500',
    letterSpacing: -0.2,
    textAlign: 'center',
  },
  sheetArtist: {
    color: '#9BA4AD',
    fontSize: 13,
    marginTop: 6,
    marginBottom: 20,
    textAlign: 'center',
  },
  commentDisplay: {
    alignSelf: 'stretch',
    backgroundColor: '#242B32',
    borderRadius: 7,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 17,
  },
  commentDisplayLabel: {
    color: '#8F9AA4',
    fontSize: 9,
    fontWeight: '500',
    letterSpacing: 1.2,
    marginBottom: 7,
  },
  commentDisplayText: {
    color: '#E0E4E8',
    fontSize: 13,
    lineHeight: 19,
  },
  spotifyLink: {
    alignSelf: 'stretch',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#3A444D',
    borderRadius: 6,
    paddingVertical: 12,
    marginBottom: 9,
  },
  spotifyLinkText: {
    color: '#AAB4BF',
    fontSize: 12,
    fontWeight: '500',
    letterSpacing: 0.3,
  },
  sheetBtn: {
    backgroundColor: '#252D35',
    borderWidth: 1,
    borderColor: '#3A444D',
    borderRadius: 6,
    paddingVertical: 12,
    alignSelf: 'stretch',
    alignItems: 'center',
    marginBottom: 8,
  },
  sheetBtnText: {
    color: '#E5E9ED',
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  removeButton: {
    alignSelf: 'stretch',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#754747',
    borderRadius: 6,
    paddingVertical: 12,
    marginTop: 4,
  },
  removeButtonText: {
    color: '#D18A8A',
    fontSize: 12,
    fontWeight: '500',
  },

  favMenuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  favMenuBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  favMenuSheet: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#1C1C1E',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 20,
    borderRadius: 18,
  },
  favMenuHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#555',
    alignSelf: 'center',
    marginBottom: 18,
  },
  favMenuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  favMenuCover: {
    width: 48,
    height: 48,
    borderRadius: 5,
    backgroundColor: '#242424',
  },
  favMenuTitle: {
    color: '#fff',
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  favMenuArtist: {
    color: '#999',
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
    marginTop: 3,
  },
  favMenuNote: {
    paddingVertical: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#343438',
  },
  favMenuNoteLabel: {
    color: '#aaa',
    fontSize: 10,
    letterSpacing: 1.3,
    marginBottom: 6,
  },
  favMenuNoteText: {
    color: '#ddd',
    fontSize: 12,
    lineHeight: 18,
  },
  favMenuRow: {
    position: 'relative',
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: '#303034',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  favMenuRowText: {
    color: '#eee',
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  favMenuCenteredText: {
    color: '#eee',
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    flex: 1,
    textAlign: 'center',
  },
  favMenuDanger: {
    color: '#ff8585',
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  favMenuCenteredDanger: {
    color: '#ff8585',
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    flex: 1,
    textAlign: 'center',
  },
  favMenuChevron: {
    position: 'absolute',
    right: 0,
    color: '#888',
    fontSize: 22,
  },
  favMenuDone: {
    backgroundColor: '#30343A',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 16,
  },
  favMenuDoneText: {
    color: '#fff',
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
});
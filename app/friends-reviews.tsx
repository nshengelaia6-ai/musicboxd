import { useAppTheme } from '@/context/ThemeContext';
import { supabase } from '@/utils/supabase';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

async function loadFriendReviewRows(friendIds: string[]) {
  const rows: any[] = [];
  const pageSize = 500;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('user_activity')
      .select('id,user_id,item_key,data,created_at')
      .eq('activity_type', 'reviewed')
      .in('user_id', friendIds)
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) break;
    from += pageSize;
  }

  return rows;
}

export default function FriendsReviews() {
  const router = useRouter();
  const { backgroundColor, accentColor } = useAppTheme();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (!auth.user) throw new Error('Please sign in to see friends’ reviews.');

        const { data: relations, error: relationError } = await supabase
          .from('friendships').select('friend_id').eq('user_id', auth.user.id);
        if (relationError) throw relationError;

        const ids = [...new Set((relations || []).map((row: any) => row.friend_id).filter(Boolean))];
        if (!ids.length) {
          if (active) setItems([]);
          return;
        }

        const [reviewRows, usersResult, musicReviewsResult] = await Promise.all([
          loadFriendReviewRows(ids),
          supabase.from('users').select('id,username,avatar_url').in('id', ids),
          supabase.from('music_reviews').select('id,user_id,item_id').eq('item_type', 'track').in('user_id', ids),
        ]);
        if (usersResult.error) throw usersResult.error;
        if (musicReviewsResult.error) throw musicReviewsResult.error;

        const userMap = new Map((usersResult.data || []).map((user: any) => [user.id, user]));
        const reviewMap = new Map((musicReviewsResult.data || []).map((review: any) => [String(review.user_id) + ':' + String(review.item_id), review.id]));
        const seenReviews = new Set<string>();
        const rows = reviewRows
          .filter((row: any) => row.data?.type === 'track' && (row.data?.review || Number(row.data?.rating) > 0))
          .filter((row: any) => {
            const key = String(row.user_id) + ':' + String(row.item_key);
            if (seenReviews.has(key)) return false;
            seenReviews.add(key);
            return true;
          })
          .slice(0, 50);

        const releaseYears = await Promise.all(rows.map(async (row: any) => {
          const item = row.data || {};
          const storedDate = item.release_date || item.releaseDate || item.albumReleaseDate;
          if (storedDate) return String(storedDate).slice(0, 4);
          try {
            const { data, error } = await supabase.functions.invoke('spotify-search', {
              body: { action: 'track', id: String(row.item_key) },
            });
            if (error || data?.error) return '';
            const date = data?.album?.release_date || data?.release_date;
            return date ? String(date).slice(0, 4) : '';
          } catch {
            return '';
          }
        }));

        const enrichedRows = rows.map((row: any, index: number) => ({
          ...row,
          releaseYear: releaseYears[index],
          updated_at: row.created_at,
          profile: userMap.get(row.user_id),
          reviewId: reviewMap.get(String(row.user_id) + ':' + String(row.item_key)),
        }));
        if (active) setItems(enrichedRows);
      } catch (e: any) {
        if (active) setError(e?.message || 'Could not load friends’ reviews.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []));

  return (
    <View style={[styles.container, { backgroundColor }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.brandHeader}>
        <Text style={styles.brand}>Musicboxd</Text>
      </View>
      <View style={styles.nav}>
        <TouchableOpacity style={styles.navTab} onPress={() => router.replace('/(tabs)' as any)}><Text style={styles.navText}>Songs</Text></TouchableOpacity>
        <View style={[styles.navTab, styles.navTabActive]}><Text style={[styles.navText, styles.activeText]}>Reviews</Text></View>
        <TouchableOpacity style={styles.navTab} onPress={() => router.replace('/friends-lists' as any)}><Text style={styles.navText}>Lists</Text></TouchableOpacity>
      </View>
      <Text style={styles.feedHeading}>New from Friends</Text>
      {loading ? <ActivityIndicator color={accentColor} style={{ marginTop: 36 }} /> :
        error ? <Text style={styles.empty}>{error}</Text> :
        <ScrollView contentContainerStyle={styles.content}>
          {items.length === 0 ? <Text style={styles.empty}>Your friends’ song reviews will appear here.</Text> :
            items.map((row) => {
              const item = row.data || {};
              const cover = item.albumCover || item.cover || item.cover_url;
              return (
                <TouchableOpacity
                  key={row.id}
                  activeOpacity={0.85}
                  style={styles.card}
                  disabled={!row.reviewId}
                  onPress={() => router.push({ pathname: '/review/[id]', params: { id: String(row.reviewId) } } as any)}
                >
                  <View style={styles.cardInner}>
                    <View style={styles.titleRow}>
                      <View style={styles.songTitleGroup}>
                        <Text style={styles.song} numberOfLines={2}>{item.name || 'Untitled song'}</Text>
                        {!!row.releaseYear && <Text style={styles.releaseYear}>{row.releaseYear}</Text>}
                      </View>
                      <View style={styles.authorRow}>
                        <Text style={styles.username} numberOfLines={1}>{String(row.profile?.username || 'Music lover').replace(/^@+/, '')}</Text>
                        {row.profile?.avatar_url ? <Image source={{ uri: row.profile.avatar_url }} style={styles.avatar} /> : <View style={styles.avatar} />}
                      </View>
                    </View>
                    {Number(item.rating) > 0 ? <View style={styles.ratingRow}><Text style={styles.rating}>{'★'.repeat(Math.floor(Number(item.rating)))}{Number(item.rating) % 1 ? '½' : ''}</Text><Text style={styles.likeMark}>♥</Text></View> : null}
                    <View style={styles.reviewLayout}>
                      {cover ? <Image source={{ uri: cover }} style={styles.cover} /> : <View style={styles.cover} />}
                      <View style={styles.details}>
                        <Text style={styles.artist}>{item.albumArtist || item.artist || ''}</Text>
                        {!!item.review && <Text style={styles.review}>{item.review}</Text>}
                      </View>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
        </ScrollView>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 26, backgroundColor: '#14181c' },
  brandHeader: { paddingHorizontal: 16, paddingTop: 0, paddingBottom: 10, alignItems: 'center', justifyContent: 'center' },
  brand: { color: '#fff', fontSize: 21, fontWeight: '700', letterSpacing: -0.5, textAlign: 'center' },
  nav: { flexDirection: 'row', alignItems: 'stretch', marginHorizontal: 16, marginBottom: 0, padding: 4, borderRadius: 8, backgroundColor: '#292929' },
  navTab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, borderRadius: 6 },
  navTabActive: { backgroundColor: '#555555' },
  navText: { color: '#999', fontSize: 12, fontWeight: '500', letterSpacing: 0.1 },
  activeText: { color: '#fff' },
  feedHeading: { color: '#fff', fontSize: 16, fontWeight: '700', marginHorizontal: 16, marginTop: 24, marginBottom: 18, textAlign: 'left' },
  content: { paddingHorizontal: 16, paddingTop: 0, paddingBottom: 32 },
  card: { paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: '#293039' },
  cardInner: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 5 },
  songTitleGroup: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 7 },
  reviewLayout: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 9 },
  cover: { width: 84, height: 84, borderRadius: 5, backgroundColor: '#252525' },
  details: { flex: 1, minWidth: 0 },
  authorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, flexShrink: 1, maxWidth: '38%' },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#333' },
  username: { color: '#9daab6', fontSize: 11, flexShrink: 1 },
  song: { color: '#c8d2dc', fontSize: 14, fontWeight: '600', letterSpacing: -0.2, flexShrink: 1 },
  releaseYear: { color: '#8f9aa5', fontSize: 12 },
  artist: { color: '#9daab6', fontSize: 12, marginTop: 1 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 0, marginBottom: 0 },
  rating: { color: '#00c853', fontSize: 17, fontWeight: '700' },
  likeMark: { color: '#ff8a00', fontSize: 17 },
  review: { color: '#aebbc8', fontSize: 13, lineHeight: 19, marginTop: 5 },
  empty: { color: '#888', textAlign: 'center', padding: 28, marginTop: 20 },
});

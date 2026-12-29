import { useAppTheme } from '@/context/ThemeContext';
import { supabase } from '@/utils/supabase';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

function formatMonth(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

export default function MonthlyFavsArchiveScreen() {
  const router = useRouter();
  const { backgroundColor, accentColor } = useAppTheme();
  const [groups, setGroups] = useState<[string, any[]][]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadArchive = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        setGroups([]);
        return;
      }

      // Fetch in pages so older months are not silently omitted by the
      // PostgREST maximum-rows setting.
      const pageSize = 1000;
      let offset = 0;
      let data: any[] = [];

      while (true) {
        const { data: page, error: queryError } = await supabase
          .from('monthly_favorites')
          .select('id,month_key,slot_index,track_id,track_name,artist_name,cover_url,comment,picked_at')
          .eq('user_id', user.id)
          .order('month_key', { ascending: false })
          .order('slot_index', { ascending: true })
          .range(offset, offset + pageSize - 1);

        if (queryError) throw queryError;

        const rows = page || [];
        data = data.concat(rows);
        if (rows.length < pageSize) break;
        offset += pageSize;
      }

      const grouped = new Map<string, any[]>();
      data.forEach((item: any) => {
        const key = item.month_key;
        if (!key) return;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(item);
      });
      setGroups(Array.from(grouped.entries()));
    } catch (loadError) {
      console.log('Monthly Favs archive failed:', loadError);
      setError('Your archive is temporarily unavailable.');
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    loadArchive();
  }, [loadArchive]));

  async function openTrack(item: any) {
    if (!item.track_id || !item.track_name) return;
    try {
      const { data, error: searchError } = await supabase.functions.invoke('spotify-search', {
        body: {
          action: 'search',
          query: `${item.track_name} ${item.artist_name || ''}`.trim(),
          type: 'track',
        },
      });
      if (searchError) throw searchError;
      const track = (data?.tracks?.items ?? []).find((result: any) => result.id === item.track_id);
      const albumId = track?.album?.id;
      if (!albumId) {
        Alert.alert(
          'Track unavailable',
          'This track could not be found on Spotify right now.'
        );
        return;
      }
      router.push({
        pathname: '/album/[id]',
        params: { id: albumId, highlightTrackId: item.track_id },
      } as any);
    } catch (openError) {
      console.log('Could not open archived favorite:', openError);
      Alert.alert(
        'Could not open track',
        'Please try again in a moment.'
      );
    }
  }

  return (
    <View style={[styles.container, { backgroundColor }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={[styles.backText, { color: accentColor }]}>‹</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Monthly Favs Archive</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? (
          <ActivityIndicator color={accentColor} style={{ marginTop: 36 }} />
        ) : error ? (
          <Text style={styles.empty}>{error}</Text>
        ) : groups.length === 0 ? (
          <Text style={styles.empty}>Your monthly favorites will appear here as you add them.</Text>
        ) : groups.map(([monthKey, items]) => (
          <View key={monthKey} style={styles.monthSection}>
            <View style={styles.monthHeading}>
              <Text style={styles.monthTitle}>{formatMonth(monthKey)}</Text>
              <Text style={styles.monthCount}>{items.length} {items.length === 1 ? 'favorite' : 'favorites'}</Text>
            </View>
            <View style={styles.grid}>
              {items.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.track}
                  activeOpacity={0.78}
                  onPress={() => openTrack(item)}
                >
                  {item.cover_url ? (
                    <Image source={{ uri: item.cover_url }} style={styles.cover} />
                  ) : (
                    <View style={[styles.cover, styles.noCover]}>
                      <Text style={styles.musicNote}>♪</Text>
                    </View>
                  )}
                  <Text style={styles.trackName} numberOfLines={2}>{item.track_name}</Text>
                  <Text style={styles.artistName} numberOfLines={1}>{item.artist_name}</Text>
                  {!!item.comment && <Text style={styles.comment} numberOfLines={3}>{item.comment}</Text>}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 60,
    paddingBottom: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#222',
  },
  backBtn: { marginRight: 12 },
  backText: { fontSize: 32, lineHeight: 36 },
  headerTitle: { color: '#fff', fontSize: 20, fontWeight: 'bold' },
  content: { paddingHorizontal: 16, paddingBottom: 36 },
  empty: { color: '#777', padding: 28, textAlign: 'center' },
  monthSection: { marginTop: 24 },
  monthHeading: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  monthTitle: { color: '#fff', fontSize: 18, fontWeight: '700' },
  monthCount: { color: '#777', fontSize: 11 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  track: { width: '30%', marginBottom: 10 },
  cover: { width: '100%', aspectRatio: 1, borderRadius: 5, backgroundColor: '#222' },
  noCover: { alignItems: 'center', justifyContent: 'center' },
  musicNote: { color: '#888', fontSize: 30 },
  trackName: { color: '#ddd', fontSize: 12, fontWeight: '600', marginTop: 7 },
  artistName: { color: '#888', fontSize: 11, marginTop: 3 },
  comment: { color: '#777', fontSize: 10, marginTop: 5 },
});

import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';

type UpcomingAlbum = {
  id: string;
  title: string;
  date: string;
  artist: string;
};

export default function UpcomingReleasesPage() {
  const router = useRouter();
  const [albums, setAlbums] = useState<UpcomingAlbum[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadUpcomingAlbums() {
      try {
        const today = new Date();
        const startDate = today.toISOString().slice(0, 10);
        const end = new Date(today);
        end.setFullYear(end.getFullYear() + 1);
        const endDate = end.toISOString().slice(0, 10);
        const query = `firstreleasedate:[${startDate} TO ${endDate}] AND primarytype:album AND status:official`;
        const url = `https://musicbrainz.org/ws/2/release-group/?query=${encodeURIComponent(query)}&fmt=json&limit=100`;

        const response = await fetch(url, {
          headers: { Accept: 'application/json' },
        });

        if (!response.ok) {
          throw new Error('Could not load upcoming albums. Please try again later.');
        }

        const data = await response.json();
        const items = (data['release-groups'] || [])
          .filter((item: any) => item['first-release-date'] && item['first-release-date'] >= startDate)
          .map((item: any) => ({
            id: item.id,
            title: item.title || 'Untitled album',
            date: item['first-release-date'],
            artist: (item['artist-credit'] || [])
              .map((credit: any) => typeof credit === 'string' ? credit : `${credit.name || credit.artist?.name || ''}${credit.joinphrase || ''}`)
              .join('')
              .trim() || 'Unknown artist',
          }))
          .sort((a: UpcomingAlbum, b: UpcomingAlbum) => a.date.localeCompare(b.date));

        if (active) setAlbums(items);
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load upcoming albums.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadUpcomingAlbums();
    return () => { active = false; };
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <View>
          <Text style={styles.title}>Upcoming</Text>
          <Text style={styles.subtitle}>ALBUMS · NEXT 12 MONTHS</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color="#00E054" />
          <Text style={styles.message}>Loading upcoming albums...</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.message}>{error}</Text>
        </View>
      ) : albums.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.message}>No upcoming albums found right now.</Text>
          <Text style={styles.hint}>Release dates appear here when they are listed in MusicBrainz.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {albums.map((album) => (
            <View key={album.id} style={styles.albumRow}>
              <Image
                source={{ uri: `https://coverartarchive.org/release-group/${album.id}/front-250` }}
                style={styles.cover}
              />
              <View style={styles.albumInfo}>
                <Text style={styles.albumTitle} numberOfLines={2}>{album.title}</Text>
                <Text style={styles.artist} numberOfLines={1}>{album.artist}</Text>
                <Text style={styles.date}>{new Date(`${album.date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#14181C', paddingTop: 58, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 26 },
  back: { color: '#FFFFFF', fontSize: 34, lineHeight: 38 },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '500', letterSpacing: -0.3 },
  subtitle: { color: '#99AABB', fontSize: 10, letterSpacing: 1.1, marginTop: 4 },
  list: { paddingBottom: 100 },
  albumRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#2C3440' },
  cover: { width: 68, height: 68, borderRadius: 3, backgroundColor: '#2C3440' },
  albumInfo: { flex: 1, gap: 4 },
  albumTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  artist: { color: '#99AABB', fontSize: 12 },
  date: { color: '#00E054', fontSize: 11, marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 12 },
  message: { color: '#DDEEFF', fontSize: 14, textAlign: 'center' },
  hint: { color: '#99AABB', fontSize: 12, textAlign: 'center', lineHeight: 18 },
});

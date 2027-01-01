import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

const genres = ['Pop', 'Rock', 'Alternative', 'Indie', 'Hip-Hop', 'Rap', 'R&B', 'Soul', 'Jazz', 'Classical', 'Electronic', 'Dance', 'House', 'Techno', 'Folk', 'Country', 'Metal', 'Punk', 'Soundtrack', 'Ambient'];
const countries = ['United States', 'United Kingdom', 'Canada', 'Australia', 'France', 'Germany', 'Italy', 'Spain', 'Japan', 'South Korea', 'Georgia', 'Brazil', 'Sweden', 'Ireland'];
const languages = ['English', 'Spanish', 'French', 'German', 'Italian', 'Japanese', 'Korean', 'Georgian', 'Portuguese', 'Swedish'];
const decades = Array.from({ length: 16 }, (_, index) => {
  const start = 2020 - index * 10;
  return { label: `${start}s`, query: `year:${start}-${start + 9}` };
});

export default function BrowsePage() {
  const router = useRouter();
  const { category, decade } = useLocalSearchParams<{ category?: string; decade?: string }>();
  const selectedDecade = Array.isArray(decade) ? decade[0] : decade;
  const decadeStart = selectedDecade ? Number(selectedDecade) : null;
  const title = category || 'Browse';
  const options = useMemo(() => {
    switch (category) {
      case 'Release Date':
        if (decadeStart !== null && Number.isInteger(decadeStart)) {
          return [
            { label: 'Any', query: `year:${decadeStart}-${decadeStart + 9}` },
            ...Array.from({ length: 10 }, (_, index) => {
              const year = decadeStart + index;
              return { label: String(year), query: `year:${year}` };
            }),
          ];
        }
        return [
          { label: 'All', query: '__all__' },
          { label: 'Upcoming', query: '__upcoming__' },
          ...decades,
        ];
      case 'Genre':
        return genres.map((value) => ({ label: value, query: `genre:${value.toLowerCase()}` }));
      case 'Country':
        return countries.map((value) => ({ label: value, query: value }));
      case 'Language':
        return languages.map((value) => ({ label: value, query: value }));
      case 'Most Popular':
        return [
          { label: 'Popular tracks', query: 'popular tracks' },
          { label: 'Popular albums', query: 'popular albums' },
          { label: 'Popular new releases', query: 'new popular releases' },
        ];
      case 'Highest Rated':
        return [
          { label: 'Top rated albums', query: 'top rated albums' },
          { label: 'Top rated tracks', query: 'top rated tracks' },
        ];
      default:
        return [];
    }
  }, [category, decadeStart]);

  function choose(query: string) {
    if (query === '__upcoming__') {
      router.push('/upcoming-releases' as any);
      return;
    }

    if (query === '__all__') {
      router.replace({ pathname: '/(tabs)/search', params: {} } as any);
      return;
    }

    router.replace({
      pathname: '/(tabs)/search',
      params: {
        browseQuery: query,
        browseType: 'track',
      },
    } as any);
  }

  function openOption(option: { label: string; query: string }) {
    if (category === 'Release Date' && !selectedDecade && /^year:\d{4}-\d{4}$/.test(option.query)) {
      const start = Number(option.query.match(/\d{4}/)?.[0]);
      router.push({ pathname: '/browse', params: { category: 'Release Date', decade: String(start) } } as any);
      return;
    }
    choose(option.query);
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>‹</Text>
        </Pressable>
        <Text style={styles.title}>{title}</Text>
      </View>
      <Text style={styles.label}>{category === 'Release Date' ? (selectedDecade ? 'SELECT YEAR' : 'RELEASE DECADE') : 'BROWSE'}</Text>
      <ScrollView style={styles.scrollArea} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        {options.map((option) => (
          <Pressable key={option.label} style={styles.row} onPress={() => openOption(option)}>
            <Text style={styles.rowText}>{option.label}</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ))}
        {options.length === 0 && <Text style={styles.empty}>No options available.</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#14181C', paddingTop: 58, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 28 },
  back: { color: '#FFFFFF', fontSize: 34, lineHeight: 38 },
  title: { color: '#FFFFFF', fontSize: 24, fontWeight: '500', letterSpacing: -0.3 },
  label: { color: '#99AABB', fontSize: 11, letterSpacing: 1.1, marginBottom: 8 },
  scrollArea: { flex: 1, minHeight: 0 },
  list: { paddingBottom: 96 },
  row: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#2C3440' },
  rowText: { color: '#DDEEFF', fontSize: 14 },
  chevron: { color: '#667788', fontSize: 22 },
  empty: { color: '#99AABB', marginTop: 30, textAlign: 'center' },
});

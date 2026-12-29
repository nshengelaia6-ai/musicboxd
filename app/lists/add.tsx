import { useAppTheme } from '@/context/ThemeContext';
import { addMusicItemToList, loadUserMusicLists } from '@/utils/musicLists';
import { supabase } from '@/utils/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

type Privacy = 'public' | 'link' | 'friends' | 'private';

export default function AddToListScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    itemId: string;
    itemType: 'album' | 'track';
    itemName: string;
    artistName: string;
    cover: string;
    albumId?: string;
  }>();
  const { backgroundColor, accentColor } = useAppTheme();

  const item = {
    id: String(params.itemId || ''),
    type: params.itemType === 'track' ? 'track' as const : 'album' as const,
    name: String(params.itemName || ''),
    artist: String(params.artistName || ''),
    cover: String(params.cover || ''),
    ...(params.itemType === 'track' ? { albumId: String(params.albumId || '') } : {}),
  };

  const [lists, setLists] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [privacy, setPrivacy] = useState<Privacy>('public');
  const [saving, setSaving] = useState(false);

  const green = accentColor || '#00E054';

  async function refreshLists() {
    const rows = await loadUserMusicLists();
    setLists(rows);
  }

  useEffect(() => {
    let active = true;
    loadUserMusicLists()
      .then((rows) => { if (active) setLists(rows); })
      .catch((error: any) => {
        Alert.alert('Could not load lists', error?.message || 'Please try again.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function containsItem(list: any) {
    return (Array.isArray(list.albums) ? list.albums : []).some(
      (entry: any) =>
        String(entry?.id) === item.id &&
        (entry?.type || 'album') === item.type
    );
  }

  async function addToList(list: any) {
    if (containsItem(list) || addingId) return;
    setAddingId(String(list.id));
    try {
      const result = await addMusicItemToList(String(list.id), item);
      await refreshLists();
      if (result.added) {
        // Keep the screen open so the item can be added to other lists too.
      }
    } catch (error: any) {
      Alert.alert('Could not add to list', error?.message || 'Please try again.');
    } finally {
      setAddingId(null);
    }
  }

  async function createList() {
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;

      const now = new Date().toISOString();
      const listId = Date.now().toString();
      const newList = {
        id: listId,
        name: name.trim(),
        description: description.trim(),
        privacy,
        albums: [],
        createdAt: now,
      };

      // Save locally first; addMusicItemToList uses this local record.
      const raw = await AsyncStorage.getItem('lists');
      const existing = raw ? JSON.parse(raw) : [];
      const safeLists = Array.isArray(existing) ? existing : [];
      await AsyncStorage.setItem('lists', JSON.stringify([newList, ...safeLists]));

      if (authData.user) {
        const { error } = await supabase.from('music_lists').upsert({
          id: listId,
          user_id: authData.user.id,
          name: newList.name,
          description: newList.description,
          privacy,
          items: [],
          share_token: Crypto.randomUUID(),
          created_at: now,
          updated_at: now,
        }, { onConflict: 'id' });
        if (error) throw error;
      }

      await addMusicItemToList(listId, item);
      await refreshLists();
      setName('');
      setDescription('');
      setPrivacy('public');
      setShowCreate(false);
    } catch (error: any) {
      console.error('Create list failed:', error);
      Alert.alert('Could not create list', error?.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  }

  const privacyOptions: { value: Privacy; label: string }[] = [
    { value: 'public', label: 'Anyone (public)' },
    { value: 'friends', label: 'Friends' },
    { value: 'link', label: 'Anyone with a link' },
    { value: 'private', label: 'Only me (private)' },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={12}>
          <Text style={styles.back}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>ADD TO LIST</Text>
        <View style={{ width: 28 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.itemPreview}>
          {item.cover ? (
            <Image source={{ uri: item.cover }} style={styles.cover} />
          ) : (
            <View style={[styles.cover, styles.coverPlaceholder]} />
          )}
          <View style={styles.itemInfo}>
            <Text style={styles.itemType}>{item.type === 'track' ? 'TRACK' : 'ALBUM'}</Text>
            <Text style={styles.itemName} numberOfLines={2}>{item.name}</Text>
            <Text style={styles.artist} numberOfLines={1}>{item.artist}</Text>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>YOUR LISTS</Text>
          <Text style={styles.count}>{lists.length}</Text>
        </View>

        <TouchableOpacity
          style={styles.createRow}
          onPress={() => setShowCreate((value) => !value)}
        >
          <View style={styles.plusCircle}><Text style={[styles.plus, { color: green }]}>+</Text></View>
          <Text style={[styles.createText, { color: green }]}>Create New List</Text>
          <Text style={styles.chevron}>{showCreate ? '−' : '›'}</Text>
        </TouchableOpacity>

        {showCreate && (
          <View style={styles.createForm}>
            <Text style={styles.fieldLabel}>NAME</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Give your list a name"
              placeholderTextColor="#777"
              style={styles.input}
              autoFocus
              maxLength={100}
            />
            <Text style={styles.fieldLabel}>DESCRIPTION (OPTIONAL)</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="What's this list about?"
              placeholderTextColor="#777"
              style={[styles.input, styles.descriptionInput]}
              multiline
              maxLength={1000}
            />
            <Text style={styles.fieldLabel}>VISIBLE TO</Text>
            {privacyOptions.map((option) => (
              <TouchableOpacity
                key={option.value}
                style={styles.privacyRow}
                onPress={() => setPrivacy(option.value)}
              >
                <Text style={styles.privacyText}>{option.label}</Text>
                <Text style={[styles.radio, privacy === option.value && { color: green }]}>
                  {privacy === option.value ? '●' : '○'}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={[styles.saveButton, { backgroundColor: green }, (!name.trim() || saving) && { opacity: 0.45 }]}
              onPress={createList}
              disabled={!name.trim() || saving}
            >
              {saving
                ? <ActivityIndicator color="#101418" />
                : <Text style={styles.saveButtonText}>Create List & Add Item</Text>}
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.listSection}>
          {loading ? (
            <ActivityIndicator color={green} style={{ marginTop: 28 }} />
          ) : lists.length === 0 ? (
            <Text style={styles.emptyText}>You haven&apos;t created any lists yet.</Text>
          ) : (
            lists.map((list) => {
              const selected = containsItem(list);
              const busy = addingId === String(list.id);
              return (
                <TouchableOpacity
                  key={String(list.id)}
                  style={styles.listRow}
                  onPress={() => void addToList(list)}
                  disabled={selected || !!addingId}
                  activeOpacity={0.7}
                >
                  <View style={styles.listIcon}>
                    {list.albums?.find((entry: any) => entry?.cover)?.cover ? (
                      <Image
                        source={{ uri: list.albums.find((entry: any) => entry?.cover).cover }}
                        style={styles.listCover}
                      />
                    ) : (
                      <View style={[styles.listCover, styles.listCoverPlaceholder]} />
                    )}
                  </View>
                  <View style={styles.listInfo}>
                    <Text style={styles.listName} numberOfLines={1}>{list.name || 'Untitled list'}</Text>
                    <Text style={styles.listMeta}>
                      {Array.isArray(list.albums) ? list.albums.length : 0} items
                      {' · '}
                      {list.privacy === 'private' ? 'Private' : list.privacy === 'friends' ? 'Friends' : list.privacy === 'link' ? 'Link' : 'Public'}
                    </Text>
                  </View>
                  <View style={[styles.check, selected && { backgroundColor: green, borderColor: green }]}>
                    {busy ? <ActivityIndicator size="small" color={green} /> :
                      selected ? <Text style={styles.checkText}>✓</Text> :
                      <Text style={styles.addSymbol}>+</Text>}
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    height: 54, paddingHorizontal: 18, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#30363B',
  },
  back: { color: '#F1F3F4', fontSize: 34, lineHeight: 38, width: 28 },
  headerTitle: { color: '#F1F3F4', fontSize: 13, fontWeight: '700', letterSpacing: 1.5 },
  content: { paddingHorizontal: 18, paddingBottom: 50 },
  itemPreview: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 22,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#30363B',
  },
  cover: { width: 66, height: 66, borderRadius: 4, backgroundColor: '#252B30' },
  coverPlaceholder: { backgroundColor: '#252B30' },
  itemInfo: { flex: 1, marginLeft: 15 },
  itemType: { color: '#858D94', fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 5 },
  itemName: { color: '#F1F3F4', fontSize: 16, fontWeight: '600' },
  artist: { color: '#929AA1', fontSize: 13, marginTop: 4 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginTop: 26, marginBottom: 12 },
  sectionTitle: { color: '#F1F3F4', fontSize: 12, fontWeight: '700', letterSpacing: 1.2 },
  count: { color: '#858D94', fontSize: 12, marginLeft: 8 },
  createRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13 },
  plusCircle: {
    width: 30, height: 30, borderRadius: 15, borderWidth: 1,
    borderColor: '#00E054', alignItems: 'center', justifyContent: 'center',
  },
  plus: { fontSize: 22, lineHeight: 25 },
  createText: { flex: 1, fontSize: 14, fontWeight: '600', marginLeft: 12 },
  chevron: { color: '#858D94', fontSize: 23 },
  createForm: {
    backgroundColor: '#1B2126', borderRadius: 8, padding: 15,
    marginTop: 6, marginBottom: 15,
  },
  fieldLabel: { color: '#929AA1', fontSize: 10, fontWeight: '700', letterSpacing: 1, marginTop: 12, marginBottom: 8 },
  input: {
    color: '#F1F3F4', backgroundColor: '#14181C', borderRadius: 5,
    borderWidth: 1, borderColor: '#343B41', paddingHorizontal: 12,
    paddingVertical: 11, fontSize: 14,
  },
  descriptionInput: { minHeight: 72, textAlignVertical: 'top' },
  privacyRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 9 },
  privacyText: { color: '#D7DCE0', fontSize: 13 },
  radio: { color: '#687078', fontSize: 16 },
  saveButton: { minHeight: 44, borderRadius: 5, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  saveButtonText: { color: '#101418', fontSize: 13, fontWeight: '700' },
  listSection: { marginTop: 8 },
  emptyText: { color: '#858D94', fontSize: 13, paddingVertical: 24, textAlign: 'center' },
  listRow: {
    minHeight: 68, flexDirection: 'row', alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#30363B',
  },
  listIcon: { width: 44, height: 44, borderRadius: 4, overflow: 'hidden' },
  listCover: { width: 44, height: 44 },
  listCoverPlaceholder: { backgroundColor: '#252B30' },
  listInfo: { flex: 1, marginLeft: 12 },
  listName: { color: '#F1F3F4', fontSize: 14, fontWeight: '600' },
  listMeta: { color: '#858D94', fontSize: 11, marginTop: 5 },
  check: {
    width: 27, height: 27, borderRadius: 14, borderWidth: 1,
    borderColor: '#687078', alignItems: 'center', justifyContent: 'center',
  },
  checkText: { color: '#101418', fontSize: 16, fontWeight: '800' },
  addSymbol: { color: '#B7BEC4', fontSize: 18, lineHeight: 20 },
});

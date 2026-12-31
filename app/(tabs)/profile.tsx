
import { useAppTheme } from '@/context/ThemeContext';
import { clearSpotifySession } from '@/utils/spotify';
import { supabase } from '@/utils/supabase';
import { flushPendingActivities } from '@/utils/activity';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  PanResponder,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

const EMPTY_ALBUMS = [null, null, null, null];

export default function Profile() {
  const router = useRouter();
  const { backgroundColor, accentColor } = useAppTheme();
  const [reviews, setReviews] = useState<any[]>([]);
  const [showShare, setShowShare] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');

  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');

  const [editAvatar, setEditAvatar] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [pendingAvatar, setPendingAvatar] = useState<{ uri: string; base64: string | null; mimeType: string } | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [saveProfileError, setSaveProfileError] = useState<string | null>(null);
  const [cropImage, setCropImage] = useState<{ uri: string; width: number; height: number; mimeType: string } | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropOffset, setCropOffset] = useState({ x: 0, y: 0 });
  const cropOffsetRef = useRef({ x: 0, y: 0 });
  const cropDragStart = useRef({ x: 0, y: 0 });
  const cropZoomRef = useRef(1);
  const cropImageRef = useRef<{ uri: string; width: number; height: number; mimeType: string } | null>(null);
  cropOffsetRef.current = cropOffset;
  cropZoomRef.current = cropZoom;
  cropImageRef.current = cropImage;
  const cropPanResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      cropDragStart.current = cropOffsetRef.current;
    },
    onPanResponderMove: (_, gesture) => {
      const current = cropImageRef.current;
      if (!current) return;
      const base = Math.max(280 / current.width, 280 / current.height) * cropZoomRef.current;
      const maxX = Math.max(0, (current.width * base - 280) / 2);
      const maxY = Math.max(0, (current.height * base - 280) / 2);
      setCropOffset({
        x: Math.max(-maxX, Math.min(maxX, cropDragStart.current.x + gesture.dx)),
        y: Math.max(-maxY, Math.min(maxY, cropDragStart.current.y + gesture.dy)),
      });
    },
  })).current;

  const [favoriteAlbums, setFavoriteAlbums] =
    useState<(any | null)[]>([...EMPTY_ALBUMS]);

  const [draftFavoriteAlbums, setDraftFavoriteAlbums] =
    useState<(any | null)[]>([...EMPTY_ALBUMS]);

  const [pendingSlotIndex, setPendingSlotIndex] =
    useState<number | null>(null);

  const profileEditSnapshot = useRef<{
    username: string;
    bio: string;
    avatar: string | null;
    favoriteAlbums: (any | null)[];
  } | null>(null);

  // Load profile data when opening the screen.
  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [])
  );

  // Restore selected albums when returning from the album picker.
  useFocusEffect(
    useCallback(() => {
      let active = true;

      async function checkReturn() {
        try {
          const flag = await AsyncStorage.getItem('returnToSettings');

          if (flag !== '1' || !active) {
            return;
          }

          const pendingData = await AsyncStorage.getItem(
            'pendingFavoriteAlbums'
          );

          if (pendingData && active) {
            const parsed = JSON.parse(pendingData);
            const albums = Array.isArray(parsed) ? [...parsed] : [];

            while (albums.length < 4) {
              albums.push(null);
            }

            setDraftFavoriteAlbums(albums.slice(0, 4));
          }

          if (active) {
            setShowSettings(true);
            await AsyncStorage.removeItem('returnToSettings');
          }
        } catch (error) {
          console.error('Could not reopen Settings:', error);
        }
      }

      checkReturn();

      return () => {
        active = false;
      };
    }, [])
  );

  useEffect(() => {
    if (showSettings || pendingSlotIndex === null) {
      return;
    }

    const idx = pendingSlotIndex;

    const timer = setTimeout(() => {
      router.push({
        pathname: '/pick-album',
        params: { index: String(idx) },
      } as any);

      setPendingSlotIndex(null);
    }, 350);

    return () => clearTimeout(timer);
  }, [pendingSlotIndex, router, showSettings]);

  async function loadData() {
    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) {
        throw userError;
      }

      let savedUsername = '';
      if (user?.id) {
        const { data: ownProfile, error: ownProfileError } = await supabase
          .from('users')
          .select('username')
          .eq('id', user.id)
          .maybeSingle();

        if (ownProfileError) throw ownProfileError;
        savedUsername = ownProfile?.username?.trim() || '';
      }

      const authUsername =
        savedUsername ||
        user?.user_metadata?.username?.trim() ||
        user?.email?.split('@')[0] ||
        '';

      // Reset the screen before loading the current account.
      setUsername(authUsername);
      setBio('');
      setEditUsername(authUsername);
      setEditBio('');
      setAvatar(null);
      setEditAvatar(null);
      setFavoriteAlbums([...EMPTY_ALBUMS]);
      setDraftFavoriteAlbums([...EMPTY_ALBUMS]);

      const reviewsData = await AsyncStorage.getItem('reviews');
      let localReviews: any[] = [];
      try {
        const parsedReviews = reviewsData ? JSON.parse(reviewsData) : [];
        localReviews = Array.isArray(parsedReviews)
          ? parsedReviews.filter((item: any) => {
              const reviewText = item?.review ?? item?.review_text ?? item?.text ?? '';
              return typeof reviewText === 'string' && reviewText.trim().length > 0;
            })
          : [];
      } catch {
        localReviews = [];
      }

      const profileData = await AsyncStorage.getItem('profile');
      let p: any = {};
      try {
        p = profileData ? JSON.parse(profileData) : {};
      } catch {
        p = {};
      }

      // Read the cloud profile so username, avatar, bio and favorite albums
      // stay consistent across devices.
      let cloudProfile: { username?: string | null; bio?: string | null; avatar_url?: string | null; favorite_albums?: any[] | null } | null = null;
      if (user) {
        const { data, error } = await supabase
          .from('users')
          .select('username, bio, avatar_url, favorite_albums')
          .eq('id', user.id)
          .maybeSingle();
        if (error) {
          console.warn('Could not load cloud profile:', error);
        } else {
          cloudProfile = data;
        }
      }

      // Retry queued activity events whenever the profile opens, so the profile
      // does not depend on visiting the Activity tab to finish synchronization.
      if (user) {
        try {
          await flushPendingActivities();
        } catch (syncError) {
          console.error('Profile activity sync failed; continuing profile load:', syncError);
        }
      }

      // Load the full cloud activity feed for this profile, with legacy local reviews as fallback.
      let recentItems: any[] = [...localReviews];
      if (user) {
        const { data: activityRows, error: activityError } = await supabase
          .from('user_activity')
          .select('id, activity_type, item_key, data, created_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(500);

        if (activityError) {
          console.warn('Could not load cloud profile activity:', activityError);
        } else if (activityRows) {
          const activityState = new Map<string, { liked: boolean; reviewed: boolean; rating: number; reviewId: string | null }>();
          const itemKeys = new Set<string>();
          activityRows.forEach((entry: any) => {
            const data = entry.data || {};
            const keys = [String(entry.item_key || ''), String(data.id || '')].filter(Boolean);
            keys.forEach((key) => {
              itemKeys.add(key);
              const state = activityState.get(key) || { liked: false, reviewed: false, rating: 0, reviewId: null };
              if (entry.activity_type === 'liked') state.liked = true;
              if (entry.activity_type === 'reviewed') {
                state.reviewed = true;
                state.rating = Number(data.rating) || state.rating;
              }
              activityState.set(key, state);
            });
          });

          const reviewedKeys = [...new Set(activityRows
            .filter((entry: any) => entry.activity_type === 'reviewed')
            .map((entry: any) => String(entry.item_key || ''))
            .filter(Boolean))];
          if (reviewedKeys.length) {
            const { data: reviewRows, error: reviewRowsError } = await supabase
              .from('music_reviews')
              .select('id,item_id,review_text')
              .eq('user_id', user.id)
              .in('item_id', reviewedKeys);
            if (reviewRowsError) {
              console.warn('Could not load profile review links:', reviewRowsError);
            } else {
              // A stale `reviewed` activity without a matching non-empty review
              // must not make a rating-only log appear in Recently Active.
              reviewedKeys.forEach((key) => {
                const state = activityState.get(key);
                if (state) {
                  state.reviewed = false;
                  state.reviewId = null;
                }
              });
              (reviewRows || []).forEach((review: any) => {
                const key = String(review.item_id);
                const state = activityState.get(key);
                if (state) {
                  const hasWrittenReview = typeof review.review_text === 'string' && review.review_text.trim().length > 0;
                  state.reviewed = hasWrittenReview;
                  state.reviewId = hasWrittenReview ? String(review.id) : null;
                }
              });
            }
          }

          // Only explicit Review or Log saves appear in Recently Active.
          // Three-dot Listen and Like actions stay in their collections, not the activity feed.
          const loggedKeys = new Set(
            activityRows
              .filter((entry: any) => entry.activity_type === 'listened' && entry.data?.source === 'review_log')
              .map((entry: any) => `${entry.data?.type || 'album'}:${entry.item_key}`)
          );
          const visibleActivityRows = activityRows.filter((entry: any) => {
            if (entry.activity_type === 'liked') return false;
            if (entry.activity_type === 'listened') return entry.data?.source === 'review_log';
            if (entry.activity_type === 'reviewed') {
              return !loggedKeys.has(`${entry.data?.type || 'album'}:${entry.item_key}`);
            }
            return true;
          });
          const cloudItems = visibleActivityRows.map((entry: any) => {
            const data = entry.data || {};
            const artists = Array.isArray(data.artists)
              ? data.artists.map((artist: any) => artist?.name || artist).filter(Boolean).join(', ')
              : data.artists;
            return {
              id: entry.id,
              albumId: String(data.id || entry.item_key),
              albumName:
                data.name || data.title || data.albumName || data.track_name ||
                data.item_name || data.artistName || String(entry.item_key),
              albumArtist: data.artist || data.artist_name || data.artistName || artists || '',
              albumCover:
                data.cover || data.cover_url || data.image || data.imageUrl ||
                data.image_url || data.artwork || data.albumCover ||
                data.album?.images?.[0]?.url || '',
              rating: activityState.get(String(entry.item_key || data.id || ''))?.rating || Number(data.rating) || 0,
              review: data.review || data.comment || data.notes || data.description || '',
              isLiked: activityState.get(String(entry.item_key || data.id || ''))?.liked || false,
              hasReview: activityState.get(String(entry.item_key || data.id || ''))?.reviewed || false,
              reviewId: activityState.get(String(entry.item_key || data.id || ''))?.reviewId || null,
              activityType: entry.activity_type,
              date: entry.created_at,
              itemType: data.type || (entry.activity_type === 'followed_artist' ? 'artist' : entry.activity_type === 'created_list' ? 'list' : 'album'),
            };
          }).filter((item: any) => item.activityType !== 'reviewed' || item.hasReview);
          const cloudReviewKeys = new Set(
            cloudItems
              .filter((item: any) => item.activityType === 'reviewed')
              .map((item: any) => String(item.albumId))
          );
          const legacyItems = localReviews.filter(
            (item: any) =>
              !cloudReviewKeys.has(String(item.albumId)) &&
              typeof (item.review ?? item.review_text ?? item.text) === 'string' &&
              String(item.review ?? item.review_text ?? item.text).trim().length > 0
          );
          recentItems = [...cloudItems, ...legacyItems]
            .sort((a: any, b: any) =>
              new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
            )
            .slice(0, 10);
        }
      }
      recentItems = recentItems.map((item: any) => ({
        ...item,
        isLiked: item.isLiked ?? item.activityType === 'liked',
        hasReview: item.hasReview ?? (!!item.review || item.activityType === 'reviewed'),
      }));
      setReviews(recentItems);

      // Supabase profile data takes priority over device-local cached values.
      const finalUsername = (cloudProfile?.username?.trim() || authUsername || p.username || '').replace(/^@+/, '');
      const finalBio = cloudProfile?.bio ?? p.bio ?? '';
      const finalAvatar = cloudProfile?.avatar_url ?? p.avatar ?? null;

      setUsername(finalUsername);
      setBio(finalBio);

      setEditUsername(finalUsername);
      setEditBio(finalBio);

      setAvatar(finalAvatar);
      setEditAvatar(finalAvatar);

      const pendingAlbumsData = await AsyncStorage.getItem(
  'pendingFavoriteAlbums'
);

let pendingAlbums: any = null;
try {
  pendingAlbums = pendingAlbumsData ? JSON.parse(pendingAlbumsData) : null;
} catch {
  pendingAlbums = null;
}
const sourceAlbums = Array.isArray(pendingAlbums)
  ? pendingAlbums
  : cloudProfile?.favorite_albums ?? p.favoriteAlbums;

if (Array.isArray(sourceAlbums)) {
  const albums = [...sourceAlbums];

  while (albums.length < 4) {
    albums.push(null);
  }

  setFavoriteAlbums(albums.slice(0, 4));
  setDraftFavoriteAlbums(albums.slice(0, 4));
}

      // Public profile items are synced by the individual feature flows.
      // Do not rebuild them from device-local caches when opening Profile.
    } catch (error) {
      console.error('Could not load profile data:', error);
    }
  }

  async function pickImage() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,      quality: 1,
    });

    if (!result.canceled) {
      const asset = result.assets[0];
      try {
        const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
          Image.getSize(asset.uri, (width, height) => resolve({ width, height }), reject);
        });
        setCropImage({
          uri: asset.uri,
          width: dimensions.width,
          height: dimensions.height,
          mimeType: asset.mimeType || 'image/jpeg',
        });
        setCropZoom(1);
        setCropOffset({ x: 0, y: 0 });
        setSaveProfileError(null);
      } catch (error) {
        console.error('Could not open photo for cropping:', error);
        setSaveProfileError('Could not open this photo. Please choose another one.');
      }
    }
  }

  async function applyAvatarCrop() {
    if (!cropImage) return;
    try {
      const viewport = 280;
      const scale = Math.max(viewport / cropImage.width, viewport / cropImage.height) * cropZoom;
      const cropSize = viewport / scale;
      const originX = Math.max(0, Math.min(cropImage.width - cropSize, (cropImage.width - cropSize) / 2 - cropOffset.x / scale));
      const originY = Math.max(0, Math.min(cropImage.height - cropSize, (cropImage.height - cropSize) / 2 - cropOffset.y / scale));
      const result = await ImageManipulator.manipulateAsync(
        cropImage.uri,
        [{ crop: { originX: Math.round(originX), originY: Math.round(originY), width: Math.round(cropSize), height: Math.round(cropSize) } }, { resize: { width: 512, height: 512 } }],
        { compress: 0.88, format: ImageManipulator.SaveFormat.JPEG, base64: true }
      );
      setEditAvatar(result.uri);
      setPendingAvatar({
        uri: result.uri,
        base64: result.base64 ?? null,
        mimeType: 'image/jpeg',
      });
      setCropImage(null);
    } catch (error) {
      console.error('Could not crop profile photo:', error);
      setSaveProfileError(error instanceof Error ? error.message : 'Could not crop this photo. Please try again.');
    }
  }

  async function shareProfile() {
    setShowShare(false);

    try {
      const { data: { user }, error } = await supabase.auth.getUser();
      if (error) throw error;
      if (!user) throw new Error('Please sign in to share your profile.');

      const profileUrl = `myapp://user/${user.id}`;

      await Share.share({
        title: `${username} on Musicboxd`,
        message: [`@${username}`, bio, profileUrl]
          .filter(Boolean)
          .join('\n'),
        url: profileUrl,
      });
    } catch (error) {
      console.log('Could not share profile', error);
    }
  }

  async function saveProfile() {
    const cleanUsername = editUsername.trim();

    if (!cleanUsername) {
      setSaveProfileError('Please enter a username before saving.');
      return;
    }

    setIsSavingProfile(true);
    setSaveProfileError(null);

    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error('User not found');

      const savedAlbums = [...draftFavoriteAlbums];
      let avatarUrl = editAvatar;

      // Upload a newly selected photo to the shared Supabase Storage bucket.
      if (pendingAvatar) {
        let uploadBody: Blob | ArrayBuffer;
        if (pendingAvatar.uri.startsWith('blob:') || pendingAvatar.uri.startsWith('data:')) {
          const imageResponse = await fetch(pendingAvatar.uri);
          if (!imageResponse.ok) {
            throw new Error('Could not read the selected photo. Please choose it again.');
          }
          uploadBody = await imageResponse.blob();
        } else if (pendingAvatar.base64) {
          const binary = globalThis.atob(pendingAvatar.base64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i += 1) {
            bytes[i] = binary.charCodeAt(i);
          }
          uploadBody = bytes.buffer as ArrayBuffer;
        } else {
          throw new Error('The selected photo could not be read. Please choose it again.');
        }
        const extension = pendingAvatar.mimeType.split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
        const filePath = `${user.id}/${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from('avatars')
          .upload(filePath, uploadBody, {
            contentType: pendingAvatar.mimeType,
            cacheControl: '3600',
            upsert: false,
          });
        if (uploadError) throw uploadError;
        const { data: publicUrlData } = supabase.storage
          .from('avatars')
          .getPublicUrl(filePath);
        avatarUrl = publicUrlData.publicUrl;
      }

      // Upsert guarantees a profile row exists even for older accounts that
      // were created before the public.users row was provisioned.
      const previousAvatarUrl = avatar;
      const { data: savedProfile, error: profileError } = await supabase
        .from('users')
        .upsert({
          id: user.id,
          username: cleanUsername,
          bio: editBio,
          avatar_url: avatarUrl,
          favorite_albums: savedAlbums,
        }, { onConflict: 'id' })
        .select('id')
        .single();

      if (profileError) throw profileError;
      if (!savedProfile?.id) {
        throw new Error('Profile could not be saved. Please try again.');
      }

      // Remove the previous object only after the new profile URL is safely saved.
      if (pendingAvatar && previousAvatarUrl && previousAvatarUrl !== avatarUrl) {
        try {
          const marker = '/avatars/';
          const markerIndex = previousAvatarUrl.indexOf(marker);
          if (markerIndex >= 0) {
            const oldPath = decodeURIComponent(previousAvatarUrl.slice(markerIndex + marker.length).split('?')[0]);
            if (oldPath.startsWith(`${user.id}/`)) {
              const { error: removeOldAvatarError } = await supabase.storage
                .from('avatars')
                .remove([oldPath]);
              if (removeOldAvatarError) console.warn('Could not remove previous avatar:', removeOldAvatarError);
            }
          }
        } catch (cleanupError) {
          console.warn('Could not remove previous avatar:', cleanupError);
        }
      }

      // The database profile is the source of truth. A failure to mirror the
      // username into Auth metadata must not report a failed profile save after
      // the users row has already been saved successfully.
      try {
        const { error: authUpdateError } = await supabase.auth.updateUser({
          data: { username: cleanUsername },
        });
        if (authUpdateError) {
          console.warn('Could not sync username to Auth metadata:', authUpdateError);
        }
      } catch (metadataError) {
        console.warn('Could not sync username to Auth metadata:', metadataError);
      }

      await AsyncStorage.setItem(
        'profile',
        JSON.stringify({
          username: cleanUsername,
          bio: editBio,
          avatar: avatarUrl,
          favoriteAlbums: savedAlbums,
        })
      );

      await AsyncStorage.removeItem('pendingFavoriteAlbums');
      await AsyncStorage.removeItem('returnToSettings');

      setUsername(cleanUsername);
      setBio(editBio);
      setAvatar(avatarUrl);
      setEditAvatar(avatarUrl);
      setPendingAvatar(null);
      setFavoriteAlbums(savedAlbums);
      setShowSettings(false);

    } catch (error) {
      console.error('Could not save profile:', error);
      setSaveProfileError(error instanceof Error ? error.message : 'Could not save profile. Please try again.');
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function cancelProfileEdit() {
    const snapshot = profileEditSnapshot.current;

    setShowSettings(false);

    await AsyncStorage.removeItem('pendingFavoriteAlbums');
    await AsyncStorage.removeItem('returnToSettings');

    setDraftFavoriteAlbums([...favoriteAlbums]);

    if (!snapshot) {
      setEditUsername(username);
      setEditBio(bio);
      setEditAvatar(avatar);
      setPendingAvatar(null);
      return;
    }

    setUsername(snapshot.username);
    setBio(snapshot.bio);
    setEditUsername(snapshot.username);
    setEditBio(snapshot.bio);
    setAvatar(snapshot.avatar);
    setEditAvatar(snapshot.avatar);
    setPendingAvatar(null);
    setFavoriteAlbums([...snapshot.favoriteAlbums]);
    setDraftFavoriteAlbums([...snapshot.favoriteAlbums]);
  }

  function openProfileSettings() {
    profileEditSnapshot.current = {
      username,
      bio,
      avatar,
      favoriteAlbums: [...favoriteAlbums],
    };

    setEditUsername(username);
    setEditBio(bio);
    setEditAvatar(avatar);
    setPendingAvatar(null);
    setSaveProfileError(null);
    setDraftFavoriteAlbums([...favoriteAlbums]);
    setShowSettings(true);
  }

  async function logOut() {
    try {
      const { error } = await supabase.auth.signOut();

      if (error) throw error;

      await clearSpotifySession();
      await AsyncStorage.removeItem('musicboxd_test_mode');

      setShowSettings(false);
      setShowShare(false);

      router.replace('/auth' as any);
    } catch (error) {
      console.error('Logout failed:', error);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={[styles.container, { backgroundColor }]}
        contentContainerStyle={{ paddingBottom: 110 }}
        showsVerticalScrollIndicator
      >
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.headerBtnLeft}
            onPress={openProfileSettings}
          >
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
              <Path
                d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"
                stroke="#FFFFFF"
                strokeWidth={1.7}
              />
              <Path
                d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z"
                stroke="#FFFFFF"
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.headerBtnRight}
            onPress={() => setShowShare(true)}
          >
            <Svg width={20} height={20} viewBox="0 0 24 24" fill="#FFFFFF">
              <Circle cx={5} cy={12} r={1.7} />
              <Circle cx={12} cy={12} r={1.7} />
              <Circle cx={19} cy={12} r={1.7} />
            </Svg>
          </TouchableOpacity>

          {avatar ? (
            <Image source={{ uri: avatar }} style={styles.avatar} />
          ) : (
            <View style={styles.avatar} />
          )}

          <Text style={styles.username}>{username}</Text>
          <Text style={styles.bio}>{bio}</Text>


        </View>

        {favoriteAlbums.some((album) => album != null) && (
          <>
            <Text style={styles.sectionTitle}>TOP 4 ALBUMS</Text>

            <View style={styles.slotsRow}>
              {favoriteAlbums.map((album, i) => (
                <TouchableOpacity
                  key={i}
                  style={styles.slot}
                  activeOpacity={0.8}
                  disabled={!album?.id}
                  onPress={() => {
                    if (album?.id) {
                      router.push({
                        pathname: '/album/[id]',
                        params: { id: String(album.id) },
                      } as any);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={album?.title ? `Open album ${album.title}` : 'Empty album slot'}
                >
                  {album?.cover ? (
                    <Image
                      source={{ uri: album.cover }}
                      style={styles.slotImage}
                    />
                  ) : null}
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
        {reviews.length > 0 && (
          <>
            <View style={styles.activityHeadingRow}>
              <Text style={styles.sectionTitle}>RECENT ACTIVITY</Text>
              <TouchableOpacity
                style={styles.activitySeeAll}
                onPress={() => router.push({ pathname: '/(tabs)/activity', params: { tab: 'You' } } as any)}
                accessibilityRole="button"
                accessibilityLabel="See all recent activity"
              >
                <Text style={styles.activitySeeAllArrow}>{'›'}</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: 20,
                gap: 12,
              }}
            >
              {reviews.slice(0, 10).map((item, index) => (
                <TouchableOpacity
                  key={item.id ?? index}
                  style={styles.activityCard}
                  activeOpacity={0.85}
                  disabled={!item.hasReview || !item.reviewId}
                  onPress={() => {
                    if (item.hasReview && item.reviewId) {
                      router.push({ pathname: '/review/[id]', params: { id: String(item.reviewId) } } as any);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={item.hasReview ? 'Open this review' : 'Activity item'}
                >
                  {item.albumCover ? (
                    <Image
                      source={{ uri: item.albumCover }}
                      style={styles.activityCover}
                    />
                  ) : (
                    <View
                      style={[
                        styles.activityCover,
                        { backgroundColor: '#2a2a2a' },
                      ]}                    />
                  )}

                  <View style={styles.activityMeta}>
                    {Number(item.rating) > 0 && (
                      <Text style={styles.activityStars}>
                        {'★'.repeat(Math.floor(Math.min(5, Number(item.rating))))}{Number(item.rating) % 1 ? '½' : ''}
                      </Text>
                    )}
                    {item.isLiked && <Text style={styles.activityHeart}>♥</Text>}
                    {item.hasReview && (
                      <View>
                        <Svg width={11} height={11} viewBox="0 0 14 14">
                          <Line x1="2" y1="3" x2="12" y2="3" stroke="#9BA7B2" strokeWidth="1.2" strokeLinecap="round" />
                          <Line x1="2" y1="7" x2="12" y2="7" stroke="#9BA7B2" strokeWidth="1.2" strokeLinecap="round" />
                          <Line x1="2" y1="11" x2="12" y2="11" stroke="#9BA7B2" strokeWidth="1.2" strokeLinecap="round" />
                        </Svg>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </>
        )}

        <View style={styles.menu}>
          {[
            { label: 'Songs', route: '/songs' },
            { label: 'Diary', route: '/diary' },
            { label: 'Reviews', route: '/reviews' },
            { label: 'Lists', route: '/lists' },
            { label: 'Want to Listen', route: '/wanttolisten' },
            { label: 'Likes', route: '/likes' },
            { label: 'Artists', route: '/artists' },
            { label: 'Following', route: '/following' },
            { label: 'Followers', route: '/followers' },
          ].map((item) => (
            <Pressable
              key={item.label}
              style={styles.menuRow}
              onPress={() => router.push(item.route as any)}
            >
              <Text style={styles.menuText}>{item.label}</Text>
              <Text style={styles.arrow}>{'\u203A'}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      <Modal visible={showShare} transparent animationType="slide">
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setShowShare(false)}
        >
          <View style={styles.bottomSheet}>
            <View style={styles.sheetHandle} />

            <Text style={styles.sheetTitle}>Share Profile</Text>

            <TouchableOpacity
              style={styles.sheetOption}
              onPress={shareProfile}
            >
              <Text style={styles.sheetOptionText}>Share Profile</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sheetOption, { marginTop: 8 }]}
              onPress={() => setShowShare(false)}
            >
              <Text style={[styles.sheetOptionText, { color: '#888' }]}>
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={showSettings}
        transparent
        animationType="slide"
        onRequestClose={cancelProfileEdit}
      >
        <View style={styles.modalOverlay}>
          <Pressable
            style={{ flex: 1 }}
            onPress={cancelProfileEdit}
          />

          <ScrollView
            style={[styles.bottomSheet, { maxHeight: '85%', paddingBottom: 0 }]}
            contentContainerStyle={{ paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator
          >
            <View style={styles.sheetHandle} />

            <Text style={styles.sheetTitle}>Settings</Text>

            <View style={styles.settingsAvatarContainer}>
              {editAvatar ? (
                <Image
                  source={{ uri: editAvatar }}
                  style={styles.settingsAvatar}
                />
              ) : (
                <View style={styles.settingsAvatar} />
              )}

              <TouchableOpacity onPress={pickImage}>
                <Text
                  style={[
                    styles.changePhotoText,
                    { color: accentColor },
                  ]}
                >
                  Change
                </Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.settingsLabel}>Username</Text>

            <TextInput
              style={styles.settingsInput}
              value={editUsername}
              onChangeText={setEditUsername}
              placeholderTextColor="#555"
              placeholder="username"
              blurOnSubmit
              onSubmitEditing={() => Keyboard.dismiss()}
            />

            <Text style={styles.settingsLabel}>Bio</Text>

            <TextInput
              style={styles.settingsInput}
              value={editBio}
              onChangeText={setEditBio}
              placeholderTextColor="#555"
              placeholder="bio"
              blurOnSubmit
              onSubmitEditing={() => Keyboard.dismiss()}
            />

            <Text style={styles.settingsLabel}>Top 4 Albums</Text>

            <View style={styles.settingsSlotsRow}>
              {draftFavoriteAlbums.map((album, i) => (
                <View
                  key={i}
                  style={{
                    position: 'relative',
                    flex: 1,
                    aspectRatio: 1,
                  }}
                >
                  <TouchableOpacity
                    style={styles.settingsSlot}
                    onPress={async () => {
                      if (!album) {
                        await AsyncStorage.setItem(
                          'pendingFavoriteAlbums',
                          JSON.stringify(draftFavoriteAlbums)
                        );

                        setPendingSlotIndex(i);
                        setShowSettings(false);
                      }
                    }}
                  >
                    {album?.cover ? (
                      <Image
                        source={{ uri: album.cover }}
                        style={styles.settingsSlotImage}
                      />
                    ) : (
                      <Text style={styles.settingsSlotPlus}>+</Text>
                    )}
                  </TouchableOpacity>

                  {album && (
                    <TouchableOpacity
                      style={{
                        position: 'absolute',
                        top: 4,
                        right: 4,
                        backgroundColor: 'rgba(0,0,0,0.55)',
                        borderRadius: 8,
                        width: 16,
                        height: 16,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                      onPress={async () => {
                        const updated = [...draftFavoriteAlbums];
                        updated[i] = null;

                        setDraftFavoriteAlbums(updated);

                        await AsyncStorage.setItem(
                          'pendingFavoriteAlbums',
                          JSON.stringify(updated)
                        );
                      }}
                    >
                      <Text
                        style={{
                          color: 'rgba(255,255,255,0.9)',
                          fontSize: 9,
                          fontWeight: '700',
                          lineHeight: 11,
                        }}
                      >
                        {'\u00D7'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </View>

            <View
              style={{
                marginTop: 18,
                marginBottom: 6,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text style={[styles.settingsLabel, { letterSpacing: 1.2 }]}>ARCHIVES</Text>
              <TouchableOpacity
                onPress={() => {
                  setShowSettings(false);
                  router.push('/monthly-favs-archive' as any);
                }}
                style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}
                accessibilityRole="button"
              >
                <Text style={styles.sheetOptionText}>Monthly Favs Archive</Text>
                <Text style={{ color: '#777', fontSize: 18, marginLeft: 8 }}>›</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.sheetOption}
              onPress={() => {
                setShowSettings(false);
                router.push('/privacy-settings' as any);
              }}
            >
              <Text style={styles.sheetOptionText}>Privacy & Settings</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetOption}
              onPress={() => {
                setShowSettings(false);
                router.push('/customize' as any);
              }}
            >
              <Text style={styles.sheetOptionText}>Customize</Text>
            </TouchableOpacity>

            {saveProfileError ? (
              <Text style={styles.saveErrorText}>{saveProfileError}</Text>
            ) : null}

            <TouchableOpacity
              style={[
                styles.saveBtn,
                { backgroundColor: accentColor, opacity: isSavingProfile ? 0.65 : 1 },
              ]}
              onPress={saveProfile}
              disabled={isSavingProfile}
            >
              <Text style={styles.saveBtnText}>{isSavingProfile ? 'Saving...' : 'Save Changes'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.logoutBtn}
              onPress={logOut}
            >
              <Text style={styles.logoutBtnText}>Log Out</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.logoutBtn}
              onPress={cancelProfileEdit}
            >
              <Text style={styles.sheetOptionText}>Cancel</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={!!cropImage} transparent animationType="fade" onRequestClose={() => setCropImage(null)}>
        <View style={styles.cropOverlay}>
          <View style={styles.cropPanel}>
            <Text style={styles.cropTitle}>Adjust Profile Photo</Text>
            <Text style={styles.cropHint}>Drag the photo to position it inside the circle</Text>
            {cropImage && (
              <View style={styles.cropViewport} {...cropPanResponder.panHandlers}>
                <Image
                  source={{ uri: cropImage.uri }}
                  style={{
                    position: 'absolute',
                    width: cropImage.width * Math.max(280 / cropImage.width, 280 / cropImage.height) * cropZoom,
                    height: cropImage.height * Math.max(280 / cropImage.width, 280 / cropImage.height) * cropZoom,
                    left: (280 - cropImage.width * Math.max(280 / cropImage.width, 280 / cropImage.height) * cropZoom) / 2 + cropOffset.x,
                    top: (280 - cropImage.height * Math.max(280 / cropImage.width, 280 / cropImage.height) * cropZoom) / 2 + cropOffset.y,
                  }}
                  resizeMode="stretch"
                />
                <View pointerEvents="none" style={styles.cropCircleFrame} />
              </View>
            )}
            <View style={styles.cropZoomRow}>
              <TouchableOpacity style={styles.cropZoomButton} onPress={() => setCropZoom((value) => Math.max(1, Number((value - 0.15).toFixed(2))))}>
                <Text style={styles.cropZoomText}>−</Text>
              </TouchableOpacity>
              <Text style={styles.cropZoomLabel}>Zoom</Text>
              <TouchableOpacity style={styles.cropZoomButton} onPress={() => setCropZoom((value) => Math.min(3, Number((value + 0.15).toFixed(2))))}>
                <Text style={styles.cropZoomText}>+</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={[styles.cropApplyButton, { backgroundColor: accentColor }]} onPress={applyAvatarCrop}>
              <Text style={styles.cropApplyText}>Use Photo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cropCancelButton} onPress={() => setCropImage(null)}>
              <Text style={styles.cropCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    alignItems: 'center',
    paddingTop: 60,
    paddingBottom: 24,
    borderBottomWidth: 1,
    borderBottomColor: '#222',
  },
  headerBtnLeft: {
    position: 'absolute',
    top: 60,
    left: 20,
  },
  headerBtnRight: {
    position: 'absolute',
    top: 60,
    right: 20,
  },
  headerBtnText: { color: '#fff', fontSize: 20 },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#333',
    marginBottom: 12,
  },
  username: {
    color: '#fff',
    fontSize: 20,
    fontWeight: 'bold',
  },
  bio: {
    color: '#888',
    fontSize: 14,
    marginTop: 4,
  },
  stats: {
    flexDirection: 'row',
    marginTop: 16,
    gap: 40,
  },
  stat: { alignItems: 'center' },
  statNum: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  statLabel: { color: '#888', fontSize: 12 },
  activityHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 20 },
  activitySeeAll: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  activitySeeAllArrow: { color: '#d8d8d8', fontSize: 27, lineHeight: 30, fontWeight: '700', marginTop: -2 },
  sectionTitle: {
    color: '#888',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.5,
    paddingHorizontal: 20,
    marginTop: 28,
    marginBottom: 12,  },
  slotsRow: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 8,
  },
  slot: {
    flex: 1,
    aspectRatio: 1,
    backgroundColor: '#1e1e1e',
    borderRadius: 6,
  },
  slotImage: {
    width: '100%',
    height: '100%',
    borderRadius: 6,
  },
  settingsSlotsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  settingsSlot: {
    flex: 1,
    aspectRatio: 1,
    backgroundColor: '#2a2a2a',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#444',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsSlotImage: {
    width: '100%',
    height: '100%',
    borderRadius: 6,
  },
  settingsSlotPlus: { color: '#666', fontSize: 20 },
  activityCard: {
    width: 110,
    alignItems: 'center',
  },
  activityCover: {
    width: 110,
    height: 110,
    borderRadius: 8,
  },
  activityMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 16,
    marginTop: 4,
  },
  activityStars: { color: '#FFC2D4', fontSize: 12, lineHeight: 14 },
  activityStarClip: { width: 12, height: 14, overflow: 'hidden' },
  activityStarEmpty: { color: '#555', fontSize: 12, lineHeight: 14, position: 'absolute' },
  activityStarFill: { height: 14, overflow: 'hidden' },
  activityStarActive: { color: '#9BA7B2', fontSize: 12, lineHeight: 14, width: 12 },
  activityHeart: { color: '#aaa', fontSize: 13, lineHeight: 15 },
  activityBadgeText: { fontSize: 12, fontWeight: '600' },
  activityAlbum: {
    color: '#fff',
    fontSize: 11,
    marginTop: 2,
    fontWeight: '600',
  },
  menu: {
    marginTop: 24,
    borderTopWidth: 1,
    borderTopColor: '#222',
  },
  menuRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e1e',
  },
  menuText: { color: '#fff', fontSize: 16 },
  arrow: { color: '#555', fontSize: 20 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  bottomSheet: {
    backgroundColor: '#1c1c1c',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 30,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    backgroundColor: '#444',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 16,
    textAlign: 'center',
  },
  sheetOption: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a2a',
  },
  sheetOptionText: { color: '#fff', fontSize: 16 },
  settingsAvatarContainer: {
    alignItems: 'center',
    marginBottom: 16,
  },
  settingsAvatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#333',
    marginBottom: 8,
  },
  changePhotoText: { fontSize: 14 },
  settingsLabel: {
    color: '#888',
    fontSize: 13,
    marginTop: 12,
    marginBottom: 4,
  },
  settingsInput: {
    backgroundColor: '#2a2a2a',
    color: '#fff',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 4,
  },
  saveBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 20,
  },
  saveBtnText: {
    color: '#000',
    fontSize: 16,
    fontWeight: 'bold',
  },
  saveErrorText: {
    color: '#ff7777',
    fontSize: 13,
    lineHeight: 18,
    marginTop: 14,
    textAlign: 'center',
  },
  cropOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.88)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  cropPanel: { width: '100%', maxWidth: 380, alignItems: 'center', backgroundColor: '#1c1c1c', borderRadius: 20, padding: 22 },
  cropTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 8 },
  cropHint: { color: '#999', fontSize: 13, textAlign: 'center', marginBottom: 20 },
  cropViewport: { width: 280, height: 280, borderRadius: 140, overflow: 'hidden', backgroundColor: '#080808', borderWidth: 2, borderColor: '#fff' },
  cropCircleFrame: { position: 'absolute', left: 0, top: 0, width: 280, height: 280, borderRadius: 140, borderWidth: 2, borderColor: '#fff' },
  cropZoomRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 28, marginTop: 22, marginBottom: 18 },
  cropZoomButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#333', alignItems: 'center', justifyContent: 'center' },
  cropZoomText: { color: '#fff', fontSize: 25, lineHeight: 28 },
  cropZoomLabel: { color: '#aaa', fontSize: 14 },
  cropApplyButton: { width: '100%', borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  cropApplyText: { color: '#000', fontWeight: '700', fontSize: 15 },
  cropCancelButton: { paddingVertical: 13 },
  cropCancelText: { color: '#aaa', fontSize: 14 },
  logoutBtn: {
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  logoutBtnText: {
    color: '#ff4444',
    fontSize: 16,
  },
  stars: { fontSize: 12, marginTop: 2 },
});


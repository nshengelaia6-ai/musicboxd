import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts, Inter_200ExtraLight } from '@expo-google-fonts/inter';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import 'react-native-reanimated';

import { ThemeContextProvider } from '@/context/ThemeContext';
import { useColorScheme } from '@/hooks/use-color-scheme';

export const unstable_settings = {
  initialRouteName: 'auth',
};

const navigationItems = [
  { label: 'For You', route: '/', icon: '♫' },
  { label: 'Search', route: '/search', icon: '⌕' },
  { label: 'Shared', route: '/shared', icon: '✈' },
  { label: 'Activity', route: '/activity', icon: '♡' },
  { label: 'Profile', route: '/profile', icon: '◉' },
];

function PersistentBottomNavigation() {
  const pathname = usePathname();
  const router = useRouter();

  if (!pathname || pathname === '/auth' || pathname.startsWith('/auth/')) {
    return null;
  }

  const activeRoute = pathname === '/' || pathname === '/index'
    ? '/'
    : navigationItems.find((item) => item.route !== '/' && (pathname === item.route || pathname.startsWith(item.route + '/')))?.route;

  return (
    <View style={styles.bottomNavigation}>
      {navigationItems.map((item) => {
        const active = activeRoute === item.route;
        return (
          <Pressable
            key={item.route}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            onPress={() => router.replace(item.route as any)}
            style={styles.navigationItem}
          >
            <Text style={[styles.navigationIcon, active && styles.activeNavigationText]}>{item.icon}</Text>
            <Text style={[styles.navigationLabel, active && styles.activeNavigationText]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [fontsLoaded] = useFonts({ Inter_200ExtraLight });

  if (!fontsLoaded) return null;

  const textDefaults = Text as any;
  textDefaults.defaultProps = textDefaults.defaultProps || {};
  textDefaults.defaultProps.style = [
    textDefaults.defaultProps.style,
    { fontFamily: 'Inter_200ExtraLight' },
  ];

  const inputDefaults = TextInput as any;
  inputDefaults.defaultProps = inputDefaults.defaultProps || {};
  inputDefaults.defaultProps.style = [
    inputDefaults.defaultProps.style,
    { fontFamily: 'Inter_200ExtraLight' },
  ];

  return (
    <ThemeContextProvider>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <View style={styles.root}>
          <Stack>
            <Stack.Screen name="auth" options={{ headerShown: false }} />
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
            <Stack.Screen name="lists/index" options={{ headerShown: false }} />
            <Stack.Screen name="customize" options={{ headerShown: false, presentation: 'modal' }} />
            <Stack.Screen name="monthly-favs-archive" options={{ headerShown: false }} />
            <Stack.Screen name="artist/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="album/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="track/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="review/new" options={{ headerShown: false }} />
            <Stack.Screen name="review/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="find-people" options={{ headerShown: false }} />
            <Stack.Screen name="notifications" options={{ headerShown: false }} />
            <Stack.Screen name="friends-reviews" options={{ headerShown: false }} />
            <Stack.Screen name="friends-lists" options={{ headerShown: false }} />
          </Stack>
          <PersistentBottomNavigation />
        </View>
        <StatusBar style="auto" />
      </ThemeProvider>
    </ThemeContextProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#101010',
  },
  bottomNavigation: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: 66,
    paddingTop: 7,
    paddingBottom: 10,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#181818',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#303030',
    zIndex: 1000,
    elevation: 12,
  },
  navigationItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  navigationIcon: {
    color: '#929292',
    fontSize: 19,
    lineHeight: 22,
  },
  navigationLabel: {
    color: '#929292',
    fontSize: 10,
    lineHeight: 13,
  },
  activeNavigationText: {
    color: '#00b4d8',
  },
});


import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts, Inter_200ExtraLight } from '@expo-google-fonts/inter';
import { Text, TextInput } from 'react-native';
import 'react-native-reanimated';

import { ThemeContextProvider } from '@/context/ThemeContext';
import { useColorScheme } from '@/hooks/use-color-scheme';

export const unstable_settings = {
  initialRouteName: 'auth',
};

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
        <Stack>
          <Stack.Screen
            name="auth"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="(tabs)"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="modal"
            options={{ presentation: 'modal', title: 'Modal' }}
          />
          <Stack.Screen
            name="lists/index"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="customize"
            options={{ headerShown: false, presentation: 'modal' }}
          />
          <Stack.Screen
            name="monthly-favs-archive"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="artist/[id]"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="album/[id]"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="track/[id]"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="review/new"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="review/[id]"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="find-people"
            options={{ headerShown: false }}
          />
          <Stack.Screen
            name="notifications"
            options={{ headerShown: false }}
          />
        </Stack>
        <StatusBar style="auto" />
      </ThemeProvider>
    </ThemeContextProvider>
  );
}


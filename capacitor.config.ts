import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.wildguardai.observatory',
  appName: 'WildGuard AI',
  webDir: 'dist',
  backgroundColor: '#091711',
  loggingBehavior: 'debug',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 1200,
      backgroundColor: '#091711',
      showSpinner: false,
    },
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#091711',
      overlaysWebView: false,
    },
  },
};

export default config;

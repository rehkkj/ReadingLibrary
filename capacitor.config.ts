const config = {
  appId: 'com.readinglibrary.app',
  appName: 'ReadingLibrary',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'https',
    cleartext: false,
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_book',
      iconColor: '#9A3412',
    },
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#F7F4EE',
    },
  },
};

export default config;

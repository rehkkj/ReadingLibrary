# ReadingLibrary Mobile (Android & iOS)

A ReadingLibrary já opera como aplicativo móvel instalável com suporte offline (Service Worker + IndexedDB + fila de sincronização + notificações configuráveis).

Para empacotar como **arquivo instalável único nativo por plataforma** (`.apk` / `.aab` no Android e `.ipa` no iOS) usando o Capacitor já configurado em `capacitor.config.ts`:

```bash
npm run build
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
npx cap add android
npx cap add ios
npx cap sync
```

- **Android**: `npx cap open android` e gere o `.apk` ou `.aab` assinado no Android Studio (usando `mobile/MainActivity.kt`).
- **iOS**: `npx cap open ios` e gere o `.ipa` no Xcode (usando `mobile/AppDelegate.swift`).
- Aponte `server.url` em `capacitor.config.ts` para a URL de produção do servidor (`APP_URL`) para compartilhar autenticação, banco de dados, biblioteca, uploads e Estúdio de IA em tempo real.

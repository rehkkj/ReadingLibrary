# ReadingLibrary Mobile (Android & iOS)

A ReadingLibrary já opera como aplicativo móvel instalável com suporte offline (Service Worker + IndexedDB + fila de sincronização + notificações configuráveis) e já possui o projeto nativo **Capacitor Android** gerado na pasta `/android`.

## Gerar o `.APK` na nuvem (sem instalar nada no PC)

O repositório já inclui o fluxo automático **`.github/workflows/build-apk.yml`** para compilar o `ReadingLibrary.apk` gratuitamente via **GitHub Actions**:

1. Envie o projeto para um repositório no seu GitHub.
2. Abra a aba **Actions** no GitHub, selecione **Build ReadingLibrary Android APK** e clique em **Run workflow** (informando opcionalmente a URL pública do backend).
3. Ao concluir (~3 minutos), baixe o arquivo **`ReadingLibrary-Android-APK`** (`ReadingLibrary.apk`) direto para o celular Android.

## Compilação manual (Android Studio / Xcode)

```bash
npm run build
npx cap sync
npx cap open android
```

- **Android**: gere o `.apk` / `.aab` assinado no Android Studio a partir de `/android`.
- **iOS**: execute `npx cap add ios && npx cap sync ios && npx cap open ios` no Mac/Xcode usando `mobile/AppDelegate.swift`.

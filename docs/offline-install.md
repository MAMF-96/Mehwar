# Installing without internet

The target computer never needs a connection. Everything is inside one file: the app, its fonts, its libraries and the small program that serves it.

## On a computer with internet, once

```sh
bun install
bun run package
```

For the Android app, also run `bun run package:android`. It needs Java 17 and the Android SDK (platform 35, build tools 35.0.0) in `ANDROID_HOME`.

This makes the folder `build/offline`. Copy it to a USB drive.

## On the computer without internet

| System | Steps |
| --- | --- |
| Windows 10, 11, Server 2019 or later (64 bit) | Copy `Mihwar-Windows.exe` to a fixed folder, such as `C:\Mihwar`. Double-click it. |
| Linux (64 bit) | Copy `Mihwar-Linux`, then run `chmod +x Mihwar-Linux && ./Mihwar-Linux`. |

| Android 8 or later | Copy `Mihwar-Android.apk` to the phone by cable or USB drive. Tap it, and allow the file manager to install apps when Android asks. |

On Android, tap **فتح مِحور**, or **اختيار متصفح** to choose the browser. The app shows a notification while it runs; **إيقاف** in it stops the app. It asks for the network permission because Android requires that even for pages from the same phone. It opens no connection itself.

On a computer, the browser opens `http://localhost:3000`. Keep the black window open while you work.

- **Browser:** Chrome, Edge or Samsung Internet from 2023 or later (Chromium 111), Firefox 113 or later, or Safari 16.4 or later. Tested with Chromium and Firefox; not tested with Safari. Windows Server 2019 may come without one: bring the offline installer of Edge or Chrome on the same USB drive.
- **Windows warning:** the file is not signed, so SmartScreen may show a warning. Choose *More info*, then *Run anyway*.
- **Start with Windows:** press `Win+R`, enter `shell:startup`, and put a shortcut to the file there.
- **Without opening a browser:** add `--no-browser`.
- **Only this computer:** the program listens on `127.0.0.1`. Other machines cannot open it, and no firewall rule is needed.

## Updating

Close the black window, replace the file with the new one, and start it. On Android, install the new APK. If Android refuses because the signature is different, uninstall the old app first: that deletes no data. The data is not in this file: it is encrypted in the profile of the browser. Do not use a private window. Always use the same browser and the same Windows user, and export a backup before an update.

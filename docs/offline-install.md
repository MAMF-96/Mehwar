# Installing without internet

The target computer never needs a connection. Everything is inside one file: the app, its fonts, its libraries and the small program that serves it.

## On a computer with internet, once

```sh
bun install
bun run package
```

This makes the folder `build/offline`. Copy it to a USB drive.

## On the computer without internet

| System | Steps |
| --- | --- |
| Windows 10, 11, Server 2019 or later (64 bit) | Copy `Mihwar-Windows.exe` to a fixed folder, such as `C:\Mihwar`. Double-click it. |
| Linux (64 bit) | Copy `Mihwar-Linux`, then run `chmod +x Mihwar-Linux && ./Mihwar-Linux`. |

The browser opens `http://localhost:3000`. Keep the black window open while you work.

- **Browser:** Edge or Chrome 111 or later. Windows Server 2019 may come without one: bring the offline installer of Edge or Chrome on the same USB drive.
- **Windows warning:** the file is not signed, so SmartScreen may show a warning. Choose *More info*, then *Run anyway*.
- **Start with Windows:** press `Win+R`, enter `shell:startup`, and put a shortcut to the file there.
- **Without opening a browser:** add `--no-browser`.
- **Only this computer:** the program listens on `127.0.0.1`. Other machines cannot open it, and no firewall rule is needed.

## Updating

Close the black window, replace the file with the new one, and start it. The data is not in this file: it is encrypted in the profile of the browser. Always use the same browser and the same Windows user, and export a backup before an update.

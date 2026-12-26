# Mihwar (مِحور)

A general workspace in Arabic for people, files and the links between them. It is not made for one profession, and it brings no data of its own: it starts empty and shows what you import or enter. It runs on one computer, works offline, and connects to nothing.

## Run

Needs [Bun](https://bun.sh) 1.4 or later. An internet connection is needed once, for `bun install`.

```sh
bun install
bun run start
```

Open <http://localhost:3000>. Always use this exact address: the browser ties the saved data to it.

## Your data

- **Encrypted, on this computer only.** It is stored in this browser profile and opens only with the admin password.
- **There is no password recovery.** If the password is lost, the data and its backups are lost.
- **Clearing the browser's site data deletes everything.** Export a backup often (الإعدادات والنسخ) and keep it on another disk. A backup opens with the password that was in use when it was exported.
- **The app locks itself** after 10 minutes without input, with a warning one minute before. A form you have not saved, or a running file search, is lost.
- **Deleted people go to the trash** (المحذوفات) with their links, until you delete them there for good.
- **Undo** (تراجع) steps back through the last 20 changes of the data. It is kept in memory only, so locking clears it.
- **Data entry staff need no password.** What they submit is encrypted, and only the admin can read it, after the next login.
- **Not encrypted:** the labels of your fields, the dark mode setting, the next reference number, and the names and paths of files added to the big-database search. The contents of those files are never copied.
- **Limits of this protection:** it protects data while the app is locked. It does not protect an unlocked session, or a computer that has malware on it.

Data from a version before encryption is found at the first start, encrypted, and then removed in its plain form. If that version ran at another address, export a JSON backup there and restore it here. Delete the old plain JSON file afterwards.

## Large data

- An import takes up to 1,000,000 rows from CSV, TSV, SQLite or Access, and 200,000 from one Excel sheet. The file search reads larger files without importing them.
- All people are held in memory while the program is open. One million took about 1.5 GB in the browser and 20 seconds to open in our test. Two million or more may not fit.
- The map draws at most 150 people at a time, around the person you choose. Buttons above it choose the relatives: parents, spouses, siblings, children, grandparents, uncles and aunts, cousins, nephews and nieces, grandchildren, and their spouses.
- An old unencrypted JSON backup larger than about 500 MB cannot be read. Encrypted backups have no such limit.

## Local only

- The server listens on `localhost`, so other machines cannot open the app.
- The built app has a content security policy that makes the browser refuse every outside connection. `bun run dev` does not have it; use `bun run start` for real work.
- Fonts and libraries are bundled.

## Develop

`bun run check` runs the type check, lint, tests and build. See [docs/platform-comparison.md](docs/platform-comparison.md) for how the design compares with other platforms.

# Mihwar (مِحور)

A general workspace in Arabic for people, files and the links between them. It is not made for one profession, and it brings no data of its own: it starts empty and shows what you import or enter. It runs on one computer, works offline, and connects to nothing.

## Run

Needs [Bun](https://bun.sh) 1.4 or later. An internet connection is needed once, for `bun install`.

```sh
bun install
bun run start
```

**For a computer without internet**, run `bun run package` on a connected one. It makes one file that needs no installation. `bun run package:android` makes an app for Android phones and tablets. See [docs/offline-install.md](docs/offline-install.md).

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

## Family tree from columns

After each import, the program reads the columns for the father's name, the mother's name, and the husband or wife, in Arabic or English. **بناء شجرة العائلة** on the map does the same for people who are already there.

- If the father and the mother of a person are recorded as married to each other, the person is linked to both as son or daughter.
- The marriage can stand in the row of the husband, in the row of the wife, or in a separate table with only a husband and a wife column.
- If both names are found but no marriage is recorded, the link is a dashed, suspected one.
- Names match when they are equal, or when one goes on after three equal words. A parent less than 12 years older than the child is ruled out.
- **If several people have the same name, nobody is linked.** The message after the import says how many people have no parents for this reason, or because the name is not in the data.

## Large data

- **Text files over 100 MB, or with more rows than fit in memory, stay on the disk** as a large database: CSV, TSV, JSON lines, SQL or XML. They are encrypted, and searches read only the parts they need.
- In our test, 1,000,000,000 rows of three columns (a CSV of about 72 GB) took 1 hour and 43 minutes to prepare on 4 processor cores, and 32.5 GB on the disk. After that, a search took between 0.05 and 0.21 seconds. More columns need more time and space. The browser does not tell the program how much disk is free, so check it before a large import.
- Search a large database by any words of any column, in any order. The last word can be unfinished, and small typing mistakes are corrected. Numbers must be whole.
- Large databases made before this search have to be imported again.
- The person you choose comes into the workspace with the relatives, up to 150 people, and moving the centre of the map brings the next ones.
- A name that more than 200 rows share is not followed, because it cannot show who is who.
- A phone has less memory and disk than a computer. Prepare the largest files on a computer.
- Backups do not contain large databases. Keep the original files. People who were brought into the workspace are in the backup.
- Save large Excel, SQLite and Access tables as CSV first: those formats are opened as a whole, in memory.

- A normal import, into memory, takes up to 1,000,000 rows from CSV, TSV, SQLite or Access, and 200,000 from one Excel sheet. The file search reads larger files without importing them.
- All people of the workspace are held in memory while the program is open. One million took about 1.5 GB in the browser and 20 seconds to open in our test. Two million or more may not fit.
- The map draws at most 150 people at a time, around the person you choose. Buttons above it choose the relatives: parents, spouses, siblings, children, grandparents, uncles and aunts, cousins, nephews and nieces, grandchildren, and their spouses.
- An old unencrypted JSON backup larger than about 500 MB cannot be read. Encrypted backups have no such limit.

## Local only

- The server listens on `localhost`, so other machines cannot open the app.
- The built app has a content security policy that makes the browser refuse every outside connection. `bun run dev` does not have it; use `bun run start` for real work.
- Fonts and libraries are bundled.

## Develop

`bun run check` runs the type check, lint, tests and build. See [docs/platform-comparison.md](docs/platform-comparison.md) for how the design compares with other platforms.

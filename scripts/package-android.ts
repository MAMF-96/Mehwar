// Makes the Android app: `bun run package:android`. It needs Java 17 or later, and ANDROID_HOME with
// "platforms;android-35" and "build-tools;35.0.0". Gradle is not used, so nothing is downloaded.
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { $, Glob } from 'bun';

const sdk = process.env.ANDROID_HOME;
if (!sdk) throw new Error('ANDROID_HOME is not set');
const tools = `${sdk}/build-tools/35.0.0`;
const platform = `${sdk}/platforms/android-35/android.jar`;
const work = 'build/android';
const key = 'build/android.keystore';
const out = 'build/offline/Mihwar-Android.apk';

await $`bun run build`;
rmSync(work, { recursive: true, force: true });
mkdirSync(`${work}/classes`, { recursive: true });
mkdirSync('build/offline', { recursive: true });
cpSync('dist', `${work}/assets/www`, { recursive: true });

await $`${tools}/aapt2 compile --dir android/res -o ${work}/res.zip`;
await $`${tools}/aapt2 link -I ${platform} --manifest android/AndroidManifest.xml -A ${work}/assets --java ${work}/gen -o ${work}/base.apk ${work}/res.zip`;
const sources = [...new Glob('android/java/**/*.java').scanSync('.'), ...new Glob(`${work}/gen/**/*.java`).scanSync('.')];
await $`javac -nowarn --release 17 -cp ${platform} -d ${work}/classes ${sources}`.quiet();
const classes = [...new Glob(`${work}/classes/**/*.class`).scanSync('.')];
await $`${tools}/d8 --release --min-api 26 --lib ${platform} --output ${work} ${classes}`;
await $`jar uf base.apk classes.dex`.cwd(work).quiet();
await $`${tools}/zipalign -f 4 ${work}/base.apk ${work}/aligned.apk`;

// shortcut: a key made on this computer, so an app from another computer must be uninstalled before this one
// is installed. That loses no data, because the browser keeps it. Use a kept key before publishing in a store.
if (!existsSync(key)) {
  await $`keytool -genkeypair -keystore ${key} -storepass mihwar -alias mihwar -keyalg RSA -keysize 3072 -validity 20000 -dname CN=Mihwar`.quiet();
}
await $`${tools}/apksigner sign --v4-signing-enabled false --ks ${key} --ks-pass pass:mihwar --out ${out} ${work}/aligned.apk`;
await $`${tools}/apksigner verify ${out}`;
console.log(out);

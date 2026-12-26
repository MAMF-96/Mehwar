// Makes the files for computers without internet. Run it once on a connected computer: `bun run package`.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { $, build, Glob, type Build } from 'bun';

const TARGETS: Array<[target: Build.CompileTarget, file: string]> = [
  // "baseline" also runs on processors from before 2013.
  ['bun-windows-x64-baseline', 'Mihwar-Windows.exe'],
  ['bun-linux-x64-baseline', 'Mihwar-Linux'],
];

await $`bun run build`;
rmSync('build/offline', { recursive: true, force: true });
mkdirSync('build/offline', { recursive: true });

const paths = [...new Glob('**/*').scanSync('dist')].map((p) => p.replaceAll('\\', '/'));
writeFileSync(
  'build/entry.ts',
  [
    "import { startServer } from '../scripts/offline-server';",
    ...paths.map((p, i) => `import f${i} from ${JSON.stringify(`../dist/${p}`)} with { type: 'file' };`),
    `startServer({ ${paths.map((p, i) => `${JSON.stringify(`/${p}`)}: f${i} as unknown as string`).join(', ')} });`,
  ].join('\n')
);
for (const [target, outfile] of TARGETS) {
  await build({ entrypoints: ['build/entry.ts'], compile: { target, outfile: `build/offline/${outfile}` }, minify: true });
  console.log(`build/offline/${outfile}`);
}
cpSync('docs/offline-install.md', 'build/offline/README.md');

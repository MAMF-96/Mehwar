// The program that runs on a computer without internet: one file that holds the built app and serves it
// to the browser of the same computer. scripts/package.ts puts the files of the app into it.
import { file, serve } from 'bun';

/** Path in the address bar, and where the file is inside the program. */
export function startServer(files: Record<string, string>): void {
  // The browser ties the saved data to this exact address: another port would hide it.
  const address = 'http://localhost:3000';
  const openBrowser = () => {
    if (process.argv.includes('--no-browser')) return;
    const command = {
      win32: ['cmd', '/c', 'start', '', address],
      darwin: ['open', address],
    }[process.platform as string] ?? ['xdg-open', address];
    try {
      Bun.spawn(command, { stdout: 'ignore', stderr: 'ignore' });
    } catch {
      // No desktop: the address is on the screen.
    }
  };

  try {
    serve({
      hostname: '127.0.0.1', // Other machines cannot connect.
      port: 3000,
      fetch(request) {
        // A web page elsewhere could point its own name at this computer.
        if (request.headers.get('host') !== 'localhost:3000') return new Response('Forbidden', { status: 403 });
        const { pathname } = new URL(request.url);
        const path = files[pathname === '/' ? '/index.html' : pathname];
        if (!path) return new Response('Not found', { status: 404 });
        return new Response(file(path), {
          headers: {
            'Cache-Control': pathname.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache',
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
          },
        });
      },
    });
  } catch {
    console.error('Port 3000 is in use. If Mihwar is already running, use the window that is open:');
    console.error(address);
    openBrowser();
    setTimeout(() => process.exit(1), 5_000);
    return;
  }
  console.log(`Mihwar is running: ${address}`);
  console.log('Keep this window open. Close it to stop the program.');
  openBrowser();
}

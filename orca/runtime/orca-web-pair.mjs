import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

export async function requestOffer(scope, run = promisify(execFile)) {
  const { stdout } = await run('/usr/local/bin/orca-web',
    ['cli', 'pair', ...(scope === 'mobile' ? ['--mobile'] : []), '--rotate', '--address', '127.0.0.1', '--environment', 'local', '--json'],
    { timeout: 15000 });
  const { ok, result } = JSON.parse(stdout);
  if (!ok || !result?.available || result.scope !== scope) throw new Error('Orca pairing unavailable');
  const offer = JSON.parse(Buffer.from(new URL(result.pairingUrl).searchParams.get('code'), 'base64url'));
  if ((offer.scope ?? 'runtime') !== scope || !offer.deviceToken || !offer.publicKeyB64) throw new Error('Invalid offer');
  return offer;
}

// Pairing remains Orca's native flow. Only translate its loopback endpoint to
// the Coder application's HTTPS origin; keep the credential in a URL fragment.
export async function pairingURL(origin) {
  const app = new URL(origin);
  if (app.protocol !== 'https:' && !(app.protocol === 'http:' && app.hostname === '127.0.0.1')) {
    throw new Error('Use the HTTPS URL of the Coder app (or HTTP loopback for local tests).');
  }
  const offer = await requestOffer('runtime');
  offer.endpoint = app.origin.replace(/^http/, 'ws');
  const code = Buffer.from(JSON.stringify(offer)).toString('base64url');
  const browser = new URL('/web-index.html', app.origin);
  browser.hash = new URLSearchParams({ pairing: code }).toString();
  return browser.href;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(await pairingURL(process.argv[2])); }
  catch { console.error('Check the HTTPS app URL and Orca server status.'); process.exitCode = 1; }
}

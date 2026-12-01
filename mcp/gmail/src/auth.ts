import { OAuth2Client } from 'google-auth-library';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { URL } from 'node:url';

const TOKEN_DIR = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Pengu');
type Service = 'Gmail' | 'Calendar';
const tokenFile = (service: Service) => join(TOKEN_DIR, service.toLowerCase() + '-token.dpapi');
export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose'
];
function credentials() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from a Google OAuth Desktop app');
  return { clientId, clientSecret };
}
export async function getOAuthClient(service: Service = 'Gmail'): Promise<OAuth2Client> {
  const { clientId, clientSecret } = credentials();
  const client = new OAuth2Client(clientId, clientSecret);
  const stored = await readProtectedToken(service);
  if (!stored && service === 'Calendar') throw new Error('Calendar is not connected. Run the calendar:auth setup from the README.');
  if (!stored) throw new Error('Gmail is not connected or its saved sign-in is invalid. Select Connect Gmail and sign in again.');
  client.setCredentials(JSON.parse(stored));
  client.on('tokens', async tokens => {
    const current = client.credentials;
    await writeProtectedToken(service, JSON.stringify({ ...current, ...tokens }));
  });
  return client;
}
export const connectGmail = () => connectGoogle('Gmail');

export async function connectGoogle(service: Service): Promise<void> {
  const { clientId, clientSecret } = credentials();
  const state = randomBytes(24).toString('hex');
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Could not start OAuth loopback callback');
  const redirectUri = `http://127.0.0.1:${address.port}/oauth2callback`;
  const client = new OAuth2Client(clientId, clientSecret, redirectUri);
  const authUrl = client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: service === 'Calendar' ? ['https://www.googleapis.com/auth/calendar.events.readonly'] : GMAIL_SCOPES, state });
  console.log(`Open this URL to authorize the ${service} scopes:\n${authUrl}\n`);
  const open = await import('node:child_process');
  const opener = process.platform === 'win32' ? 'rundll32' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', authUrl] : [authUrl];
  open.spawn(opener, args, { stdio: 'ignore', detached: true }).unref();
  const authCode = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('OAuth timed out after 5 minutes')), 300_000);
    server.on('request', async (req, res) => {
      try {
        const url = new URL(req.url ?? '/', redirectUri);
        if (url.pathname !== '/oauth2callback') { res.writeHead(404).end(); return; }
        if (url.searchParams.get('state') !== state) throw new Error('OAuth state mismatch');
        const code = url.searchParams.get('code');
        if (!code) {
          const oauthError = url.searchParams.get('error');
          if (oauthError === 'access_denied') {
            throw new Error('Google denied access. If this OAuth app is in Testing, add this Google account under Google Cloud Console → Google Auth Platform → Audience → Test users. A Workspace administrator can also block access.');
          }
          throw new Error('Google did not return an authorization code.');
        }
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end(service + ' authorization received. You can close this tab.');
        clearTimeout(timeout); resolve(code);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Authorization failed.';
        res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' }).end(message);
        clearTimeout(timeout);
        reject(error);
      }
    });
  }).finally(() => server.close());
  const { tokens } = await client.getToken(authCode);
  await writeProtectedToken(service, JSON.stringify(tokens));
  console.log(service + ' OAuth credentials saved in a Windows DPAPI-protected file outside the repository.');
}
export async function disconnectGmail(): Promise<void> { await rm(tokenFile('Gmail'), { force: true }); }

export async function isGmailConnected(): Promise<boolean> {
  const stored = await readProtectedToken('Gmail');
  if (!stored) return false;
  try {
    const tokens = JSON.parse(stored) as Record<string, unknown>;
    return typeof tokens.access_token === 'string' || typeof tokens.refresh_token === 'string';
  } catch {
    return false;
  }
}

async function powershell(service: Service, script: string, stdin?: string): Promise<string> {
  if (process.platform !== 'win32') throw new Error('This M3 credential store currently targets Windows 10/11.');
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, env: { ...process.env, PENGU_GOOGLE_TOKEN_FILE: tokenFile(service) } });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => stdout += chunk);
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => stderr += chunk);
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(stdout.trim()) : reject(new Error(`Windows DPAPI credential operation failed (${code}): ${stderr.slice(0, 300)}`)));
    if (stdin !== undefined) { child.stdin.end(stdin, 'utf8'); }
  });
}
async function writeProtectedToken(service: Service, tokenJson: string) {
  await mkdir(TOKEN_DIR, { recursive: true });
  const script = "$ErrorActionPreference = 'Stop'; try { $secret = [Console]::In.ReadToEnd(); if ([string]::IsNullOrWhiteSpace($secret)) { throw 'No credentials were received.' }; Add-Type -AssemblyName System.Security | Out-Null; $bytes = [System.Text.Encoding]::UTF8.GetBytes($secret); $encrypted = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); [System.IO.File]::WriteAllBytes($env:PENGU_GOOGLE_TOKEN_FILE, $encrypted) } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
  await powershell(service, script, tokenJson);
  if (await readProtectedToken(service) !== tokenJson) {
    throw new Error('Windows could not verify the saved ' + service + ' credentials. Sign in again.');
  }
}
async function readProtectedToken(service: Service): Promise<string | undefined> {
  try {
    const file = await readFile(tokenFile(service));
    if (file.byteLength < 16) return undefined;
  } catch {
    return undefined;
  }
  const script = "$ErrorActionPreference = 'Stop'; try { Add-Type -AssemblyName System.Security | Out-Null; $encrypted = [System.IO.File]::ReadAllBytes($env:PENGU_GOOGLE_TOKEN_FILE); $plain = [System.Security.Cryptography.ProtectedData]::Unprotect($encrypted, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($plain)) } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
  try {
    return await powershell(service, script);
  } catch {
    return undefined;
  }
}

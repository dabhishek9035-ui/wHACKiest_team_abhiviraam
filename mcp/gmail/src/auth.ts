import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, realpath, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { URL } from 'node:url';

const DEFAULT_TOKEN_DIR = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Pengu');
type Service = 'Gmail' | 'Calendar' | 'Drive';
function credentialDir() {
  const directory = process.env.PENGU_GOOGLE_CREDENTIAL_DIR;
  if (process.env.PENGU_CAPSULE && !directory) throw new Error("Use desktop Settings to authorize a capsule.");
  return directory || DEFAULT_TOKEN_DIR;
}
const tokenFile = (service: Service, directory: string) => join(directory, service.toLowerCase() + '-token.dpapi');
export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose'
];
export const CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendars.readonly',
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
  if (!stored) throw new Error(service + ' is disconnected. Connect it in Workspace Settings.');
  client.setCredentials(JSON.parse(stored));
  return client;
}
export const connectGmail = () => connectGoogle('Gmail');

export async function connectGoogle(service: Service): Promise<void> {
  const { clientId, clientSecret } = credentials();
  const directory = credentialDir();
  const state = randomBytes(24).toString('hex');
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not start OAuth loopback callback');
    const redirectUri = `http://127.0.0.1:${address.port}/oauth2callback`;
    const client = new OAuth2Client(clientId, clientSecret, redirectUri);
    const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
    const scope = { Gmail: GMAIL_SCOPES, Calendar: CALENDAR_SCOPES, Drive: ['https://www.googleapis.com/auth/drive.readonly'] }[service];
    const authUrl = client.generateAuthUrl({
      access_type: 'offline', prompt: 'consent select_account', scope, state,
      code_challenge: codeChallenge, code_challenge_method: CodeChallengeMethod.S256,
    });
    if (process.env.PENGU_GOOGLE_DESKTOP !== '1') console.log(`Open this URL to authorize ${service}:\n${authUrl}`);
    await new Promise<void>((resolve, reject) => {
      let received = false;
      const timeout = setTimeout(() => reject(new Error('OAuth timed out after 5 minutes')), 300_000);
      const opener = process.platform === 'win32' ? 'rundll32' : process.platform === 'darwin' ? 'open' : 'xdg-open';
      const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', authUrl] : [authUrl];
      const browser = spawn(opener, args, { stdio: 'ignore', detached: true });
      browser.on('error', () => {
        if (process.env.PENGU_GOOGLE_DESKTOP !== '1' || received) return;
        clearTimeout(timeout);
        reject(new Error('Could not open the default browser.'));
      });
      browser.unref();
      server.on('request', async (req, res) => {
        const url = new URL(req.url ?? '/', redirectUri);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        if (req.method !== 'GET' || url.pathname !== '/oauth2callback') { res.writeHead(404).end(); return; }
        if (received || url.searchParams.get('state') !== state) { res.writeHead(400).end('Invalid authorization callback.'); return; }
        received = true;
        clearTimeout(timeout);
        try {
          const code = url.searchParams.get('code');
          if (!code) throw new Error('access_denied: Google did not grant access.');
          const { tokens } = await client.getToken({ code, codeVerifier });
          const granted = (tokens.scope ?? '').split(/\s+/);
          if (!tokens.refresh_token || !scope.every(required => granted.includes(required))) {
            throw new Error('Google did not grant all required permissions.');
          }
          await writeProtectedToken(service, directory, JSON.stringify(tokens));
          res.end(service + ' connected. You can close this tab.');
          resolve();
        } catch (error) {
          res.writeHead(400).end('Authorization failed. Return to Pengu and try again.');
          reject(new Error(error instanceof Error && error.message.startsWith('access_denied') ? 'access_denied' : 'Google authorization could not be completed.'));
        }
      });
    });
  } finally {
    server.close();
    server.closeAllConnections();
  }
}

export async function disconnectGoogle(service: Service, directory = DEFAULT_TOKEN_DIR): Promise<void> {
  await checkDirectory(directory);
  await rm(tokenFile(service, directory), { force: true });
}

export const disconnectGmail = () => disconnectGoogle('Gmail');
export const isGmailConnected = () => isGoogleConnected('Gmail');

export async function isGoogleConnected(service: Service, directory = DEFAULT_TOKEN_DIR): Promise<boolean> {
  const stored = await readProtectedToken(service, directory);
  if (!stored) return false;
  try {
    const tokens = JSON.parse(stored);
    return Boolean(tokens.refresh_token || (tokens.access_token && tokens.expiry_date > Date.now()));
  } catch {
    return false;
  }
}

async function checkDirectory(directory: string): Promise<void> {
  if (directory === DEFAULT_TOKEN_DIR) return;
  const resolved = await realpath(directory).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return directory;
  });
  if (resolved.toLowerCase() !== directory.toLowerCase()) throw new Error('Credential directory is redirected.');
}

async function powershell(filename: string, script: string, stdin?: string): Promise<string> {
  if (process.platform !== 'win32') throw new Error('This M3 credential store currently targets Windows 10/11.');
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, env: { ...process.env, PENGU_GOOGLE_TOKEN_FILE: filename } });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => stdout += chunk);
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => stderr += chunk);
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(stdout.trim()) : reject(new Error(`Windows DPAPI credential operation failed (${code}): ${stderr.slice(0, 300)}`)));
    if (stdin !== undefined) { child.stdin.end(stdin, 'utf8'); }
  });
}
async function writeProtectedToken(service: Service, directory: string, tokenJson: string) {
  await mkdir(directory, { recursive: true });
  await checkDirectory(directory);
  const filename = tokenFile(service, directory);
  const temporary = filename + '.' + randomBytes(12).toString('hex');
  const script = "$ErrorActionPreference = 'Stop'; try { $secret = [Console]::In.ReadToEnd(); if ([string]::IsNullOrWhiteSpace($secret)) { throw 'No credentials were received.' }; Add-Type -AssemblyName System.Security | Out-Null; $bytes = [System.Text.Encoding]::UTF8.GetBytes($secret); $encrypted = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); [System.IO.File]::WriteAllBytes($env:PENGU_GOOGLE_TOKEN_FILE, $encrypted) } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
  try {
    await powershell(temporary, script, tokenJson);
    await rename(temporary, filename);
  } finally {
    await rm(temporary, { force: true });
  }
}
async function readProtectedToken(service: Service, directory = credentialDir()): Promise<string | undefined> {
  const filename = tokenFile(service, directory);
  try {
    await checkDirectory(directory);
    if (directory !== DEFAULT_TOKEN_DIR && (await realpath(filename)).toLowerCase() !== filename.toLowerCase()) return undefined;
    const file = await readFile(filename);
    if (file.byteLength < 16) return undefined;
  } catch {
    return undefined;
  }
  const script = "$ErrorActionPreference = 'Stop'; try { Add-Type -AssemblyName System.Security | Out-Null; $encrypted = [System.IO.File]::ReadAllBytes($env:PENGU_GOOGLE_TOKEN_FILE); $plain = [System.Security.Cryptography.ProtectedData]::Unprotect($encrypted, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($plain)) } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }";
  try {
    return await powershell(filename, script);
  } catch {
    return undefined;
  }
}

import { spawn } from 'node:child_process';

function useWindowsDataProtection(operation, input) {
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Security
    $value = [Convert]::FromBase64String([Console]::In.ReadToEnd())
    $scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
    $result = [System.Security.Cryptography.ProtectedData]::${operation}($value, $null, $scope)
    [Console]::Out.Write([Convert]::ToBase64String($result))
  `;
  const encodedScript = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-EncodedCommand', encodedScript,
    ], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
      signal: AbortSignal.timeout(15_000),
    });
    let result = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { result += chunk; });
    child.on('error', reject);
    child.stdin.on('error', reject);
    child.on('close', code => {
      if (code === 0 && result) resolve(result);
      else reject(new Error('Windows 无法保护或解锁这条 AI 连接的凭据。'));
    });
    child.stdin.end(input);
  });
}

export function protectKey(key) {
  if (process.platform !== 'win32') return null;
  return useWindowsDataProtection('Protect', Buffer.from(key, 'utf8').toString('base64'));
}

export async function unprotectKey(protectedKey) {
  const result = await useWindowsDataProtection('Unprotect', protectedKey);
  return Buffer.from(result, 'base64').toString('utf8');
}

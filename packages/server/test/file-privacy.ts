import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, vi } from 'vitest';

const run = promisify(execFile);

/** These integration suites start native ACL tools and sometimes reopen storage several times. */
export function allowNativeStorageStartup(): void {
  if (process.platform === 'win32') vi.setConfig({ testTimeout: 30_000 });
}

interface WindowsDescriptor {
  owner: string;
  protectedDacl: boolean;
  user: string;
  grants: Array<{ sid: string; readData: boolean }>;
}

/** Query actual trustees by SID so these checks also work on non-English Windows. */
export async function readWindowsDescriptors(files: string[]): Promise<WindowsDescriptor[]> {
  const powershell = join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = `
    $ErrorActionPreference = 'Stop'
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $descriptors = @(foreach ($file in (ConvertFrom-Json $env:ISLET_TEST_PATHS)) {
      $acl = [IO.File]::GetAccessControl($file)
      $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
      $grants = @(foreach ($rule in $rules) {
        if ($rule.AccessControlType -eq 'Allow') {
          @{sid=$rule.IdentityReference.Value; readData=[bool]($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::ReadData)}
        }
      })
      @{user=$user; owner=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value; protectedDacl=$acl.AreAccessRulesProtected; grants=$grants}
    })
    ConvertTo-Json -InputObject $descriptors -Depth 5 -Compress
  `;
  const { stdout } = await run(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command], {
    windowsHide: true,
    env: { ...process.env, ISLET_TEST_PATHS: JSON.stringify(files) },
  });
  return JSON.parse(stdout);
}

export async function expectPrivateFiles(...files: string[]): Promise<void> {
  if (process.platform !== 'win32') {
    for (const file of files) expect((await stat(file)).mode & 0o777).toBe(0o600);
    return;
  }
  const descriptors = await readWindowsDescriptors(files);
  expect(descriptors).toHaveLength(files.length);
  for (const [i, { grants, owner, protectedDacl, user }] of descriptors.entries()) {
    // SYSTEM and Administrators are privileged Windows principals.
    const trusted = [user, 'S-1-5-18', 'S-1-5-32-544'];
    expect(trusted, files[i]).toContain(owner);
    expect(protectedDacl, files[i]).toBe(true);
    expect(grants.filter(rule => !trusted.includes(rule.sid)), files[i]).toEqual([]);
    expect(grants.some(rule => rule.sid === user && rule.readData), files[i]).toBe(true);
  }
}

/** Used exclusively on files inside a throwaway fixture containing synthetic values. */
export async function grantEveryoneRead(path: string, inherit = false): Promise<void> {
  const icacls = join(process.env.SystemRoot!, 'System32', 'icacls.exe');
  const grant = inherit ? '*S-1-1-0:(OI)(CI)(RX)' : '*S-1-1-0:(R)';
  await run(icacls, [path, '/grant', grant], { windowsHide: true });
}

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { chmod, lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const windows = process.platform === 'win32';
const stageName = '.islet-private';
const subprocessOptions = { windowsHide: true, timeout: 20_000 };

// Only paths are passed to PowerShell. No saved content or connection secrets enter a command line.
const prepareWindows = String.raw`
$ErrorActionPreference = 'Stop'
$dir = $env:ISLET_STORAGE_DIRECTORY
$stage = [IO.Path]::Combine($dir, '.islet-private')
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
$full = [Security.AccessControl.FileSystemRights]::FullControl
$sidType = [Security.Principal.SecurityIdentifier]

function Assert-OrdinaryPath($path) {
  if ([IO.File]::GetAttributes($path) -band [IO.FileAttributes]::ReparsePoint) {
    throw 'Islet storage cannot use a reparse point.'
  }
}
function Assert-Owner($acl) {
  $owner = $acl.GetOwner($sidType).Value
  if ($owner -notin @($sid.Value, 'S-1-5-18', 'S-1-5-32-544')) {
    throw 'The Islet storage item belongs to another account.'
  }
}
function Assert-Private($acl, $inheritance) {
  Assert-Owner $acl
  $rules = @($acl.GetAccessRules($true, $true, $sidType))
  if (!$acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or
      $rules[0].IdentityReference.Value -ne $sid.Value -or
      $rules[0].AccessControlType -ne 'Allow' -or $rules[0].FileSystemRights -ne $full -or
      $rules[0].InheritanceFlags -ne $inheritance -or $rules[0].PropagationFlags -ne 'None') {
    throw 'The filesystem did not provide private Windows access controls for Islet.'
  }
}

$ancestor = [IO.DirectoryInfo]::new($dir)
while ($null -ne $ancestor) {
  Assert-OrdinaryPath $ancestor.FullName
  $ancestor = $ancestor.Parent
}
$inheritance = [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
$security = [Security.AccessControl.DirectorySecurity]::new()
$security.SetAccessRuleProtection($true, $false)
$security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, $full, $inheritance, 'None', 'Allow'))
[void][IO.Directory]::CreateDirectory($stage, $security)
Assert-OrdinaryPath $stage
Assert-Private ([IO.Directory]::GetAccessControl($stage)) $inheritance

foreach ($file in (ConvertFrom-Json $env:ISLET_STORAGE_FILES)) {
  Assert-OrdinaryPath $file
  # Holding the handle binds both the ACL change and its verification to the opened file.
  $rights = [Security.AccessControl.FileSystemRights]'Read,ChangePermissions'
  $stream = [IO.FileStream]::new($file, [IO.FileMode]::Open, $rights, [IO.FileShare]::Read, 4096, [IO.FileOptions]::None)
  try {
    $acl = $stream.GetAccessControl()
    Assert-Owner $acl
    $acl.SetSecurityDescriptorSddlForm(('D:P(A;;FA;;;' + $sid.Value + ')'), [Security.AccessControl.AccessControlSections]::Access)
    $stream.SetAccessControl($acl)
    Assert-Private ($stream.GetAccessControl()) ([Security.AccessControl.InheritanceFlags]::None)
  } finally { $stream.Dispose() }
}
`;

async function checkDirectory(dir: string): Promise<void> {
  const parent = dirname(dir);
  if (parent !== dir) await checkDirectory(parent);
  let info;
  try {
    info = await lstat(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    // The parent has been checked. Avoid recursive creation through a junction.
    await mkdir(dir, { mode: 0o700 }).catch((failure: NodeJS.ErrnoException) => {
      if (failure.code !== 'EEXIST') throw failure;
    });
    info = await lstat(dir);
  }
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Islet storage needs an ordinary directory.');
}

function fileId(info: BigIntStats): string {
  return `${info.dev}:${info.ino}`;
}

async function directoryId(dir: string): Promise<string> {
  const info = await lstat(dir, { bigint: true });
  if (!info.isDirectory() || info.isSymbolicLink() || !info.ino) throw new Error('The private storage directory changed.');
  return fileId(info);
}

async function isOurTemp(path: string, expectedId: string): Promise<boolean> {
  try {
    const info = await lstat(path, { bigint: true });
    return info.isFile() && info.nlink === 1n && fileId(info) === expectedId;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function prepareStorage(dir: string, files: string[]): Promise<string | null> {
  if (windows) await checkDirectory(dir);
  else await mkdir(dir, { recursive: true, mode: 0o700 });
  const normalize = (name: string) => windows ? name.toLowerCase() : name;
  const basenames = files.map(file => normalize(basename(file)));
  const names = (await readdir(dir)).filter(entry => {
    const normalized = normalize(entry);
    return basenames.some(name => normalized === name || normalized === name + '.tmp' ||
      (normalized.startsWith(name + '.corrupt-') && /^\d+$/.test(normalized.slice((name + '.corrupt-').length))));
  });
  const legacy = names.map(entry => join(dir, entry));
  for (const path of legacy) {
    const info = await lstat(path);
    if (!info.isFile() || info.nlink !== 1) throw new Error('Islet cannot use a linked or non-regular storage file.');
    if (!windows && (info.mode & 0o777) !== 0o600) await chmod(path, 0o600);
  }
  if (!windows) return null;
  const powershell = join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  await run(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', prepareWindows], {
    ...subprocessOptions,
    env: { ...process.env, ISLET_STORAGE_DIRECTORY: dir, ISLET_STORAGE_FILES: JSON.stringify(legacy) },
  });
  return directoryId(join(dir, stageName));
}

/** Secure the legacy files before reading and keep every atomic replacement private from its first byte. */
export class PrivateFile {
  readonly path: string;
  readonly prepare: () => Promise<string | null>;

  constructor(file: string, prepare?: () => Promise<string | null>) {
    this.path = resolve(file);
    this.prepare = prepare ?? prepareOnce(dirname(this.path), [this.path]);
  }

  async write(contents: string): Promise<void> {
    const id = await this.prepare();
    const dir = dirname(this.path);
    const staging = windows ? join(dir, stageName) : dir;
    if (windows && await directoryId(staging) !== id) throw new Error('The private storage directory changed.');
    const temp = join(staging, basename(this.path) + '.' + randomUUID() + '.tmp');
    const handle = await open(temp, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    let tempId: string | undefined;
    try {
      try {
        tempId = fileId(await handle.stat({ bigint: true }));
        if (windows) {
          if (await directoryId(staging) !== id || !(await isOurTemp(temp, tempId))) {
            throw new Error('The private temporary file changed.');
          }
          // The staging ACL already restricts this empty file. Freeze its inherited grant so subsequent
          // permission changes to the destination folder cannot add readers after the same-volume rename.
          await run(join(process.env.SystemRoot!, 'System32', 'icacls.exe'), [temp, '/inheritance:d'], subprocessOptions);
          if (await directoryId(staging) !== id || !(await isOurTemp(temp, tempId))) {
            throw new Error('The private temporary file changed.');
          }
        }
        await handle.writeFile(contents);
      } finally {
        await handle.close();
      }
      await rename(temp, this.path);
    } catch (error) {
      if (tempId && await isOurTemp(temp, tempId)) await unlink(temp);
      throw error;
    }
  }
}

function prepareOnce(dir: string, files: string[]): () => Promise<string | null> {
  let ready: Promise<string | null> | undefined;
  return () => ready ??= prepareStorage(dir, files).catch(error => {
    ready = undefined;
    throw error;
  });
}

/** One preflight covers all of a service's data before it opens either file or starts listening. */
export function servicePrivateFiles(dir: string): { config: PrivateFile; state: PrivateFile } {
  const config = resolve(dir, 'config.json');
  const state = resolve(dir, 'state.json');
  const prepare = prepareOnce(dirname(config), [config, state]);
  return { config: new PrivateFile(config, prepare), state: new PrivateFile(state, prepare) };
}

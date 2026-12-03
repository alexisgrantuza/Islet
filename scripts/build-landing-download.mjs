// Builds the actual desktop application and the downloads served by the landing page.
// Run on 64-bit Windows with the project's normal npm dependencies installed.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') throw new Error('Build the Windows landing-page download on Windows.');
const root = fileURLToPath(new URL('../', import.meta.url));
// Beta artifacts stay separate from the published Vercel site and the tracked download.
const preview = process.argv.includes('--alpha') ? 'alpha' : process.argv.includes('--beta') ? 'beta' : null;
const output = preview ? join(root, 'dist', preview) : join(root, 'landing', 'dist');
const download = join(output, 'downloads', 'islet-windows-x64.zip');
const npmCli = process.env.npm_execpath ?? join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const json = async path => JSON.parse(await readFile(path, 'utf8'));

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}.`);
}

async function addLicenses(notices) {
  const packages = new Set(['@anthropic-ai/sdk', 'ical.js', 'zod', 'preact']);
  await mkdir(notices, { recursive: true });
  for (const name of packages) {
    const dir = join(root, 'node_modules', name);
    const metadata = await json(join(dir, 'package.json'));
    for (const dependency of Object.keys(metadata.dependencies ?? {})) packages.add(dependency);
    const licenses = (await readdir(dir)).filter(file => /^(licen[sc]e|copying|notice)(\.|$)/i.test(file));
    for (const file of licenses) await copyFile(join(dir, file), join(notices, name.replace('/', '-') + '-' + file));
  }
}

const desktop = await json(join(root, 'packages/desktop/package.json'));
if (preview) desktop.version = preview === 'alpha' ? '0.3.0-alpha.1' : '0.2.0-beta.1';
const runtimeDir = join(root, 'node_modules/electron');
const { version: runtime } = await json(join(runtimeDir, 'package.json'));
const filename = `electron-v${runtime}-win32-x64.zip`;
const checksum = (await json(join(runtimeDir, 'checksums.json')))[filename];
if (!/^[a-f\d]{64}$/i.test(checksum)) throw new Error('Missing pinned SHA-256 for ' + filename);

run(process.execPath, [npmCli, 'run', 'build', '-w', '@islet/ui']);
run(process.execPath, [npmCli, 'run', 'build', '-w', '@islet/desktop']);
run(process.execPath, [npmCli, 'run', 'build:demo']);
const stage = await mkdtemp(join(resolve(tmpdir()), 'islet-download-'));
try {
  const payload = join(stage, 'payload');
  const app = join(payload, 'resources', 'app');
  await mkdir(app, { recursive: true });
  const metadata = { name: 'islet', productName: desktop.productName, version: desktop.version, main: 'main.mjs', type: 'module' };
  await writeFile(join(app, 'package.json'), JSON.stringify(metadata));
  for (const file of ['main.mjs', 'preload.cjs']) await copyFile(join(root, 'packages/desktop/dist', file), join(app, file));
  await cp(join(root, 'packages/ui/dist'), join(payload, 'resources', 'ui'), { recursive: true });
  await addLicenses(join(payload, 'resources', 'licenses'));
  const payloadArchive = join(stage, 'islet-app.zip');
  run('tar.exe', ['-a', '-cf', payloadArchive, 'resources'], payload);
  const buildId = createHash('sha256').update(await readFile(payloadArchive)).update(checksum).digest('hex').slice(0, 12);
  const url = `https://github.com/electron/electron/releases/download/v${runtime}/${filename}`;
  const release = `using System.Reflection;
[assembly: AssemblyTitle("Islet Setup")]
[assembly: AssemblyProduct("Islet")]
[assembly: AssemblyVersion(${JSON.stringify(desktop.version.split('-')[0])})]
internal static class Release {
    public const string Version = ${JSON.stringify(desktop.version)};
    public const string Runtime = ${JSON.stringify(runtime)};
    public const string Build = ${JSON.stringify(desktop.version + '-' + buildId)};
    public const string Url = ${JSON.stringify(url)};
    public const string Hash = ${JSON.stringify(checksum)};
}`;
  const releaseSource = join(stage, 'Release.cs');
  await writeFile(releaseSource, release);
  const bundle = join(stage, 'package');
  await mkdir(bundle);
  const setup = 'Islet Setup.exe';
  const csc = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  run(csc, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
    '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.IO.Compression.dll',
    '/r:System.IO.Compression.FileSystem.dll', '/r:Microsoft.CSharp.dll', `/resource:${payloadArchive},islet-app.zip`,
    `/out:${join(bundle, setup)}`, releaseSource, join(root, 'scripts/windows-setup/Setup.cs')]);

  await writeFile(join(bundle, 'Read me.txt'), [
    `Islet ${desktop.version} for Windows x64`, '',
    ...(preview ? ['Preview build for testing. This installer is unsigned.',
      'Quit any other Islet build and back up your Islet data folder before switching builds.',
      'This preview uses the same local profile and Start menu shortcut as the public version.', ''] : []),
    'Extract the ZIP, open Islet Setup.exe, and choose Install Islet.',
    `Setup downloads Electron ${runtime} from its official GitHub release and verifies its SHA-256 before installing.`,
    'An internet connection is required for setup. You do not need Node.js or administrator access.',
    'Choose Open Islet. Later, find Islet in the Windows Start menu. Ctrl + Shift + Space opens the panel.',
    '', 'Install location: %LOCALAPPDATA%\\Programs\\Islet',
    'To uninstall, quit Islet from the tray, remove that folder, and delete its Start menu shortcut.',
    'Your task data and settings are stored separately in %APPDATA%\\Islet.', '',
  ].join('\r\n'));
  await mkdir(dirname(download), { recursive: true });
  // tar infers its output format from the extension. Use a temporary ZIP on the same volume for an atomic replace.
  const pending = download.replace(/\.zip$/, `.tmp-${process.pid}.zip`);
  try {
    run('tar.exe', ['-a', '-cf', pending, setup, 'Read me.txt'], bundle);
    await rename(pending, download);
  } finally {
    await rm(pending, { force: true });
  }
  await copyFile(join(root, 'dist-demo/islet-demo.html'), join(output, 'demo.html'));
  console.log(`Created ${download} and ${join(output, 'demo.html')}`);
} finally {
  // Only remove the unique temporary directory created by mkdtemp above.
  if (dirname(stage) === resolve(tmpdir())) await rm(stage, { recursive: true, force: true });
}

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(currentDir, '..');
process.chdir(projectRoot);

const args = process.argv.slice(2);
const checkOnly = args.includes('--check-only');
const forceRebuild = args.includes('--rebuild');
const forceRestart = args.includes('--restart');

function parseNodeVersion(raw) {
  const parts = raw.split('.').map((part) => Number.parseInt(part, 10));
  return {
    major: parts[0] ?? 0,
    minor: parts[1] ?? 0,
    patch: parts[2] ?? 0,
  };
}

function readOptionalEnv(envPath) {
  const map = new Map();
  if (!existsSync(envPath)) {
    return map;
  }
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    map.set(key, value);
  }
  return map;
}

const nodeVer = parseNodeVersion(process.versions.node);
const supportedNode =
  nodeVer.major > 22 || (nodeVer.major === 22 && nodeVer.minor >= 5);

if (!supportedNode) {
  console.error(
    `\n[ПОМИЛКА] Потрібен Node.js v22.5 або новіше (зараз: v${process.versions.node}).\n` +
      'Завантажте актуальну LTS-версію з https://nodejs.org/\n',
  );
  process.exit(1);
}

const needsExperimentalSqlite = nodeVer.major === 22 && nodeVer.minor < 13;

const envMap = readOptionalEnv(join(projectRoot, '.env'));
const rawPort = (process.env.PORT || envMap.get('PORT') || '3000').trim();
const parsedPort = Number(rawPort);
const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
const host = (process.env.HOST || envMap.get('HOST') || '127.0.0.1').trim() || '127.0.0.1';

const pkgPath = join(projectRoot, 'package.json');
const pkg = existsSync(pkgPath)
  ? JSON.parse(readFileSync(pkgPath, 'utf8'))
  : { version: '0.0.0' };
const pkgVersion = typeof pkg.version === 'string' ? pkg.version : '0.0.0';

const needsInstall = !existsSync(join(projectRoot, 'node_modules'));
const distServerPath = join(projectRoot, 'dist', 'server', 'index.js');
const webIndexPath = join(projectRoot, 'web', 'dist', 'index.html');
const buildVersionPath = join(projectRoot, 'dist', '.build-version');
const builtVersion = existsSync(buildVersionPath)
  ? readFileSync(buildVersionPath, 'utf8').trim()
  : null;
const needsBuild =
  forceRebuild ||
  !existsSync(distServerPath) ||
  !existsSync(webIndexPath) ||
  (builtVersion !== null && builtVersion !== pkgVersion);

if (checkOnly) {
  console.log(
    JSON.stringify({
      ok: true,
      nodeVersion: process.versions.node,
      needsExperimentalSqlite,
      port,
      host,
      needsInstall,
      needsBuild,
      version: pkgVersion,
    }),
  );
  process.exit(0);
}

async function checkHealth(targetHost, targetPort) {
  try {
    const res = await fetch(`http://${targetHost}:${String(targetPort)}/api/health`, {
      signal: AbortSignal.timeout(1200),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function openBrowser(url) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], {
      stdio: 'ignore',
      detached: true,
    }).unref();
    return;
  }
  if (process.platform === 'darwin') {
    spawn('open', [url], {
      stdio: 'ignore',
      detached: true,
    }).unref();
    return;
  }
  spawn('xdg-open', [url], {
    stdio: 'ignore',
    detached: true,
  }).unref();
}

function runNpm(npmArgs) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npmCmd, npmArgs, {
    cwd: projectRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  return result.status === 0;
}

const appUrl = `http://localhost:${String(port)}`;

if (needsInstall) {
  console.log('\n[1/3] Встановлення залежностей проєкту (перший запуск)...');
  const hasLockfile = existsSync(join(projectRoot, 'package-lock.json'));
  const installed = runNpm(hasLockfile ? ['ci'] : ['install']);
  if (!installed) {
    console.error('\n[ПОМИЛКА] Не вдалося встановити залежності npm.\n');
    process.exit(1);
  }
}

if (needsBuild) {
  console.log('\n[2/3] Збірка сервера та веб-інтерфейсу...');
  const built = runNpm(['run', 'build']);
  if (!built) {
    console.error('\n[ПОМИЛКА] Помилка під час збірки проєкту.\n');
    process.exit(1);
  }
  mkdirSync(dirname(buildVersionPath), { recursive: true });
  writeFileSync(buildVersionPath, `${pkgVersion}\n`, 'utf8');
} else if (!existsSync(buildVersionPath)) {
  mkdirSync(dirname(buildVersionPath), { recursive: true });
  writeFileSync(buildVersionPath, `${pkgVersion}\n`, 'utf8');
}

if (!needsBuild && !forceRestart && (await checkHealth(host, port))) {
  console.log(`\nСервер уже працює на ${appUrl} — відкриваємо у браузері...\n`);
  openBrowser(appUrl);
  process.exit(0);
}

console.log(`\n[3/3] Запуск локального сервера (${appUrl})...`);
const nodeArgs = [
  ...(needsExperimentalSqlite ? ['--experimental-sqlite'] : []),
  distServerPath,
];

const serverChild = spawn(process.execPath, nodeArgs, {
  cwd: projectRoot,
  stdio: 'inherit',
});

let childExited = false;
serverChild.on('exit', (code) => {
  childExited = true;
  process.exit(code ?? 0);
});

const forwardSignal = (signal) => {
  if (!childExited) {
    serverChild.kill(signal);
  }
};

process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));

for (let attempt = 0; attempt < 60; attempt += 1) {
  if (childExited) {
    break;
  }
  const healthy = await checkHealth(host, port);
  if (healthy) {
    openBrowser(appUrl);
    break;
  }
  await new Promise((r) => setTimeout(r, 250));
}

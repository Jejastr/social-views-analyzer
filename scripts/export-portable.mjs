import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const defaultRoot = resolve(currentDir, '..');

function parseCliArgs(argv) {
  const opts = {
    sourceDir: defaultRoot,
    outputDir: null,
    dbPath: null,
    includeEnv: false,
    noZip: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--include-env') {
      opts.includeEnv = true;
    } else if (arg === '--no-zip') {
      opts.noZip = true;
    } else if (arg === '--source-dir' && argv[i + 1]) {
      opts.sourceDir = resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--output-dir' && argv[i + 1]) {
      opts.outputDir = resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--db-path' && argv[i + 1]) {
      opts.dbPath = resolve(argv[i + 1]);
      i += 1;
    }
  }

  if (!opts.outputDir) {
    opts.outputDir = join(opts.sourceDir, 'exports');
  }
  return opts;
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

function safeParseJsonArray(raw, fallback = []) {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function safeParseJsonObject(raw) {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function exportBackupJsonFromSnapshot(dbFilePath) {
  const db = new DatabaseSync(dbFilePath, { readOnly: true });
  try {
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => String(row.name)),
    );

    const folders = tables.has('folders')
      ? db
          .prepare(
            'SELECT id, name, color, created_at, updated_at FROM folders ORDER BY id ASC',
          )
          .all()
          .map((row) => ({
            id: Number(row.id),
            name: String(row.name),
            color: String(row.color),
            createdAt: String(row.created_at),
            updatedAt: String(row.updated_at),
          }))
      : [];

    const accounts = tables.has('accounts')
      ? db
          .prepare(
            'SELECT id, name, platform, url, folder_id, project_name, created_at, updated_at FROM accounts ORDER BY id ASC',
          )
          .all()
          .map((row) => ({
            id: Number(row.id),
            name: String(row.name),
            platform: String(row.platform),
            url: String(row.url),
            folderId: row.folder_id === null ? null : Number(row.folder_id),
            projectName:
              row.project_name === null || row.project_name === undefined
                ? null
                : String(row.project_name),
            createdAt: String(row.created_at),
            updatedAt: String(row.updated_at),
          }))
      : [];

    const videosBySnapshot = new Map();
    if (tables.has('videos')) {
      const videoRows = db
        .prepare(
          'SELECT id, snapshot_id, position, external_id, title, url, views, is_pinned, published_at FROM videos ORDER BY snapshot_id ASC, position ASC, id ASC',
        )
        .all();
      for (const row of videoRows) {
        const snapId = Number(row.snapshot_id);
        const list = videosBySnapshot.get(snapId) ?? [];
        list.push({
          id: Number(row.id),
          snapshotId: snapId,
          position: Number(row.position),
          externalId: row.external_id === null ? null : String(row.external_id),
          title: row.title === null ? null : String(row.title),
          url: row.url === null ? null : String(row.url),
          views: Number(row.views),
          isPinned: Number(row.is_pinned) === 1,
          publishedAt: row.published_at === null ? null : String(row.published_at),
        });
        videosBySnapshot.set(snapId, list);
      }
    }

    const snapshots = tables.has('snapshots')
      ? db
          .prepare(
            'SELECT id, account_id, source, total_views, video_count, average_views, top_video_views, top_video_title, top_video_url, scanned_at FROM snapshots ORDER BY id ASC',
          )
          .all()
          .map((row) => {
            const snapId = Number(row.id);
            const topVideo =
              row.top_video_views === null || row.top_video_views === undefined
                ? null
                : {
                    views: Number(row.top_video_views),
                    title:
                      row.top_video_title === null ? null : String(row.top_video_title),
                    url: row.top_video_url === null ? null : String(row.top_video_url),
                  };
            return {
              id: snapId,
              accountId: Number(row.account_id),
              source: String(row.source),
              totalViews: Number(row.total_views),
              videoCount: Number(row.video_count),
              averageViews: Number(row.average_views),
              topVideo,
              scannedAt: String(row.scanned_at),
              videos: videosBySnapshot.get(snapId) ?? [],
            };
          })
      : [];

    const annotations = tables.has('video_annotations')
      ? db
          .prepare(
            'SELECT account_id, video_key, tags_json, note, is_favorite, updated_at FROM video_annotations ORDER BY updated_at DESC',
          )
          .all()
          .map((row) => ({
            accountId: Number(row.account_id),
            videoKey: String(row.video_key),
            tags: safeParseJsonArray(String(row.tags_json)).filter(
              (item) => typeof item === 'string',
            ),
            note: String(row.note),
            isFavorite: Number(row.is_favorite) === 1,
            updatedAt: String(row.updated_at),
          }))
      : [];

    const aiAnalyses = tables.has('ai_analyses')
      ? db
          .prepare(
            'SELECT cache_key, kind, model_used, fallback_used, attempted_models_json, video_count, result_json, created_at FROM ai_analyses ORDER BY created_at DESC',
          )
          .all()
          .map((row) => ({
            cacheKey: String(row.cache_key),
            kind: String(row.kind),
            modelUsed: String(row.model_used),
            fallbackUsed: Number(row.fallback_used) === 1,
            attemptedModels: safeParseJsonArray(
              String(row.attempted_models_json),
            ).filter((item) => typeof item === 'string'),
            videoCount: Number(row.video_count),
            result: safeParseJsonObject(String(row.result_json)),
            createdAt: String(row.created_at),
          }))
      : [];

    return {
      format: 'social-views-analyzer-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      folders,
      accounts,
      snapshots,
      annotations,
      aiAnalyses,
    };
  } finally {
    db.close();
  }
}

function buildQuickStartGuide({ includedEnv, hasDatabase }) {
  return [
    '============================================================',
    '  Social Views Analyzer — Переносна копія для нового ПК',
    '============================================================',
    '',
    'КРОК 1. Розпакування',
    '  Розпакуйте весь архів у зручну папку на новому ноутбуці/ПК',
    '  (наприклад: D:\\SocialViewsAnalyzer або на Робочий стіл).',
    '',
    'КРОК 2. Перевірка Node.js',
    '  На пристрої потрібен Node.js версії 22.13+ (LTS): https://nodejs.org/',
    '  На Windows файл start.cmd сам перевірить Node.js і за потреби',
    '  запропонує встановити його в 1 клік через winget.',
    '',
    'КРОК 3. Запуск програми',
    '  - Windows: двічі клікніть start.cmd',
    '    (опціонально: install-shortcut.cmd — створить ярлик на Робочому столі)',
    '  - macOS: відкрийте start.command (або bash ./start.sh у Терміналі)',
    '  - Linux: ./start.sh (перед цим: chmod +x start.sh)',
    '',
    '  Під час першого запуску на новому пристрої програма автоматично',
    '  встановить бібліотеки, збереться й відкриє http://localhost:3000.',
    '',
    'ЩО ВЖЕ ПЕРЕНЕСЕНО:',
    hasDatabase
      ? '  [✓] Ваша локальна база data/analytics.db (акаунти, папки, проєкти, історія, теги, AI-розбори).'
      : '  [ ] Бази data/analytics.db ще не було — створиться чиста база при запуску.',
    hasDatabase
      ? '  [✓] Додаткова резервна JSON-копія: data/backup-latest.json.'
      : '',
    includedEnv
      ? '  [✓] Ваші ключі API та налаштування (.env) включено в архів.'
      : '  [ ] Файл .env НЕ включено з міркувань безпеки — за потреби введіть ключі Gemini/YouTube у Налаштуваннях або скопіюйте .env вручну.',
    '',
  ]
    .filter((line) => line !== '')
    .join('\r\n');
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function compressDirectory(stageDir, zipPath, outputDir, stageFolderName) {
  if (existsSync(zipPath)) {
    rmSync(zipPath, { force: true });
  }
  if (process.platform === 'win32') {
    const psResult = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Compress-Archive -LiteralPath $env:SVA_STAGE_DIR -DestinationPath $env:SVA_ZIP_PATH -Force',
      ],
      {
        env: {
          ...process.env,
          SVA_STAGE_DIR: stageDir,
          SVA_ZIP_PATH: zipPath,
        },
        stdio: 'inherit',
      },
    );
    if (psResult.status !== 0) {
      throw new Error('Не вдалося запакувати архів через PowerShell Compress-Archive.');
    }
    return;
  }

  const zipResult = spawnSync('zip', ['-rq', zipPath, stageFolderName], {
    cwd: outputDir,
    stdio: 'inherit',
  });
  if (zipResult.status !== 0) {
    throw new Error('Не вдалося запакувати архів через утиліту zip.');
  }
}

const options = parseCliArgs(process.argv.slice(2));
const sourceDir = options.sourceDir;
const outputDir = options.outputDir;
const today = new Date().toISOString().slice(0, 10);
const stageFolderName = `SocialViewsAnalyzer-Portable-${today}`;
const stageDir = join(outputDir, stageFolderName);
const zipPath = join(outputDir, `${stageFolderName}.zip`);

mkdirSync(outputDir, { recursive: true });
if (existsSync(stageDir)) {
  rmSync(stageDir, { recursive: true, force: true });
}
mkdirSync(stageDir, { recursive: true });

const copyDirs = ['src', join('web', 'src'), join('web', 'public'), 'scripts', 'docs'];
for (const relDir of copyDirs) {
  const fromDir = join(sourceDir, relDir);
  if (!existsSync(fromDir)) {
    continue;
  }
  const destDir = join(stageDir, relDir);
  mkdirSync(dirname(destDir), { recursive: true });
  cpSync(fromDir, destDir, {
    recursive: true,
    filter: (srcPath) => {
      const normalized = srcPath.replace(/\\/g, '/');
      if (
        normalized.includes('/node_modules/') ||
        normalized.endsWith('/node_modules') ||
        normalized.includes('/.git/') ||
        normalized.endsWith('/.git') ||
        normalized.includes('/exports/') ||
        normalized.endsWith('/exports') ||
        normalized.endsWith('.db-wal') ||
        normalized.endsWith('.db-shm')
      ) {
        return false;
      }
      return true;
    },
  });
}

const copyFiles = [
  join('web', 'index.html'),
  join('web', 'tsconfig.json'),
  join('web', 'vite.config.ts'),
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.build.json',
  'vitest.config.ts',
  '.env.example',
  '.gitignore',
  'README.md',
  'GEMINI.md',
  'start.cmd',
  'start.command',
  'start.sh',
  'install-shortcut.cmd',
  'export-for-transfer.cmd',
  'update.cmd',
];

for (const relFile of copyFiles) {
  const fromFile = join(sourceDir, relFile);
  if (!existsSync(fromFile)) {
    continue;
  }
  const toFile = join(stageDir, relFile);
  mkdirSync(dirname(toFile), { recursive: true });
  copyFileSync(fromFile, toFile);
  if (relFile === 'start.command' || relFile === 'start.sh') {
    const lfText = readFileSync(toFile, 'utf8').replace(/\r\n/g, '\n');
    writeFileSync(toFile, lfText, 'utf8');
  }
}

let includedEnv = false;
const sourceEnvPath = join(sourceDir, '.env');
if (options.includeEnv && existsSync(sourceEnvPath)) {
  copyFileSync(sourceEnvPath, join(stageDir, '.env'));
  includedEnv = true;
}

const envMap = readOptionalEnv(sourceEnvPath);
const configuredDbRel = envMap.get('DATABASE_PATH')?.trim() || join('data', 'analytics.db');
const sourceDbPath = options.dbPath ?? resolve(sourceDir, configuredDbRel);

let hasDatabase = false;
if (existsSync(sourceDbPath)) {
  const destDataDir = join(stageDir, 'data');
  const destDbPath = join(destDataDir, 'analytics.db');
  mkdirSync(destDataDir, { recursive: true });

  const db = new DatabaseSync(sourceDbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000;');
    const escapedDest = destDbPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedDest}';`);
  } finally {
    db.close();
  }

  const backupPayload = exportBackupJsonFromSnapshot(destDbPath);
  writeFileSync(
    join(destDataDir, 'backup-latest.json'),
    `${JSON.stringify(backupPayload, null, 2)}\n`,
    'utf8',
  );
  hasDatabase = true;
}

writeFileSync(
  join(stageDir, 'ЯК_ЗАПУСТИТИ.txt'),
  `${buildQuickStartGuide({ includedEnv, hasDatabase })}\r\n`,
  'utf8',
);

if (options.noZip) {
  console.log(
    JSON.stringify({
      ok: true,
      mode: 'folder',
      outputPath: stageDir,
      hasDatabase,
      includedEnv,
    }),
  );
  process.exit(0);
}

compressDirectory(stageDir, zipPath, outputDir, stageFolderName);
rmSync(stageDir, { recursive: true, force: true });

const zipSize = statSync(zipPath).size;
console.log('\n============================================================');
console.log('  [OK] Переносний архів створено!');
console.log(`  Файл: ${zipPath}`);
console.log(`  Розмір: ${formatBytes(zipSize)}`);
console.log(`  База даних: ${hasDatabase ? 'включена (атомарний знімок + backup-latest.json)' : 'відсутня'}`);
console.log(`  API-ключі (.env): ${includedEnv ? 'включені' : 'не включені (безпечний режим)'}`);
console.log('============================================================\n');

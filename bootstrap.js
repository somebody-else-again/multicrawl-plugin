// Runtime bootstrap: makes the plugin self-contained.
// Default (A): everything lives in <pluginDir>/.runtime/
// Optional (C): set config.rootDir (or MULTICRAWL_ROOT_DIR) to an explicit workspace root.
// The bootstrap clones the Python library and the two git-based collectors, installs
// pip dependencies into a private --target directory, then reports paths for index.js.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));

const REPOS = {
  multicrawl: {
    url: 'https://github.com/somebody-else-again/multicrawl.git',
    dir: 'multicrawl',
  },
  spiderXhs: {
    url: 'https://github.com/cv-cat/Spider_XHS.git',
    dir: 'Spider_XHS',
  },
  mediaCrawler: {
    url: 'https://github.com/NanmiCoder/MediaCrawler.git',
    dir: 'MediaCrawler',
  },
};

// Third-party pip packages (the library itself is cloned via git, not pip).
const PIP_PACKAGES = [
  'curl_cffi>=0.11',
  'httpx>=0.24',
  'playwright>=1.40',
  'openpyxl>=3.0',
  'PyExecJS>=1.0.26',
  'requests>=2.28',
  'loguru>=0.7',
  'python-dotenv>=1.0',
  'retry>=0.9',
  'aiohttp>=3.8',
  'opencv-python>=4.8',
  'numpy>=1.24',
  'qrcode>=7.4',
];

function resolveRoot(config = {}) {
  // C: explicit root from config or environment
  const explicit = config.rootDir || process.env.MULTICRAWL_ROOT_DIR;
  if (explicit) return path.resolve(explicit);
  // A: plugin-private runtime directory
  return path.join(PLUGIN_DIR, '.runtime');
}

function statePath(root) {
  return path.join(root, 'state.json');
}

function readState(root) {
  try {
    return JSON.parse(fs.readFileSync(statePath(root), 'utf-8'));
  } catch (e) {
    return {};
  }
}

function writeState(root, state) {
  try {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(statePath(root), JSON.stringify(state, null, 2), 'utf-8');
  } catch (e) {
    /* best effort */
  }
}

// Resolve runtime paths without triggering any install (used by index.js buildEnv).
export function resolvePaths(config = {}) {
  const root = resolveRoot(config);
  const isPrivate = !config.rootDir && !process.env.MULTICRAWL_ROOT_DIR;
  const repo = path.join(root, REPOS.multicrawl.dir);
  return {
    root,
    rootDirSource: isPrivate ? 'plugin-private' : 'configured',
    libDir: path.join(repo, 'src'),
    depsDir: path.join(root, 'multicrawl-deps'),
    tmpDir: path.join(root, 'tmp'),
    spiderXhsDir: path.join(root, REPOS.spiderXhs.dir),
    mediaCrawlerDir: path.join(root, REPOS.mediaCrawler.dir),
  };
}

// Spawn a command through ctx.subprocess and resolve when it exits.
function run(ctx, argv, env, cwd, graceMs) {
  return new Promise((resolve) => {
    let handle;
    try {
      handle = ctx.subprocess.spawn({
        argv,
        cwd: cwd || os.homedir(),
        stdio: {
          stdin: { data: '' },
          stdout: { maxBytes: 512 * 1024 },
          stderr: { maxBytes: 512 * 1024 },
        },
        graceMs: graceMs || 900000,
        env: env || { ...process.env },
      });
    } catch (e) {
      resolve({ ok: false, code: -1, error: 'spawn failed: ' + String(e) });
      return;
    }
    // DSH SubprocessOutcome is { exitCode, signal } — the code lives on the
    // resolved outcome, NOT on the handle.
    handle.done.then((outcome) => {
      let out = '';
      let err = '';
      try {
        const o = handle.collected.stdout.readFrom(0);
        out = (o && o.text) || '';
      } catch (e) { /* ignore */ }
      try {
        const er = handle.collected.stderr && handle.collected.stderr.readFrom(0);
        err = (er && er.text) || '';
      } catch (e) { /* ignore */ }
      resolve({
        ok: true,
        code: outcome && typeof outcome.exitCode === 'number' ? outcome.exitCode : -1,
        signal: outcome && outcome.signal,
        stdout: out,
        stderr: err,
      });
    }).catch((e) => {
      resolve({ ok: false, code: -1, error: String(e) });
    });
  });
}

function findGit() {
  if (process.env.MULTICRAWL_GIT) return process.env.MULTICRAWL_GIT;
  return process.platform === 'win32' ? 'git.exe' : 'git';
}

function isRepo(dir) {
  try {
    if (!fs.existsSync(path.join(dir, '.git'))) return false;
    // A clone interrupted before checkout leaves only .git. Require at least
    // one checked-out entry so a half-clone is treated as invalid and redone.
    return fs.readdirSync(dir).some((n) => n !== '.git');
  } catch (e) {
    return false;
  }
}

// Remove an invalid/partial directory so git clone can target the path again.
function clearInvalidDir(dir) {
  try {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  } catch (e) { /* best effort */ }
}

// Module directories that must all be present in the --target dir.
// (pip package names differ from import names, e.g. PyExecJS -> execjs.)
const PIP_MODULES = [
  'curl_cffi', 'httpx', 'playwright', 'openpyxl', 'execjs',
  'requests', 'loguru', 'dotenv', 'retry', 'aiohttp',
  'cv2', 'numpy', 'qrcode',
];

function pipTargetInstalled(depsDir) {
  try {
    return PIP_MODULES.every((m) => fs.existsSync(path.join(depsDir, m)));
  } catch (e) {
    return false;
  }
}

const STEPS = ['clone:multicrawl', 'clone:spiderXhs', 'clone:mediaCrawler', 'pip'];

/**
 * Ensure all runtime dependencies are installed. Safe to call on every plugin load:
 * completed steps are skipped via state.json marker. Returns a live status object
 * mutated during the install (callers can poll it / expose it over HTTP).
 */
export function ensureRuntime(ctx, config = {}, python, _status) {
  const paths = resolvePaths(config);
  const state = readState(paths.root);
  // Reuse a provided status object (reinstall path) so pollers see live updates.
  const status = _status && typeof _status === 'object' ? _status : {};
  status.running = false;
  status.phase = 'idle';
  status.step = '';
  status.steps = STEPS.map((id) => ({ id, done: false, error: '' }));
  status.root = paths.root;
  status.rootDirSource = paths.rootDirSource;
  status.error = '';
  status.updatedAt = new Date().toISOString();
  // Mark previously completed steps from state.
  for (const s of status.steps) {
    if (state[s.id] && state[s.id].done) s.done = true;
  }
  // Filesystem truth overrides stale state markers. A missing dir always
  // forces its step to re-run, even if state.json claims it was done.
  const truth = {
    'clone:multicrawl': isRepo(path.join(paths.root, REPOS.multicrawl.dir)),
    'clone:spiderXhs': isRepo(paths.spiderXhsDir),
    'clone:mediaCrawler': isRepo(paths.mediaCrawlerDir),
    pip: pipTargetInstalled(paths.depsDir),
  };
  for (const s of status.steps) {
    s.done = !!truth[s.id];
    if (!s.done) s.error = '';
  }
  if (Object.values(truth).every(Boolean)) {
    status.phase = 'ready';
    status.step = 'done';
    return status;
  }

  status.running = true;
  status.phase = 'installing';
  // Run in background; plugin registration is not blocked.
  (async () => {
    const env = { ...process.env };
    env.PYTHONIOENCODING = 'utf-8';
    try {
      fs.mkdirSync(paths.root, { recursive: true });
      fs.mkdirSync(paths.tmpDir, { recursive: true });
      env.TEMP = paths.tmpDir;
      env.TMP = paths.tmpDir;
    } catch (e) {
      status.error = 'mkdir failed: ' + String(e);
    }

    const setStep = (id, done, error) => {
      const s = status.steps.find((x) => x.id === id);
      if (s) { s.done = done; s.error = error || ''; }
      state[id] = { done: !!done, error: error || '', at: new Date().toISOString() };
      writeState(paths.root, state);
      status.updatedAt = new Date().toISOString();
    };

    for (const [key, spec] of Object.entries(REPOS)) {
      // Use the REPOS key (camelCase) so the step id matches STEPS exactly;
      // spec.dir is the on-disk folder name and may differ in casing.
      const id = 'clone:' + key;
      const target = path.join(paths.root, spec.dir);
      const s = status.steps.find((x) => x.id === id);
      if (isRepo(target)) {
        setStep(id, true);
        status.step = id;
        continue;
      }
      // A non-empty but invalid target (interrupted clone) blocks git clone.
      clearInvalidDir(target);
      status.step = id;
      const git = findGit();
      let res = await run(ctx, [git, 'clone', '--depth', '1', spec.url, target], env, paths.root, 900000);
      // Retry with the OpenSSL TLS backend: on some Windows + proxy setups the
      // default schannel backend fails the handshake on certain hosts.
      if ((!res.ok || !isRepo(target)) && process.platform === 'win32') {
        res = await run(ctx, [
          git, '-c', 'http.sslBackend=openssl', 'clone', '--depth', '1', spec.url, target,
        ], env, paths.root, 900000);
      }
      if (res.ok && isRepo(target)) {
        setStep(id, true);
      } else {
        setStep(id, false, (res.error || res.stderr || '').slice(-500));
      }
    }

    status.step = 'pip';
    if (pipTargetInstalled(paths.depsDir)) {
      setStep('pip', true);
    } else {
      fs.mkdirSync(paths.depsDir, { recursive: true });
      const py = python || findPythonFallback();
      const res = await run(ctx, [
        py, '-m', 'pip', 'install', '--disable-pip-version-check',
        '--target', paths.depsDir,
        ...PIP_PACKAGES,
      ], env, paths.root, 600000);
      // Trust filesystem over exit code: pip may return 0 with partial installs.
      const ok = pipTargetInstalled(paths.depsDir);
      setStep('pip', ok, ok ? '' : (res.error || res.stderr || '').slice(-800));
    }

    const allDone = status.steps.every((s) => s.done);
    status.phase = allDone ? 'ready' : 'error';
    status.step = 'done';
    status.running = false;
    status.updatedAt = new Date().toISOString();
  })().catch((e) => {
    status.phase = 'error';
    status.error = String(e);
    status.running = false;
    status.updatedAt = new Date().toISOString();
  });

  return status;
}

function findPythonFallback() {
  if (process.env.MULTICRAWL_PYTHON) return process.env.MULTICRAWL_PYTHON;
  const runtimesDir = path.join(os.homedir(), '.dsh', 'dsh-runtimes');
  if (fs.existsSync(runtimesDir)) {
    for (const rt of fs.readdirSync(runtimesDir).sort()) {
      for (const c of [
        path.join(runtimesDir, rt, 'dependencies', 'python', 'python.exe'),
        path.join(runtimesDir, rt, 'dependencies', 'python', 'python'),
      ]) {
        if (fs.existsSync(c)) return c;
      }
    }
  }
  return process.platform === 'win32' ? 'python.exe' : 'python';
}

// Re-run the bootstrap on demand (e.g. a "reinstall dependencies" action).
// Mutates `status` in place so existing HTTP pollers keep seeing live updates.
export function reinstallRuntime(ctx, config = {}, python, status) {
  const paths = resolvePaths(config);
  const state = readState(paths.root);
  for (const s of STEPS) delete state[s];
  writeState(paths.root, state);
  // Remove installed deps/repos so the fast-path in ensureRuntime is bypassed
  // and the reinstall actually re-runs.
  clearInvalidDir(paths.depsDir);
  for (const spec of Object.values(REPOS)) {
    clearInvalidDir(path.join(paths.root, spec.dir));
  }
  return ensureRuntime(ctx, config, python, status);
}

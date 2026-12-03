// Host half: exposes the Python collector over a local HTTP route for the
// Client panel, backed by ctx.subprocess (spawns `python -m multicrawl.cli`).
// 依赖已安装的 multicrawl 库（pip install multicrawl）；也可用 config.libDir
// 或环境变量 MULTICRAWL_LIB_DIR 指向本地库目录（开发模式）。
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { resolvePaths, ensureRuntime, reinstallRuntime } from './bootstrap.js';

const MAX_BODY = 1024 * 1024; // 1 MB

function findPython(config) {
  // 1. 显式配置
  if (config.python) return config.python;
  // 2. 环境变量
  if (process.env.MULTICRAWL_PYTHON) return process.env.MULTICRAWL_PYTHON;
  // 3. 探测 dsh 自带的 Python（带 playwright / curl_cffi / httpx 等依赖；排序保证确定性）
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
  // 4. fallback：PATH 里的 python（Windows 上可能是 Store stub，README 建议显式配置）
  return 'python';
}

export const inject = ['subprocess', 'webServer', 'tools'];

export function apply(ctx, config = {}) {
  const python = findPython(config);
  const graceMs = config.graceMs || 300000;

  // Resolve runtime paths. Default (A): <pluginDir>/.runtime. Optional (C):
  // config.rootDir / MULTICRAWL_ROOT_DIR. Bootstrap installs the Python library,
  // pip dependencies and the two git-based collectors into that single root.
  const paths = resolvePaths(config);

  function buildEnv() {
    const env = { ...process.env };
    // 优先显式配置（开发模式）→ 否则用 bootstrap 推导出的自包含路径
    const libDir = config.libDir || process.env.MULTICRAWL_LIB_DIR || paths.libDir;
    const depsDir = config.depsDir || process.env.MULTICRAWL_DEPS_DIR || paths.depsDir;
    const parts = [];
    if (libDir && fs.existsSync(libDir)) parts.push(libDir);
    if (depsDir && fs.existsSync(depsDir)) parts.push(depsDir);
    if (parts.length) {
      env.PYTHONPATH = parts.join(path.delimiter)
        + (env.PYTHONPATH ? path.delimiter + env.PYTHONPATH : '');
    }
    // 让库知道依赖目录，以便把其中的 node 判定为「工作区内、沙箱下不可用」
    if (depsDir) env.MULTICRAWL_DEPS_DIR = depsDir;
    // 浏览器临时目录：系统 %TEMP% 不可写时 playwright 会报 EPERM mkdtemp
    const tmpDir = config.tmpDir || process.env.MULTICRAWL_TMP_DIR || paths.tmpDir;
    if (tmpDir) {
      try { fs.mkdirSync(tmpDir, { recursive: true }); } catch (e) { /* ignore */ }
      env.TEMP = tmpDir;
      env.TMP = tmpDir;
    }
    const spiderXhsDir = config.spiderXhsDir || process.env.SPIDER_XHS_DIR || paths.spiderXhsDir;
    if (spiderXhsDir) env.SPIDER_XHS_DIR = spiderXhsDir;
    const mediaCrawlerDir = config.mediaCrawlerDir || process.env.MEDIACRAWLER_DIR || paths.mediaCrawlerDir;
    if (mediaCrawlerDir) env.MEDIACRAWLER_DIR = mediaCrawlerDir;
    env.PYTHONIOENCODING = 'utf-8';
    return env;
  }

  // Kick off the runtime bootstrap in the background. It never blocks registration;
  // callers can poll GET /multicrawl-api?action=bootstrap (handled below).
  const bootstrapStatus = ensureRuntime(ctx, config, python);

  function runCli(request) {
    return new Promise((resolve) => {
      let handle;
      try {
        handle = ctx.subprocess.spawn({
          argv: [python, '-m', 'multicrawl.cli'],
          cwd: os.homedir(),
          stdio: {
            stdin: { data: JSON.stringify(request) + '\n' },
            stdout: { maxBytes: 8 * 1024 * 1024 },
            stderr: { maxBytes: 64 * 1024 },
          },
          graceMs,
          env: buildEnv(),
        });
      } catch (e) {
        resolve({ ok: false, error: 'spawn failed: ' + String(e) });
        return;
      }

      let settled = false;
      const finish = (r) => { if (!settled) { settled = true; resolve(r); } };

      const timer = setTimeout(() => {
        try { handle.terminate(); } catch (e) { /* ignore */ }
        finish({ ok: false, error: 'timeout after ' + graceMs + 'ms' });
      }, graceMs - 1000);

      handle.done.then(() => {
        clearTimeout(timer);
        if (settled) return;
        try {
          const read = handle.collected.stdout.readFrom(0);
          const text = (read && read.text) || '';
          const errRead = handle.collected.stderr && handle.collected.stderr.readFrom(0);
          const stderrText = (errRead && errRead.text) || '';
          const lines = text.trim().split('\n').filter(Boolean);
          if (!lines.length) {
            finish({ ok: false, error: 'no output', stderr: stderrText.slice(-2000) || undefined });
            return;
          }
          let result;
          try {
            result = JSON.parse(lines[lines.length - 1]);
          } catch (e) {
            result = { ok: false, error: 'bad output: ' + String(e), raw: lines.slice(-5) };
          }
          if (stderrText && result && typeof result === 'object') {
            result.stderr = stderrText.slice(-2000);
          }
          finish(result);
        } catch (e) {
          finish({ ok: false, error: 'bad output: ' + String(e) });
        }
      }).catch((e) => {
        clearTimeout(timer);
        finish({ ok: false, error: 'process failed: ' + String(e) });
      });
    });
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/multicrawl-api',
    handler: (req, res) => {
      const json = (code, obj) => {
        res.statusCode = code;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(obj));
      };
      // GET /multicrawl-api?action=bootstrap → live install status / manual reinstall
      if (req.method === 'GET') {
        try {
          const u = new URL(req.url || '/', 'http://localhost');
          const action = u.searchParams.get('action');
          if (action === 'bootstrap') {
            json(200, { ok: true, status: bootstrapStatus, paths });
            return;
          }
          if (action === 'bootstrap-reinstall') {
            if (bootstrapStatus.running) {
              json(200, { ok: true, note: 'install already running', status: bootstrapStatus, paths });
              return;
            }
            reinstallRuntime(ctx, config, python, bootstrapStatus);
            json(200, { ok: true, status: bootstrapStatus, paths });
            return;
          }
        } catch (e) { /* fall through to 405 */ }
        json(405, { ok: false, error: 'method not allowed' });
        return;
      }
      if (req.method !== 'POST') {
        json(405, { ok: false, error: 'method not allowed' });
        return;
      }
      let body = '';
      let tooLarge = false;
      req.setEncoding('utf-8');
      req.on('data', (chunk) => {
        if (tooLarge) return;
        body += chunk;
        if (body.length > MAX_BODY) {
          tooLarge = true;
          json(413, { ok: false, error: 'payload too large' });
          req.destroy();
        }
      });
      req.on('end', async () => {
        if (tooLarge) return;
        let reqObj;
        try { reqObj = JSON.parse(body || '{}'); }
        catch (e) {
          json(400, { ok: false, error: 'invalid json' });
          return;
        }
        // Optional: allow triggering reinstall via POST too.
        if (reqObj.command === 'bootstrap-reinstall') {
          if (bootstrapStatus.running) {
            json(200, { ok: true, note: 'install already running', status: bootstrapStatus, paths });
            return;
          }
          reinstallRuntime(ctx, config, python, bootstrapStatus);
          json(200, { ok: true, status: bootstrapStatus, paths });
          return;
        }
        try {
          const result = await runCli(reqObj);
          json(200, result);
        } catch (e) {
          json(500, { ok: false, error: String(e) });
        }
      });
    },
  }));

  ctx.effect(() => ctx.tools.register({
    name: 'multicrawl_search',
    description: '多平台内容采集：在 B站/知乎/微博/抖音/小红书/快手 搜索任意关键词，返回统一 18 列记录。platform 可选 bilibili/zhihu/weibo/douyin/xiaohongshu/kuaishou 或 all（全部平台）；method 可选（如 mediacrawler，用 all 时建议不传）。',
    parameters: {
      type: 'object',
      properties: {
        platform: { type: 'string', enum: ['bilibili', 'zhihu', 'weibo', 'douyin', 'xiaohongshu', 'kuaishou', 'all'], description: '平台 id，或 all 搜全部平台' },
        keyword: { type: 'string', description: '搜索关键词' },
        count: { type: 'integer', minimum: 1, maximum: 200, description: '期望条数，默认 20（上限 200）' },
        method: { type: 'string', description: '可选，方式 id（如 mediacrawler）；用 all 时建议不传' },
      },
      required: ['platform', 'keyword'],
    },
    output: {
      schema: { type: 'object' },
      render: (args, value) => {
        const v = value || {};
        if (v.ok && Array.isArray(v.records)) {
          const head = v.records.slice(0, 100);
          const lines = head.map((r) => `- [${r.platform}] ${r.title}｜作者 ${r.author}｜点赞 ${r.like_count}｜${r.url}`);
          return [{ type: 'text', text: `采集到 ${v.records.length} 条（展示前 ${head.length} 条）：\n` + lines.join('\n') }];
        }
        return [{ type: 'text', text: '采集失败：' + ((v && v.error) || '未知错误') }];
      },
    },
    execute: async (args) => {
      // 与 UI 的 installOngoing 保持一致：仅在后台安装"进行中"时拦截。
      // 安装失败（phase==='error'）时仍允许尝试——部分平台（如 b站/知乎/微博
      // 走公开 API）只依赖标准库，即使某个 git 仓库或 pip 包失败也仍可用；
      // 真正缺库时 runCli 会返回清晰的多模块错误，比一刀切拒绝更有用。
      if (bootstrapStatus.running) {
        return {
          ok: false,
          error: '依赖仍在后台安装中（' + (bootstrapStatus.step || bootstrapStatus.phase || '启动中') + '），请稍后重试。可在插件面板查看安装进度。',
        };
      }
      return runCli({
        command: 'search',
        platform: args.platform,
        keyword: args.keyword,
        count: Math.min(args.count || 20, 200),
        method: args.method,
      });
    },
  }));
}

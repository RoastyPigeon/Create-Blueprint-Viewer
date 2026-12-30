import { isBuildAsset } from './feedback/asset-cache.mjs';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
// A change to a configured file invalidates only that layer of the browser cache.
async function revision(file) {
  try {
    const { size, mtimeMs, ctimeMs, ino } = await stat(file);
    return [size, mtimeMs, ctimeMs, ino].join('-');
  } catch {
    return undefined;
  }
}
const root = path.dirname(fileURLToPath(import.meta.url));
export async function viewerConfig(directory = root) {
  async function optional(name) {
    try {
      return JSON.parse(await readFile(path.join(directory, name), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const local = await optional('local.config.json');
  const bundled = await optional('bundled.config.json');
  if (bundled?.profiles?.length) return { ...local, profiles: bundled.profiles };
  if (local) return local;
  // No machine-specific files in a clean checkout. Only the shipped manifest
  // supplies remote URLs. The browser verifies each file before using it.
  const presets = await optional('presets.json');
  if (!presets?.profiles?.length) throw Error('找不到 presets.json，请检查安装目录。');
  return {
    profiles: presets.profiles.map(({ id, version, resources, language }) => ({
      id,
      version,
      downloads: resources,
      translation: language,
    })),
  };
}

function pinnedFile(file, url) {
  return { name: file.name, size: file.size, sha256: file.sha256, urls: [url] };
}

async function sendPreset(req, res, file) {
  if (
    !file.url.startsWith('https://') ||
    !/^[a-f0-9]{64}$/.test(file.sha256) ||
    !Number.isSafeInteger(file.size) ||
    file.size <= 0 ||
    file.size > 256 * 1024 * 1024
  )
    throw new RequestError('内置资源清单无效');
  res.setHeader('Content-Type', 'application/octet-stream');
  if (req.method === 'HEAD') return res.end();
  const cancel = new AbortController();
  res.once('close', () => cancel.abort());
  const remote = await fetch(file.url, {
    signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(120000)]),
    redirect: 'error',
    headers: { 'User-Agent': 'CreateBlueprintViewer (github.com/RoastyPigeon/Create-Blueprint-Viewer)' },
  });
  if (!remote.ok || !remote.body) {
    await remote.body?.cancel();
    throw new RequestError('上游资源暂不可用');
  }
  res.setHeader('Content-Length', file.size);
  await pipeline(Readable.fromWeb(remote.body), res);
}
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.json', 'application/json; charset=utf-8'],
  ['.woff2', 'font/woff2'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.wasm', 'application/wasm'],
  ['.mjs', 'text/javascript; charset=utf-8'],
]);
export const staticType = (file) => mime.get(path.extname(file).toLowerCase()) ?? 'application/octet-stream';

class RequestError extends Error {}
function replyError(res, error) {
  if (res.headersSent) return res.destroy();
  let status = 500,
    message = '无法读取文件，请检查本地配置';
  if (error instanceof URIError || error.code === 'ERR_INVALID_URL') {
    status = 400;
    message = '请求地址无效';
  } else if (error instanceof RequestError || ['ENOENT', 'ENOTDIR'].includes(error.code)) {
    status = 404;
    message = error instanceof RequestError ? error.message : '文件不存在';
  } else if (['EPERM', 'EACCES'].includes(error.code)) {
    status = 403;
    message = '没有读取权限';
  }
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message);
}

async function sendFile(req, res, file, base, type) {
  const actual = await realpath(file),
    allowed = await realpath(base);
  const relative = path.relative(allowed, actual);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new RequestError('目录访问被拒绝');
  const info = await stat(actual);
  if (!info.isFile()) throw new RequestError('不是文件');
  if (base === path.join(root, 'dist') && isBuildAsset('/' + relative.split(path.sep).join('/')))
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Length', info.size);
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(actual);
  res.once('close', () => stream.destroy());
  stream.on('error', () => res.destroy()).pipe(res);
}

export function createApp(config, port = 4173) {
  const profiles = config.profiles?.length ? config.profiles : [{ ...config, id: 'instance' }];
  const latest = profiles.find((p) => p.id === 'mc1211') ?? profiles[0];
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; worker-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'"
    );
    const hosts = [
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      ...(port === 80 ? ['127.0.0.1', 'localhost'] : []),
    ];
    if (
      !hosts.includes(req.headers.host?.toLowerCase()) ||
      (req.headers.origin && !hosts.some((h) => req.headers.origin.toLowerCase() === `http://${h}`)) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    ) {
      res.writeHead(403).end('拒绝跨站或外部访问');
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405).end('仅支持只读访问');
      return;
    }
    try {
      const url = new URL(req.url, `http://127.0.0.1:${port}`),
        pathname = decodeURIComponent(url.pathname),
        selected = url.searchParams.get('profile'),
        profile = selected
          ? profiles.find((p) => p.id === selected)
          : url.searchParams.get('default') === 'latest'
            ? latest
            : profiles[0];
      if (!profile) throw new RequestError('内置版本不存在');
      const resources = profile.resources ?? [],
        query = '?profile=' + encodeURIComponent(profile.id);
      if (pathname === '/api/catalog') {
        const entries = !profile.schematicsDirectory
          ? []
          : await readdir(profile.schematicsDirectory, { withFileTypes: true }).catch((e) => {
              if (e.code === 'ENOENT') return [];
              throw e;
            });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            mode: 'local',
            id: profile.id,
            version: profile.version,
            profiles: profiles.map((p) => ({ id: p.id, version: p.version })),
            hasSchematicsDirectory: !!profile.schematicsDirectory,
            installation: createHash('sha256')
              .update(root + '\n' + (profile.schematicsDirectory ?? ''))
              .digest('hex'),
            language: profile.translation && pinnedFile(profile.translation, '/api/language' + query),
            languageUrl: profile.languagePath ? '/api/language' + query : undefined,
            languageRevision: profile.languagePath ? await revision(profile.languagePath) : undefined,
            resources: profile.downloads
              ? profile.downloads.map((file, i) => pinnedFile(file, '/api/resource/' + i + query))
              : await Promise.all(
                  resources.map(async (r, i) => ({
                    revision: await revision(r.path),
                    id: i,
                    name: r.name,
                    urls: ['/api/resource/' + i + query],
                  }))
                ),
            blueprints: entries
              .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.nbt'))
              .map((e) => ({ name: e.name, url: '/api/blueprint/' + encodeURIComponent(e.name) + query })),
          })
        );
        return;
      }
      if (pathname === '/api/language' && profile.translation) {
        await sendPreset(req, res, profile.translation);
        return;
      }
      if (pathname === '/api/language' && profile.languagePath) {
        await sendFile(
          req,
          res,
          profile.languagePath,
          path.dirname(profile.languagePath),
          'application/json'
        );
        return;
      }
      if (pathname.startsWith('/api/resource/')) {
        const id = pathname.slice('/api/resource/'.length);
        if (/^\d+$/.test(id) && profile.downloads?.[Number(id)]) {
          await sendPreset(req, res, profile.downloads[Number(id)]);
          return;
        }
        if (!/^\d+$/.test(id) || !resources[Number(id)]) throw new RequestError('资源不存在');
        const r = resources[Number(id)];
        await sendFile(req, res, r.path, path.dirname(r.path), 'application/octet-stream');
        return;
      }
      if (pathname.startsWith('/api/blueprint/')) {
        const name = pathname.slice('/api/blueprint/'.length);
        if (
          !profile.schematicsDirectory ||
          name.includes(':') ||
          name.includes('\0') ||
          path.basename(name) !== name ||
          name.includes('\\') ||
          !name.toLowerCase().endsWith('.nbt')
        )
          throw new RequestError('无效蓝图名称');
        await sendFile(
          req,
          res,
          path.join(profile.schematicsDirectory, name),
          profile.schematicsDirectory,
          'application/octet-stream'
        );
        return;
      }
      if (pathname.startsWith('/api/')) throw new RequestError('接口不存在');
      const file = path.join(root, 'dist', pathname === '/' ? 'index.html' : pathname);
      await sendFile(req, res, file, path.join(root, 'dist'), staticType(file));
    } catch (error) {
      replyError(res, error);
    }
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const config = await viewerConfig();
  const port = Number(process.env.PORT ?? 4173);
  createApp(config, port)
    .listen(port, '127.0.0.1', () =>
      console.log(`蓝图查看器：http://127.0.0.1:${port}\n只读访问已配置的资源和蓝图目录。`)
    )
    .on('error', (error) => {
      console.error(`启动失败：${error.message}`);
      process.exitCode = 1;
    });
}

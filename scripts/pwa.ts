import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, relative } from "node:path";
import type { Plugin, ResolvedConfig } from "vite";

type OutputBundle = Parameters<
  Extract<NonNullable<Plugin["generateBundle"]>, (...args: never[]) => unknown>
>[1];
type OutputItem = OutputBundle[string];
type OutputChunk = Extract<OutputItem, { type: "chunk" }>;

const CORE_FACADE_RE =
  /(?:MarkdownWysiwygEditor|TextFileEditor|locales\/en|WorkspaceSettingsDialog|SettingsDialog|ConnectionTargetDialog|ApplicationDialog|LocalLauncherDialog|GalleryDialog|SpotlightSearch|SchedulePage|FileTreeView)\./;
const EXTRA_CORE_FACADE_RE =
  /(?:MindMapEditor|MermaidEditor|FlowchartModeHost|FlowchartEditor|GalleryModeHost|GalleryModeView|CloudPanel|WeatherTool)\./;
const WORKER_FILE_RE = /syntax\.worker/;

function collectStaticClosure(
  bundle: OutputBundle,
  seeds: OutputChunk[],
): Set<string> {
  const closure = new Set<string>();
  const queue: OutputChunk[] = [...seeds];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const chunk = queue.pop()!;
    if (seen.has(chunk.fileName)) continue;
    seen.add(chunk.fileName);
    closure.add(chunk.fileName);
    for (const css of chunk.viteMetadata?.importedCss ?? []) closure.add(css);
    for (const asset of chunk.viteMetadata?.importedAssets ?? []) {
      if (!/pdf\.worker/.test(asset)) closure.add(asset);
    }
    for (const imp of chunk.imports) {
      const target = bundle[imp];
      if (target?.type === "chunk" && !seen.has(target.fileName)) {
        queue.push(target);
      } else if (target) {
        closure.add(imp);
      }
    }
  }
  return closure;
}

// Tiered precache for build outputs and public branding assets. Canvas
// contents, OAuth responses and API attachments never enter the worker cache.
export function canvasPwa(): Plugin {
  let config: ResolvedConfig;
  return {
    name: "canvas-pwa",
    apply: "build",
    enforce: "post",
    configResolved(value) {
      config = value;
    },
    generateBundle(_, bundle) {
      const hash = createHash("sha256");
      hash
        .update(config.base)
        .update(readFileSync(resolve(config.root, "index.html")));
      const publicFiles: string[] = [];
      const visit = (directory: string) => {
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
          const path = resolve(directory, entry.name);
          if (entry.isDirectory()) visit(path);
          else {
            publicFiles.push(
              relative(config.publicDir, path).replaceAll("\\", "/"),
            );
            hash.update(readFileSync(path));
          }
        }
      };
      visit(config.publicDir);
      const bundleFiles: string[] = [];
      for (const item of Object.values(bundle)) {
        hash.update(item.type === "chunk" ? item.code : item.source);
        if (!item.fileName.endsWith(".map")) bundleFiles.push(item.fileName);
      }

      const shellSet = new Set([
        "index.html",
        ...publicFiles.filter((file) => !file.startsWith("pdf/")),
      ]);

      const chunks = Object.values(bundle).filter(
        (item): item is OutputChunk =>
          item.type === "chunk" && !item.fileName.endsWith(".map"),
      );
      const seedChunks = chunks.filter(
        (chunk) =>
          chunk.isEntry ||
          WORKER_FILE_RE.test(chunk.fileName) ||
          (chunk.facadeModuleId != null &&
            CORE_FACADE_RE.test(chunk.facadeModuleId)),
      );
      const coreSet = collectStaticClosure(bundle, seedChunks);
      // Entry stylesheets and emitted syntax worker assets must be available on cold offline start.
      for (const file of bundleFiles) {
        if (WORKER_FILE_RE.test(file)) coreSet.add(file);
        if (
          file.startsWith("assets/index-") &&
          (file.endsWith(".css") || file.endsWith(".js"))
        )
          coreSet.add(file);
      }
      for (const file of shellSet) coreSet.delete(file);

      if (shellSet.size + coreSet.size <= 20) {
        const extraSeeds = chunks.filter(
          (chunk) =>
            chunk.facadeModuleId != null &&
            EXTRA_CORE_FACADE_RE.test(chunk.facadeModuleId),
        );
        for (const file of collectStaticClosure(bundle, extraSeeds)) {
          if (!shellSet.has(file)) coreSet.add(file);
        }
      }

      const allFiles = [...new Set([...shellSet, ...publicFiles, ...bundleFiles])];
      const shellFiles = [...shellSet].sort();
      const coreAssets = [...coreSet].sort();
      const deferredAssets = allFiles
        .filter((file) => !shellSet.has(file) && !coreSet.has(file))
        .sort();

      const source = `
const VERSION = "__PWA_VERSION__";
const SCOPE = self.registration.scope;
const PREFIX = 'canvas-of-yua:' + SCOPE + ':';
const SHELL_CACHE = PREFIX + 'shell:' + VERSION;
const ASSETS_CACHE = PREFIX + 'assets';
const INDEX = new URL('index.html', SCOPE).href;
const MANIFEST_URL = new URL('__manifest.json', SCOPE).href;
const SHELL_URLS = ${JSON.stringify(shellFiles)}.map(path => new URL(path, SCOPE).href);
const CORE_URLS = ${JSON.stringify(coreAssets)}.map(path => new URL(path, SCOPE).href);
const DEFERRED_URLS = ${JSON.stringify(deferredAssets)}.map(path => new URL(path, SCOPE).href);
const SHELL_SET = new Set(SHELL_URLS);
const STATIC = new Set([...SHELL_URLS, ...CORE_URLS, ...DEFERRED_URLS]);

async function fetchMissing(cache, urls, concurrency, swallowErrors) {
  let index = 0;
  const run = async () => {
    while (index < urls.length) {
      const url = urls[index++];
      try {
        if (await cache.match(url)) continue;
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (!response.ok) {
          if (!swallowErrors) throw new Error('Failed to precache ' + url + ': ' + response.status);
          continue;
        }
        await cache.put(url, response);
      } catch (error) {
        if (!swallowErrors) throw error;
      }
    }
  };
  const workers = Array.from({ length: Math.min(concurrency, urls.length || 1) }, run);
  await Promise.all(workers);
}

async function cleanupCaches() {
  const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(client => client.url.startsWith(SCOPE));
  // Preserve prior shell and asset caches while multiple tabs are open so lazy imports cannot break.
  if (windows.length > 1) return;
  const names = await caches.keys();
  const obsolete = names.filter(name => name.startsWith(PREFIX) && name !== SHELL_CACHE && name !== ASSETS_CACHE);
  await Promise.all(obsolete.map(name => caches.delete(name)));
  const referenced = new Set(STATIC);
  const remainingShells = (await caches.keys()).filter(name => name.startsWith(PREFIX + 'shell:'));
  for (const name of remainingShells) {
    try {
      const cache = await caches.open(name);
      const manifest = await cache.match(MANIFEST_URL);
      if (manifest) {
        const list = await manifest.json();
        if (Array.isArray(list)) for (const url of list) referenced.add(url);
      }
    } catch {}
  }
  const assetsCache = await caches.open(ASSETS_CACHE);
  const keys = await assetsCache.keys();
  await Promise.all(keys.filter(req => !referenced.has(req.url)).map(req => assetsCache.delete(req)));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try {
      const shellCache = await caches.open(SHELL_CACHE);
      const assetsCache = await caches.open(ASSETS_CACHE);
      await shellCache.addAll(SHELL_URLS.map(url => new Request(url, { cache: 'reload' })));
      await shellCache.put(MANIFEST_URL, new Response(JSON.stringify(Array.from(STATIC)), {
        headers: { 'Content-Type': 'application/json' }
      }));
      await fetchMissing(assetsCache, CORE_URLS, 6, false);
    } catch (error) {
      await caches.delete(SHELL_CACHE);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await cleanupCaches();
    await self.clients.claim();
    setTimeout(() => {
      void caches.open(ASSETS_CACHE)
        .then(cache => fetchMissing(cache, DEFERRED_URLS, 2, true))
        .catch(() => {});
    }, 1500);
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url), scope = new URL(SCOPE);
  if (request.method !== 'GET' || url.origin !== scope.origin ||
      !url.href.startsWith(SCOPE) || url.pathname === '/api' || url.pathname.startsWith('/api/') ||
      url.pathname.startsWith(scope.pathname + 'api/') ||
      request.headers.has('Authorization') || request.headers.has('X-Share-Token')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      event.waitUntil(cleanupCaches().catch(() => {}));
      return response;
    }).catch(async () => {
      const cached = await (await caches.open(SHELL_CACHE)).match(INDEX);
      return cached || Response.error();
    }));
  } else if (SHELL_SET.has(url.href)) {
    event.respondWith((async () => (await (await caches.open(SHELL_CACHE)).match(request)) || fetch(request))());
  } else if (STATIC.has(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSETS_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        event.waitUntil(cache.put(url.href, response.clone()).catch(() => {}));
      }
      return response;
    })());
  } else if (url.pathname.startsWith(scope.pathname + 'assets/')) {
    event.respondWith((async () => {
      const assetsCache = await caches.open(ASSETS_CACHE);
      const hit = await assetsCache.match(request);
      if (hit) return hit;
      for (const name of (await caches.keys()).filter(name => name.startsWith(PREFIX) && name !== ASSETS_CACHE)) {
        const cached = await (await caches.open(name)).match(request);
        if (cached) return cached;
      }
      return fetch(request);
    })());
  }
});
`;
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: source.replace(
          "__PWA_VERSION__",
          hash.update(source).digest("hex").slice(0, 16),
        ),
      });
    },
  };
}

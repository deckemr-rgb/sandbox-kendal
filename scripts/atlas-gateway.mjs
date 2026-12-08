import { createServer, request } from "node:http";
import { Transform, pipeline } from "node:stream";
import { pathToFileURL } from "node:url";

const menuPath = "/__sandbox/atlas-menu.js";
const menuTag = Buffer.from(`<script src="${menuPath}" defer></script>`);
const bodyEnd = Buffer.from("</body>");
const sandboxAssetPrefix = "/_sandbox";
const sandboxRoutes = ["/atlas/simulasi", "/atlas/kalkulator-makro", "/kondisi", "/pelabuhan", "/katalog", "/riwayat", "/wilayah-data", "/api"];
const hopHeaders = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"];

const navigationScript = String.raw`
(() => {
  const selector = '.navigasi[aria-label="Navigasi Atlas"]';
  const brandSelector = '.merek strong';
  const brand = 'Simulator Ekonomi Daerah';
  const productTitle = brand + ' Kabupaten Kendal';
  const destinations = [['/atlas/simulasi', 'Simulasi'], ['/atlas/simulasi/portofolio', 'Portofolio pembangunan']];
  let scheduled = false;
  let retryDelay = 50;
  let retryTimer;

  function hydrated(element) {
    return Object.keys(element).some((key) => key.startsWith('__reactProps$'));
  }

  function updateNavigation() {
    scheduled = false;
    let waitingForHydration = false;
    const originalTitle = document.title;
    const title = originalTitle.replace(/Atlas (?:Ekonomi )?Kendal/g, productTitle);
    if (title !== originalTitle) document.title = title;
    for (const element of document.querySelectorAll(brandSelector)) {
      if (!hydrated(element)) {
        waitingForHydration = true;
        continue;
      }
      if (element.textContent !== brand) {
        element.textContent = brand;
        element.style.fontSize = '0.75rem';
        element.style.whiteSpace = 'nowrap';
      }
    }
    for (const navigation of document.querySelectorAll(selector)) {
      const list = navigation.querySelector('.grup-menu ul');
      if (!list) continue;
      // Read the real first link, which already carries Atlas's active filters.
      const atlasLinks = list.querySelectorAll('a:not([data-sandbox-page])');
      if (!atlasLinks.length || !Array.from(atlasLinks).every(hydrated)) {
        waitingForHydration = true;
        continue;
      }
      const context = new URL(atlasLinks[0].href, location.href);
      for (const [href, label] of destinations) {
        let link = list.querySelector('[data-sandbox-page="' + href + '"]');
        if (!link) {
          const row = document.createElement('li');
          link = document.createElement('a');
          link.dataset.sandboxPage = href;
          link.textContent = label;
          row.append(link);
          list.append(row);
        }
        const destination = href + context.search;
        if (link.getAttribute('href') !== destination) link.href = destination;
      }
    }
    if (!waitingForHydration) {
      clearTimeout(retryTimer);
      retryTimer = undefined;
      retryDelay = 50;
    } else if (retryTimer === undefined) {
      retryTimer = setTimeout(() => {
        retryTimer = undefined;
        scheduleNavigation();
      }, retryDelay);
      retryDelay = Math.min(2 * retryDelay, 500);
    }
  }

  function scheduleNavigation() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateNavigation);
  }

  // React can render the streamed shell or replace its navigation after load.
  new MutationObserver((mutations) => {
    const navigationChanged = mutations.some(({ target, addedNodes }) =>
      (target instanceof Element && target.closest(selector + ',' + brandSelector)) ||
      Array.from(addedNodes).some((node) => node instanceof Element &&
        (node.matches(selector + ',' + brandSelector) || node.querySelector(selector + ',' + brandSelector))),
    );
    if (navigationChanged) scheduleNavigation();
  }).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['href'],
  });
  new MutationObserver(scheduleNavigation).observe(document.head, { subtree: true, childList: true, characterData: true });
  updateNavigation();
})();
`;

function inRoute(pathname, route) {
  return pathname === route || pathname.startsWith(route + "/") || pathname.startsWith(route + ".rsc");
}

function useSandbox(url) {
  const { pathname, searchParams } = url;
  if (pathname.startsWith(sandboxAssetPrefix + "/_next/")) return true;
  if (pathname === "/") return searchParams.has("run");
  if (inRoute(pathname, "/api/dunia")) return false;
  return sandboxRoutes.some((route) => inRoute(pathname, route));
}

function endToEndHeaders(headers) {
  const forwarded = { ...headers };
  const namedByConnection = String(forwarded.connection ?? "").toLowerCase().split(",").map((name) => name.trim());
  for (const name of [...hopHeaders, ...namedByConnection]) delete forwarded[name];
  return forwarded;
}

function rewriteLocation(location, upstream) {
  if (typeof location !== "string" || !/^(?:https?:)?\/\//i.test(location)) return location;
  let target;
  try {
    target = new URL(location, upstream);
  } catch {
    return location;
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"];
  if (target.origin !== upstream.origin && !(loopback.includes(target.hostname) && loopback.includes(upstream.hostname) && target.port === upstream.port)) {
    return location;
  }
  return target.pathname + target.search + target.hash;
}

function withNavigationScript() {
  let pending = Buffer.alloc(0);
  let injected = false;
  return new Transform({
    transform(chunk, _, done) {
      if (injected) return done(null, chunk);
      const data = Buffer.concat([pending, chunk]);
      const close = data.indexOf(bodyEnd);
      if (close !== -1) {
        injected = true;
        pending = Buffer.alloc(0);
        return done(null, Buffer.concat([data.subarray(0, close), menuTag, data.subarray(close)]));
      }
      const keepFrom = Math.max(0, data.length - bodyEnd.length + 1);
      pending = data.subarray(keepFrom);
      done(null, data.subarray(0, keepFrom));
    },
    flush(done) {
      done(null, injected ? pending : Buffer.concat([pending, menuTag]));
    },
  });
}

const loopbackOrigin = (port) => new URL(`http://127.0.0.1:${port}`);

export function createAtlasGateway({ atlas = loopbackOrigin(3020), sandbox = loopbackOrigin(3042) } = {}) {
  const atlasOrigin = new URL(atlas);
  const sandboxOrigin = new URL(sandbox);
  return createServer((incoming, outgoing) => {
    if (!incoming.url?.startsWith("/") || incoming.url.startsWith("//")) {
      outgoing.writeHead(400).end("Permintaan tidak valid.");
      return;
    }

    let url;
    try {
      url = new URL(incoming.url, atlasOrigin);
    } catch {
      outgoing.writeHead(400).end("Permintaan tidak valid.");
      return;
    }
    if (url.origin !== atlasOrigin.origin) {
      outgoing.writeHead(400).end("Permintaan tidak valid.");
      return;
    }
    if (url.pathname === menuPath && ["GET", "HEAD"].includes(incoming.method)) {
      outgoing.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-cache",
        "x-content-type-options": "nosniff",
      }).end(incoming.method === "HEAD" ? undefined : navigationScript);
      return;
    }

    const toSandbox = useSandbox(url);
    const upstream = toSandbox ? sandboxOrigin : atlasOrigin;
    // Keep the encoded request target, query order and Next.js RSC parameters intact.
    const path = toSandbox && url.pathname.startsWith(sandboxAssetPrefix + "/_next/")
      ? incoming.url.slice(sandboxAssetPrefix.length)
      : incoming.url;
    const documentRequest = !toSandbox && incoming.method === "GET" && !incoming.headers.rsc && !incoming.headers.range &&
      (url.pathname === "/" || inRoute(url.pathname, "/atlas")) &&
      (!incoming.headers.accept || /text\/html|\*\/\*/i.test(incoming.headers.accept));
    const headers = {
      ...endToEndHeaders(incoming.headers),
      host: upstream.host,
      "x-forwarded-host": incoming.headers.host ?? "127.0.0.1",
      "x-forwarded-proto": "http",
    };
    if (documentRequest) headers["accept-encoding"] = "identity";

    const proxy = request(upstream, { method: incoming.method, path, headers }, (response) => {
      const resultHeaders = endToEndHeaders(response.headers);
      if (resultHeaders.location) resultHeaders.location = rewriteLocation(resultHeaders.location, upstream);
      const inject = documentRequest && response.statusCode === 200 && /^text\/html(?:;|$)/i.test(resultHeaders["content-type"] ?? "") &&
        [undefined, "identity"].includes(resultHeaders["content-encoding"]);
      if (inject) {
        for (const header of ["content-length", "etag", "last-modified", "content-md5", "digest"]) delete resultHeaders[header];
      }
      outgoing.writeHead(response.statusCode ?? 502, resultHeaders);
      if (inject) pipeline(response, withNavigationScript(), outgoing, () => {});
      else pipeline(response, outgoing, () => {});
    });

    proxy.on("error", () => {
      if (outgoing.destroyed) return;
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(502, { "content-type": "text/plain; charset=utf-8" })
        .end(toSandbox ? "Layanan Sandbox belum tersedia." : "Atlas Kendal belum tersedia di port lokalnya.");
    });
    outgoing.on("close", () => { if (!outgoing.writableFinished) proxy.destroy(); });
    incoming.on("error", () => proxy.destroy());
    incoming.pipe(proxy);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ports = [process.argv[2] ?? "3040", process.argv[3] ?? "3042", process.argv[4] ?? "3020"].map(Number);
  if (ports.some((port) => !Number.isInteger(port) || port < 1024 || port > 65535) || new Set(ports).size !== ports.length) {
    throw new Error("Gunakan tiga port lokal yang berbeda untuk gerbang Sandbox, Next.js Sandbox, dan Atlas.");
  }
  const [port, sandboxPort, atlasPort] = ports;
  createAtlasGateway({ atlas: loopbackOrigin(atlasPort), sandbox: loopbackOrigin(sandboxPort) })
    .listen(port, "127.0.0.1", () => process.stdout.write(`Atlas dan Sandbox tersedia di http://127.0.0.1:${port}\n`));
}

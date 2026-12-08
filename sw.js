"use strict";

const root = self.registration.scope;
const prefix = "stromverbrauch:" + root + ":";
const cacheName = prefix + "3";
const index = new URL("index.html", root).href;
const shell = [
  "./", "./index.html", "./styles.css", "./modell.js", "./speicher.js", "./verlauf.js", "./app.js",
  "./manifest.webmanifest",
].map(path => new URL(path, root).href);
const icons = new Set(
  ["strom-180.png", "strom-192.png", "strom-512.png"].map(path => new URL(path, root).href),
);
const fresh = url => new Request(url, { cache: "reload" });

async function fetchIcon(cache, path, request) {
  const response = await fetch(request);
  if (response.ok && response.headers.get("content-type")?.startsWith("image/")) {
    await cache.put(path, response.clone()).catch(() => {});
  }
  return response;
}

async function install() {
  const cache = await caches.open(cacheName);
  await cache.addAll(shell.map(fresh));
  await Promise.allSettled(Array.from(icons, path => fetchIcon(cache, path, fresh(path))));
  await self.skipWaiting();
}

self.addEventListener("install", event => event.waitUntil(install()));

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim().then(() => caches.keys()).then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)),
  )));
});

async function appResponse(request, path) {
  const stored = await caches.match(path, { cacheName });
  if (stored) return stored;
  if (!icons.has(path)) return fetch(request);
  return fetchIcon(await caches.open(cacheName), path, request);
}

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  if (!shell.includes(url.href) && !icons.has(url.href)) return;
  const path = url.href === root ? index : url.href;
  event.respondWith(appResponse(event.request, path));
});

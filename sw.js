"use strict";

const root = self.registration.scope;
const prefix = "stromverbrauch:" + root + ":";
const cacheName = prefix + "2";
const index = new URL("index.html", root).href;
const shell = [
  "./", "./index.html", "./styles.css", "./modell.js", "./speicher.js", "./verlauf.js", "./app.js",
  "./manifest.webmanifest", "./icons/strom-180.png", "./icons/strom-192.png", "./icons/strom-512.png",
].map(path => new URL(path, root).href);

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    shell.map(url => new Request(url, { cache: "reload" })),
  )).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim().then(() => caches.keys()).then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)),
  )));
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  if (!shell.includes(url.href)) return;
  const path = event.request.mode === "navigate" ? index : url.href;
  event.respondWith(caches.match(path, { cacheName })
    .then(response => response ?? fetch(event.request)));
});

/* GankStore service worker — cache aset statis, HTML selalu network-first.
   API Supabase (cross-origin) dan request non-GET tidak pernah di-cache,
   jadi data pesanan/stok selalu segar.
   ATURAN CACHE: tiap kali js/app.js atau css/style.css berubah, naikkan
   ?v= di index.html DAN di CORE bawah ini — kalau tidak, HP yang sudah
   pasang PWA tetap pakai file lama dan fitur baru tidak jalan
   (kejadian 11 Nov 2026: slider tidak bergerak; 10 Des 2026: kartu
   Top Up tidak bisa diklik karena HP Tuan masih menjalankan topup.js
   lama dari cache). Karena itu JS/CSS kini NETWORK-FIRST (bukan
   cache-first): selalu ambil versi terbaru, cache hanya jadi cadangan
   saat offline. Tiap perubahan sw.js ini juga WAJIB naikkan CACHE
   di bawah supaya cache lama dibersihkan saat aktivasi. */
var CACHE = "gankstore-v8";
var CORE = [
  "/", "/index.html", "/manifest.json",
  "/css/style.css?v=11", "/css/hero.css",
  "/js/config.js?v=10", "/js/app.js?v=18", "/js/payments.js?v=9", "/js/topup.js?v=15", "/js/qrcode.js?v=7", "/js/support-chat.js?v=11",
  "/js/supabase-client.js?v=16", "/js/lamp.js",
  "/icon.png", "/logo.png", "/banner.png", "/qris.jpg",
  "/brand/gankstore-banner.png",
  "/brand/gankstore-banner-pb.jpg",
  "/brand/gankstore-banner-pb-rank.jpg",
  "/brand/gankstore-banner-pb-exp.jpg",
  "/brand/gankstore-banner-pb-murah.jpg",
  "/brand/topup-pb-hero.jpg",
  "/brand/topup-pb-bg.jpg",
  "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png"
];
self.addEventListener("install", function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(CORE); }).catch(function(){}));
  self.skipWaiting();
});
self.addEventListener("activate", function(e){
  e.waitUntil(caches.keys().then(function(keys){
    return Promise.all(keys.filter(function(k){ return k !== CACHE; }).map(function(k){ return caches.delete(k); }));
  }));
  self.clients.claim();
});
self.addEventListener("fetch", function(e){
  var url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/api/") === 0) return;
  e.respondWith(
    caches.match(e.request).then(function(cached){
      var network = fetch(e.request).then(function(res){
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put(e.request, copy); });
        }
        return res;
      }).catch(function(){ return cached; });
      var isPage = e.request.mode === "navigate" || url.pathname === "/" || url.pathname.slice(-5) === ".html";
      if (isPage) return network;
      /* JS/CSS: network-first — file lama dari cache tidak boleh
         menahan perbaikan (bug kartu Top Up 10 Des 2026). Gambar tetap
         cache-first supaya cepat. */
      var isCode = /\.(js|css)$/.test(url.pathname);
      if (isCode) return network.catch(function(){ return cached; });
      return cached || network;
    })
  );
});

/* Web Push (12 Nov 2026): Edge Function send-push mengirim pesan ke
   perangkat admin yang berlangganan. Handler ini yang menampilkan
   notifikasi di HP walau aplikasi tidak dibuka, dan membukakan halaman
   admin yang benar saat notifikasi diketuk. */
self.addEventListener("push", function (e) {
  var data = {};
  try { if (e.data) data = e.data.json(); } catch (err) { data = {}; }
  var title = data.title || "GankStore";
  var body = data.body || "";
  var url = data.url || "/#/admin/chat";
  e.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: url },
      tag: "gankstore-admin",
      renotify: true
    })
  );
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || "/#/admin/chat";
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].url.indexOf(self.location.origin) === 0) {
          list[i].focus();
          list[i].navigate(url);
          return;
        }
      }
      return clients.openWindow(url);
    })
  );
});

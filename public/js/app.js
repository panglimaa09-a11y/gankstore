      "use strict";
      var GAMES=window.GS_CONFIG.GAMES;
      var state={products:[],filterGame:"Semua",query:"",sort:"baru",status:"semua",photoData:"",seq:0,unitSeq:0,page:1};
      var grid=document.getElementById("grid"), homeGrid=document.getElementById("homeGrid"), emptyState=document.getElementById("emptyState"), emptyTitle=document.getElementById("emptyTitle"), emptyText=document.getElementById("emptyText"), catalogCount=document.getElementById("catalogCount"), chipsBox=document.getElementById("gameChips"), toastEl=document.getElementById("toast");
      var toastTimer=null, currentDetail=null;
      /* ---------- mode server (Supabase) vs lokal ---------- */
      /* Backend GankStore adalah Supabase (project baru khusus GankStore).
         Stok/pesanan/akun tersimpan di Postgres Supabase. Kalau Supabase
         tidak terjangkau, semua fungsi lama (localStorage + memori) tetap
         jalan (mode lokal). Tidak ada lagi backend Python. */
      var Server={enabled:false,token:null,user:null,payments:{configured:false,is_production:false,client_key:null}};
      /* ---------- profil + saklar toko (Pengaturan Toko, 12 Nov 2026) -----
         Dibaca dari tabel settings Supabase saat boot (initServer), disimpan
         di window.GS_STORE supaya file JS lain (payments.js, topup.js) ikut
         bisa pakai. Nilai default = kondisi toko hari ini bila settings
         belum ada / Supabase tidak terjangkau. */
      window.GS_STORE = window.GS_STORE || { feeRate: 0.10, closed: false, announcement: "", name: "GankStore", tagline: "", whatsapp: "6289681992892", email: "panglimaa09@gmail.com", telegram: "" };
      function storeFeeRate(){ var s = window.GS_STORE || {}; var r = (typeof s.feeRate === "number") ? s.feeRate : Number(window.GS_CONFIG.ADMIN_FEE_RATE || 0.10); if (isNaN(r) || r < 0) r = 0.10; if (r > 0.50) r = 0.50; return r; }
      function feePct(){ return Math.round(storeFeeRate() * 100) + "%"; }
      function storeWaNumber(){ var s = window.GS_STORE || {}; var w = String(s.whatsapp || "6289681992892").replace(/\D/g, ""); return w || "6289681992892"; }
      function storeWaLink(text){ return "https://wa.me/" + storeWaNumber() + (text ? "?text=" + encodeURIComponent(text) : ""); }
      function storeWaDisplay(){ var w = storeWaNumber().replace(/^62/, "0"); return w.replace(/(\d{4})(?=\d)/g, "$1 ").trim(); }
      function applyStoreSettings(s){
        s = s || {};
        var st = window.GS_STORE || {};
        st.name = String(s.store_name || "GankStore").slice(0, 60) || "GankStore";
        st.tagline = String(s.store_tagline || "");
        st.whatsapp = String(s.store_whatsapp || "6289681992892").replace(/\D/g, "") || "6289681992892";
        st.email = String(s.store_email || "panglimaa09@gmail.com");
        st.telegram = String(s.store_telegram || "").replace(/^@/, "");
        var fr = parseFloat(s.admin_fee_rate);
        st.feeRate = (isNaN(fr) ? 0.10 : Math.min(0.50, Math.max(0, fr)));
        st.closed = String(s.store_closed || "false") === "true";
        st.announcement = String(s.announcement || "");
        window.GS_STORE = st;
        applyStoreProfile();
        try { if (typeof renderTicker === "function") renderTicker(); } catch (e) {}
      }
      function applyStoreProfile(){
        var st = window.GS_STORE || {};
        try { document.title = (st.name || "GankStore") + " - Toko Akun Point Blank"; } catch (e) {}
        document.querySelectorAll("[data-wa]").forEach(function(a){ try { a.href = storeWaLink("Halo GankStore"); } catch (e) {} });
        document.querySelectorAll("[data-wa-num]").forEach(function(a){ try { a.href = storeWaLink("Halo GankStore"); a.textContent = storeWaDisplay(); } catch (e) {} });
        document.querySelectorAll("[data-store-email]").forEach(function(el){ try { el.textContent = st.email || ""; if (el.tagName === "A") el.href = "mailto:" + (st.email || ""); } catch (e) {} });
        document.querySelectorAll("[data-store-telegram]").forEach(function(el){ try { if (st.telegram) el.textContent = "Telegram: @" + st.telegram; } catch (e) {} });
      }
function apiToken(){ try { return (window.Supa && Supa.getAccessToken()) || localStorage.getItem("gankstore_token"); } catch (e) { return window.Supa ? Supa.getAccessToken() : null; } }
function setToken(t){ try { if (t) localStorage.setItem("gankstore_token", t); else localStorage.removeItem("gankstore_token"); } catch (e) {} }

/* ---------- api(): REST lama -> Supabase ----------
   Bentuk kembalian dipertahankan sama seperti backend FastAPI lama
   (snake_case, invoice_no, buyer_email, cred_user, ...) supaya
   mapper & pemanggil di app.js/topup.js/payments.js tidak berubah.
   Error dilempar sebagai Error(message); pesan RPC Postgres berisi
   kode singkat (mis. 'forbidden', 'topup_maintenance',
   'already_revealed', 'product_not_available'). */
function api(path, opts){
  /* Supa.* bisa throw sinkron bila klien belum ada (CDN gagal dimuat).
     Semua pemanggil memakai .catch() — kembalikan rejected promise,
     jangan throw sinkron. */
  try { return apiImpl(path, opts); }
  catch (e) { return Promise.reject(e); }
}
function apiImpl(path, opts){
  opts = opts || {};
  var method = opts.method || "GET";
  var body = opts.body || null;
  var qi = path.indexOf("?");
  var base = qi >= 0 ? path.slice(0, qi) : path;
  var query = qi >= 0 ? path.slice(qi + 1) : "";
  function qparam(name){
    var m = query.match(new RegExp("(?:^|&)" + name + "=([^&]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  }
  function seg(i){ var p = base.split("/"); return p[i] || ""; }
  function isAdmin(){ return !!(typeof Server !== "undefined" && Server.user && Server.user.is_admin); }

  /* --- health & config --- */
  if (base === "/api/health" && method === "GET") return Supa.getHealth();
  if (base === "/api/payments/config" && method === "GET") return Supa.getPaymentsConfig();
  if (base === "/api/topup/games" && method === "GET") return Promise.resolve(window.GS_CONFIG.TOPUP_GAMES || []);
  if (base === "/api/stats" && method === "GET") return Supa.getStats();

  /* --- produk (listing; stok = stock_units) --- */
  if (base === "/api/products" && method === "GET") return Supa.listProducts(isAdmin());
  if (base === "/api/products" && method === "POST") return Supa.createProduct(body);
  if (seg(1) === "api" && seg(2) === "products" && seg(4) === "relist" && method === "POST") return Supa.relistProduct(Number(seg(3)));
  if (seg(1) === "api" && seg(2) === "products" && seg(3) && method === "DELETE") return Supa.deleteProduct(Number(seg(3)));
  /* --- unit stok --- */
  if (base === "/api/stock-units" && method === "GET") return Supa.listStockUnits(null);
  if (seg(1) === "api" && seg(2) === "products" && seg(4) === "stock" && method === "GET") return Supa.listStockUnits(Number(seg(3)));
  if (seg(1) === "api" && seg(2) === "products" && seg(4) === "stock" && method === "POST") return Supa.addStockUnits(Number(seg(3)), body.units || []);
  if (seg(1) === "api" && seg(2) === "stock-units" && seg(3) && method === "DELETE") return Supa.deleteStockUnit(Number(seg(3)));

  /* --- pesanan --- */
  if (base === "/api/orders" && method === "GET") return Supa.listOrders(qparam("kind") || null);
  if (base === "/api/orders" && method === "POST") return Supa.createAccountOrder(body.product_id);
  if (seg(1) === "api" && seg(2) === "orders" && seg(4) === "confirm" && method === "POST") return Supa.confirmOrder(decodeURIComponent(seg(3)));
  if (seg(1) === "api" && seg(2) === "topup" && seg(3) === "orders" && seg(5) === "confirm" && method === "POST") return Supa.confirmTopupOrder(decodeURIComponent(seg(4)));
  if (seg(1) === "api" && seg(2) === "orders" && seg(4) === "cancel" && method === "POST") return Supa.cancelOrder(decodeURIComponent(seg(3)));
  if (seg(1) === "api" && seg(2) === "orders" && seg(4) === "proof" && method === "POST") return Supa.submitProof(decodeURIComponent(seg(3)), body.proof_image);
  if (seg(1) === "api" && seg(2) === "orders" && seg(4) === "credentials" && method === "GET") return Supa.revealCredentials(decodeURIComponent(seg(3)));

  /* --- top up --- */
  if (base === "/api/topup/packages" && method === "GET") return Supa.listPackages(qparam("game") || null);
  if (base === "/api/topup/packages" && method === "POST") return Supa.savePackage(body, null);
  if (seg(1) === "api" && seg(2) === "topup" && seg(3) === "packages" && seg(4) && method === "PUT") return Supa.savePackage(body, Number(seg(4)));
  if (seg(1) === "api" && seg(2) === "topup" && seg(3) === "packages" && seg(4) && method === "DELETE") return Supa.deletePackage(Number(seg(4)));
  if (base === "/api/topup/orders" && method === "POST") return Supa.createTopupOrder(body.package_id, body.user_id, body.server_id || "");

  /* --- aktivitas & support --- */
  if (base === "/api/activity" && method === "GET") return Supa.listActivity();
  if (base === "/api/support" && method === "POST") return Supa.sendSupport(body);
  if (base === "/api/support" && method === "GET") return Supa.listSupport();
  if (seg(1) === "api" && seg(2) === "support" && seg(4) === "replied" && method === "POST") return Supa.markSupportReplied(seg(3));

  /* --- live chat tanpa AI (buyer <-> admin) --- */
  if (base === "/api/live-chats" && method === "GET") return Supa.listChats();
  if (base === "/api/live-chats" && method === "POST") return Supa.createChat(body.id);
  if (seg(1) === "api" && seg(2) === "live-chats" && seg(4) === "messages" && method === "GET") return Supa.listChatMessages(decodeURIComponent(seg(3)));
  if (seg(1) === "api" && seg(2) === "live-chats" && seg(4) === "messages" && method === "POST") return Supa.sendChatMessage(decodeURIComponent(seg(3)), body.sender, body.text);
  if (seg(1) === "api" && seg(2) === "live-chats" && seg(4) === "status" && method === "POST") return Supa.setChatStatus(decodeURIComponent(seg(3)), body.status);

  /* --- langganan Web Push perangkat admin --- */
  if (base === "/api/push-subscriptions" && method === "GET") return Supa.listPushSubscriptions();
  if (base === "/api/push-subscriptions" && method === "POST") return Supa.savePushSubscription(body);
  if (base === "/api/push-subscriptions" && method === "DELETE") return Supa.deletePushSubscription(body.endpoint);

  /* --- auth --- */
  if (base === "/api/auth/register" && method === "POST") {
    return Supa.register(body.name, body.email, body.password).then(function(r){
      if (r.needsConfirmation) throw new Error("needs_confirmation");
      return r;
    });
  }
  if (base === "/api/auth/login" && method === "POST") return Supa.login(body.email, body.password);
  if (base === "/api/auth/google" && method === "POST") return Promise.reject(new Error("Gunakan tombol Google."));
  if (base === "/api/auth/logout" && method === "POST") return Supa.signOut();
  if (base === "/api/auth/me" && method === "GET") return Supa.me();

  /* --- Midtrans --- */
  if (base === "/api/payments/snap-token" && method === "POST") return Supa.requestSnapToken(body.invoice_no);

  return Promise.reject(new Error("HTTP 404"));
}
      function serverProductToLocal(p){return{id:p.id,game:p.game,title:p.title,rank:p.rank||"",level:p.level||"",server:p.server||"",price:p.price,specs:p.specs||[],desc:p.desc||"",photo:p.photo||"",sold:p.status==="terjual",status:p.status,stockAvailable:Number(p.stock_available||0),stockDipesan:Number(p.stock_dipesan||0),stockTerjual:Number(p.stock_terjual||0),stockTotal:Number(p.stock_total||0),units:[]};}
      function serverOrderToLocal(o){return{id:o.product_id||o.package_id,kind:o.kind||"akun",invoiceNo:o.invoice_no,title:o.title,price:o.price,fee:o.fee,total:o.total,photo:o.photo||"",game:o.game,rank:o.rank||"",time:(o.created_at||"").slice(11,19),status:o.status,buyerName:o.buyer_name||"",buyerEmail:o.buyer_email||"",userId:o.user_id_game||"",serverId:o.server_id||"",packageName:o.package_name||"",amount:o.amount||"",currency:o.currency||"",credPending:!!o.cred_pending,credRevealed:!!o.cred_revealed,credUser:"",credPass:"",proofImage:o.proof_image||"",proofAt:o.proof_at||""};}
      function serverPackageToLocal(p){return{id:p.id,game:p.game,name:p.name,amount:p.amount,currency:p.currency,price:p.price};}
      /* Unit stok admin: tempel ke produk (dikelompokkan per product_id).
         Dipakai halaman Daftar Stok. Non-admin tidak pernah memuat unit. */
      function attachUnits(units){
        var map={};
        (units||[]).forEach(function(u){
          var k=u.product_id;if(!map[k])map[k]=[];
          map[k].push({id:u.id,username:u.cred_user||"",password:u.cred_pass||"",status:u.status,invoiceNo:u.order_invoice||""});
        });
        state.products.forEach(function(p){p.units=map[p.id]||[];});
      }
      function loadUnitsForAdmin(){
        if(!Server.enabled||!isAdminUser())return Promise.resolve();
        return api("/api/stock-units").then(function(units){attachUnits(units||[]);}).catch(function(){});
      }
      function refreshServerData(){
        if(!Server.enabled)return Promise.resolve();
        return Promise.all([api("/api/products").catch(function(){return[];}),api("/api/orders").catch(function(){return[];}),api("/api/topup/packages").catch(function(){return[];})]).then(function(res){
          state.products=(res[0]||[]).map(serverProductToLocal);
          state.seq=(res[0]||[]).reduce(function(m,p){return Math.max(m,p.id||0);},0);
          analytics.orders=(res[1]||[]).map(serverOrderToLocal);
          if(window.TopUp&&TopUp.setPackages)TopUp.setPackages((res[2]||[]).map(serverPackageToLocal));
          return loadUnitsForAdmin().then(function(){render();});
        }).catch(function(){});
      }
function healthOnce(){
  var timeout = new Promise(function(_, reject){
    setTimeout(function(){ reject(new Error("timeout")); }, 5000);
  });
  /* Supa.getHealth() bisa throw SINKRON bila klien Supabase belum ada
     (CDN gagal dimuat) — tanpa try/catch ini, initServer() ikut throw
     sinkron dan rantai boot putus (mode lokal tidak tercapai). */
  var probe;
  try { probe = Supa.getHealth(); }
  catch (e) { probe = Promise.reject(e); }
  return Promise.race([probe, timeout]);
}

/* ---------- updateTopupMaintUI: semua tulisan "maintenance" yang
   sifatnya STATIS di HTML (badge sidebar, badge banner, kalimat di
   halaman Top Up & Cara Beli) harus ikut flag database — kalau tidak,
   tulisannya tetap tampil walau Top Up sudah aktif (bug yang Tuan
   laporkan 10 Des 2026, screenshot halaman Top Up). ---------- */
window.updateTopupMaintUI = function(isMaint){
  try {
    document.querySelectorAll(".nav-maint, .banner-maint").forEach(function(el){
      el.style.display = isMaint ? "" : "none";
    });
    var d = document.getElementById("topupPageDesc");
    if (d) d.textContent = isMaint
      ? "Top up diamond, UC, dan mata uang game lainnya. Saat ini sedang maintenance — kembali lagi nanti."
      : "Top up diamond, UC, dan mata uang game lainnya. Pilih game, pilih paket, bayar via QRIS — diproses manual setelah lunas.";
    var c = document.getElementById("caraBeliTopupNote");
    if (c) c.innerHTML = isMaint
      ? "<strong>Saat ini Top Up sedang maintenance</strong> — order top up belum bisa dibuat. Akun Point Blank tetap bisa dibeli seperti biasa."
      : "<strong>Top Up sudah aktif</strong> — order top up bisa dibuat. Akun Point Blank tetap bisa dibeli seperti biasa.";
  } catch (e) {}
};

/* ---------- initServer: sama seperti lama, tapi flag Top Up dibaca
   dari settings Supabase (bukan config.js saja). ---------- */
function initServer(attempt){
  attempt = attempt || 1;
  return healthOnce().then(function(health){
    Server.enabled = true;
    if (health && typeof health.topup_maintenance === "boolean") {
      window.GS_CONFIG.TOPUP_MAINTENANCE = health.topup_maintenance;
      if (window.updateTopupMaintUI) window.updateTopupMaintUI(health.topup_maintenance);
    }
    try { if (window.Supa && Supa.getSettings) Supa.getSettings().then(function(s){ applyStoreSettings(s || {}); }).catch(function(){}); } catch (e) {}
    return Promise.all([
      api("/api/products").catch(function(){ return []; }),
      api("/api/orders").catch(function(){ return []; }),
      api("/api/topup/packages").catch(function(){ return []; }),
      api("/api/activity").catch(function(){ return []; }),
      api("/api/auth/me").catch(function(){ return null; }),
      api("/api/payments/config").catch(function(){ return null; })
    ]).then(function(res){
      state.products = (res[0] || []).map(serverProductToLocal);
      state.seq = (res[0] || []).reduce(function(m, p){ return Math.max(m, p.id || 0); }, 0);
      analytics.orders = (res[1] || []).map(serverOrderToLocal);
      analytics.invoiceSeq = analytics.orders.length;
      if (window.TopUp && TopUp.setPackages) TopUp.setPackages((res[2] || []).map(serverPackageToLocal));
      var acts = res[3] || [];
      if (acts.length) { analytics.activity = acts.map(function(a){ return { time: a.time, tag: a.tag, text: a.text }; }); }
      if (res[4] && res[4].email) { Server.user = { name: res[4].name, email: res[4].email, is_admin: !!res[4].is_admin, is_topup_provider: !!res[4].is_topup_provider }; }
      if (res[5]) { Server.payments = res[5]; }
      if (Server.user && Server.user.is_admin) {
        return loadUnitsForAdmin();
      }
    });
  }).catch(function(){
    if (attempt < 3) { return new Promise(function(res){ setTimeout(res, 1000); }).then(function(){ return initServer(attempt + 1); }); }
    Server.enabled = false;
  });
}
      function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
      function formatIDR(n){return "Rp"+Number(n||0).toLocaleString("id-ID");}
      function showToast(msg){toastEl.textContent=msg;toastEl.classList.add("show");if(toastTimer)clearTimeout(toastTimer);toastTimer=setTimeout(function(){toastEl.classList.remove("show");},2600);}

      /* ---------- notifikasi pesanan baru — admin saja ----------
         Tab yang sedang dibuka admin mengecek pesanan tiap 20 detik.
         Pesanan "dipesan" yang belum pernah dilihat memunculkan banner
         + toast + bunyi, dan lencana jumlah di menu Daftar Stok.
         Hanya jalan kalau tab toko ini sedang dibuka — kalau tab
         tertutup, tidak ada notifikasi (butuh bot Telegram/push). */
      var orderWatcherStarted=false;
      function getSeenInvoices(){try{return JSON.parse(localStorage.getItem("gs_seen_invoices")||"[]");}catch(e){return[];}}
      function setSeenInvoices(list){try{localStorage.setItem("gs_seen_invoices",JSON.stringify(list.slice(-50)));}catch(e){}}
      function markInvoicesSeen(list){
        var seen=getSeenInvoices();
        list.forEach(function(o){if(seen.indexOf(o.invoiceNo)<0)seen.push(o.invoiceNo);});
        setSeenInvoices(seen);
        var el=document.getElementById("orderAlert");if(el)el.hidden=true;
      }
      function beepNewOrder(){        try{
          var AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
          var ctx=beepNewOrder._ctx||(beepNewOrder._ctx=new AC());
          if(ctx.state==="suspended")ctx.resume();
          [880,1175].forEach(function(freq,i){
            var t=ctx.currentTime+i*0.22;
            var o=ctx.createOscillator(),g=ctx.createGain();
            o.type="sine";o.frequency.value=freq;
            g.gain.setValueAtTime(0.0001,t);
            g.gain.exponentialRampToValueAtTime(0.09,t+0.02);
            g.gain.exponentialRampToValueAtTime(0.0001,t+0.18);
            o.connect(g);g.connect(ctx.destination);
            o.start(t);o.stop(t+0.2);
          });
        }catch(e){}
      }
      function getSeenProofs(){try{return JSON.parse(localStorage.getItem("gs_seen_proofs")||"[]");}catch(e){return[];}}
      /* ---------- PWA: install + service worker ---------- */
      var pwaDeferredPrompt = null;
      function pwaIsStandalone(){
        return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone;
      }
      function pwaIsIos(){
        return /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !window.MSStream;
      }
      function initPwa(){
        var btn = document.getElementById("installPwaBtn");
        if ("serviceWorker" in navigator) {
          navigator.serviceWorker.register("/sw.js").catch(function(){});
        }
        if (pwaIsStandalone()) { if (btn) btn.hidden = true; return; }
        /* Tombol SELALU tampil (bukan cuma saat beforeinstallprompt):
           event itu tidak bisa diandalkan — di banyak browser/sesi dia
           tidak pernah fire (sudah ditolak sebelumnya, engagement rendah,
           atau WebView), dan tombol yang tersembunyi = fitur yang tidak
           ada. Klik tanpa prompt native = toast petunjuk install manual. */
        if (btn) btn.hidden = false;
        window.addEventListener("beforeinstallprompt", function(e){
          e.preventDefault();
          pwaDeferredPrompt = e;
          if (btn) btn.hidden = false;
        });
        window.addEventListener("appinstalled", function(){
          pwaDeferredPrompt = null;
          if (btn) btn.hidden = true;
          showToast("GankStore terinstal — buka dari layar utama HP.");
        });
        if (pwaIsIos() && btn) btn.hidden = false;
        if (btn) btn.addEventListener("click", function(){
          if (pwaDeferredPrompt) {
            pwaDeferredPrompt.prompt();
            pwaDeferredPrompt.userChoice.then(function(choice){
              if (choice && choice.outcome === "accepted" && btn) btn.hidden = true;
              pwaDeferredPrompt = null;
            }).catch(function(){});
            return;
          }
          if (pwaIsIos()) {
            showToast("Di iPhone: ketuk Bagikan lalu 'Tambah ke Layar Utama'.");
            return;
          }
          showToast("Buka menu browser (⋮) lalu pilih 'Install aplikasi' / 'Tambah ke layar utama'.");
        });
      }
      var bannerSliderStarted = false;
      function initBannerSlider(){
        if (bannerSliderStarted) return;
        bannerSliderStarted = true;
        var slider = document.getElementById("bannerSlider");
        if (!slider) return;
        var slides = Array.prototype.slice.call(slider.querySelectorAll(".banner-slide"));
        var dots = Array.prototype.slice.call(slider.querySelectorAll(".banner-dot"));
        if (slides.length < 2) return;
        var cur = 0, timer = null;
        function show(i){
          cur = ((i % slides.length) + slides.length) % slides.length;
          slides.forEach(function(s, j){ s.classList.toggle("is-active", j === cur); });
          dots.forEach(function(d, j){ d.classList.toggle("is-active", j === cur); });
        }
        function stop(){ if (timer) { clearInterval(timer); timer = null; } }
        function start(){ stop(); timer = setInterval(function(){ show(cur + 1); }, 2000); }
        dots.forEach(function(d, j){ d.addEventListener("click", function(){ show(j); start(); }); });
        slider.addEventListener("pointerdown", stop);
        slider.addEventListener("pointerup", start);
        slider.addEventListener("pointercancel", start);
        slider.addEventListener("pointerleave", start);
        // Jaring pengaman: scroll apa pun memastikan timer hidup lagi,
        // seandainya pointercancel tidak sampai di perangkat tertentu.
        window.addEventListener("scroll", start, { passive: true });
        document.addEventListener("visibilitychange", function(){ document.hidden ? stop() : start(); });
        start();
      }
      function setSeenProofs(list){try{localStorage.setItem("gs_seen_proofs",JSON.stringify(list.slice(-50)));}catch(e){}}
      function markProofsSeen(list){
        var seen=getSeenProofs();
        list.forEach(function(o){if(seen.indexOf(o.invoiceNo)<0)seen.push(o.invoiceNo);});
        setSeenProofs(seen);
      }
      function showOrderAlert(unseen, isProof){
        var el=document.getElementById("orderAlert");if(!el)return;
        var latest=unseen[0];
        el.innerHTML='<b>'+(isProof?"Bukti pembayaran diterima: ":"Pesanan baru: ")+esc(latest.title)+' — '+formatIDR(latest.total)+'</b>'+
          '<span>'+(unseen.length>1?unseen.length+' pesanan menunggu konfirmasi · ':'')+'Invoice '+esc(latest.invoiceNo)+' · '+esc(latest.buyerName||latest.buyerEmail||'pembeli')+'</span>'+
          '<a class="order-alert-btn" href="#/admin/stok">Lihat Pesanan</a>'+
          '<button class="order-alert-x" type="button" aria-label="Tutup notifikasi">✕</button>';
        el.hidden=false;
        var done=function(){markInvoicesSeen(unseen);if(isProof)markProofsSeen(unseen);};
        var x=el.querySelector(".order-alert-x");
        if(x)x.addEventListener("click",done);
        var btn=el.querySelector(".order-alert-btn");
        if(btn)btn.addEventListener("click",done);
      }
      function updateOrdersBadge(unpaidCount){
        var b=document.getElementById("ordersBadge");if(!b)return;
        if(unpaidCount>0){b.textContent=unpaidCount;b.hidden=false;}
        else{b.hidden=true;}
      }
      function checkNewOrders(){
        if(!Server.enabled||!isAdmin())return;
        api("/api/orders").catch(function(){return[];}).then(function(rows){
          if(!rows||!rows.length){updateOrdersBadge(0);return;}
          var list=rows.map(serverOrderToLocal);
          var unpaid=list.filter(function(o){return o.status==="dipesan";});
          updateOrdersBadge(unpaid.length);
          var seen=getSeenInvoices();
          var unseen=unpaid.filter(function(o){return seen.indexOf(o.invoiceNo)<0;});
          var seenProofs=getSeenProofs();
          var newProofs=unpaid.filter(function(o){return o.proofImage&&seenProofs.indexOf(o.invoiceNo)<0;});
          if(newProofs.length){
            showOrderAlert(newProofs,true);
            showToast("Bukti pembayaran diterima: "+newProofs[0].title+" — "+formatIDR(newProofs[0].total));
            beepNewOrder();
          }else if(unseen.length){
            showOrderAlert(unseen,false);
            showToast("Pesanan baru: "+unseen[0].title+" — "+formatIDR(unseen[0].total));
            beepNewOrder();
          }
        }).catch(function(){});
      }
      function startOrderWatcher(){
        if(orderWatcherStarted||!Server.enabled||!isAdmin())return;
        orderWatcherStarted=true;
        checkNewOrders();
        setInterval(checkNewOrders,20000);
      }

      /* ---------- statistik, live tracking, pesanan otomatis ---------- */
      var analytics={pageViews:0,detailViews:0,buyClicks:0,activity:[],orders:[],lastRoute:"",lastRouteAt:0,invoiceSeq:0};
      function timeStr(d){return (d||new Date()).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit",second:"2-digit"});}
      /* ---------- stok unit (model baru 6 Nov 2026) ----------
         products = LISTING; 1 listing punya banyak unit stok.
         pStatus diturunkan dari jumlah unit bila tersedia:
           tersedia > 0            -> 'tersedia' (masih bisa dibeli)
           0 tersedia, dipesan > 0 -> 'dipesan'
           0 tersedia/dipesan, terjual > 0 -> 'terjual'
           0 unit sama sekali      -> 'habis' */
      function stockCounts(p){return{av:Number(p.stockAvailable||0),di:Number(p.stockDipesan||0),te:Number(p.stockTerjual||0),total:Number(p.stockTotal||0)};}
      function sumStock(kind){return state.products.reduce(function(s,p){var c=stockCounts(p);return s+(kind==="av"?c.av:kind==="di"?c.di:kind==="te"?c.te:c.total);},0);}
      function pStatus(p){
        if(p.stockTotal!=null){
          var c=stockCounts(p);
          if(c.av>0)return"tersedia";
          if(c.di>0)return"dipesan";
          if(c.total>0)return"terjual";
          return"habis";
        }
        return p.status||(p.sold?"terjual":"tersedia");
      }
      /* Mode lokal: hitung ulang jumlah + status dari p.units. */
      function syncLocalStock(p){
        var u=p.units||[];
        p.stockTotal=u.length;
        p.stockAvailable=u.filter(function(x){return x.status==="tersedia";}).length;
        p.stockDipesan=u.filter(function(x){return x.status==="dipesan";}).length;
        p.stockTerjual=u.filter(function(x){return x.status==="terjual";}).length;
        p.status=pStatus(p);
        p.sold=(p.status==="terjual");
      }
      function setStatus(p,st){p.status=st;p.sold=(st==="terjual");}
      function countBy(st){return state.products.filter(function(p){return pStatus(p)===st;}).length;}
      /* Pendapatan akun = dari ORDER terjual (1 order = 1 unit), bukan
         dari status listing — listing yang masih tersedia pun bisa
         sudah menjual beberapa unit. */
      function totalRevenue(){var a=analytics.orders.filter(function(o){return o.kind==="akun"&&o.status==="terjual";}).reduce(function(s,o){return s+Number(o.price||0);},0);var b=analytics.orders.filter(function(o){return o.kind==="topup"&&o.status==="terjual";}).reduce(function(s,o){return s+Number(o.price||0);},0);return a+b;}
      function logActivity(tag,text){
        analytics.activity.unshift({time:timeStr(),tag:tag,text:text});
        if(analytics.activity.length>40)analytics.activity.length=40;
        renderFeed();renderTicker();
      }
      function renderFeed(){
        var box=document.getElementById("activityFeed");if(!box)return;
        if(!analytics.activity.length){box.innerHTML='<li><span class="feed-time">—</span><span>Belum ada aktivitas.</span></li>';return;}
        var tagLabel={kunjung:"Kunjungan",lihat:"Lihat",beli:"Klik Beli",pesan:"Dipesan",lunas:"Terjual",stok:"Stok",batal:"Batal"};
        box.innerHTML=analytics.activity.map(function(a){
          var cls=a.tag==="lunas"?"sale":(a.tag==="beli"||a.tag==="pesan")?"buy":"";
          return '<li><span class="feed-time">'+a.time+'</span><span class="feed-tag '+cls+'">'+(tagLabel[a.tag]||"Info")+'</span><span>'+esc(a.text)+"</span></li>";
        }).join("");
      }
      function tickerText(){
        var parts=[];
        analytics.orders.slice(0,3).forEach(function(o){
          parts.push(o.status==="terjual"?("<b>TERJUAL:</b> "+esc(o.title)+" — "+formatIDR(o.price)):("<b>DIPESAN:</b> "+esc(o.title)+" — "+formatIDR(o.price)));
        });
        parts.push("Stok tersedia: <b>"+sumStock("av")+" akun</b>");
        if(sumStock("te")>0)parts.push("Terjual: <b>"+sumStock("te")+" akun</b>");
        if(totalRevenue()>0)parts.push("Total penjualan: <b>"+formatIDR(totalRevenue())+"</b>");
        return parts.join(" &nbsp;◆&nbsp; ");
      }
      function renderTicker(){
        var bar=document.querySelector(".livebar");if(!bar)return;
        var t=document.getElementById("tickerTrack");if(!t)return;
        /* Ticker SELALU tampil. Saat stok/pesanan/penjualan masih kosong,
           tampilkan teks bermakna tanpa angka palsu — jangan deretan nol. */
        var empty=!analytics.orders.length&&!state.products.length&&totalRevenue()===0;
        var st = window.GS_STORE || {};
        if (st.closed) { t.innerHTML="<span><b>Toko tutup sementara.</b> Pembelian dijeda."+(st.announcement?" &nbsp;◆&nbsp; "+esc(st.announcement):"")+"</span>"; return; }
        if (st.announcement) { t.innerHTML="<span>"+esc(st.announcement)+" &nbsp;◆&nbsp; "+(empty?"Toko buka — akun Point Blank siap main":tickerText())+"</span>"; return; }
        t.innerHTML=empty?"<span>Toko buka — akun Point Blank siap main &nbsp;◆&nbsp; Pembayaran via QRIS manual &nbsp;◆&nbsp; Butuh bantuan? Hubungi Support</span>":"<span>"+tickerText()+"</span>";
      }
      function showEventPopup(p,kind){
        var box=document.getElementById("salePopups");if(!box)return;
        while(box.children.length>=2)box.removeChild(box.firstChild);
        var el=document.createElement("div");el.className="sale-popup";
        var isSale=kind==="lunas";
        el.innerHTML='<div class="sp-thumb">'+(p.photo?'<img src="'+p.photo+'" alt="" />':'<img src="icon.png" alt="GankStore" />')+'</div><div class="sp-body"><div class="sp-tag">'+(isSale?"Baru saja terjual":"Baru saja dipesan")+'</div><div class="sp-title">'+esc(p.title)+'</div><div class="sp-meta">'+formatIDR(p.price)+" · "+timeStr()+"</div></div><button class=\"sp-close\" type=\"button\" aria-label=\"Tutup pop-up\">×</button>";
        box.appendChild(el);
        var kill=function(){el.classList.add("hide");setTimeout(function(){if(el.parentNode)el.parentNode.removeChild(el);},320);};
        el.querySelector(".sp-close").addEventListener("click",kill);
        setTimeout(kill,6000);
      }
      function adminFee(price){return Math.round(Number(price||0)*storeFeeRate());}
      function makeInvoiceNo(){analytics.invoiceSeq++;var d=new Date();function p2(n){return (n<10?"0":"")+n;}return "INV-"+d.getFullYear()+p2(d.getMonth()+1)+p2(d.getDate())+"-"+p2(d.getHours())+p2(d.getMinutes())+p2(d.getSeconds())+"-"+analytics.invoiceSeq;}
      function findOrder(inv){for(var i=0;i<analytics.orders.length;i++){if(analytics.orders[i].invoiceNo===inv)return analytics.orders[i];}return null;}
      function trackBuy(p){
        /* Beli = klaim 1 unit stok yang tersedia. Listing tetap bisa
           dibeli selama sisa unit > 0 (server mengklaim atomik). */
        if (window.GS_STORE && window.GS_STORE.closed) { showToast("Toko sedang tutup sementara. Pembelian dijeda."); return Promise.resolve(null); }
        if(stockCounts(p).av<=0)return Promise.resolve(null);
        if(Server.enabled){
          return api("/api/orders",{method:"POST",body:{product_id:p.id}}).then(function(o){
            if(!o)return null;
            var order=serverOrderToLocal(o);
            analytics.buyClicks++;
            p.stockAvailable=Math.max(0,p.stockAvailable-1);p.stockDipesan++;
            p.status=pStatus(p);p.sold=(p.status==="terjual");
            analytics.orders.unshift(order);
            /* Tandai unit yang diklaim server di memori lokal juga:
               server mengklaim unit 'tersedia' dengan id terkecil —
               sama seperti urutan lokal (listStockUnits order id asc).
               Tanpa ini chip unit di Daftar Stok ketinggalan 'Tersedia'
               padahal hitungan stok sudah berkurang. */
            var claimed=false;
            (p.units||[]).forEach(function(u){if(!claimed&&u.status==="tersedia"){u.status="dipesan";u.invoiceNo=order.invoiceNo;claimed=true;}});
            logActivity("pesan",'Akun "'+p.title+'" dipesan — invoice '+order.invoiceNo+" terbit ("+formatIDR(order.total)+" termasuk biaya admin "+formatIDR(order.fee)+"). Menunggu pembayaran via QRIS manual.");
            showEventPopup(p,"pesan");
            showToast('Pesanan dibuat! Invoice '+order.invoiceNo+" — 1 unit stok otomatis ditandai DIPESAN.");
            render();
            return order;
          }).catch(function(){showToast("Gagal membuat pesanan di server. Coba lagi.");return null;});
        }
        /* Mode lokal: klaim unit pertama yang tersedia di memori. */
        var unit=null;(p.units||[]).forEach(function(u){if(!unit&&u.status==="tersedia")unit=u;});
        if(!unit)return Promise.resolve(null);
        analytics.buyClicks++;
        unit.status="dipesan";
        var u=currentUser();
        var fee=adminFee(p.price);
        var order={id:p.id,invoiceNo:makeInvoiceNo(),title:p.title,price:p.price,fee:fee,total:Number(p.price||0)+fee,photo:p.photo,game:p.game,rank:p.rank||"",time:timeStr(),status:"dipesan",buyerName:u?u.name:"Pembeli",buyerEmail:u?u.email:"",credPending:false,credRevealed:false,credUser:"",credPass:""};
        unit.invoiceNo=order.invoiceNo;
        syncLocalStock(p);
        analytics.orders.unshift(order);
        logActivity("pesan",'Akun "'+p.title+'" dipesan — invoice '+order.invoiceNo+" terbit ("+formatIDR(order.total)+" termasuk biaya admin "+formatIDR(fee)+"). Menunggu pembayaran via QRIS manual.");
        showEventPopup(p,"pesan");
        showToast('Pesanan dibuat! Invoice '+order.invoiceNo+" — 1 unit stok otomatis ditandai DIPESAN.");
        render();
        return Promise.resolve(order);
      }
      function orderStatusLabel(o){return o.status==="terjual"?"Terjual · Lunas":o.status==="dibatalkan"?"Dibatalkan":"Dipesan · menunggu pembayaran";}
      function salesRowsHTML(){
        if(!analytics.orders.length)return '<p class="stock-empty">Belum ada pesanan atau penjualan.</p>';
        return analytics.orders.map(function(o){
          return '<div class="sales-row"><div class="sr-thumb">'+(o.photo?'<img src="'+o.photo+'" alt="" />':'<img src="icon.png" alt="GankStore" />')+'</div><div class="sr-body"><b>'+esc(o.title)+'</b><span>'+esc(o.invoiceNo)+" · "+orderStatusLabel(o)+" · "+o.time+'</span></div><div class="sr-price">'+formatIDR(o.total!=null?o.total:o.price)+"</div></div>";
        }).join("");
      }
      function renderMyOrders(){
        var box=document.getElementById("myOrders");if(!box)return;
        var myOrders=(Server.enabled&&currentUser())?analytics.orders.filter(function(o){return o.buyerEmail===currentUser().email;}):analytics.orders;
        if(!myOrders.length){box.innerHTML='<p class="stock-empty">Belum ada pesanan. Klik Beli Sekarang di akun yang kamu mau.</p>';return;}
        box.innerHTML=myOrders.map(function(o){
          return '<a class="order-row" href="#/invoice/'+esc(o.invoiceNo)+'"><div class="sr-thumb" style="width:52px;height:40px;border-radius:6px;flex:none;overflow:hidden;background:var(--hero-bg);display:flex;align-items:center;justify-content:center;color:#a3e635;font-family:\'Chakra Petch\',sans-serif;font-weight:700;font-size:12px">'+(o.photo?'<img src="'+o.photo+'" alt="" style="width:100%;height:100%;object-fit:cover" />':'<img src="icon.png" alt="GankStore" style="width:100%;height:100%;object-fit:cover" />')+'</div><div style="flex:1;min-width:0"><b style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:15px">'+esc(o.title)+'</b><span style="font-size:13px;color:var(--ink-faint);font-weight:600">'+esc(o.invoiceNo)+" · "+orderStatusLabel(o)+'</span></div><div class="sr-price" style="font-family:\'Chakra Petch\',sans-serif;font-weight:700;color:var(--accent-strong);flex:none">'+formatIDR(o.total!=null?o.total:o.price)+"</div></a>";
        }).join("");
      }
      /* ---------- bukti pembayaran (upload foto wajib sebelum kirim WA) ----------
         Pembeli memilih foto bukti di invoice -> dikompres di HP (maks 1024px,
         JPEG 0.72, ~100-200 KB) -> dikirim ke RPC submit_payment_proof ->
         tersimpan di orders.proof_image -> admin melihatnya di Daftar Stok
         dan dapat notifikasi banner. Tombol WA terkunci sampai foto terunggah;
         bila RPC belum live (patch 08 belum di-apply), tombol WA dibuka lagi
         dan pembeli diminta melampirkan foto manual di chat WA. */
      function waProofLink(o){
        return storeWaLink("Invoice bukti pembayaran " + o.invoiceNo + " — total " + formatIDR(o.total) + ". Foto bukti terlampir.");
      }
      function compressProofImage(file, cb){
        var reader = new FileReader();
        reader.onload = function(){
          var img = new Image();
          img.onload = function(){
            var max = 1024, scale = Math.min(1, max / Math.max(img.width, img.height));
            var cv = document.createElement("canvas");
            cv.width = Math.max(1, Math.round(img.width * scale));
            cv.height = Math.max(1, Math.round(img.height * scale));
            cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
            cb(cv.toDataURL("image/jpeg", 0.72));
          };
          img.onerror = function(){ cb(null); };
          img.src = reader.result;
        };
        reader.onerror = function(){ cb(null); };
        reader.readAsDataURL(file);
      }
      function submitProof(invoiceNo, dataUrl){
        return api("/api/orders/" + encodeURIComponent(invoiceNo) + "/proof", { method: "POST", body: { proof_image: dataUrl } });
      }
      function proofUploadBlock(o){
        var has = !!o.proofImage;
        return '<div class="pay-method proof-box"><b>Invoice bukti pembayaran</b>' +
          '<p>Foto bukti transfer/screenshot pembayaranmu — wajib foto. Unggah dulu di sini, baru tombol kirim ke WhatsApp aktif.</p>' +
          (has ? '<img class="proof-thumb" src="' + esc(o.proofImage) + '" alt="Bukti pembayaran"><p class="proof-done">Bukti sudah diunggah ✓ — bisa diganti dengan foto lain di bawah.</p>' : '') +
          '<label class="proof-pick" for="proofFile">Pilih foto bukti</label>' +
          '<input type="file" id="proofFile" accept="image/*" hidden>' +
          '<img id="proofPreview" class="proof-preview" hidden alt="Pratinjau bukti">' +
          '<p id="proofStatus" class="proof-status"></p>' +
          '<button class="btn-pay" type="button" id="btnUploadProof" disabled>Unggah Bukti Pembayaran</button></div>';
      }
      function wireProofSection(o){
        /* Struk wajib dikirim ke WA / chat admin untuk proses transfer
           uang (perintah Tuan 10 Des 2026). Tombol chat admin baru aktif
           setelah bukti diunggah — sama seperti tombol WA. Klik tombolnya
           membuka live chat dengan teks struk sudah terisi, pembeli
           tinggal tekan Kirim; admin membacanya di #/admin/chat. */
        var chatBtn = document.getElementById("btnChatProof");
        if (chatBtn) {
          if (!o.proofImage) {
            chatBtn.addEventListener("click", function(){
              showToast("Unggah foto bukti dulu — kirim wajib foto.");
              var box = document.querySelector(".proof-box"); if (box) box.scrollIntoView({ behavior: "smooth", block: "center" });
            });
          } else {
            chatBtn.addEventListener("click", function(){
              var fab = document.getElementById("chatFab");
              if (fab) fab.click();
              var inp = document.getElementById("chatInput");
              if (inp) {
                inp.value = "Struk transfer " + o.invoiceNo + " — " + o.title + " — total " + formatIDR(o.total) + ". Bukti pembayaran sudah saya unggah di invoice. Mohon diproses transfer uangnya, terima kasih.";
                inp.focus();
              }
            });
          }
        }
        var wa = document.getElementById("btnWaProof");
        if (wa && !o.proofImage) {
          var locked = document.createElement("button");
          locked.type = "button"; locked.className = "btn-pay locked"; locked.id = "btnWaProofLocked";
          locked.textContent = "Kirim Bukti via WhatsApp";
          locked.addEventListener("click", function(){
            showToast("Unggah foto bukti dulu — kirim wajib foto.");
            var box = document.querySelector(".proof-box"); if (box) box.scrollIntoView({ behavior: "smooth", block: "center" });
          });
          wa.parentNode.replaceChild(locked, wa);
        }
        var pf = document.getElementById("proofFile");
        if (pf) pf.addEventListener("change", function(){
          var file = pf.files && pf.files[0];
          var prev = document.getElementById("proofPreview");
          var status = document.getElementById("proofStatus");
          var btn = document.getElementById("btnUploadProof");
          if (!file) return;
          if (file.type.indexOf("image/") !== 0) { if (status) status.textContent = "File harus berupa gambar."; return; }
          if (file.size > 10 * 1024 * 1024) { if (status) status.textContent = "Foto terlalu besar (maks 10 MB)."; return; }
          if (status) status.textContent = "Memproses foto…";
          compressProofImage(file, function(dataUrl){
            if (!dataUrl) { if (status) status.textContent = "Foto tidak bisa dibaca. Coba foto lain."; return; }
            if (prev) { prev.src = dataUrl; prev.hidden = false; }
            if (btn) { btn.disabled = false; btn.dataset.proof = dataUrl; }
            if (status) status.textContent = "Foto siap — tekan Unggah Bukti Pembayaran.";
          });
        });
        var ub = document.getElementById("btnUploadProof");
        if (ub) ub.addEventListener("click", function(){
          var dataUrl = ub.dataset.proof;
          if (!dataUrl) { showToast("Pilih foto bukti dulu."); return; }
          ub.disabled = true; ub.textContent = "Mengunggah…";
          submitProof(o.invoiceNo, dataUrl).then(function(){
            var ord = findOrder(o.invoiceNo);
            if (ord) { ord.proofImage = dataUrl; ord.proofAt = new Date().toISOString(); }
            showToast("Bukti pembayaran tersimpan. Lanjutkan kirim ke WhatsApp.");
            renderInvoice(o.invoiceNo);
          }).catch(function(){
            showToast("Unggah ke toko gagal — kirim bukti lewat WhatsApp saja, lampirkan fotonya di chat.");
            var lockedBtn = document.getElementById("btnWaProofLocked");
            if (lockedBtn) {
              var a = document.createElement("a");
              a.className = "btn-pay"; a.id = "btnWaProof"; a.href = waProofLink(o); a.target = "_blank"; a.rel = "noopener";
              a.textContent = "Kirim Bukti via WhatsApp";
              lockedBtn.parentNode.replaceChild(a, lockedBtn);
            }
            ub.disabled = false; ub.textContent = "Unggah Bukti Pembayaran";
          });
        });
      }
      function renderInvoice(invNo){
        var wrap=document.getElementById("invoiceWrap");if(!wrap)return;
        var o=findOrder(invNo);
        if(!o){wrap.innerHTML='<div class="empty"><h3>Invoice tidak ditemukan</h3><p>Buat pesanan baru dari katalog.</p><a class="btn-dark" href="#/katalog">Kembali ke Katalog</a></div>';return;}
        var st=o.status;
        var statusChip=st==="terjual"?'<span class="inv-status lunas">Lunas</span>':st==="dibatalkan"?'<span class="inv-status batal">Dibatalkan</span>':'<span class="inv-status">Menunggu Pembayaran</span>';
        var payBlock="";
        if(st==="terjual"){
          if(o.kind==="topup"){
            payBlock='<div class="pay-method"><b>Top up selesai ✔</b><p>Pembayaran sudah dikonfirmasi dan top up ini sudah diproses. Cek '+esc(o.amount||"")+' '+esc(o.currency||"")+' untuk '+esc(o.game)+' di User ID <strong>'+esc(o.userId||"-")+'</strong>'+(o.serverId?" (Server / Zone ID "+esc(o.serverId)+")":"")+'.</p></div>';
          }else if(o.credPending){
            payBlock='<div class="pay-method"><b>Pembayaran lunas ✔ — data akunmu siap</b><p>Username &amp; password akun ini ditampilkan <strong>satu kali</strong> di halaman sukses. Siapkan tempat menyimpannya sebelum membuka — setelah ditampilkan, data otomatis dihapus dari toko dan tidak bisa dilihat lagi.</p></div><a class="btn-pay" href="#/sukses/'+esc(o.invoiceNo)+'" style="display:block;text-align:center;text-decoration:none">Lihat Data Akun (satu kali)</a>';
          }else if(o.credRevealed){
            payBlock='<div class="pay-method"><b>Pembayaran lunas ✔</b><p>Data login akun ini <strong>sudah ditampilkan satu kali</strong> di halaman sukses dan sudah dihapus dari data toko, jadi tidak bisa ditampilkan lagi. Segera amankan akun dengan password barumu.</p></div>';
          }else{
            payBlock='<div class="pay-method"><b>Pembayaran lunas ✔</b><p>Pembayaranmu sudah dikonfirmasi lunas. Akun ini tidak menyimpan username &amp; password di toko, jadi data login diserahkan toko secara terpisah.</p></div>';
          }
        }else if(st==="dibatalkan"){
          payBlock='<div class="pay-method"><b>Pesanan dibatalkan</b><p>Pesanan ini dibatalkan dan akunnya sudah tersedia lagi di katalog. Kamu bisa membuat pesanan baru dari halaman Katalog.</p></div>';
        }else{
          if(typeof midtransPayBlock==="function"){payBlock=midtransPayBlock(o);}
          else{
            /* Cadangan bila payments.js gagal dimuat: QRIS manual tetap tampil. */
            payBlock='<div class="pay-method qris-manual"><b>Bayar manual via QRIS</b><p>Scan kode QRIS di bawah dengan aplikasi apa saja (DANA, GoPay, OVO, m-banking) — bayar <strong>tepat sebesar '+formatIDR(o.total)+'</strong> atas nama NEXORA TEAM.</p><img class="qris-img" src="qris.jpg" alt="Kode QRIS NEXORA TEAM"><p class="qris-total">Total bayar: <b>'+formatIDR(o.total)+'</b></p><p>Setelah bayar, struk <strong>wajib</strong> dikirim ke WhatsApp toko ('+storeWaDisplay()+') atau ke Chat Admin — untuk proses transfer uang. Begitu dikonfirmasi lunas, data akun langsung diserahkan ke kamu.</p><a class="btn-pay" id="btnWaProof" href="'+waProofLink(o)+'" target="_blank" rel="noopener">Kirim Bukti via WhatsApp</a><button class="btn-pay" type="button" id="btnChatProof" style="margin-top:10px">Kirim Struk ke Chat Admin</button></div><div class="pay-method"><b>Metode pembayaran: Midtrans</b><p>QRIS, e-wallet, atau virtual account bank — total yang dibayar adalah total invoice di atas (harga + biaya admin '+feePct()+').</p></div><button class="btn-pay" type="button" disabled>Bayar via Midtrans</button><p class="pay-note">Pembayaran online masih disiapkan. Invoice ini tetap sah sebagai catatan pesananmu — pembayaran dikonfirmasi dan statusnya berubah jadi Lunas.</p>';
          }
        }
        wrap.innerHTML='<div class="invoice-box"><div class="invoice-title">Detail Pesanan</div><div class="invoice-head"><div><div class="invoice-no">'+esc(o.invoiceNo)+'</div><div style="color:var(--ink-faint);font-weight:600;font-size:14px">Dibuat '+o.time+" · "+esc(o.game)+'</div></div>'+statusChip+'</div><div class="inv-rows"><div class="inv-row"><span>Pembeli</span><b>'+esc(o.buyerName)+(o.buyerEmail?" ("+esc(o.buyerEmail)+")":"")+'</b></div><div class="inv-row"><span>'+(o.kind==="topup"?"Top Up":"Produk")+'</span><b>'+esc(o.title)+'</b></div>'+(o.kind==="topup"?'<div class="inv-row"><span>User ID</span><b>'+esc(o.userId||"-")+'</b></div>'+(o.serverId?'<div class="inv-row"><span>Server / Zone ID</span><b>'+esc(o.serverId)+'</b></div>':""):"")+(o.kind!=="topup"?'<div class="inv-row"><span>Jumlah</span><b>1 akun</b></div><div class="inv-row"><span>Metode</span><b>QRIS</b></div>':"")+(o.rank?'<div class="inv-row"><span>Rank</span><b>'+esc(o.rank)+'</b></div>':"")+'<div class="inv-row"><span>Subtotal</span><b>'+formatIDR(o.price)+'</b></div>'+(o.kind==="topup"?'<div class="inv-row"><span>PPN 11% (termasuk di harga)</span><b>'+formatIDR(Math.round(o.price-o.price/1.11))+'</b></div>':"")+'<div class="inv-row"><span>Biaya admin ('+feePct()+')</span><b>'+formatIDR(o.fee)+'</b></div><div class="inv-row total"><span>Total bayar</span><b>'+formatIDR(o.total)+"</b></div></div>"+payBlock+(st!=="terjual"&&st!=="dibatalkan"?proofUploadBlock(o):"")+'<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px"><a class="btn-detail" href="#/katalog" style="flex:1">Lihat Katalog</a><a class="btn-detail" href="#/akun" style="flex:1">Pesanan Saya</a></div></div>';
        if (typeof renderQrisCode === "function") renderQrisCode(o.total);
        var sp=document.getElementById("btnSnapPay");
        if(sp)sp.addEventListener("click",function(){if(typeof requestSnapPay==="function")requestSnapPay(o.invoiceNo);});
        wireProofSection(o);
      }
      function renderSukses(invNo){
        var wrap=document.getElementById("successWrap");if(!wrap)return;
        var o=findOrder(invNo);
        if(!o){wrap.innerHTML='<div class="empty"><h3>Pesanan tidak ditemukan</h3><p>Cek daftar pesananmu di halaman Akun.</p><a class="btn-dark" href="#/akun">Ke Pesanan Saya</a></div>';return;}
        if(o.status!=="terjual"){
          wrap.innerHTML='<div class="empty"><h3>Pembayaran belum lunas</h3><p>Data akun baru diserahkan setelah pembayaran invoice '+esc(o.invoiceNo)+' dikonfirmasi lunas. Status pesananmu sekarang: <strong>'+orderStatusLabel(o)+'.</strong></p><a class="btn-dark" href="#/invoice/'+esc(o.invoiceNo)+'">Buka Invoice</a></div>';return;
        }
        if(o.kind==="topup"){
          wrap.innerHTML='<div class="invoice-box"><div class="invoice-head"><div><div class="invoice-no">'+esc(o.title)+'</div><div style="color:var(--ink-faint);font-weight:600;font-size:14px">Invoice '+esc(o.invoiceNo)+' · Lunas · '+esc(o.game)+'</div></div><span class="inv-status lunas">Selesai</span></div><div class="cred-box"><p style="margin:0 0 10px"><b>Top up selesai diproses.</b></p><p style="margin:0">Cek '+esc(o.amount||"")+' '+esc(o.currency||"")+' untuk '+esc(o.game)+' di User ID <strong>'+esc(o.userId||"-")+'</strong>'+(o.serverId?" (Server / Zone ID "+esc(o.serverId)+")":"")+'. Kalau belum masuk, hubungi kami dengan nomor invoice '+esc(o.invoiceNo)+'.</p></div><div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn-detail" href="#/topup" style="flex:1">Top Up Lagi</a><a class="btn-detail" href="#/invoice/'+esc(o.invoiceNo)+'" style="flex:1">Kembali ke Invoice</a></div></div>';
          return;
        }
        if(Server.enabled&&o.credPending&&!o.credUser){
          wrap.innerHTML='<div class="empty"><h3>Memuat data akun…</h3><p>Mengambil data login satu kali dari server.</p></div>';
          api("/api/orders/"+encodeURIComponent(invNo)+"/credentials").then(function(c){if(c&&(c.username||c.email)){o.credUser=c.username||c.email;o.credPass=c.password;renderSukses(invNo);}else{wrap.innerHTML='<div class="empty"><h3>Data akun tidak tersedia</h3><p>Server tidak mengembalikan data login untuk invoice ini. Hubungi kami dengan nomor invoice '+esc(invNo)+'.</p></div>';}});
          return;
        }
        if(o.credPending&&o.credUser){
          /* TAMPIL SATU KALI: tangkap nilainya, lalu hapus permanen dari data order saat itu juga */
          var ce=o.credUser, cpw=o.credPass;
          o.credUser="";o.credPass="";o.credPending=false;o.credRevealed=true;
          logActivity("lunas",'Data login "'+o.title+'" ditampilkan satu kali ke pembeli di halaman sukses lalu dihapus dari data stok.');
          wrap.innerHTML='<div class="invoice-box"><div class="invoice-head"><div><div class="invoice-no">'+esc(o.title)+'</div><div style="color:var(--ink-faint);font-weight:600;font-size:14px">Invoice '+esc(o.invoiceNo)+' · Lunas · '+esc(o.game)+'</div></div><span class="inv-status lunas">Data Akun</span></div><div class="cred-box"><div class="cred-row"><span>Username</span><code>'+esc(ce)+'</code></div><div class="cred-row"><span>Password akun</span><code>'+esc(cpw)+'</code></div><button class="btn-pay" type="button" id="btnCopyCred" style="margin-top:14px">Salin Username &amp; Password</button><p class="cred-warn">⚠ Ini satu-satunya penampilan data ini. Data sudah dihapus dari toko — kalau halaman ini ditutup atau dimuat ulang, username &amp; password di atas <strong>tidak bisa ditampilkan lagi</strong>. Salin sekarang, lalu login dan ganti password akunnya.</p></div><div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn-detail" href="#/katalog" style="flex:1">Lihat Katalog</a><a class="btn-detail" href="#/invoice/'+esc(o.invoiceNo)+'" style="flex:1">Kembali ke Invoice</a></div></div>';
          var bc=document.getElementById("btnCopyCred");
          if(bc)bc.addEventListener("click",function(){
            var text="Akun: "+o.title+"\nUsername: "+ce+"\nPassword: "+cpw;
            function done(){showToast("Username & password tersalin. Simpan di tempat aman!");}
            if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(done,function(){fallbackCopy(text);done();});}else{fallbackCopy(text);done();}
          });
          return;
        }
        if(o.credRevealed){
          wrap.innerHTML='<div class="empty"><h3>Data akun sudah pernah ditampilkan</h3><p>Username &amp; password akun ini sudah ditampilkan satu kali dan otomatis dihapus dari data toko, jadi tidak bisa ditampilkan atau dipakai lagi dari sini. Kalau kamu belum sempat menyimpannya, hubungi kami dengan nomor invoice '+esc(o.invoiceNo)+'.</p><a class="btn-dark" href="#/invoice/'+esc(o.invoiceNo)+'">Kembali ke Invoice</a></div>';return;
        }
        wrap.innerHTML='<div class="empty"><h3>Pembayaran lunas</h3><p>Akun ini tidak menyimpan username &amp; password di toko, jadi data login diserahkan toko secara terpisah. Tunjukkan nomor invoice '+esc(o.invoiceNo)+' ke toko.</p><a class="btn-dark" href="#/invoice/'+esc(o.invoiceNo)+'">Kembali ke Invoice</a></div>';
      }
      function renderReport(){
        renderTicker();renderFeed();
        var rs=document.getElementById("reportStats");
        if(rs){
          rs.innerHTML=
            '<div class="stat"><b>'+analytics.pageViews+'</b><span>Kunjungan halaman</span></div>'+
            '<div class="stat"><b>'+analytics.detailViews+'</b><span>Kali lihat detail akun</span></div>'+
            '<div class="stat"><b>'+analytics.buyClicks+'</b><span>Klik Beli Sekarang (pesanan dibuat)</span></div>'+
            '<div class="stat"><b>'+sumStock("di")+'</b><span>Unit sedang dipesan</span></div>'+
            '<div class="stat"><b>'+state.products.length+'</b><span>Total listing</span></div>'+
            '<div class="stat"><b>'+sumStock("av")+'</b><span>Unit tersedia</span></div>'+
            '<div class="stat"><b>'+sumStock("te")+'</b><span>Unit terjual (lunas)</span></div>'+
            '<div class="stat"><b>'+formatIDR(totalRevenue())+'</b><span>Total penjualan</span></div>'+
            '<div class="stat"><b>'+analytics.orders.filter(function(o){return o.kind==="topup"&&o.status==="terjual";}).length+'</b><span>Top up selesai</span></div>';
          var fb=document.getElementById("funnelBox");
          if(fb){
            var rows=[["Kunjungan halaman",analytics.pageViews],["Lihat detail akun",analytics.detailViews],["Klik Beli (dipesan)",analytics.buyClicks],["Terjual (lunas)",sumStock("te")]];
            var max=Math.max(1,analytics.pageViews);
            fb.innerHTML=rows.map(function(r){return '<div class="funnel-row"><span class="f-label">'+r[0]+'</span><span class="funnel-bar"><i style="width:'+Math.round(r[1]/max*100)+'%"></i></span><span class="f-num">'+r[1]+"</span></div>";}).join("");
          }
          var rr=document.getElementById("reportSalesRows");if(rr)rr.innerHTML=salesRowsHTML();
        }
        var hs=document.getElementById("homeSalesSection"),hr=document.getElementById("homeSalesRows");
        if(hs&&hr){hs.hidden=analytics.orders.length===0;hr.innerHTML=salesRowsHTML();}
        renderMyOrders();
      }

      /* ---------- login lokal (tersimpan di browser perangkat ini) ---------- */
      var LS_USERS="gankstore_users", LS_SESSION="gankstore_session", pendingAdmin=false;
      function loadUsers(){try{var u=JSON.parse(localStorage.getItem(LS_USERS)||"[]");return Array.isArray(u)?u:[];}catch(e){return[];}}
      function saveUsers(u){try{localStorage.setItem(LS_USERS,JSON.stringify(u));}catch(e){}}
      function currentUser(){
        if(Server.enabled)return Server.user;
        try{var em=localStorage.getItem(LS_SESSION);if(!em)return null;var us=loadUsers();for(var i=0;i<us.length;i++){if(us[i].email===em)return us[i];}}catch(e){}return null;
      }
      /* Hanya admin yang boleh melihat Panel Admin. Mode server: flag
         is_admin dari /api/auth/me (ditentukan server dari GS_ADMIN_EMAIL,
         fallback sementara demo@gankstore.my.id). Mode lokal: bandingkan
         email dengan ADMIN_EMAIL di config.js. */
      function isAdminUser(){
        var u=currentUser();if(!u)return false;
        if(Server.enabled)return !!(Server.user&&Server.user.is_admin);
        return String(u.email||"").toLowerCase()===(window.GS_CONFIG.ADMIN_EMAIL||"demo@gankstore.my.id").toLowerCase();
      }
      /* Provider top up Cash PB (patch 13+15): boleh isi paket PB dan
         proses order top up PB di #/admin/topup SAJA — bukan admin,
         tidak bisa buka halaman admin lain, tidak bisa lihat data akun. */
      function isTopupProviderUser(){
        var u=currentUser();if(!u)return false;
        if(Server.enabled)return !!(Server.user&&Server.user.is_topup_provider);
        return false;
      }
      function setSession(email){try{if(email)localStorage.setItem(LS_SESSION,email);else localStorage.removeItem(LS_SESSION);}catch(e){}}
      function hashPw(s){var h1=0xdeadbeef,h2=0x41c6ce57;for(var i=0;i<s.length;i++){var ch=s.charCodeAt(i);h1=Math.imul(h1^ch,2654435761);h2=Math.imul(h2^ch,1597334677);}h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);return (h2>>>0).toString(16)+"-"+(h1>>>0).toString(16);}
      function validEmail(s){return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);}
      function renderAuth(){
        var u=currentUser();
        var out=document.getElementById("authLoggedOut"),inn=document.getElementById("authLoggedIn");
        if(!out||!inn)return;
        out.hidden=!!u;inn.hidden=!u;
        if(u){document.getElementById("profileName").textContent=u.name;document.getElementById("profileEmail").textContent=u.email;document.getElementById("profileAvatar").textContent=u.name.charAt(0).toUpperCase();}
        /* Modul AKUN di sidebar: tampilkan Masuk/Daftar bila logout,
           Pesanan Saya + Keluar bila login. Modul ADMIN (terpisah,
           di bawah) HANYA untuk admin — user biasa tidak melihatnya
           sama sekali. Pakai style.display, bukan atribut hidden:
           .side-group mengatur display flex dan itu mengalahkan
           aturan [hidden] browser. */
        var slo=document.getElementById("sideLoggedOut"),sli=document.getElementById("sideLoggedIn");
        if(slo)slo.hidden=!!u;if(sli)sli.hidden=!u;
        var sun=document.getElementById("sideUserName");
        if(sun&&u)sun.textContent=u.name;
        var sideAdmin=document.getElementById("sideAdminGroup");
        if(sideAdmin)sideAdmin.style.display=isAdminUser()?"":"none";
        /* Tombol Panel Admin HANYA untuk admin — user biasa tidak
           melihatnya sama sekali di halaman Akun. Pakai style.display,
           bukan atribut hidden: class .btn-dark mengatur display
           inline-block dan itu mengalahkan aturan [hidden] browser,
           jadi hidden saja tidak menyembunyikan tombolnya. */
        var btnAdmin=document.getElementById("btnOpenAdmin");
        if(btnAdmin)btnAdmin.style.display=isAdminUser()?"":"none";
        /* Tombol provider HANYA untuk staf top up PB — buka halaman
           isi paket PB, bukan Panel Admin. */
        var btnProv=document.getElementById("btnOpenTopupProvider");
        if(btnProv)btnProv.style.display=(isTopupProviderUser()&&!isAdminUser())?"":"none";
        var note=document.getElementById("authHeadNote");
        if(note)note.textContent=isAdminUser()?"Kamu sudah masuk sebagai admin toko. Dari sini bisa langsung membuka Panel Admin untuk mengelola stok.":isTopupProviderUser()?"Kamu masuk sebagai provider top up Cash PB. Isi paket Cash PB lewat tombol di bawah — kamu tidak bisa melihat data akun jualan.":"Kamu sudah masuk. Pesananmu ada di bawah — klik invoice-nya untuk melihat status dan data akunmu.";
      }
      function afterLogin(u){
        renderAuth();
        startPresenceHeartbeat();
        showToast("Selamat datang, "+u.name.split(" ")[0]+"!");
        startOrderWatcher();
        if(pendingAdmin){
          pendingAdmin=false;
          if(isAdminUser()){location.hash="#/admin";if(isAdminPage(getRoute().page))applyRoute();}
          else{showToast("Akun ini tidak bisa membuka halaman itu.");location.hash="#/";}
        }
        else{location.hash="#/";if(getRoute().page==="beranda")applyRoute();}
      }

      /* ---------- sidebar burger — satu-satunya navigasi utama ---------- */
      var sidebar=document.getElementById("sidebar"),sideOverlay=document.getElementById("sideOverlay"),burgerBtn=document.getElementById("btnBurger");
      var pendingAuthTab=null; /* "login" / "register": tab Akun yang dibuka dari sidebar */
      function openSidebar(){
        if(!sidebar)return;
        sidebar.classList.add("open");sideOverlay.classList.add("open");
        document.body.classList.add("sidebar-open");
        burgerBtn.setAttribute("aria-expanded","true");sidebar.setAttribute("aria-hidden","false");
      }
      function closeSidebar(){
        if(!sidebar)return;
        sidebar.classList.remove("open");sideOverlay.classList.remove("open");
        document.body.classList.remove("sidebar-open");
        burgerBtn.setAttribute("aria-expanded","false");sidebar.setAttribute("aria-hidden","true");
      }
      if(burgerBtn)burgerBtn.addEventListener("click",openSidebar);
      var btnSideClose=document.getElementById("btnSideClose");
      if(btnSideClose)btnSideClose.addEventListener("click",closeSidebar);
      if(sideOverlay)sideOverlay.addEventListener("click",closeSidebar);
      document.addEventListener("keydown",function(ev){if(ev.key==="Escape")closeSidebar();});
      if(sidebar)sidebar.querySelectorAll("a").forEach(function(a){
        a.addEventListener("click",function(){
          var tab=a.getAttribute("data-auth-tab");
          if(tab)pendingAuthTab=tab;
          closeSidebar();
        });
      });

      /* ---------- routing multi-halaman (admin = area terpisah, tiap tugas 1 halaman) ---------- */
      function isAdminPage(page){return page==="admin"||page.indexOf("admin-")===0;}
      function getRoute(){
        var h=location.hash.replace(/^#/,"");
        if(!h||h==="/")return{page:"beranda"};
        if(h==="/katalog")return{page:"katalog"};
        if(h==="/cara-beli")return{page:"cara-beli"};
        if(h==="/bantuan")return{page:"bantuan"};
        if(h==="/privacy-policy")return{page:"privacy-policy"};
        if(h==="/akun")return{page:"akun"};
        if(h==="/admin")return{page:"admin"};
        if(h==="/admin/tambah")return{page:"admin-tambah"};
        if(h==="/admin/stok")return{page:"admin-stok"};
        if(h==="/admin/laporan")return{page:"admin-laporan"};
        if(h==="/admin/pengaturan")return{page:"admin-pengaturan"};
        if(h.indexOf("/detail/")===0){var id=parseInt(h.split("/")[2],10);return{page:"detail",id:id};}
        if(h.indexOf("/invoice/")===0){return{page:"invoice",invoiceNo:decodeURIComponent(h.slice("/invoice/".length))};}
        if(h.indexOf("/sukses/")===0){return{page:"sukses",invoiceNo:decodeURIComponent(h.slice("/sukses/".length))};}
        if(h==="/topup")return{page:"topup"};
        if(h.indexOf("/topup/")===0){return{page:"topup-game",game:decodeURIComponent(h.slice(7))};}
        if(h==="/admin/topup")return{page:"admin-toppup"};
        if(h==="/admin/support")return{page:"admin-support"};
        if(h==="/admin/chat")return{page:"admin-chat"};
        return{page:"beranda"};
      }
      function applyRoute(){
        var r=getRoute();
        closeSidebar(); /* ganti halaman = sidebar tertutup */
        if(isAdminPage(r.page)){
          if(!currentUser()){pendingAdmin=true;showToast("Masuk dulu untuk melanjutkan.");location.hash="#/akun";if(getRoute().page==="akun")applyRoute();return;}
          /* Sudah login tapi bukan admin: jangan tampilkan isi admin,
             arahkan ke Akun. (pendingAdmin TIDAK diset — kalau diset,
             setelah login non-admin akan diarahkan balik ke #/admin.) */
          if(!isAdminUser()&&!(r.page==="admin-toppup"&&isTopupProviderUser())){showToast("Kamu tidak punya akses ke halaman itu.");location.hash="#/akun";if(getRoute().page==="akun")applyRoute();return;}
        }
        var nowMs=Date.now();
        if(analytics.lastRoute!==r.page||nowMs-analytics.lastRouteAt>1200){
          analytics.lastRoute=r.page;analytics.lastRouteAt=nowMs;analytics.pageViews++;
          var pageNames={"beranda":"Beranda","katalog":"Katalog","cara-beli":"Cara Beli","bantuan":"Bantuan","privacy-policy":"Kebijakan Privasi","akun":"halaman Akun","detail":"Detail Akun","topup":"Top Up","topup-game":"Top Up","admin-toppup":"Paket Top Up","admin-support":"Pesan Support","admin-chat":"Live Chat"};
          if(pageNames[r.page])logActivity("kunjung","Pengunjung membuka "+pageNames[r.page]+".");
          renderReport();
        }
        document.body.classList.toggle("admin-mode",isAdminPage(r.page));
        document.querySelectorAll(".page").forEach(function(p){p.classList.toggle("active",p.getAttribute("data-page")===r.page);});
        var navKey=(r.page==="detail"||r.page==="invoice"||r.page==="sukses")?"katalog":(r.page==="topup"||r.page==="topup-game")?"topup":isAdminPage(r.page)?"admin":r.page;
        document.querySelectorAll("[data-nav]").forEach(function(a){a.classList.toggle("active",a.getAttribute("data-nav")===navKey);});
        document.querySelectorAll("[data-anav]").forEach(function(a){a.classList.toggle("active",a.getAttribute("data-anav")===r.page);});
        if(r.page==="detail"){analytics.detailViews++;var dp=state.products.find(function(x){return x.id===r.id;});if(dp)logActivity("lihat",'Pengunjung melihat detail "'+dp.title+'" ('+formatIDR(dp.price)+").");renderReport();renderDetail(r.id);}
        if(r.page==="invoice")renderInvoice(r.invoiceNo);
        if(r.page==="sukses")renderSukses(r.invoiceNo);
        if(r.page==="akun"){
          renderAuth();
          /* Dibuka dari sidebar "Daftar": langsung buka tab Daftar. */
          if(pendingAuthTab){switchAuthView(pendingAuthTab);pendingAuthTab=null;}
        }
        if(r.page==="bantuan")renderSupportPage();
        if(r.page==="admin-support")renderSupportAdmin();
        if(r.page==="admin-chat")renderLiveChatAdmin();
        if(r.page==="admin-pengaturan")renderSettingsAdmin();
        if(r.page==="topup"&&window.TopUp)TopUp.renderTopup();
        if(r.page==="topup-game"&&window.TopUp)TopUp.renderTopupGame(r.game);
        if(r.page==="admin-toppup"&&window.TopUp)TopUp.renderTopupAdmin();
        if(r.page==="admin-stok"&&Server.enabled&&isAdminUser()){
          /* Stok bisa berubah dari luar sesi admin (pembeli lain / tab
             lain) — muat ulang produk + pesanan + unit dari server setiap
             kali halaman dibuka, supaya chip status unit, ringkasan stok,
             dan daftar pesanan aktif selalu cocok dengan server. */
          refreshServerData();
        }
        window.scrollTo(0,0);
      }
      window.addEventListener("hashchange",applyRoute);

      function specsHTML(p){var parts=[];if(p.rank)parts.push(p.rank);if(p.level)parts.push(p.level);if(p.server)parts.push("Server "+p.server);(p.specs||[]).forEach(function(s){parts.push(s);});return parts.map(function(s){return "<span>"+esc(s)+"</span>";}).join("");}
      function cardHTML(p){
        var media=p.photo?'<img src="'+p.photo+'" alt="Foto akun '+esc(p.title)+'" />':'<img src="icon.png" alt="GankStore" />';
        var st=pStatus(p);
        var c=stockCounts(p);
        var soldPct=c.total>0?Math.round(c.te/c.total*100):0;
        var stockLine=c.total>0?'<div class="stock-line">Stok: <b>'+c.av+'</b> tersedia'+(c.te>0?' · '+soldPct+'% terjual':'')+'</div><div class="stock-bar"><i style="width:'+soldPct+'%"></i></div>':'<div class="stock-line">Stok habis</div>';
        var buyBtn=c.av>0?'<button class="btn-buy" type="button" data-buy="'+p.id+'">Beli Sekarang</button>':'<span class="btn-buy disabled">'+(st==="dipesan"?"Dipesan":st==="terjual"?"Terjual":"Stok Habis")+'</span>';
        var badge=st==="terjual"?'<span class="badge-sold">TERJUAL</span>':st==="dipesan"?'<span class="badge-ordered">DIPESAN</span>':st==="habis"?'<span class="badge-ordered">STOK HABIS</span>':"";
        return '<div class="card-media'+(isRankPhoto(p.photo)?' rank-photo':'')+'">'+media+'<span class="badge-game">'+esc(p.game)+"</span>"+badge+'</div><div class="card-body"><div class="card-title">'+esc(p.title)+'</div><div class="card-specs">'+specsHTML(p)+'</div>'+stockLine+'<div class="card-foot"><div class="price">'+formatIDR(p.price)+'</div><div class="card-fee"><span class="fee-label">+ biaya admin ' + feePct() + ' · </span>total '+formatIDR(Number(p.price||0)+adminFee(p.price))+'</div><div class="card-actions"><a class="btn-detail" href="#/detail/'+p.id+'">Detail</a>'+buyBtn+"</div></div></div>";
      }
      function buildCard(p){var el=document.createElement("article");var st=pStatus(p);el.className="card"+(st==="terjual"||st==="habis"?" sold":st==="dipesan"?" ordered":"");el.innerHTML=cardHTML(p);var bb=el.querySelector("[data-buy]");if(bb)bb.addEventListener("click",function(){trackBuy(p).then(function(o){if(o)location.hash="#/invoice/"+encodeURIComponent(o.invoiceNo);});});el.addEventListener("click",function(ev){if(ev.target.closest("button,a"))return;location.hash="#/detail/"+p.id;});return el;}

      function renderChips(){ /* toko fokus Point Blank saja — tidak ada filter per game */ }
      function visibleProducts(){
        var list=state.products.slice();
        if(state.filterGame!=="Semua")list=list.filter(function(p){return p.game===state.filterGame;});
        if(state.status==="tersedia")list=list.filter(function(p){return pStatus(p)==="tersedia";});
        if(state.status==="dipesan")list=list.filter(function(p){return pStatus(p)==="dipesan";});
        if(state.status==="terjual")list=list.filter(function(p){return pStatus(p)==="terjual";});
        if(state.status==="habis")list=list.filter(function(p){return pStatus(p)==="habis";});
        if(state.query){var q=state.query.toLowerCase();list=list.filter(function(p){return p.title.toLowerCase().indexOf(q)!==-1||p.game.toLowerCase().indexOf(q)!==-1||(p.rank||"").toLowerCase().indexOf(q)!==-1||(p.specs||[]).join(" ").toLowerCase().indexOf(q)!==-1;});}
        if(state.sort==="murah")list.sort(function(a,b){return a.price-b.price;});
        if(state.sort==="mahal")list.sort(function(a,b){return b.price-a.price;});
        if(state.sort==="baru")list.sort(function(a,b){return b.id-a.id;});
        return list;
      }

      function renderHome(){
        /* Bila semua angka 0, kartu statistik disembunyikan saja —
           pesan "Belum ada akun dipajang" sudah ada di bagian
           Akun Terbaru di bawah, jadi jangan ditulis dua kali. */
        var hs=document.getElementById("homeStats");
        var allZero=!state.products.length&&!countBy("tersedia")&&!countBy("dipesan")&&!countBy("terjual");
        hs.style.display=allZero?"none":"";
        if(!allZero){
          hs.innerHTML=
            '<div class="stat"><b>'+state.products.length+'</b><span>Total listing</span></div>'+
            '<div class="stat"><b>'+sumStock("av")+'</b><span>Stok tersedia</span></div>'+
            '<div class="stat"><b>'+sumStock("di")+'</b><span>Sedang dipesan</span></div>'+
            '<div class="stat"><b>'+sumStock("te")+'</b><span>Sudah terjual</span></div>';
        }
        homeGrid.innerHTML="";
        state.products.slice().sort(function(a,b){return b.id-a.id;}).slice(0,4).forEach(function(p){homeGrid.appendChild(buildCard(p));});
        document.getElementById("homeEmpty").hidden=state.products.length!==0;
        homeGrid.style.display=state.products.length?"":"none";
      }

      /* ---------- katalog: maks 5 kolom x 5 baris (25 akun) per halaman ---------- */
      var PAGE_SIZE=25;
      function renderPager(pages){
        var pg=document.getElementById("pager");if(!pg)return;
        if(pages<=1){pg.innerHTML="";return;}
        pg.innerHTML='<button class="btn-detail" type="button" id="pgPrev"'+(state.page<=1?' disabled':'')+'>Sebelumnya</button><span class="pg-info">Halaman '+state.page+' dari '+pages+'</span><button class="btn-detail" type="button" id="pgNext"'+(state.page>=pages?' disabled':'')+'>Berikutnya</button>';
        var pv=document.getElementById("pgPrev"),nx=document.getElementById("pgNext");
        if(pv)pv.addEventListener("click",function(){if(state.page>1){state.page--;render();window.scrollTo({top:0,behavior:"smooth"});}});
        if(nx)nx.addEventListener("click",function(){if(state.page<pages){state.page++;render();window.scrollTo({top:0,behavior:"smooth"});}});
      }

      function render(){
        renderChips();renderHome();
        var list=visibleProducts();
        var ccParts=[];
        if(state.products.length){
          ccParts.push(state.products.length+" listing");
          if(sumStock("av"))ccParts.push(sumStock("av")+" unit tersedia");
          if(sumStock("di"))ccParts.push(sumStock("di")+" dipesan");
          if(sumStock("te"))ccParts.push(sumStock("te")+" terjual");
        }
        catalogCount.textContent=ccParts.join(" · ");
        var pages=Math.max(1,Math.ceil(list.length/PAGE_SIZE));
        if(state.page>pages)state.page=pages;
        if(state.page<1)state.page=1;
        var start=(state.page-1)*PAGE_SIZE;
        grid.innerHTML="";list.slice(start,start+PAGE_SIZE).forEach(function(p){grid.appendChild(buildCard(p));});
        renderPager(pages);
        if(list.length===0){
          emptyState.hidden=false;
          if(state.products.length===0){emptyTitle.textContent="Rak masih kosong";emptyText.textContent=isAdminUser()?"Belum ada akun Point Blank yang dipajang. Tambahkan stok pertama lewat Tambah Akun — isi rank, senjata, harga, dan foto akunnya.":"Belum ada akun dipajang. Cek lagi nanti.";document.getElementById("btnEmptyAdmin").style.display=isAdminUser()?"":"none";}
          else{emptyTitle.textContent="Tidak ada yang cocok";emptyText.textContent="Tidak ada akun yang cocok dengan pencarian atau filter saat ini. Coba kata kunci lain.";document.getElementById("btnEmptyAdmin").style.display="none";}
        }else emptyState.hidden=true;
        renderAdminDash();
        renderStockList();
        renderReport();
        if(getRoute().page==="detail"&&currentDetail)renderDetail(currentDetail.id);
        var rr=getRoute();if(rr.page==="invoice")renderInvoice(rr.invoiceNo);
      }

      /* ---------- halaman detail ---------- */
      function renderDetail(id){
        var p=state.products.find(function(x){return x.id===id;});
        var wrap=document.getElementById("detailWrap");
        if(!p){wrap.innerHTML='<div class="empty"><h3>Akun tidak ditemukan</h3><p>Akun ini sudah dihapus atau belum dipajang. Kembali ke katalog untuk melihat akun lain.</p><a class="btn-dark" href="#/katalog">Kembali ke Katalog</a></div>';currentDetail=null;return;}
        currentDetail=p;
        var st=pStatus(p);
        var c=stockCounts(p);
        var buyHTML=c.av>0?'<button class="btn-buy" type="button" id="detailBuyNow">Beli Sekarang</button>':'<span class="btn-buy disabled">'+(st==="habis"?"Stok Habis":st==="dipesan"?"Sedang Dipesan Pembeli Lain":"Sudah Terjual")+'</span>';
        var stLabel=st==="terjual"?" · Terjual":st==="dipesan"?" · Dipesan":st==="habis"?" · Stok habis":" · Tersedia";
        var stBadge=st==="terjual"?'<span class="badge-sold">TERJUAL</span>':st==="dipesan"?'<span class="badge-ordered">DIPESAN</span>':st==="habis"?'<span class="badge-ordered">STOK HABIS</span>':"";
        wrap.innerHTML='<div class="detail-layout"><div class="detail-media'+(isRankPhoto(p.photo)?' rank-photo':'')+'">'+(p.photo?'<img src="'+p.photo+'" alt="Foto akun '+esc(p.title)+'" />':'<img src="icon.png" alt="GankStore" />')+stBadge+'</div><div class="detail-panel"><div class="dlg-game">'+esc(p.game)+stLabel+'</div><h1>'+esc(p.title)+'</h1><div class="dlg-specs">'+specsHTML(p)+'</div><p class="dlg-desc">'+esc(p.desc||"Semua rincian transaksi ada di invoice setelah kamu klik Beli Sekarang.")+'</p><div class="dlg-price">'+formatIDR(p.price)+'</div><p class="dlg-stock">Stok tersedia: <b>'+c.av+' unit</b>'+(c.total>0?' dari '+c.total+' unit':'')+'</p><p style="color:var(--ink-soft);font-size:14.5px;margin:-8px 0 16px;font-weight:600">+ biaya admin ' + feePct() + ' ('+formatIDR(adminFee(p.price))+') di invoice · <strong>Total bayar '+formatIDR(Number(p.price||0)+adminFee(p.price))+'</strong></p><div class="dlg-actions">'+buyHTML+'<button class="btn-detail" type="button" id="detailCopy">Salin Detail</button></div><p style="color:var(--ink-faint);font-size:14px;margin:16px 0 0">Klik Beli Sekarang — 1 unit stok ditandai <strong>Dipesan</strong> atas namamu dan invoice langsung terbit. Setelah lunas dikonfirmasi, username &amp; password akun ditampilkan <strong>satu kali</strong> di halaman sukses.</p></div></div>';
        var db=document.getElementById("detailBuyNow");if(db)db.addEventListener("click",function(){trackBuy(p).then(function(o){if(o)location.hash="#/invoice/"+encodeURIComponent(o.invoiceNo);});});
        var cp=document.getElementById("detailCopy");if(cp)cp.addEventListener("click",function(){
          var text=p.title+" — "+p.game+"\n"+(p.rank?"Rank: "+p.rank+"\n":"")+(p.level?"Level: "+p.level+"\n":"")+(p.server?"Server: "+p.server+"\n":"")+((p.specs||[]).length?"Isi akun: "+p.specs.join(", ")+"\n":"")+"Harga: "+formatIDR(p.price);
          function done(){showToast("Detail akun tersalin.");}
          if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(done,function(){fallbackCopy(text);done();});}else{fallbackCopy(text);done();}
        });
      }
      function fallbackCopy(text){var ta=document.createElement("textarea");ta.value=text;ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();try{document.execCommand("copy");}catch(e){}document.body.removeChild(ta);}

      document.getElementById("searchInput").addEventListener("input",function(ev){state.query=ev.target.value.trim();state.page=1;render();});
      document.getElementById("sortSelect").addEventListener("change",function(ev){state.sort=ev.target.value;state.page=1;render();});
      document.getElementById("statusSelect").addEventListener("change",function(ev){state.status=ev.target.value;state.page=1;render();});

      var gameSelect=document.getElementById("fGame");
      GAMES.forEach(function(g){var o=document.createElement("option");o.value=g;o.textContent=g;gameSelect.appendChild(o);});
      document.getElementById("fPhoto").addEventListener("change",function(ev){var file=ev.target.files&&ev.target.files[0];if(!file){state.photoData="";document.getElementById("photoPreview").style.display="none";return;}clearRankPick();var reader=new FileReader();reader.onload=function(){state.photoData=String(reader.result||"");document.getElementById("photoPreviewImg").src=state.photoData;document.getElementById("photoPreview").classList.remove("rank-mode");document.getElementById("photoPreview").style.display="block";};reader.readAsDataURL(file);});

      /* ---------- Pilih gambar pangkat (57 ikon resmi PB, folder /ranks/) ----------
         Ketuk ikon = gambar + kolom Rank terisi otomatis. Upload file di atas
         tetap bisa dipakai — pilih salah satu, yang terakhir dipilih yang menang. */
      var RANKS=[
        {g:"Enlisted",items:[["01-trainee.png","Trainee"],["02-senior-trainee.png","Senior Trainee"],["03-private.png","Private"],["04-corporal.png","Corporal"],["05-sergeant.png","Sergeant"]]},
        {g:"NCO",items:[["06-staff-sgt-grade-1.png","Staff Sgt Grade 1"],["07-staff-sgt-grade-2.png","Staff Sgt Grade 2"],["08-staff-sgt-grade-3.png","Staff Sgt Grade 3"],["09-sgt-1st-class-grade-1.png","Sgt 1st Class Grade 1"],["10-sgt-1st-class-grade-2.png","Sgt 1st Class Grade 2"],["11-sgt-1st-class-grade-3.png","Sgt 1st Class Grade 3"],["12-sgt-1st-class-grade-4.png","Sgt 1st Class Grade 4"],["13-master-sgt-grade-1.png","Master Sgt Grade 1"],["14-master-sgt-grade-2.png","Master Sgt Grade 2"],["15-master-sgt-grade-3.png","Master Sgt Grade 3"],["16-master-sgt-grade-4.png","Master Sgt Grade 4"],["17-master-sgt-grade-5.png","Master Sgt Grade 5"]]},
        {g:"Junior Officers",items:[["18-2nd-lt-grade-1.png","2nd Lt Grade 1"],["19-2nd-lt-grade-2.png","2nd Lt Grade 2"],["20-2nd-lt-grade-3.png","2nd Lt Grade 3"],["21-2nd-lt-grade-4.png","2nd Lt Grade 4"],["22-1st-lt-grade-1.png","1st Lt Grade 1"],["23-1st-lt-grade-2.png","1st Lt Grade 2"],["24-1st-lt-grade-3.png","1st Lt Grade 3"],["25-1st-lt-grade-4.png","1st Lt Grade 4"],["26-1st-lt-grade-5.png","1st Lt Grade 5"],["27-captain-grade-1.png","Captain Grade 1"],["28-captain-grade-2.png","Captain Grade 2"],["29-captain-grade-3.png","Captain Grade 3"],["30-captain-grade-4.png","Captain Grade 4"],["31-captain-grade-5.png","Captain Grade 5"]]},
        {g:"Senior Officers",items:[["32-major-grade-1.png","Major Grade 1"],["33-major-grade-2.png","Major Grade 2"],["34-major-grade-3.png","Major Grade 3"],["35-major-grade-4.png","Major Grade 4"],["36-major-grade-5.png","Major Grade 5"],["37-lt-colonel-grade-1.png","Lt Colonel Grade 1"],["38-lt-colonel-grade-2.png","Lt Colonel Grade 2"],["39-lt-colonel-grade-3.png","Lt Colonel Grade 3"],["40-lt-colonel-grade-4.png","Lt Colonel Grade 4"],["41-lt-colonel-grade-5.png","Lt Colonel Grade 5"],["42-colonel-grade-1.png","Colonel Grade 1"],["43-colonel-grade-2.png","Colonel Grade 2"],["44-colonel-grade-3.png","Colonel Grade 3"],["45-colonel-grade-4.png","Colonel Grade 4"],["46-colonel-grade-5.png","Colonel Grade 5"]]},
        {g:"General",items:[["47-brigadier.png","Brigadier"],["48-major-general.png","Major General"],["49-lt-general.png","Lt General"],["50-general.png","General"],["51-commander.png","Commander"]]},
        {g:"Hero",items:[["52-hero.png","Hero"]]},
        {g:"Hero Baru 2026",items:[["53-hero-brigadier-general.png","Hero Brigadier General"],["54-hero-major-general.png","Hero Major General"],["55-hero-lt-general.png","Hero Lt General"],["56-hero-general.png","Hero General"],["57-supreme-hero.png","Supreme Hero"]]}
      ];
      function isRankPhoto(src){return typeof src==="string"&&src.indexOf("ranks/")===0;}
      function clearRankPick(){
        var pk=document.getElementById("rankPicker");if(!pk)return;
        var sels=pk.querySelectorAll(".rank-opt.sel");for(var i=0;i<sels.length;i++)sels[i].classList.remove("sel");
        document.getElementById("rankPicked").style.display="none";
        if(state.photoData&&isRankPhoto(state.photoData)){state.photoData="";document.getElementById("photoPreview").style.display="none";}
        document.getElementById("photoPreview").classList.remove("rank-mode");
      }
      function initRankPicker(){
        var pk=document.getElementById("rankPicker");if(!pk)return;
        var html="";
        RANKS.forEach(function(grp){
          html+='<div class="rank-group">'+esc(grp.g)+'</div><div class="rank-grid">';
          grp.items.forEach(function(it){
            html+='<button type="button" class="rank-opt" data-file="'+it[0]+'" data-name="'+esc(it[1])+'" title="'+esc(it[1])+'" aria-label="Pangkat '+esc(it[1])+'"><img src="ranks/'+it[0]+'" alt="'+esc(it[1])+'" loading="lazy" /></button>';
          });
          html+='</div>';
        });
        pk.innerHTML=html;
        pk.addEventListener("click",function(ev){
          var btn=ev.target.closest?ev.target.closest(".rank-opt"):null;if(!btn)return;
          var file=btn.getAttribute("data-file"),name=btn.getAttribute("data-name");
          clearRankPick();
          btn.classList.add("sel");
          state.photoData="ranks/"+file;
          document.getElementById("fPhoto").value="";
          document.getElementById("photoPreviewImg").src=state.photoData;
          document.getElementById("photoPreview").classList.add("rank-mode");
          document.getElementById("photoPreview").style.display="block";
          document.getElementById("fRank").value=name;
          document.getElementById("rankPickedName").textContent=name;
          document.getElementById("rankPicked").style.display="block";
        });
        document.getElementById("rankClear").addEventListener("click",function(){clearRankPick();});
      }
      initRankPicker();
      document.getElementById("addForm").addEventListener("submit",function(ev){
        ev.preventDefault();
        var title=document.getElementById("fTitle").value.trim();var price=parseInt(document.getElementById("fPrice").value,10);
        if(!title||isNaN(price)||price<0){showToast("Judul dan harga wajib diisi dengan benar.");return;}
        var credUser=document.getElementById("fCredUser").value.trim();
        var credPass=document.getElementById("fCredPass").value;
        if(!credUser){showToast("Username akun Point Blank wajib diisi — data ini yang diserahkan ke pembeli setelah lunas.");return;}
        if(!credPass){showToast("Password akun game wajib diisi — data ini yang diserahkan ke pembeli setelah lunas.");return;}
        var specsRaw=document.getElementById("fSpecs").value.trim();
        var p={game:gameSelect.value,title:title,rank:document.getElementById("fRank").value.trim(),level:document.getElementById("fLevel").value.trim(),server:document.getElementById("fServer").value.trim(),price:price,specs:specsRaw?specsRaw.split(",").map(function(s){return s.trim();}).filter(Boolean):[],desc:document.getElementById("fDesc").value.trim(),photo:state.photoData,sold:false,status:"tersedia",units:[{username:credUser,password:credPass,status:"tersedia"}]};
        function done(saved){
          state.products.push(saved);
          state.filterGame="Semua";state.status="semua";document.getElementById("statusSelect").value="semua";
          ev.target.reset();state.photoData="";document.getElementById("photoPreview").style.display="none";clearRankPick();
          logActivity("stok",'Stok baru dipajang: "'+title+'" ('+formatIDR(price)+").");
          render();showToast('Akun "'+title+'" sudah dipajang. Cek di Daftar Stok.');
          location.hash="#/admin/stok";if(getRoute().page==="admin-stok")applyRoute();
        }
        if(Server.enabled){
          api("/api/products",{method:"POST",body:{game:p.game,title:p.title,rank:p.rank,level:p.level,server:p.server,price:p.price,specs:p.specs,desc:p.desc,photo:p.photo,units:p.units}}).then(function(saved){
            if(saved&&saved.id){done(serverProductToLocal(saved));}
            else{showToast("Gagal menyimpan ke server.");}
          }).catch(function(){showToast("Gagal menyimpan ke server. Cek koneksi lalu coba lagi.");});
          return;
        }
        p.id=++state.seq;
        syncLocalStock(p);
        done(p);
      });

      function renderAdminDash(){
        var box=document.getElementById("adminStats");if(!box)return;
        if(!isAdminUser()){box.innerHTML="";return;}
        box.innerHTML=
          '<div class="stat"><b>'+state.products.length+'</b><span>Total listing</span></div>'+
          '<div class="stat"><b>'+sumStock("total")+'</b><span>Total unit stok</span></div>'+
          '<div class="stat"><b>'+sumStock("av")+'</b><span>Stok tersedia</span></div>'+
          '<div class="stat"><b>'+sumStock("di")+'</b><span>Dipesan — menunggu lunas</span></div>'+
          '<div class="stat"><b>'+sumStock("te")+'</b><span>Sudah terjual</span></div>'+
          '<div class="stat"><b>'+analytics.pageViews+'</b><span>Kunjungan — <a href="#/admin/laporan" style="color:var(--accent-strong);font-weight:800">detail di Statistik &amp; Live</a></span></div>'+
          '<div class="stat"><b>'+formatIDR(totalRevenue())+'</b><span>Total penjualan</span></div>'+
          '<div class="stat"><b>'+analytics.orders.length+'</b><span>Pesanan masuk</span></div>'+
          '<div class="stat"><b>Midtrans</b><span>Pembayaran invoice · biaya admin ' + feePct() + ' — <a href="#/admin/pengaturan" style="color:var(--accent-strong);font-weight:800">detail di Pengaturan</a></span></div>';
        renderStaffOnline();
      }

      /* ---------- Karyawan Online (perintah Tuan, 10 Des 2026) ----------
         Admin lihat staf (provider top up PB + admin) yang Online /
         Offline. Online = last_seen_at dalam 5 menit terakhir.
         Heartbeat jalan untuk user yang login sebagai admin/provider. */
      var _presenceTimer = null;
      function startPresenceHeartbeat(){
        if (_presenceTimer) return;
        function beat(){ try { if (Server.user && (isAdminUser() || isTopupProviderUser())) Supa.touchPresence().catch(function(){}); } catch (e) {} }
        beat();
        _presenceTimer = setInterval(beat, 60000);
        document.addEventListener("visibilitychange", function(){ if (!document.hidden) beat(); });
      }
      function renderStaffOnline(){
        var wrap = document.getElementById("staffOnlineBox");
        var box = document.getElementById("staffOnlineList");
        if (!wrap || !box) return;
        if (!isAdminUser()) { wrap.style.display = "none"; return; }
        wrap.style.display = "";
        var btn = document.getElementById("btnRefreshStaff");
        if (btn && !btn._staffBound) { btn._staffBound = true; btn.addEventListener("click", function(){ renderStaffOnline(); }); }
        Promise.all([Supa.listStaff(), Supa.listStaffFinance().catch(function(){ return []; }), Supa.listPackageCreators().catch(function(){ return []; })]).then(function(all){
          var list = all[0], fin = all[1] || [], pkgs = all[2] || [];
          if (!list || !list.length) { box.innerHTML = '<p class="set-note">Belum ada karyawan.</p>'; return; }
          var now = Date.now();
          box.innerHTML = list.map(function(s){
            var last = s.last_seen_at ? new Date(s.last_seen_at).getTime() : 0;
            var online = last && (now - last) <= 5 * 60 * 1000;
            var when = s.last_seen_at ? new Date(s.last_seen_at).toLocaleString("id-ID") : "belum pernah aktif";
            var role = s.is_admin ? "Admin" : (s.is_topup_provider ? "Provider Top Up PB" : "Karyawan");
            /* Keuangan per karyawan — dihitung SISTEM dari pesanan yang
               dikonfirmasi atas namanya (patch 17), bukan laporan ketikan.
               Order lama sebelum patch 17 tidak tercatat namanya. */
            var my = fin.filter(function(o){ return o.processed_by === s.id; });
            var nTopup = 0, nAkun = 0, sum = 0;
            my.forEach(function(o){ sum += Number(o.total) || 0; if (o.kind === "topup") nTopup++; else if (o.kind === "akun") nAkun++; });
            var nPkg = pkgs.filter(function(p){ return p.created_by === s.id; }).length;
            var finText = my.length
              ? "Diproses: " + my.length + " pesanan • " + formatIDR(sum) + (nTopup ? " (Top Up: " + nTopup + ")" : "") + (nAkun ? " (Akun: " + nAkun + ")" : "") + " • Paket dibuat: " + nPkg
              : "Belum ada pesanan tercatat atas nama ini • Paket dibuat: " + nPkg;
            return '<div class="unit-row"><div><b>' + esc(s.name || s.email) + '</b> <span class="chip">' + role + '</span>' +
              '<div class="set-note">' + esc(s.email) + '</div>' +
              '<div class="set-note">' + finText + '</div></div>' +
              '<div><span class="chip" style="background:' + (online ? '#dcfce7;color:#166534' : '#fee2e2;color:#991b1b') + '">' + (online ? '● Online' : '○ Offline') + '</span>' +
              '<div class="set-note">' + (online ? 'Aktif' : 'Tidak aktif — terakhir ' + esc(when)) + '</div></div></div>';
          }).join("") + '<p class="set-note">Data dihitung sistem dari pesanan yang dikonfirmasi — pesanan lama sebelum fitur ini tidak tercatat namanya.</p>';
        }).catch(function(){ box.innerHTML = '<p class="set-note">Gagal memuat daftar karyawan.</p>'; });
      }

      /* ---------- Daftar Stok (admin) — model unit ----------
         Kartu per LISTING (tumpuk vertikal, HP 390px aman):
           header: foto + judul + harga + ringkasan stok
           pesanan aktif: tiap invoice dipesan + Lunas/Batal (per invoice)
           unit stok: username terlihat, password tertutup + tombol Lihat,
             chip status, hapus (hanya unit tersedia)
           form Tambah Stok: N baris username+password
           hapus listing
         Semua aksi lewat delegasi klik di #stockList (dipasang sekali). */
      function renderStockList(){
        var box=document.getElementById("stockList");if(!box)return;
        if(!isAdminUser()){box.innerHTML="";return;}
        if(!box._stockBound){
          box._stockBound=true;
          box.addEventListener("click",function(ev){
            var t=ev.target;
            if(!t||!t.closest)return;
            var sp=t.closest("[data-showpass]");
            if(sp){
              var row=sp.closest(".unit-row");if(!row)return;
              var pv=row.querySelector(".unit-pass");if(!pv)return;
              var shown=pv.getAttribute("data-shown")==="1";
              if(shown){pv.textContent="••••••••";pv.setAttribute("data-shown","0");sp.textContent="Lihat";}
              else{pv.textContent=pv.getAttribute("data-pass")||"";pv.setAttribute("data-shown","1");sp.textContent="Sembunyikan";}
              return;
            }
            var addRow=t.closest("[data-addrow]");
            if(addRow){
              var wrap=box.querySelector('[data-rows="'+addRow.getAttribute("data-addrow")+'"]');
              if(wrap)wrap.insertAdjacentHTML("beforeend",'<div class="add-stock-row"><input type="text" placeholder="Username akun" maxlength="90" /><input type="text" placeholder="Password" maxlength="90" /></div>');
              return;
            }
            var addBtn=t.closest("[data-addstock]");
            if(addBtn){addStockSubmit(Number(addBtn.getAttribute("data-addstock")));return;}
            var delUnit=t.closest("[data-delunit]");
            if(delUnit){deleteUnitSubmit(delUnit.getAttribute("data-delunit"));return;}
            var lunas=t.closest("[data-lunas]");
            if(lunas){confirmOrderSubmit(decodeURIComponent(lunas.getAttribute("data-lunas")));return;}
            var batal=t.closest("[data-batal]");
            if(batal){cancelOrderSubmit(decodeURIComponent(batal.getAttribute("data-batal")));return;}
            var del=t.closest("[data-del]");
            if(del){deleteProductSubmit(Number(del.getAttribute("data-del")));return;}
          });
        }
        paintStockList(box);
      }
      function paintStockList(box){
        box.innerHTML="";
        if(!state.products.length){box.innerHTML='<p class="stock-empty">Belum ada stok. Tambahkan akun pertama lewat halaman <a href="#/admin/tambah" style="font-weight:800;color:var(--accent-strong)">Tambah Akun</a>.</p>';return;}
        state.products.slice().sort(function(a,b){return b.id-a.id;}).forEach(function(p){
          var c=stockCounts(p);
          var item=document.createElement("div");item.className="stock-item";
          var countsLine=c.total>0?('Stok: <b>'+c.av+' tersedia</b> · '+c.di+' dipesan · '+c.te+' terjual'):'Belum ada unit stok — tambah di bawah.';
          var activeOrders=analytics.orders.filter(function(o){return o.id===p.id&&o.status==="dipesan";});
          var ordersHTML="";
          if(activeOrders.length){
            ordersHTML='<div class="stock-orders"><div class="stock-sec-title">Pesanan aktif ('+activeOrders.length+')</div>'+activeOrders.map(function(o){
              return '<div class="stock-order-row"><div class="stock-order-meta"><b>'+esc(o.invoiceNo)+'</b><span>'+esc(o.buyerName||"Pembeli")+(o.buyerEmail?" · "+esc(o.buyerEmail):"")+' · '+formatIDR(o.total)+'</span></div>'+(o.proofImage?'<a class="stock-proof" href="'+esc(o.proofImage)+'" target="_blank" rel="noopener" title="Lihat bukti pembayaran"><img src="'+esc(o.proofImage)+'" alt="Bukti pembayaran"><span class="proof-tag">Bukti diterima</span></a>':"")+'<div class="acts"><button class="mini lunas" type="button" data-lunas="'+esc(o.invoiceNo)+'">Konfirmasi Lunas</button><button class="mini" type="button" data-batal="'+esc(o.invoiceNo)+'">Batalkan Pesanan</button></div></div>';
            }).join("")+'</div>';
          }
          var units=(p.units||[]).slice().sort(function(a,b){return (Number(a.id)||0)-(Number(b.id)||0);});
          var unitsHTML="";
          if(units.length){
            unitsHTML='<div class="unit-list"><div class="stock-sec-title">Unit stok ('+units.length+')</div>'+units.map(function(u){
              var chip=u.status==="tersedia"?"Tersedia":u.status==="dipesan"?"Dipesan":"Terjual";
              var del=u.status==="tersedia"?'<button class="mini danger" type="button" data-delunit="'+u.id+'">Hapus</button>':"";
              return '<div class="unit-row"><div class="unit-cred"><span class="unit-label">Username</span><span class="unit-value">'+esc(u.username)+'</span></div><div class="unit-cred"><span class="unit-label">Password</span><span class="unit-value unit-pass" data-pass="'+esc(u.password)+'" data-shown="0">••••••••</span><button class="mini unit-toggle" type="button" data-showpass="'+u.id+'">Lihat</button></div><div class="unit-foot"><span class="unit-chip '+u.status+'">'+chip+'</span>'+del+'</div></div>';
            }).join("")+'</div>';
          }
          var addHTML='<div class="add-stock"><div class="stock-sec-title">Tambah Stok</div><div class="add-stock-rows" data-rows="'+p.id+'"><div class="add-stock-row"><input type="text" placeholder="Username akun" maxlength="90" /><input type="text" placeholder="Password" maxlength="90" /></div></div><button class="mini" type="button" data-addrow="'+p.id+'">+ Tambah baris</button><button class="mini lunas" type="button" data-addstock="'+p.id+'">Tambah Stok</button></div>';
          item.innerHTML='<div class="stock-head"><div class="thumb'+(isRankPhoto(p.photo)?' rank-photo':'')+'">'+(p.photo?'<img src="'+p.photo+'" alt="" />':'<img src="icon.png" alt="GankStore" />')+'</div><div class="meta"><b>'+esc(p.title)+"</b><span>"+esc(p.game)+" · "+formatIDR(p.price)+" · "+countsLine+"</span></div></div>"+ordersHTML+unitsHTML+addHTML+'<div class="acts"><button class="mini danger" type="button" data-del="'+p.id+'">Hapus Listing</button></div>';
          box.appendChild(item);
        });
      }
      function addStockSubmit(productId){
        var p=state.products.find(function(x){return x.id===productId;});if(!p)return;
        var box=document.getElementById("stockList");if(!box)return;
        var wrap=box.querySelector('[data-rows="'+productId+'"]');if(!wrap)return;
        var units=[];
        var bad=false;
        wrap.querySelectorAll(".add-stock-row").forEach(function(r){
          var ins=r.querySelectorAll("input");
          var u=(ins[0].value||"").trim(), pw=ins[1].value||"";
          if(!u&&!pw)return;
          if(!u||!pw){bad=true;return;}
          units.push({username:u,password:pw});
        });
        if(bad){showToast("Tiap baris Tambah Stok wajib diisi username dan password.");return;}
        if(!units.length){showToast("Isi dulu username + password unit yang mau ditambah.");return;}
        function done(n){
          /* Jumlah stok dihitung dari listProducts — perbarui lokal
             supaya ringkasan stok langsung benar tanpa menunggu
             refresh penuh (unit baru semuanya 'tersedia'). */
          p.stockAvailable+=n;p.stockTotal+=n;p.status=pStatus(p);p.sold=(p.status==="terjual");
          logActivity("stok",'Stok ditambah: '+n+' unit untuk "'+p.title+'".');
          showToast(n+" unit stok ditambahkan ke \""+p.title+"\".");
          if(Server.enabled){loadUnitsForAdmin().then(function(){render();});}
          else render();
        }
        if(Server.enabled){
          api("/api/products/"+productId+"/stock",{method:"POST",body:{units:units}}).then(function(r){
            done(r&&r.added?r.added:units.length);
          }).catch(function(){showToast("Gagal menambah stok di server. Coba lagi.");});
          return;
        }
        units.forEach(function(u){p.units.push({id:"L"+(++state.unitSeq),username:u.username,password:u.password,status:"tersedia",invoiceNo:""});});
        syncLocalStock(p);
        done(units.length);
      }
      function deleteUnitSubmit(unitId){
        var sid=String(unitId);
        if(Server.enabled){
          api("/api/stock-units/"+encodeURIComponent(unitId),{method:"DELETE"}).then(function(){
            state.products.forEach(function(p){
              if((p.units||[]).some(function(u){return String(u.id)===sid;})){p.stockAvailable=Math.max(0,p.stockAvailable-1);p.stockTotal=Math.max(0,p.stockTotal-1);p.status=pStatus(p);p.sold=(p.status==="terjual");}
            });
            loadUnitsForAdmin().then(function(){render();showToast("Unit stok dihapus.");});
          }).catch(function(){showToast("Gagal menghapus unit — mungkin unit sedang dipesan.");});
          return;
        }
        var found=false;
        state.products.forEach(function(p){
          var before=(p.units||[]).length;
          p.units=(p.units||[]).filter(function(u){return String(u.id)!==sid;});
          if(p.units.length!==before){found=true;syncLocalStock(p);}
        });
        if(found){render();showToast("Unit stok dihapus.");}
      }
      function confirmOrderSubmit(invNo){
        var ord=findOrder(invNo);if(!ord){showToast("Invoice pesanan tidak ditemukan.");return;}
        var p=state.products.find(function(x){return x.id===ord.id;});
        if(Server.enabled){
          api("/api/orders/"+encodeURIComponent(invNo)+"/confirm",{method:"POST"}).then(function(u){
            var uo=serverOrderToLocal(u);
            analytics.orders.forEach(function(o){if(o.invoiceNo===uo.invoiceNo){o.status="terjual";o.time=uo.time;o.credPending=uo.credPending;o.credRevealed=false;}});
            if(p){p.stockDipesan=Math.max(0,p.stockDipesan-1);p.stockTerjual++;p.status=pStatus(p);p.sold=(p.status==="terjual");}
            logActivity("lunas",'Pembayaran lunas dikonfirmasi — "'+ord.title+'" resmi TERJUAL ('+formatIDR(ord.price)+")."+(uo.credPending?" Username & password akun dipindah ke invoice pembeli untuk ditampilkan satu kali, lalu dihapus dari stok.":""));
            if(p)showEventPopup(p,"lunas");
            loadUnitsForAdmin().then(function(){render();});
            showToast('Lunas! "'+ord.title+'" Terjual.'+(uo.credPending?" Data akun menunggu ditampilkan satu kali ke pembeli di halaman sukses.":""));
          }).catch(function(){showToast("Gagal konfirmasi lunas di server.");});
          return;
        }
        /* Mode lokal: unit yang terikat invoice jadi terjual, kredensial
           pindah ke order untuk ditampilkan satu kali ke pembeli. */
        var unit=null;
        if(p)(p.units||[]).forEach(function(u){if(!unit&&u.invoiceNo===invNo)unit=u;});
        var hasCred=!!(unit&&unit.username&&unit.password);
        if(unit){ord.credUser=unit.username;ord.credPass=unit.password;unit.status="terjual";}
        ord.status="terjual";ord.time=timeStr();
        if(hasCred){ord.credPending=true;ord.credRevealed=false;}
        if(p)syncLocalStock(p);
        logActivity("lunas",'Pembayaran lunas dikonfirmasi — "'+ord.title+'" resmi TERJUAL ('+formatIDR(ord.price)+")."+(hasCred?" Username & password akun dipindah ke invoice pembeli untuk ditampilkan satu kali, lalu dihapus dari stok.":""));
        if(p)showEventPopup(p,"lunas");
        render();showToast('Lunas! "'+ord.title+'" Terjual.'+(hasCred?" Data akun menunggu ditampilkan satu kali ke pembeli di halaman sukses.":""));
      }
      function cancelOrderSubmit(invNo){
        var ord=findOrder(invNo);if(!ord){showToast("Invoice pesanan tidak ditemukan.");return;}
        var p=state.products.find(function(x){return x.id===ord.id;});
        if(Server.enabled){
          api("/api/orders/"+encodeURIComponent(invNo)+"/cancel",{method:"POST"}).then(function(u){
            analytics.orders.forEach(function(o){if(o.invoiceNo===u.invoice_no)o.status="dibatalkan";});
            if(p){p.stockDipesan=Math.max(0,p.stockDipesan-1);p.stockAvailable++;p.status=pStatus(p);p.sold=false;}
            logActivity("batal",'Pesanan "'+ord.title+'" dibatalkan admin — invoice ditandai Dibatalkan, 1 unit stok tersedia lagi, kredensial tetap tersimpan di stok.');
            loadUnitsForAdmin().then(function(){render();});
            showToast('Pesanan "'+ord.title+'" dibatalkan. 1 unit stok tersedia lagi.');
          }).catch(function(){showToast("Gagal membatalkan pesanan di server.");});
          return;
        }
        ord.status="dibatalkan";ord.time=timeStr();
        if(p){(p.units||[]).forEach(function(u){if(u.invoiceNo===invNo){u.status="tersedia";u.invoiceNo="";}});syncLocalStock(p);}
        logActivity("batal",'Pesanan "'+ord.title+'" dibatalkan admin — invoice ditandai Dibatalkan, 1 unit stok tersedia lagi, kredensial tetap tersimpan di stok.');
        render();showToast('Pesanan "'+ord.title+'" dibatalkan. 1 unit stok tersedia lagi.');
      }
      function deleteProductSubmit(id){
        if(Server.enabled){
          api("/api/products/"+id,{method:"DELETE"}).then(function(){
            state.products=state.products.filter(function(x){return x.id!==id;});
            render();showToast("Listing dihapus dari stok.");
          }).catch(function(){showToast("Gagal menghapus di server — mungkin ada unit yang sedang dipesan.");});
          return;
        }
        state.products=state.products.filter(function(x){return x.id!==id;});
        analytics.orders=analytics.orders.filter(function(o){return o.id!==id;});
        render();showToast("Listing dihapus dari stok.");
      }

      /* ---------- kartu Masuk / Daftar TERPISAH ---------- */
      /* Primitif kartu saja (tanpa lampu): dipakai oleh setAuthView
         di js/lamp.js. */
      function showAuthCard(which){
        var isLogin=which==="login";
        var lc=document.getElementById("loginCard"),rc=document.getElementById("registerCard");
        if(lc)lc.hidden=!isLogin;
        if(rc)rc.hidden=isLogin;
      }
      /* Satu-satunya jalur ganti kartu + lampu: semua pemindah
         (tali, kepala lampu, tautan teks, pemrograman) lewat
         window.setAuthView di js/lamp.js — kalau lampu belum
         termuat, fallback ke kartu saja. */
      function switchAuthView(which){
        if(typeof window.setAuthView==="function")window.setAuthView(which);
        /* lamp.js belum termuat (app.js jalan duluan): kartu diganti
           sekarang, lampunya menyusul saat lamp.js init membaca
           flag ini. */
        else{window.__pendingAuthView=which;showAuthCard(which);}
      }
      /* ---------- login Google LANGSUNG (GIS + signInWithIdToken) ---------- */
      /* Seperti RekberSTORE: tombol Google dirender GIS dari
         gankstore.my.id, token ID diteruskan ke Supabase — TANPA
         redirect hosted-OAuth ke supabase.co, jadi layar pilih akun
         Google tertulis "Lanjutkan ke gankstore.my.id".
         Nonce (pola Supabase + GIS): rawNonce acak dibuat per
         inisialisasi dan disimpan di sessionStorage; ke Google
         dikirim SHA-256(rawNonce), ke Supabase dikirim rawNonce —
         Supabase me-hash sendiri lalu membandingkan dengan claim
         nonce di token. TIDAK ada lagi endpoint /api/auth/google. */
      /* Tombol Google ada di KEDUA kartu (di bawah tombol submit):
         pesan + fallback ditampilkan di kedua kartu sekaligus, dan
         GIS merender tombol ke kedua wadah dengan callback yang sama.
         Error Google ditampilkan di kartu yang sedang terlihat. */
      function googleErrorId(){var r=document.getElementById("registerCard");return (r&&!r.hidden)?"registerError":"loginError";}
      function googleMsgShow(text,showRetry){["Login","Register"].forEach(function(s){var m=document.getElementById("googleMsg"+s);if(m)m.textContent=text;var f=document.getElementById("googleFallback"+s);if(f)f.hidden=false;var b=document.getElementById("googleRetryBtn"+s);if(b)b.hidden=!showRetry;});}
      function googleMsgHide(){["Login","Register"].forEach(function(s){var f=document.getElementById("googleFallback"+s);if(f)f.hidden=true;});}
var _googleTries = 0;
var _googleServerRetried = false;
var _googleInitialized = false;
function googleNonceRaw(){
  /* Nonce mentah baru (32 byte acak -> hex) per inisialisasi. */
  var bytes = new Uint8Array(32);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
  else { for (var i=0;i<32;i++) bytes[i]=Math.floor(Math.random()*256); }
  var raw = Array.prototype.map.call(bytes,function(b){return ("0"+b.toString(16)).slice(-2);}).join("");
  try { sessionStorage.setItem("gs_google_nonce", raw); } catch (e) {}
  return raw;
}
function sha256Hex(str){
  if (window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
    var data = new TextEncoder().encode(str);
    return window.crypto.subtle.digest("SHA-256", data).then(function(buf){
      return Array.prototype.map.call(new Uint8Array(buf),function(b){return ("0"+b.toString(16)).slice(-2);}).join("");
    });
  }
  return Promise.resolve(str);
}
function handleGoogleCredential(resp){
  if (!resp || !resp.credential) { formError(googleErrorId(),"Login Google gagal. Coba lagi."); return; }
  var nonce = "";
  try { nonce = sessionStorage.getItem("gs_google_nonce") || ""; } catch (e) {}
  if (!nonce) { formError(googleErrorId(),"Login Google gagal. Coba lagi."); return; }
  try { sessionStorage.setItem("gs_after_oauth", location.hash || "#/"); } catch (e) {}
  Supa.signInWithIdToken(resp.credential, nonce).then(function(r){
    Server.user = { name: r.name, email: r.email, is_admin: !!r.is_admin, is_topup_provider: !!r.is_topup_provider };
    afterLogin(Server.user); refreshServerData();
  }).catch(function(){
    formError(googleErrorId(),"Login Google ditolak oleh server. Coba lagi atau pakai email + password.");
  });
}
function initGoogleSignIn(){
  /* Dua wadah (satu per kartu); lebar tombol diambil dari wadah yang
     terlihat — wadah di kartu yang tersembunyi lebarnya 0. GIS boleh
     merender ke dua wadah dengan satu initialize + callback yang sama;
     iframe tidak dipindah-pindah antar kartu. */
  var wraps=[document.getElementById("googleBtnWrapLogin"),document.getElementById("googleBtnWrapRegister")];
  if (!wraps[0]||!wraps[1]) return;
  function setWraps(display){wraps.forEach(function(w){if(w)w.style.display=display;});}
  var GOOGLE_CLIENT_ID = (window.GS_CONFIG && window.GS_CONFIG.GOOGLE_CLIENT_ID) || "";
  if (!Server.enabled) {
    if (!_googleServerRetried) {
      _googleServerRetried = true;
      setTimeout(function(){ initServer().then(function(){ _googleTries = 0; initGoogleSignIn(); }); }, 1000);
      return;
    }
    setWraps("none");
    googleMsgShow("Login Google butuh koneksi ke server toko — pakai email + password di atas.", true);
    return;
  }
  _googleServerRetried = false;
  googleMsgHide();
  setWraps("");
  if (!GOOGLE_CLIENT_ID) {
    setWraps("none");
    googleMsgShow("Login Google belum terhubung — pakai email + password di atas.", true);
    return;
  }
  if (!window.Supa || !Supa.ready) {
    setWraps("none");
    googleMsgShow("Login Google belum terhubung — pakai email + password di atas.", true);
    return;
  }
  if (!window.google || !window.google.accounts || !window.google.accounts.id) {
    if (_googleTries < 10) { _googleTries++; setTimeout(initGoogleSignIn, 500); return; }
    setWraps("none");
    googleMsgShow("Login Google tidak bisa dimuat — pakai email + password di atas.", true);
    return;
  }
  if (_googleInitialized) return;
  _googleInitialized = true;
  var rawNonce = googleNonceRaw();
  sha256Hex(rawNonce).then(function(hashedNonce){
    try {
      window.google.accounts.id.initialize({ client_id: GOOGLE_CLIENT_ID, callback: handleGoogleCredential, nonce: hashedNonce, ux_mode: "popup" });
      var vis = wraps[0].clientWidth ? wraps[0] : wraps[1];
      var w = vis.clientWidth || 320; if (w < 200) w = 200; if (w > 400) w = 400;
      wraps.forEach(function(wrap){
        window.google.accounts.id.renderButton(wrap, { theme: "outline", size: "large", width: w, text: "continue_with" });
      });
    } catch (e) {
      _googleInitialized = false;
      setWraps("none");
      googleMsgShow("Login Google tidak bisa dimuat — pakai email + password di atas.", true);
    }
  }).catch(function(){
    _googleInitialized = false;
    setWraps("none");
    googleMsgShow("Login Google tidak bisa dimuat — pakai email + password di atas.", true);
  });
}
      /* Tombol "Coba lagi" di pesan Google (satu per kartu): sambung
         ulang ke server lalu coba inisialisasi Google lagi — tanpa
         reload halaman. */
      (function(){
        ["Login","Register"].forEach(function(s){
          var b=document.getElementById("googleRetryBtn"+s);
          if(!b)return;
          b.addEventListener("click",function(){
            _googleTries=0;_googleServerRetried=false;_googleInitialized=false;
            googleMsgHide();
            initServer().then(function(){initGoogleSignIn();});
          });
        });
      })();
      function formError(id,msg){var e=document.getElementById(id);e.textContent=msg;e.classList.add("show");}
      function clearError(id){document.getElementById(id).classList.remove("show");}
      document.getElementById("loginForm").addEventListener("submit",function(ev){
        ev.preventDefault();clearError("loginError");
        var email=document.getElementById("liEmail").value.trim().toLowerCase();
        var pass=document.getElementById("liPass").value;
        if(!validEmail(email)){formError("loginError","Format email tidak valid. Cek lagi alamat emailnya.");return;}
        if(!pass){formError("loginError","Password belum diisi.");return;}
        if(Server.enabled){
          api("/api/auth/login",{method:"POST",body:{email:email,password:pass}}).then(function(r){
            setToken(r.token);Server.user={name:r.name,email:r.email,is_admin:!!r.is_admin,is_topup_provider:!!r.is_topup_provider};
            ev.target.reset();afterLogin(Server.user);refreshServerData();
          }).catch(function(){formError("loginError","Email atau password salah, atau server tidak bisa dihubungi.");});
          return;
        }
        var users=loadUsers(),found=null;
        users.forEach(function(u){if(u.email===email)found=u;});
        if(!found){formError("registerError","Email ini belum terdaftar. Daftar dulu — emailnya sudah terisi di bawah.");switchAuthView("register");document.getElementById("rgEmail").value=email;return;}
        if(found.pass!==hashPw(pass)){formError("loginError","Password salah. Coba lagi.");return;}
        setSession(email);ev.target.reset();afterLogin(found);
      });
      document.getElementById("registerForm").addEventListener("submit",function(ev){
        ev.preventDefault();clearError("registerError");
        var name=document.getElementById("rgName").value.trim();
        var email=document.getElementById("rgEmail").value.trim().toLowerCase();
        var pass=document.getElementById("rgPass").value;
        var pass2=document.getElementById("rgPass2").value;
        if(!name){formError("registerError","Nama belum diisi.");return;}
        if(!validEmail(email)){formError("registerError","Format email tidak valid. Cek lagi alamat emailnya.");return;}
        if(pass.length<6){formError("registerError","Password minimal 6 karakter.");return;}
        if(pass!==pass2){formError("registerError","Ulangi password tidak sama dengan password.");return;}
        if(Server.enabled){
          api("/api/auth/register",{method:"POST",body:{name:name,email:email,password:pass}}).then(function(r){
            setToken(r.token);Server.user={name:r.name,email:r.email,is_admin:!!r.is_admin,is_topup_provider:!!r.is_topup_provider};
            ev.target.reset();
            showToast("Akun berhasil dibuat. Selamat datang, "+name.split(" ")[0]+"!");
            afterLogin(Server.user);refreshServerData();
          }).catch(function(e){formError("registerError",e&&e.message==="needs_confirmation"?"Akun dibuat — cek email kamu untuk konfirmasi, lalu masuk.":"Email ini sudah terdaftar, atau server tidak bisa dihubungi.");});
          return;
        }
        var users=loadUsers(),dup=false;
        users.forEach(function(u){if(u.email===email)dup=true;});
        if(dup){formError("registerError","Email ini sudah terdaftar. Masuk lewat kartu Masuk.");return;}
        var nu={name:name,email:email,pass:hashPw(pass)};
        users.push(nu);saveUsers(users);setSession(email);ev.target.reset();
        showToast("Akun berhasil dibuat. Selamat datang, "+name.split(" ")[0]+"!");
        afterLogin(nu);
      });
      function doLogout(){
        if(Server.enabled){api("/api/auth/logout",{method:"POST"}).catch(function(){});setToken(null);Server.user=null;}
        setSession(null);pendingAdmin=false;renderAuth();showToast("Kamu sudah keluar.");location.hash="#/";if(getRoute().page==="beranda")applyRoute();
      }
      document.getElementById("btnLogout").addEventListener("click",doLogout);
      var btnSideLogout=document.getElementById("btnSideLogout");
      if(btnSideLogout)btnSideLogout.addEventListener("click",doLogout);

      /* ---------- support: Jarvis — Support GankStore ---------- */
      var LS_SUPPORT="gankstore_support_messages";
      function loadLocalSupport(){try{var m=JSON.parse(localStorage.getItem(LS_SUPPORT)||"[]");return Array.isArray(m)?m:[];}catch(e){return[];}}
      function saveLocalSupport(m){try{localStorage.setItem(LS_SUPPORT,JSON.stringify(m));}catch(e){}}
      function renderSupportPage(){
        var note=document.getElementById("supportNote");if(!note)return;
        note.textContent=Server.enabled
          ?"Pesanmu tersimpan dan dibaca tim toko."
          :"Pesanmu tersimpan di perangkat ini. Untuk respon tercepat, hubungi langsung via WhatsApp di atas.";
      }
      document.getElementById("supportForm").addEventListener("submit",function(ev){
        ev.preventDefault();clearError("supportError");
        var name=document.getElementById("sName").value.trim();
        var contact=document.getElementById("sContact").value.trim();
        var topic=document.getElementById("sTopic").value;
        var message=document.getElementById("sMessage").value.trim();
        if(!name){formError("supportError","Nama belum diisi.");return;}
        if(!contact){formError("supportError","Email / WhatsApp belum diisi — kami butuh ini untuk membalasmu.");return;}
        if(message.length<3){formError("supportError","Pesan terlalu pendek. Tulis masalahmu, sertakan nomor invoice bila ada.");return;}
        var done=function(local){
          ev.target.reset();renderSupportPage();
          showToast(local?"Pesan tersimpan di perangkat ini. Untuk respon tercepat, hubungi via WhatsApp.":"Pesan terkirim. Jarvis — Support GankStore akan menindaklanjutinya.");
        };
        if(Server.enabled){
          api("/api/support",{method:"POST",body:{name:name,contact:contact,topic:topic,message:message}}).then(function(){done(false);}).catch(function(){showToast("Gagal mengirim ke server. Coba lagi, atau hubungi langsung via WhatsApp.");});
          return;
        }
        var list=loadLocalSupport();
        list.unshift({id:Date.now(),name:name,contact:contact,topic:topic,message:message,status:"baru",created_at:new Date().toLocaleString("id-ID")});
        saveLocalSupport(list);
        done(true);
      });
      function supportItemHTML(m){
        var replied=m.status==="dibalas";
        var isKomplain=m.topic==="Komplain";
        return '<div class="support-item"'+(isKomplain?' style="border-left:4px solid #dc2626"':"")+'><div class="support-meta"><b>'+esc(m.name)+'</b><span>'+esc(m.contact)+'</span><span class="support-topic"'+(isKomplain?' style="background:#fee2e2;color:#991b1b;font-weight:800"':"")+'>'+esc(m.topic)+'</span><span>'+esc(m.created_at||"")+'</span><span class="support-status '+(replied?"done":"")+'">'+(replied?"Sudah dibalas":"Baru")+'</span></div><p>'+esc(m.message)+'</p>'+(replied?"":'<button class="mini lunas" type="button" data-replied="'+m.id+'">Tandai sudah dibalas</button>')+"</div>";
      }
      function renderSupportAdmin(){
        var box=document.getElementById("supportMsgList");if(!box)return;
        if(!isAdminUser()){box.innerHTML="";return;}
        function paint(list){
          if(!list.length){box.innerHTML='<p class="stock-empty">Belum ada pesan support masuk.</p>';return;}
          box.innerHTML=list.map(supportItemHTML).join("");
          box.querySelectorAll("[data-replied]").forEach(function(b){b.addEventListener("click",function(){
            var id=b.getAttribute("data-replied");
            if(Server.enabled){
              api("/api/support/"+encodeURIComponent(id)+"/replied",{method:"POST"}).then(function(){renderSupportAdmin();showToast("Pesan ditandai sudah dibalas.");}).catch(function(){showToast("Gagal menandai di server.");});
              return;
            }
            var l=loadLocalSupport();l.forEach(function(m){if(String(m.id)===String(id))m.status="dibalas";});
            saveLocalSupport(l);renderSupportAdmin();showToast("Pesan ditandai sudah dibalas.");
          });});
        }
        if(Server.enabled){
          api("/api/support").then(function(list){paint(list||[]);}).catch(function(){box.innerHTML='<p class="stock-empty">Gagal memuat pesan dari server. Coba muat ulang halaman.</p>';});
          return;
        }
        paint(loadLocalSupport());
      }

      /* ---------- Live chat admin (#/admin/chat) ---------- */
      var liveChatState = { chats: [], openId: null, lastMsgId: 0, timer: null, tick: 0 };
      function liveChatTime(ts){
        try { return new Date(ts).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); }
        catch (e) { return ""; }
      }
      function liveChatRowHTML(c){
        var open = c.status !== "closed";
        var who = esc(c.buyer_name || c.buyer_contact || "Pembeli");
        return '<button type="button" class="livechat-row' + (liveChatState.openId === c.id ? " active" : "") + '" data-chat="' + esc(c.id) + '">' +
          '<span class="livechat-who">' + who + (open ? ' <i class="livechat-dot"></i>' : "") + "</span>" +
          '<span class="livechat-preview">' + esc(c.last_message || "Belum ada pesan.") + "</span>" +
          '<span class="livechat-meta">' + esc(liveChatTime(c.updated_at)) + " · " + (open ? "Terbuka" : "Selesai") + "</span></button>";
      }
      function paintLiveChatList(){
        var box = document.getElementById("liveChatList"); if (!box) return;
        if (!liveChatState.chats.length) { box.innerHTML = '<p class="stock-empty">Belum ada chat masuk.</p>'; return; }
        box.innerHTML = liveChatState.chats.map(liveChatRowHTML).join("");
        box.querySelectorAll("[data-chat]").forEach(function (b) {
          b.addEventListener("click", function () { openLiveChat(b.getAttribute("data-chat")); });
        });
      }
      function paintLiveChatConversation(list){
        var box = document.getElementById("liveChatMessages"); if (!box) return;
        if (!list.length) { box.innerHTML = '<p class="stock-empty">Belum ada pesan di chat ini.</p>'; return; }
        box.innerHTML = list.map(function (m) {
          return '<div class="chat-msg ' + (m.sender === "admin" ? "me" : "ai") + '">' + esc(m.text).replace(/\n/g, "<br>") +
            '<span class="chat-time">' + esc(liveChatTime(m.created_at)) + "</span></div>";
        }).join("");
        box.scrollTop = box.scrollHeight;
      }
      function loadLiveChatList(){
        return api("/api/live-chats").then(function (list) {
          liveChatState.chats = list || [];
          paintLiveChatList();
          var head = document.getElementById("liveChatHead");
          if (head && liveChatState.openId) {
            var c = liveChatState.chats.find(function (x) { return x.id === liveChatState.openId; });
            if (c) head.textContent = (c.buyer_name || c.buyer_contact || "Pembeli") + " — " + (c.status === "closed" ? "Selesai" : "Terbuka");
          }
        }).catch(function () {});
      }
      function loadLiveChatMessages(){
        if (!liveChatState.openId) return Promise.resolve();
        return api("/api/live-chats/" + encodeURIComponent(liveChatState.openId) + "/messages").then(function (list) {
          paintLiveChatConversation(list || []);
        }).catch(function () {});
      }
      function openLiveChat(id){
        liveChatState.openId = id;
        paintLiveChatList();
        loadLiveChatMessages();
        var box = document.getElementById("liveChatMessages");
        if (box) box.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      /* ---------- Pengaturan Toko lengkap (12 Nov 2026) ----------
         Isi form dari tabel settings (server = sumber kebenaran), simpan
         per kartu lewat Supa.updateSetting (RLS: hanya admin). Saklar
         disimpan langsung saat diubah; input teks/% + pengumuman lewat
         tombol Simpan. Setelah simpan, GS_STORE + ticker dimuat ulang. */
      function renderSettingsAdmin(){
        if (!isAdminUser()) { showToast("Hanya admin yang bisa membuka Pengaturan Toko."); return; }
        var $ = function(id){ return document.getElementById(id); };
        function val(id){ var el = $(id); return el ? String(el.value || "") : ""; }
        function setVal(id, v){ var el = $(id); if (el) el.value = v; }
        function setTxt(id, t){ var el = $(id); if (el) el.textContent = t; }
        function note(id, t){ setTxt(id, t); }
        var busy = false;
        function fillFeeExample(){
          var inp = $("setFeeRate");
          var pct = inp ? parseFloat(inp.value) : NaN;
          if (isNaN(pct)) pct = Math.round(storeFeeRate() * 100);
          var fee = Math.round(1000 * pct / 100);
          setTxt("feeExample", "Contoh: akun Rp1.000 → admin Rp" + fee.toLocaleString("id-ID") + " → total Rp" + (1000 + fee).toLocaleString("id-ID"));
        }
        function save(keys, noteId, okMsg){
          if (busy) return Promise.resolve(false);
          if (!window.Supa || !Supa.updateSetting) { note(noteId, "Gagal: Supabase belum terhubung."); return Promise.resolve(false); }
          busy = true;
          note(noteId, "Menyimpan…");
          var chain = Promise.resolve();
          keys.forEach(function(kv){
            chain = chain.then(function(){ return Supa.updateSetting(kv[0], kv[1]); });
          });
          return chain.then(function(){
            return Supa.getSettings(true).then(function(s){ applyStoreSettings(s || {}); }).catch(function(){});
          }).then(function(){
            busy = false;
            try { renderTicker(); } catch (e) {}
            note(noteId, okMsg || "Tersimpan.");
            showToast(okMsg || "Pengaturan tersimpan.");
            fillFeeExample();
            return true;
          }).catch(function(e){
            busy = false;
            note(noteId, "Gagal menyimpan: " + (e && e.message ? e.message : "server tidak terjangkau"));
            return false;
          });
        }
        /* getSettings/listPushSubscriptions bisa throw SINKRON bila klien
           Supabase belum ada (CDN gagal dimuat) — bungkus supaya halaman
           Pengaturan tetap tampil dengan nilai default, bukan crash. */
        function safeSettings(){ try { return (window.Supa && Supa.getSettings) ? Supa.getSettings(true) : Promise.resolve({}); } catch (e) { return Promise.resolve({}); } }
        function safePushList(){ try { return (window.Supa && Supa.listPushSubscriptions) ? Supa.listPushSubscriptions() : Promise.resolve([]); } catch (e) { return Promise.resolve([]); } }
        safeSettings().catch(function(){ return {}; }).then(function(s){
          s = s || {};
          setVal("setStoreName", s.store_name || "GankStore");
          setVal("setStoreTagline", s.store_tagline || "");
          setVal("setStoreWa", s.store_whatsapp || "6289681992892");
          setVal("setStoreEmail", s.store_email || "panglimaa09@gmail.com");
          setVal("setStoreTelegram", s.store_telegram || "");
          setVal("setFeeRate", String(Math.round((parseFloat(s.admin_fee_rate) || 0.10) * 1000) / 10));
          var tm = $("setTopupMaint"); if (tm) tm.checked = String(s.topup_maintenance || "true") === "true";
          setTxt("topupMaintState", String(s.topup_maintenance || "true") === "true" ? "Maintenance — pembeli tidak bisa order top up." : "Aktif — pembeli bisa order top up.");
          var sc = $("setStoreClosed"); if (sc) sc.checked = String(s.store_closed || "false") === "true";
          setTxt("closedState", String(s.store_closed || "false") === "true" ? "Tutup. Tombol Beli dinonaktifkan." : "Buka. Pembeli bisa membeli.");
          setVal("setAnnouncement", s.announcement || "");
          fillFeeExample();
        });
        api("/api/topup/packages").catch(function(){ return []; }).then(function(list){ setTxt("tpPkgCount", String((list || []).length)); });
        safePushList().catch(function(){ return []; }).then(function(list){ setTxt("pushCount", String((list || []).length)); });
        var b1 = $("btnSaveProfile");
        if (b1 && !b1._wired) { b1._wired = true; b1.addEventListener("click", function(){
          var wa = val("setStoreWa").replace(/\D/g, "");
          if (!wa) { note("profileNote", "Nomor WhatsApp wajib diisi (angka saja, diawali 62)."); return; }
          var email = val("setStoreEmail").trim();
          if (email && email.indexOf("@") < 0) { note("profileNote", "Email tidak valid."); return; }
          save([["store_name", val("setStoreName").trim() || "GankStore"], ["store_tagline", val("setStoreTagline").trim()], ["store_whatsapp", wa], ["store_email", email], ["store_telegram", val("setStoreTelegram").trim().replace(/^@/, "")]], "profileNote", "Profil toko tersimpan.");
        }); }
        var b2 = $("btnSaveFee");
        if (b2 && !b2._wired) { b2._wired = true; b2.addEventListener("click", function(){
          var pct = parseFloat(val("setFeeRate"));
          if (isNaN(pct) || pct < 0 || pct > 50) { note("feeNote", "Isi biaya admin 0–50 (%)."); return; }
          save([["admin_fee_rate", String(pct / 100)]], "feeNote", "Biaya admin " + pct + "% tersimpan — berlaku untuk invoice baru.");
        }); }
        var fi = $("setFeeRate");
        if (fi && !fi._wired) { fi._wired = true; fi.addEventListener("input", fillFeeExample); }
        var tm2 = $("setTopupMaint");
        if (tm2 && !tm2._wired) { tm2._wired = true; tm2.addEventListener("change", function(){
          save([["topup_maintenance", tm2.checked ? "true" : "false"]], "topupNote", tm2.checked ? "Top Up maintenance aktif. Pembeli tidak bisa order." : "Top Up dibuka kembali.");
          setTxt("topupMaintState", tm2.checked ? "Maintenance aktif. Pembeli tidak bisa order top up." : "Aktif. Pembeli bisa order top up.");
          if (window.GS_CONFIG) window.GS_CONFIG.TOPUP_MAINTENANCE = tm2.checked;
          if (window.updateTopupMaintUI) window.updateTopupMaintUI(tm2.checked);
        }); }
        var sc2 = $("setStoreClosed");
        if (sc2 && !sc2._wired) { sc2._wired = true; sc2.addEventListener("change", function(){
          save([["store_closed", sc2.checked ? "true" : "false"]], "storeNote", sc2.checked ? "Toko ditutup sementara." : "Toko dibuka kembali.");
          setTxt("closedState", sc2.checked ? "Tutup. Tombol Beli dinonaktifkan." : "Buka. Pembeli bisa membeli.");
          if (window.GS_STORE) window.GS_STORE.closed = sc2.checked;
          try { renderTicker(); } catch (e) {}
        }); }
        var b3 = $("btnSaveStore");
        if (b3 && !b3._wired) { b3._wired = true; b3.addEventListener("click", function(){
          save([["announcement", val("setAnnouncement").trim()]], "storeNote", "Pengumuman tersimpan — tampil di ticker beranda.");
        }); }
      }
      function renderLiveChatAdmin(){
        if (!isAdminUser()) return;
        var listBox = document.getElementById("liveChatList"); if (!listBox) return;
        if (!Server.enabled) { listBox.innerHTML = '<p class="stock-empty">Live chat butuh server Supabase.</p>'; return; }
        var form = document.getElementById("adminChatForm");
        if (form && !form.dataset.wired) {
          form.dataset.wired = "1";
          form.addEventListener("submit", function (ev) { ev.preventDefault(); sendAdminReply(); });
          var bClose = document.getElementById("adminChatClose");
          if (bClose) bClose.addEventListener("click", function () { setLiveChatStatus("closed"); });
          var bOpen = document.getElementById("adminChatReopen");
          if (bOpen) bOpen.addEventListener("click", function () { setLiveChatStatus("open"); });
          var bOn = document.getElementById("btnEnablePush");
          if (bOn) bOn.addEventListener("click", enablePush);
          var bTest = document.getElementById("btnTestPush");
          if (bTest) bTest.addEventListener("click", sendTestPush);
          var bOff = document.getElementById("btnDisablePush");
          if (bOff) bOff.addEventListener("click", disablePush);
        }
        loadLiveChatList();
        refreshPushStatus();
        if (liveChatState.timer) clearInterval(liveChatState.timer);
        liveChatState.timer = setInterval(function () {
          if (getRoute().page !== "admin-chat") { clearInterval(liveChatState.timer); liveChatState.timer = null; return; }
          liveChatState.tick++;
          if (liveChatState.tick % 2 === 0) loadLiveChatList();
          loadLiveChatMessages();
        }, 3000);
      }
      function sendAdminReply(){
        var inp = document.getElementById("adminChatInput");
        if (!inp || !liveChatState.openId) { showToast("Pilih chat dulu."); return; }
        var text = inp.value.trim();
        if (!text) return;
        if (text.length > 1000) text = text.slice(0, 1000);
        inp.value = "";
        api("/api/live-chats/" + encodeURIComponent(liveChatState.openId) + "/messages", {
          method: "POST", body: { sender: "admin", text: text },
        }).then(function () { loadLiveChatMessages(); loadLiveChatList(); })
          .catch(function () { showToast("Gagal mengirim balasan."); });
      }
      function setLiveChatStatus(status){
        if (!liveChatState.openId) { showToast("Pilih chat dulu."); return; }
        api("/api/live-chats/" + encodeURIComponent(liveChatState.openId) + "/status", {
          method: "POST", body: { status: status },
        }).then(function () { loadLiveChatList(); showToast(status === "closed" ? "Chat ditandai selesai." : "Chat dibuka lagi."); })
          .catch(function () { showToast("Gagal mengubah status."); });
      }

      /* ---------- Web Push: langganan notifikasi perangkat admin ---------- */
      function pushVapidKey(){ return (window.GS_CONFIG && window.GS_CONFIG.VAPID_PUBLIC_KEY) || ""; }
      function pushSupported(){ return ("serviceWorker" in navigator) && ("PushManager" in window) && ("Notification" in window); }
      function urlB64ToUint8(s){
        var b64 = s.replace(/-/g, "+").replace(/_/g, "/");
        var pad = b64.length % 4;
        if (pad) b64 += new Array(5 - pad).join("=");
        var bin = atob(b64);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      }
      function b64urlEncode(buf){
        var bytes = new Uint8Array(buf);
        var s = "";
        for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      }
      function refreshPushStatus(){
        var st = document.getElementById("pushStatus"); if (!st) return;
        var bOn = document.getElementById("btnEnablePush");
        var bTest = document.getElementById("btnTestPush");
        var bOff = document.getElementById("btnDisablePush");
        function show(on, test, off){ if (bOn) bOn.hidden = !on; if (bTest) bTest.hidden = !test; if (bOff) bOff.hidden = !off; }
        if (!pushSupported()) { st.textContent = "Perangkat / browser ini tidak mendukung push notification. Buka situs di Chrome asli."; show(false, false, false); return; }
        if (!pushVapidKey()) { st.textContent = "Kunci push belum siap (setup server belum selesai)."; show(false, false, false); return; }
        navigator.serviceWorker.ready.then(function (reg) {
          return reg.pushManager.getSubscription();
        }).then(function (sub) {
          if (sub) { st.textContent = "Notifikasi aktif di perangkat ini."; show(false, true, true); }
          else { st.textContent = "Belum aktif. Aktifkan supaya HP bergetar saat ada pesan/pesanan baru, walau aplikasi tidak dibuka."; show(true, false, false); }
        }).catch(function () { st.textContent = "Tidak bisa memeriksa status notifikasi."; show(true, false, false); });
        api("/api/push-subscriptions").then(function (list) {
          var box = document.getElementById("pushSubList"); if (!box) return;
          if (!list || !list.length) { box.innerHTML = "<p class=\"stock-empty\">Belum ada perangkat yang berlangganan.</p>"; return; }
          box.innerHTML = list.map(function (s) {
            return '<div class="support-item"><div class="support-meta"><b>' + esc(s.label || "Perangkat") + '</b><span>' + esc((s.created_at || "").slice(0, 10)) + "</span></div></div>";
          }).join("");
        }).catch(function () {});
      }
      function enablePush(){
        if (!pushSupported()) { showToast("Browser ini tidak mendukung push notification."); return; }
        if (!pushVapidKey()) { showToast("Kunci push belum siap."); return; }
        var perm = Notification.permission;
        var p = perm === "granted" ? Promise.resolve("granted")
          : perm === "denied" ? Promise.reject(new Error("denied"))
          : Notification.requestPermission();
        p.then(function (res) {
          if (res !== "granted") throw new Error("denied");
          return navigator.serviceWorker.ready;
        }).then(function (reg) {
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(pushVapidKey()) });
        }).then(function (sub) {
          var j = sub.toJSON();
          return api("/api/push-subscriptions", { method: "POST", body: {
            endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, label: "HP Admin",
          }});
        }).then(function () {
          showToast("Notifikasi aktif di perangkat ini.");
          refreshPushStatus();
        }).catch(function (e) {
          if (String(e && e.message) === "denied") showToast("Izin notifikasi ditolak. Aktifkan di pengaturan browser (ikon gembok / Site settings).");
          else showToast("Gagal mengaktifkan notifikasi. Coba lagi.");
        });
      }
      function disablePush(){
        navigator.serviceWorker.ready.then(function (reg) {
          return reg.pushManager.getSubscription();
        }).then(function (sub) {
          if (!sub) return;
          var ep = sub.endpoint;
          return sub.unsubscribe().then(function () {
            return api("/api/push-subscriptions", { method: "DELETE", body: { endpoint: ep } });
          });
        }).then(function () { showToast("Notifikasi dimatikan di perangkat ini."); refreshPushStatus(); })
          .catch(function () { showToast("Gagal mematikan notifikasi."); });
      }
      function sendTestPush(){
        var url = (window.GS_CONFIG && window.GS_CONFIG.SUPABASE_URL) + "/functions/v1/send-push";
        var key = (window.GS_CONFIG && window.GS_CONFIG.SUPABASE_ANON_KEY) || "";
        fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: key, Authorization: "Bearer " + key },
          body: JSON.stringify({ test: true }),
        }).then(function (r) { return r.json().catch(function () { return {}; }); })
          .then(function (d) {
            if (d && d.sent > 0) showToast("Notifikasi tes dikirim — cek HP.");
            else if (d && d.note) showToast("Tidak ada perangkat berlangganan. Aktifkan notifikasi dulu.");
            else showToast("Gagal mengirim tes.");
          })
          .catch(function () { showToast("Gagal mengirim tes."); });
      }

      if(!location.hash) location.hash="#/";
      initServer().then(function(){
        logActivity("kunjung","Sesi toko dimulai.");
        /* Tiap langkah dibungkus sendiri: satu langkah gagal (mis. Google
           / PWA / watcher) tidak boleh mematikan langkah lain. */
        try { render(); } catch (e) { console.error("boot render", e); }
        try { renderAuth(); } catch (e) { console.error("boot renderAuth", e); }
        try { startPresenceHeartbeat(); } catch (e) { console.error("boot presence", e); }
        try { applyRoute(); } catch (e) { console.error("boot applyRoute", e); }
        try { initGoogleSignIn(); } catch (e) { console.error("boot google", e); }
        try { startOrderWatcher(); } catch (e) { console.error("boot watcher", e); }
      });
      /* PWA juga jalan mandiri di luar rantai boot (alasan sama seperti
         slider: initPwa tidak boleh mati gara-gara langkah boot lain). */
      try { initPwa(); } catch (e) { console.error("boot pwa", e); }
      /* Slider jalan SENDIRI, di luar rantai boot: banner hanya butuh DOM,
         bukan server/Google/PWA. Kalau rantai boot macet atau salah satu
         langkahnya throw, banner tetap muter. (11 Nov 2026: slider mati
         total di live padahal kode sama jalan di tes lokal — rantai boot
         ternyata bisa putus sebelum initBannerSlider dipanggil.) */
      try { initBannerSlider(); } catch (e) { console.error("boot slider", e); }

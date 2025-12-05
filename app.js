// app.js (UPDATED)
// Op Sales Gaming Store - Frontend-only (HTML/CSS/Vanilla JS)
// Features: Product rendering, cart (localStorage), Admin panel (hidden trigger + password),
// video thumbnail extraction (first frame), video fullscreen modal,
// media picker + upload to public host (file.io fallback), soldOut checkbox,
// WhatsApp order linking with hosted media link.

// -----------------------------
// CONFIG
// -----------------------------
const SITE_NAME = "Op Sales Gaming Store";
const ADMIN_PASSWORD = "Opsales"; // as requested
const ADMIN_TRIGGER_CLICKS = 5; // bottom-right clicked 5 times to open admin login
const STORAGE_KEY = "opsales_store_v1";
const WHATSAPP_NUMBER = "2349066250489"; // used in wa.me links
const DEFAULT_UPLOAD_ENDPOINTS = [
  // local server upload (preferred when running the Node server provided)
  { name: "local", url: "/upload" },
  // primary: file.io (simple anonymous upload)
  { name: "file.io", url: "https://file.io" },
  // fallback: anonfiles
  { name: "anonfiles", url: "https://api.anonfiles.com/upload" }
];
// Default categories (will be auto-populated)
const DEFAULT_CATEGORIES = ["Controllers","Phone Coolers","Thumb Sleeves","Headsets","Gaming Accounts","Accessories"];

// -----------------------------
// UTIL: localStorage helpers
// -----------------------------
function saveStore(data) { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
function loadStore() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    // seed default data
    const seed = {
      products: [
        {
          id: generateId(),
          title: "RGB Thumb Sleeves (Pack of 2)",
          category: "Thumb Sleeves",
          price: 6.99,
          discount: 0,
          stock: 24,
          images: ["https://images.unsplash.com/photo-1606813902796-81e3b8d6d7bf?q=80&w=800&auto=format&fit=crop&ixlib=rb-4.0.3&s=placeholder"],
          video: "",
          tags: ["trending"],
          description: "Enhance touch control & grip. Compatible with all phones.",
          soldOut: false
        },
        {
          id: generateId(),
          title: "Pro Controller - Wired (Black)",
          category: "Controllers",
          price: 49.99,
          discount: 10,
          stock: 12,
          images: ["https://images.unsplash.com/photo-1585386959984-a415522b5a72?q=80&w=800&auto=format&fit=crop&ixlib=rb-4.0.3&s=placeholder"],
          video: "",
          tags: ["sale"],
          description: "Ergonomic pro controller with back buttons and adjustable triggers.",
          soldOut: false
        },
        {
          id: generateId(),
          title: "Verified Gaming Account - Apex (Diamond)",
          category: "Gaming Accounts",
          price: 75.00,
          discount: 0,
          stock: 1,
          images: ["https://images.unsplash.com/photo-1603791440384-56cd371ee9a7?q=80&w=800&auto=format&fit=crop&ixlib=rb-4.0.3&s=placeholder"],
          video: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
          tags: ["hot"],
          description: "Diamond-ranked Apex account. Includes cosmetics and stats. Delivery via secure claim.",
          soldOut: false
        }
      ],
      categories: DEFAULT_CATEGORIES
    };
    saveStore(seed);
    return seed;
  }
  try { return JSON.parse(raw); } catch(e){ console.error("Corrupt store data", e); localStorage.removeItem(STORAGE_KEY); return loadStore(); }
}

// -----------------------------
// UTILS
// -----------------------------
function $(selector, ctx=document) { return ctx.querySelector(selector); }
function $all(selector, ctx=document) { return Array.from(ctx.querySelectorAll(selector)); }
function generateId() { return 'p_' + Math.random().toString(36).slice(2,9); }
function currency(n){ return "$" + Number(n).toFixed(2); }

// Escape HTML to avoid XSS when inserting admin-provided strings into templates
function escapeHtml(str){
  if (str == null) return '';
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

// -----------------------------
// STATE
// -----------------------------
let store = loadStore();
let cart = JSON.parse(localStorage.getItem('ops_cart') || '[]');
let uploadServerAvailable = false;

// Check whether the local upload endpoint is reachable (quick ping)
async function checkLocalUploadAvailable(timeout = 2000){
  const badge = $('#uploadStatusBadge');
  try {
    // try OPTIONS to avoid CORS preflight complications; any network error means unavailable
    const controller = new AbortController();
    const id = setTimeout(()=> controller.abort(), timeout);
    const resp = await fetch('/upload', { method: 'OPTIONS', signal: controller.signal });
    clearTimeout(id);
    uploadServerAvailable = true;
    if (badge) { badge.textContent = 'Available'; badge.style.color = '#059669'; }
    // when server becomes available, try to migrate any idb: videos
    try { migrateIdbVideosToServer().catch(()=>{}); } catch(e){}
    return true;
  } catch (e){
    uploadServerAvailable = false;
    if (badge) { badge.textContent = 'Unavailable'; badge.style.color = '#dc2626'; }
    return false;
  }
}

// -----------------------------
// Migration: Upload idb:<id> videos to the local server and replace refs
// -----------------------------
async function uploadIdbVideoToServer(idbRef){
  if (!idbRef || !idbRef.startsWith('idb:')) return null;
  const id = idbRef.split(':')[1];
  const blob = await idbGetFile(id);
  if (!blob) return null;
  try {
    const fd = new FormData(); fd.append('file', blob, `video-${Date.now()}.webm`);
    const resp = await fetch('/upload', { method: 'POST', body: fd });
    if (!resp.ok) { const txt = await resp.text().catch(()=>'<no-body>'); throw new Error(`Upload failed: ${resp.status} ${txt}`); }
    const json = await resp.json().catch(()=>null);
    if (json?.success && json?.url) return json.url;
    if (json?.url) return json.url;
    throw new Error('No url returned from upload');
  } catch(e){
    console.error('uploadIdbVideoToServer failed', e);
    return null;
  }
}

async function migrateIdbVideosToServer(){
  if (!uploadServerAvailable) return;
  const statusEl = $('#uploadIdbStatus');
  if (statusEl) { statusEl.textContent = 'Migrating...'; }
  let changed = false;
  for (let i = 0; i < store.products.length; i++){
    const p = store.products[i];
    if (!p || !p.video) continue;
    if (typeof p.video === 'string' && p.video.startsWith('idb:')){
      try {
        const hosted = await uploadIdbVideoToServer(p.video);
        if (hosted){
          p.video = hosted;
          // also attempt to capture a poster from the hosted URL if none
          if (!p.poster){
            try { const tmpImg = document.createElement('img'); await createVideoThumbnail(hosted, tmpImg); if (tmpImg.src) p.poster = tmpImg.src; } catch(e){}
          }
          changed = true;
        }
      } catch(e){ console.error('migrateIdb for product failed', p.id, e); }
    }
  }
  if (changed){ saveStore(store); renderAdminProducts(); renderProducts(); }
  if (statusEl) { statusEl.textContent = changed ? 'Migration complete' : 'No local videos to upload'; setTimeout(()=> { if (statusEl) statusEl.textContent = ''; }, 2500); }
}

// -----------------------------
// IndexedDB helpers for storing large media blobs (videos)
// -----------------------------
const IDB_DB_NAME = 'opsales_media';
const IDB_STORE = 'videos';
let idbPromise = null;
function openIdb(){
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve, reject)=>{
    const r = indexedDB.open(IDB_DB_NAME, 1);
    r.onupgradeneeded = (e)=>{
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE, { keyPath: 'id', autoIncrement: true });
    };
    r.onsuccess = ()=> resolve(r.result);
    r.onerror = ()=> reject(r.error || new Error('IDB open failed'));
  });
  return idbPromise;
}

async function idbSaveFile(file){
  const db = await openIdb();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(IDB_STORE, 'readwrite');
    const store = tx.objectStore(IDB_STORE);
    const rec = { blob: file, createdAt: Date.now() };
    const req = store.add(rec);
    req.onsuccess = ()=> resolve(String(req.result));
    req.onerror = ()=> reject(req.error || new Error('IDB add failed'));
  });
}

async function idbGetFile(id){
  const db = await openIdb();
  return new Promise((resolve, reject)=>{
    const tx = db.transaction(IDB_STORE, 'readonly');
    const store = tx.objectStore(IDB_STORE);
    const req = store.get(Number(id));
    req.onsuccess = ()=> resolve(req.result ? req.result.blob : null);
    req.onerror = ()=> reject(req.error || new Error('IDB get failed'));
  });
}

// cache object URLs for IDB blobs to avoid re-creating them
const idbObjectUrlCache = new Map();
async function resolveIdbUrl(idbRef){
  // idbRef expected form 'idb:<id>'
  try {
    if (!idbRef || !idbRef.startsWith('idb:')) return null;
    const id = idbRef.split(':')[1];
    if (idbObjectUrlCache.has(id)) return idbObjectUrlCache.get(id);
    const blob = await idbGetFile(id);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    idbObjectUrlCache.set(id, url);
    return url;
  } catch(e){
    console.error('resolveIdbUrl failed', e);
    return null;
  }
}

// -----------------------------
// RENDERING
// -----------------------------
function renderCategories(){
  const wrap = $('#categoryList');
  if (!wrap) return;
  wrap.innerHTML = '';
  store.categories.forEach(cat=>{
    const el = document.createElement('div');
    el.className = 'category-card';
    el.innerHTML = `
      <img src="https://via.placeholder.com/80x80?text=${encodeURIComponent(cat[0])}" alt="${cat}" />
      <strong>${cat}</strong>
      <span class="muted">${cat}</span>
    `;
    wrap.appendChild(el);
    el.addEventListener('click', ()=> filterByCategory(cat));
  });
}

function renderProducts(){
  // delegate to search/sort-aware renderer
  applySearchAndSort();
}

// debounce helper
function debounce(fn, ms=250){ let t; return (...args)=>{ clearTimeout(t); t = setTimeout(()=> fn(...args), ms); }; }

// Apply client-side search & sort to the featured grid
function applySearchAndSort(){
  const featured = $('#featuredGrid');
  const trending = $('#trendingGrid');
  if (!featured) return;
  featured.innerHTML = ''; if (trending) trending.innerHTML = '';

  const q = ($('#searchInput')?.value||'').trim().toLowerCase();
  const sort = ($('#sortSelect')?.value||'recent');

  let list = store.products.slice();
  if (q) {
    list = list.filter(p=> (p.title||'').toLowerCase().includes(q) || (p.tags||[]).join(',').toLowerCase().includes(q));
  }
  if (sort === 'price_asc') list.sort((a,b)=> (a.price||0) - (b.price||0));
  else if (sort === 'price_desc') list.sort((a,b)=> (b.price||0) - (a.price||0));

  list.forEach(p=>{
    const card = createProductCard(p);
    featured.appendChild(card);
    if (p.tags && p.tags.includes('trending') && trending) trending.appendChild(createProductCard(p));
  });

  attachCardEvents();
  updateCartCount();
}

function createProductCard(p){
  const div = document.createElement('div');
  div.className = 'product-card';
  div.dataset.id = p.id;
  const imgUrl = p.poster || ((p.images && p.images.length) ? p.images[0] : 'https://via.placeholder.com/320x180?text=No+Image');
  // prefer explicit soldOut flag
  const sold = !!p.soldOut || (p.stock === 0);
  const priceHtml = p.discount ? `<span class="product-price">${currency(p.price*(1-p.discount/100))}</span><del>${currency(p.price)}</del>` : `<span class="product-price">${currency(p.price)}</span>`;
  // If product has a video, render a small video element as thumbnail (safer than canvas capture)
  const mediaHtml = p.video
    ? `<video class="product-thumb" preload="metadata" muted playsinline ${imgUrl ? `poster="${imgUrl}"` : ''} style="width:100%;height:140px;object-fit:cover;border-radius:8px;background:#000"> <source src="${p.video}" type="video/mp4">Sorry, your browser doesn't support embedded videos.</video><div class="play-overlay">▶ VIDEO</div>`
    : `<img src="${imgUrl}" data-src="${imgUrl}" loading="lazy" alt="${escapeHtml(p.title)}" class="product-thumb" />`;

  div.innerHTML = `
    <div class="product-media" role="button" aria-label="Open ${escapeHtml(p.title)}">
      ${mediaHtml}
      ${sold ? '<div class="sold-badge">SOLD OUT</div>' : ''}
    </div>
    <div>
      <div class="product-title">${escapeHtml(p.title)}</div>
      <div class="product-meta">
        <div>${escapeHtml(p.category)}</div>
        <div>${priceHtml}</div>
      </div>
      <div style="display:flex;gap:8px;margin-top:8px">
        <button class="btn addCartBtn" ${sold ? 'disabled' : ''}>Add to cart</button>
        <button class="btn" data-quick>Quick view</button>
      </div>
    </div>
  `;

  // store video url on element (could be a normal URL or an idb: reference)
  if (p.video) div.dataset.video = p.video;
  return div;
}

function attachCardEvents(){
  $all('.product-card').forEach(card=>{
    const id = card.dataset.id;
    card.querySelector('.addCartBtn')?.addEventListener('click', ()=> addToCart(id));
    card.querySelector('[data-quick]')?.addEventListener('click', ()=> openProductModal(id));
    const media = card.querySelector('.product-media');
    const thumbImg = media.querySelector('.product-thumb');
    // if product has video, attempt to replace img with captured first frame
    const product = store.products.find(p=>p.id===id);
    if (product?.video){
        // If thumbnail is a video element, resolve idb refs and set its src so it displays correctly
        if (thumbImg && thumbImg.tagName === 'VIDEO'){
          (async ()=>{
            try {
              let src = product.video;
              if (src && src.startsWith && src.startsWith('idb:')){
                const resolved = await resolveIdbUrl(src);
                if (resolved) src = resolved;
              }
              // normalize protocol-relative or relative paths
              if (typeof src === 'string' && src.startsWith('//')) src = location.protocol + src;
              if (typeof src === 'string' && src.startsWith('/')) src = location.origin + src;
              thumbImg.src = src;
            } catch(e){ console.warn('Failed to set thumbnail video src', e); }
          })();
        } else {
          // fallback: if there is an img element use poster or attempt thumbnail capture
          (async ()=>{
            try {
              let src = product.video;
              if (src && src.startsWith && src.startsWith('idb:')){
                const resolved = await resolveIdbUrl(src);
                if (resolved) src = resolved;
              }
              await createVideoThumbnail(src, thumbImg).catch(()=>{});
            } catch(e){}
          })();
        }
        // clicking media opens fullscreen video — resolve idb: refs on open
        media.addEventListener('click', ()=> openVideoModal(product.video));
    } else {
      // clicking image opens quick view
      media.addEventListener('click', ()=> openProductModal(id));
    }
  });
}

// -----------------------------
// VIDEO THUMBNAIL: capture first frame
// Returns a promise that resolves after setting img.src
// -----------------------------
async function createVideoThumbnail(videoUrl, imgElement){
  return new Promise((resolve, reject) => {
    try {
      const video = document.createElement('video');
      video.crossOrigin = "anonymous";
      video.src = videoUrl;
      video.muted = true;
      video.playsInline = true;
      video.preload = "metadata";

      const timeout = setTimeout(()=> {
        // fallback: can't load or CORS blocked
        reject(new Error('video load timeout or blocked'));
      }, 4000);

      video.addEventListener('loadeddata', async () => {
        try {
          // set current time to 0 (first frame)
          video.currentTime = 0;
          // wait a tick for the frame to be available
          await new Promise(res => setTimeout(res, 150));
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth || 640;
          canvas.height = video.videoHeight || 360;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataURL = canvas.toDataURL('image/jpeg', 0.8);
          imgElement.src = dataURL;
          clearTimeout(timeout);
          resolve();
        } catch(e){
          clearTimeout(timeout);
          reject(e);
        }
      });

      video.addEventListener('error', (e)=>{
        clearTimeout(timeout);
        reject(e);
      });
      // force load
      video.load();
    } catch(err){
      reject(err);
    }
  });
}

// -----------------------------
// CART (quantity fixed to 1 per product)
// -----------------------------
function addToCart(productId){
  const p = store.products.find(x=>x.id===productId);
  if (!p || p.stock === 0 || p.soldOut) { alert('Product unavailable'); return; }
  // prevent duplicate entries: each product quantity is fixed to 1
  const existing = cart.find(i=>i.id===productId);
  if (existing) { alert('Product already in cart (quantity fixed to 1)'); showCartModal(); return; }
  cart.push({ id: productId, qty: 1 });
  saveCart();
  updateCartCount();
  showCartModal();
}

function saveCart(){ localStorage.setItem('ops_cart', JSON.stringify(cart)); }
function updateCartCount(){
  const count = cart.reduce((s,i)=>s+i.qty,0);
  $('#cartCount').textContent = count;
}

function showCartModal(){
  fillCartItems();
  $('#cartModal').classList.remove('hidden');
}

function fillCartItems(){
  const wrap = $('#cartItems');
  wrap.innerHTML = '';
  if (!cart.length){ wrap.innerHTML = '<p>Your cart is empty</p>'; return; }
  cart.forEach(item=>{
    const p = store.products.find(x=>x.id===item.id);
    if (!p) return;
    const el = document.createElement('div');
    el.className = 'cart-row';
    el.innerHTML = `
      <div style="display:flex;gap:12px;align-items:center;padding:8px 0;border-bottom:1px dashed #eef2ff">
        <img src="${p.images?.[0]||'https://via.placeholder.com/80'}" style="width:64px;height:48px;object-fit:cover;border-radius:8px" />
        <div style="flex:1">
          <div style="font-weight:700">${p.title}</div>
          <div class="muted">${currency(p.price)} x ${item.qty}</div>
        </div>
        <div style="text-align:right">
          <div style="font-weight:800">${currency(item.qty * p.price)}</div>
          <button class="btn" data-remove="${p.id}">Remove</button>
        </div>
      </div>
    `;
    wrap.appendChild(el);
    el.querySelector('[data-remove]')?.addEventListener('click', ()=>{
      cart = cart.filter(c=>c.id!==p.id);
      saveCart(); fillCartItems(); updateCartCount();
    });
  });

  // ensure order button exists
  const cartActionsEl = document.querySelector('.cart-actions');
  if (cartActionsEl && !cartActionsEl.querySelector('.order-btn')) {
    const orderBtn = document.createElement('button');
    orderBtn.className = 'btn primary order-btn';
    orderBtn.textContent = 'Order on WhatsApp';
    orderBtn.addEventListener('click', handleWhatsAppOrder);
    cartActionsEl.insertBefore(orderBtn, cartActionsEl.firstChild);
  }
}

// -----------------------------
// WHATSAPP ORDER
// -----------------------------
function handleWhatsAppOrder(){
  if (!cart.length) { alert('Cart empty'); return; }
  // Build message with all items (even though qty=1)
  let msg = `Order Request from ${SITE_NAME}:\n\n`;
  cart.forEach((item, idx) => {
    const p = store.products.find(x=>x.id===item.id);
    if (!p) return;
    msg += `Product ${idx+1}: ${p.title}\n`;
    msg += `Price: ${currency(p.price)}\n`;
    msg += `Product ID: ${p.id}\n`;
    msg += `Status: ${p.soldOut ? 'SOLD OUT' : 'Available'}\n`;
    // choose best media link: prefer hosted (http/https), fallback to video/image data URL if present (note: wa.me may not attach data URLs)
    let mediaLink = '';
    if (p.images && p.images.length) {
      mediaLink = p.images.find(u => /^https?:\/\//.test(u)) || p.images[0];
    }
    if (!mediaLink && p.video) {
      mediaLink = /^https?:\/\//.test(p.video) ? p.video : p.video;
    }
    if (mediaLink) msg += `Media: ${mediaLink}\n`;
    msg += `\n`;
  });

  msg += `Please respond with payment & delivery instructions.`;
  const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank');
}

// -----------------------------
// MODALS / QUICK VIEW / VIDEO
// -----------------------------
function openProductModal(id){
  const p = store.products.find(x=>x.id===id);
  const target = $('#productDetails');
  if(!p) return;
  target.innerHTML = `
    <div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap">
      <div style="flex:1;min-width:280px">
        <img src="${p.images?.[0]||'https://via.placeholder.com/600x400'}" style="width:100%;border-radius:10px" />
        ${p.video ? `<div style="margin-top:8px"><button class="btn" id="openVidFromModal">Play Video</button></div>` : ''}
      </div>
      <div style="flex:1.2;min-width:260px">
        <h3>${p.title}</h3>
        <div class="product-meta"><div>${p.category}</div><div>${currency(p.price)}</div></div>
        <p style="margin-top:12px">${p.description || ''}</p>
        <div style="margin-top:18px;display:flex;gap:8px">
          <button class="btn primary" id="quickAdd">Add to cart</button>
          <button class="btn" id="closeProduct">Close</button>
        </div>
      </div>
    </div>
  `;
  $('#productModal').classList.remove('hidden');
  enableFocusTrap($('#productModal'));

  $('#quickAdd')?.addEventListener('click', ()=> {
    addToCart(p.id);
    $('#productModal').classList.add('hidden');
  });
  $('#closeProduct')?.addEventListener('click', ()=> $('#productModal').classList.add('hidden'));
  $('#openVidFromModal')?.addEventListener('click', ()=> {
    openVideoModal(p.video);
    $('#productModal').classList.add('hidden');
  });
}

function openVideoModal(src){
  const v = $('#fullVideo');
  (async ()=>{
    try {
      let url = src;
      if (url && url.startsWith && url.startsWith('idb:')){
        const resolved = await resolveIdbUrl(url);
        if (resolved) url = resolved;
        else { alert('Could not load video from local storage'); return; }
      }

      // normalize protocol-relative URLs and relative paths
      if (typeof url === 'string' && url.startsWith('//')) url = location.protocol + url;
      if (typeof url === 'string' && url.startsWith('/') ) url = location.origin + url;

      // attach error / loadedmetadata handlers for better UX
      v.pause();
      v.removeAttribute('src');
      v.load();
      v.src = url;
      $('#videoModal').classList.remove('hidden');
      enableFocusTrap($('#videoModal'));

      const onError = (ev) => {
        console.error('Video playback error', ev);
        alert('This video could not be loaded or played. The source may be inaccessible, not a direct video file, or blocked by CORS. Check the Console/Network for details.');
        v.removeEventListener('error', onError);
        v.removeEventListener('loadedmetadata', onLoaded);
      };
      const onLoaded = () => {
        v.play().catch(()=>{});
        v.removeEventListener('error', onError);
        v.removeEventListener('loadedmetadata', onLoaded);
      };
      v.addEventListener('error', onError);
      v.addEventListener('loadedmetadata', onLoaded);
      // trigger load
      v.load();
    } catch(e){
      console.error('openVideoModal failed', e);
      alert('Failed to open video — check console for details.');
    }
  })();
}

// -----------------------------
// FILE UPLOAD HELPERS (attempt upload to public hosts, fallback to dataURLs)
// -----------------------------
async function uploadFileToHosts(file){
  // Try endpoints sequentially. Collect errors for diagnosis.
  const errors = [];
  for (const ep of DEFAULT_UPLOAD_ENDPOINTS){
    try {
      if (ep.name === 'local'){
        const fd = new FormData();
        fd.append('file', file);
        const resp = await fetch(ep.url, { method: 'POST', body: fd });
        if (!resp.ok) {
          const txt = await resp.text().catch(()=>'<no-body>');
          errors.push(`local:${resp.status} ${txt}`);
          continue;
        }
        const json = await resp.json().catch(()=>null);
        if (json?.success && json?.url) return json.url;
        errors.push(`local: no url in response (${JSON.stringify(json)})`);
        continue;
      }

      if (ep.name === 'file.io'){
        const fd = new FormData();
        fd.append('file', file);
        const resp = await fetch(ep.url, { method: 'POST', body: fd });
        if (!resp.ok) { const t = await resp.text().catch(()=>'<no-body>'); errors.push(`file.io:${resp.status} ${t}`); continue; }
        const json = await resp.json().catch(()=>null);
        const link = json?.link || json?.data?.link || (json?.data?.file?.url?.full) || (json?.success && json?.link) || (json?.data?.file?.download?.link);
        if (link) return link;
        errors.push(`file.io: no link found (${JSON.stringify(json)})`);
        continue;
      }

      if (ep.name === 'anonfiles'){
        const fd = new FormData();
        fd.append('file', file);
        const resp = await fetch(ep.url, { method: 'POST', body: fd });
        if (!resp.ok) { const t = await resp.text().catch(()=>'<no-body>'); errors.push(`anonfiles:${resp.status} ${t}`); continue; }
        const json = await resp.json().catch(()=>null);
        const link = json?.data?.file?.url?.full;
        if (link) return link;
        errors.push(`anonfiles: no link found (${JSON.stringify(json)})`);
        continue;
      }

      // generic attempt
      try {
        const fd = new FormData(); fd.append('file', file);
        const resp = await fetch(ep.url, { method: 'POST', body: fd });
        if (!resp.ok) { const t = await resp.text().catch(()=>'<no-body>'); errors.push(`${ep.name}:${resp.status} ${t}`); continue; }
        const json = await resp.json().catch(()=>null);
        if (json?.link) return json.link;
        if (json?.data?.file?.url?.full) return json.data.file.url.full;
        errors.push(`${ep.name}: no link in response (${JSON.stringify(json)})`);
      } catch (e){
        errors.push(`${ep.name}: ${e.message}`);
      }
    } catch (err){
      errors.push(`${ep.name}: ${err && err.message ? err.message : String(err)}`);
      continue;
    }
  }

  // Nothing succeeded — throw a combined error to aid debugging upstream
  const msg = `All upload endpoints failed: \n` + errors.map((s,i)=> `${i+1}. ${s}`).join('\n');
  const err = new Error(msg);
  err.details = errors;
  throw err;
}

function fileToDataURL(file){
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = ()=> resolve(r.result);
    r.onerror = e => reject(e);
    r.readAsDataURL(file);
  });
}

// estimate size in bytes of a data: URL (base64 payload)
function dataUrlSizeBytes(dataUrl){
  if (!dataUrl || typeof dataUrl !== 'string') return 0;
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return 0;
  const base64 = dataUrl.slice(idx + 1).replace(/\s+/g,'');
  // base64 -> bytes: (len * 3) / 4 - padding
  const len = base64.length;
  if (!len) return 0;
  const padding = base64.endsWith('==') ? 2 : (base64.endsWith('=') ? 1 : 0);
  return Math.ceil((len * 3) / 4) - padding;
}

function isDataUrlTooLarge(dataUrl, maxBytes){
  return dataUrl && dataUrl.startsWith('data:') && dataUrlSizeBytes(dataUrl) > maxBytes;
}

// -----------------------------
// ADMIN (hidden trigger + dashboard) + media picker wiring
// -----------------------------
let adminClicks = 0;
const adminTrigger = $('#adminTrigger');
if (adminTrigger) {
  adminTrigger.addEventListener('click', () => {
    adminClicks++;
    if (adminClicks >= ADMIN_TRIGGER_CLICKS){
      adminClicks = 0;
      $('#adminLoginModal').classList.remove('hidden');
    }
    // reset after 1.5s of inactivity
    setTimeout(()=> adminClicks = 0, 1500);
  });
}

$('#adminLoginBtn')?.addEventListener('click', ()=>{
  const val = $('#adminPassword').value;
  if (val === ADMIN_PASSWORD){
    $('#adminLoginModal').classList.add('hidden');
    openAdminPanel();
    $('#adminPassword').value = '';
  } else {
    alert('Wrong password');
  }
});

function openAdminPanel(){
  renderAdminProducts();
  $('#adminModal').classList.remove('hidden');
  enableFocusTrap($('#adminModal'));
  // refresh upload server availability when admin opens the panel
  checkLocalUploadAvailable().catch(()=>{});
}

// wire manual upload IDB -> server button
document.addEventListener('click', (e)=>{
  const btn = e.target.closest && e.target.closest('#uploadIdbBtn');
  if (!btn) return;
  (async ()=>{
    if (!uploadServerAvailable){
      const ok = await checkLocalUploadAvailable();
      if (!ok) { alert('Local server still unavailable. Start the server and try again.'); return; }
    }
    // trigger migration
    try {
      await migrateIdbVideosToServer();
      alert('Local video migration complete (if any local videos existed).');
    } catch(e){
      console.error('manual migrate failed', e);
      alert('Migration failed — check console for details.');
    }
  })();
});

// wire file inputs & previews - expects elements present in your admin form
// NOTE: match IDs used in index.html (pImageUpload / pVideoUpload)
const imageFileInput = $('#pImageUpload');
const imagePreviewWrap = $('#pImagePreviews');
const imagePreviewStrip = $('#pImagePreviewStrip'); // new strip for selected image thumbnails
const videoFileInput = $('#pVideoUpload');
const videoPreviewWrap = $('#pVideoPreview');
const imageDropZone = $('#imageDropZone');
const videoDropZone = $('#videoDropZone');
const videoUploadProgress = $('#videoUploadProgress');
const videoUploadProgressBar = $('#videoUploadProgressBar');

if (imageFileInput) {
  imageFileInput.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    // clear only the strip for selected files
    if (imagePreviewStrip) imagePreviewStrip.innerHTML = '';
    for (const f of files.slice(0,3)) { // limit to 3
      if (!f.type.startsWith('image/')) continue;
      if (f.size > 5 * 1024 * 1024) { alert('Image too large (max 5MB): ' + f.name); continue; }
      const dataURL = await fileToDataURL(f);
      const img = document.createElement('img'); img.src = dataURL; img.style.width='84px'; img.style.height='56px'; img.style.objectFit='cover'; img.style.borderRadius='6px';
      imagePreviewStrip?.appendChild(img);
    }
  });

  // drag/drop support on the drop zone
  if (imageDropZone) {
    imageDropZone.addEventListener('click', ()=> imageFileInput.click());
    imageDropZone.addEventListener('dragover', (e)=> { e.preventDefault(); imageDropZone.classList.add('dragover'); });
    imageDropZone.addEventListener('dragleave', (e)=> { e.preventDefault(); imageDropZone.classList.remove('dragover'); });
    imageDropZone.addEventListener('drop', async (e)=>{
      e.preventDefault(); imageDropZone.classList.remove('dragover');
      const dtFiles = Array.from(e.dataTransfer.files || []).filter(f=>f.type.startsWith('image/'));
      if (!dtFiles.length) return;
      // assign to the file input (so save handler picks them up)
      // Note: input.files is read-only; create DataTransfer to set files
      try {
        const dt = new DataTransfer();
        dtFiles.slice(0,3).forEach(f=> dt.items.add(f));
        imageFileInput.files = dt.files;
        const ev = new Event('change'); imageFileInput.dispatchEvent(ev);
      } catch(err){
        // fallback: just preview
        if (imagePreviewStrip) imagePreviewStrip.innerHTML = '';
        for (const f of dtFiles.slice(0,3)){
          const dataURL = await fileToDataURL(f);
          const img = document.createElement('img'); img.src = dataURL; img.style.width='84px'; img.style.height='56px'; img.style.objectFit='cover'; img.style.borderRadius='6px';
          imagePreviewStrip.appendChild(img);
        }
      }
    });
  }
}

if (videoFileInput) {
  videoFileInput.addEventListener('change', async (e) => {
    videoPreviewWrap.innerHTML = '';
    const f = e.target.files?.[0];
    if (!f) return;
    if (!f.type.startsWith('video/')) return alert('Please choose a video file.');
    if (f.size > 50 * 1024 * 1024) return alert('Video too large (max 50MB)');

    // warn if local upload server is unavailable — selecting a video will create a data URL fallback
    if (!uploadServerAvailable) {
      const proceed = confirm('Local upload server appears unavailable. Selecting a video file will fallback to a data URL which is large and may fail to save (QuotaExceeded). Continue to preview only?');
      if (!proceed) { videoFileInput.value = ''; return; }
    }

    const data = await fileToDataURL(f);
    const vid = document.createElement('video');
    vid.src = data;
    vid.controls = true;
    vid.style.maxWidth = '100%';
    videoPreviewWrap.appendChild(vid);
  });

  if (videoDropZone) {
    videoDropZone.addEventListener('click', ()=> videoFileInput.click());
    videoDropZone.addEventListener('dragover', (e)=> { e.preventDefault(); videoDropZone.classList.add('dragover'); });
    videoDropZone.addEventListener('dragleave', (e)=> { e.preventDefault(); videoDropZone.classList.remove('dragover'); });
    videoDropZone.addEventListener('drop', async (e)=>{
      e.preventDefault(); videoDropZone.classList.remove('dragover');
      const file = (e.dataTransfer.files || [])[0];
      if (!file || !file.type.startsWith('video/')) return;
      if (file.size > 50 * 1024 * 1024) return alert('Video too large (max 50MB)');
      try {
        // warn if upload server not available
        if (!uploadServerAvailable){
          const proceed = confirm('Local upload server appears unavailable. Dropping a video will fallback to a data URL which may fail to save. Continue?');
          if (!proceed) return;
        }
        const dt = new DataTransfer(); dt.items.add(file); videoFileInput.files = dt.files; const ev = new Event('change'); videoFileInput.dispatchEvent(ev);
      } catch(err){
        const data = await fileToDataURL(file);
        const vid = document.createElement('video'); vid.src = data; vid.controls=true; videoPreviewWrap.appendChild(vid);
      }
    });
  }
}

// admin product listing & edit
function renderAdminProducts(){
  const wrap = $('#adminProducts');
  if (!wrap) return;
  wrap.innerHTML = '';
  store.products.forEach(p=>{
    const row = document.createElement('div');
    row.className = 'admin-row';
    row.innerHTML = `
      <div>
        <div style="font-weight:700">${p.title}</div>
        <div class="muted">${p.category} • ${currency(p.price)} • stock: ${p.stock} ${p.soldOut ? '• SOLD' : ''}</div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn" data-edit="${p.id}">Edit</button>
        <button class="btn" data-delete="${p.id}">Delete</button>
      </div>
    `;
    wrap.appendChild(row);
    row.querySelector('[data-edit]')?.addEventListener('click', ()=> loadProductToForm(p.id));
    row.querySelector('[data-delete]')?.addEventListener('click', ()=> {
      if (!confirm('Delete this product?')) return;
     store.products = store.products.filter(x=>x.id!==p.id);
      saveStore(store);
      renderAdminProducts();
      renderProducts();
    });
  });
}

// load product into form for editing (handles previews + soldOut flag)
function loadProductToForm(id){
  const p = store.products.find(x=>x.id===id);
  if(!p) return;
  $('#pId').value = p.id;
  $('#pTitle').value = p.title;
  $('#pCategory').value = p.category;
  $('#pPrice').value = p.price;
  $('#pDiscount').value = p.discount || 0;
  $('#pStock').value = p.stock || 0;
  $('#pImages').value = (p.images || []).filter(u=>!u.startsWith('data:')).join(',');
  $('#pVideo').value = (p.video && !p.video.startsWith('data:')) ? p.video : '';
  $('#pTags').value = (p.tags || []).join(',');
  $('#pDesc').value = p.description || '';
  $('#pSoldOut').checked = !!p.soldOut;

  // preview data URLs if any
  if (imagePreviewWrap) imagePreviewWrap.innerHTML = '';
  (p.images || []).forEach(src=>{
    if (src.startsWith('data:') && imagePreviewWrap){
      const img = document.createElement('img'); img.src = src; imagePreviewWrap.appendChild(img);
    } else if (src && imagePreviewWrap) {
      // external image preview
      const img = document.createElement('img'); img.src = src; imagePreviewWrap.appendChild(img);
    }
  });

  if (videoPreviewWrap) videoPreviewWrap.innerHTML = '';
  if (p.video){
    const vid = document.createElement('video'); vid.src = p.video; vid.controls = true; videoPreviewWrap.appendChild(vid);
  }
  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
}

// Validate that a typed video URL is reachable/playable in the browser
async function isPlayableVideoUrl(url, timeout = 4000){
  return new Promise((resolve) => {
    try {
      const v = document.createElement('video');
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; resolve(false); } }, timeout);
      v.preload = 'metadata';
      v.src = url;
      // loadedmetadata means the browser could at least access the resource header
      v.addEventListener('loadedmetadata', () => { if (done) return; done = true; clearTimeout(timer); resolve(true); });
      v.addEventListener('error', () => { if (done) return; done = true; clearTimeout(timer); resolve(false); });
      // try to load
      v.load();
    } catch (e) {
      resolve(false);
    }
  });
}

// save product from admin form (uploads files to hosts when possible)
$('#saveProductBtn')?.addEventListener('click', async ()=>{
  const adminErrEl = $('#adminSaveError');
  if (adminErrEl){ adminErrEl.style.display = 'none'; adminErrEl.textContent = ''; }

  try {
    const id = $('#pId').value || generateId();

    // first: handle file uploads (images)
    const uploadedImages = [];
    if (imageFileInput && imageFileInput.files && imageFileInput.files.length){
      for (const f of Array.from(imageFileInput.files)){
        try {
          // try uploading to public hosts
          const hosted = await uploadFileToHosts(f);
          if (hosted) uploadedImages.push(hosted);
          else {
            // fallback to dataURL
            const data = await fileToDataURL(f);
            uploadedImages.push(data);
          }
        } catch(err){
          // fallback to data URL but keep a console record
          console.warn('Image upload failed, using dataURL fallback', err && err.message ? err.message : err);
          const data = await fileToDataURL(f);
          uploadedImages.push(data);
        }
      }
    }

    // second: handle video upload (single)
    let hostedVideo = '';
    if (videoFileInput && videoFileInput.files && videoFileInput.files[0]){
      const f = videoFileInput.files[0];
      try {
          // show progress UI if present (best-effort)
          if (videoUploadProgress) videoUploadProgress.style.display = 'block';
          if (videoUploadProgressBar) videoUploadProgressBar.style.width = '6%';
          const hosted = await uploadFileToHosts(f).catch(err => { console.warn('uploadFileToHosts failed', err); return null; });
          if (hosted) {
            hostedVideo = hosted;
          } else {
            // fallback: save blob into IndexedDB and reference by id (persistent in browser)
            try {
              const id = await idbSaveFile(f);
              hostedVideo = `idb:${id}`;
            } catch(e){
              // last resort: data URL (may be huge) — but we will block saving later
              hostedVideo = await fileToDataURL(f);
            }
          }
          if (videoUploadProgressBar) videoUploadProgressBar.style.width = '100%';
      } catch(err){
        console.warn('Video upload failed, attempting IDB fallback', err && err.message ? err.message : err);
        try {
          const id = await idbSaveFile(f);
          hostedVideo = `idb:${id}`;
        } catch(e){
          hostedVideo = await fileToDataURL(f);
        }
      }
      if (videoUploadProgress) setTimeout(()=> videoUploadProgress.style.display = 'none', 600);
    }

    // combine with any external URLs typed into the text inputs
    const typedImages = ($('#pImages').value||'').split(',').map(s=>s.trim()).filter(Boolean);
    let typedVideo = ($('#pVideo').value||'').trim();

    // If a video URL was typed, validate it where possible
    if (typedVideo) {
      // detect obvious local file paths (Windows drive letter, UNC path, or file: scheme)
      const isLocalPath = /^([a-zA-Z]:\\|\\\\|file:|[a-zA-Z]:\/)/.test(typedVideo);
      if (isLocalPath) {
        // offer to save without the invalid local path rather than aborting entirely
        const keep = confirm('The video path you entered looks like a local filesystem path (for example, a Windows drive or network path). Browsers cannot load local files from a saved product. Save without the video (OK) or Cancel to fix the URL/upload?');
        if (!keep) return; // allow admin to fix the input
        // user chose to continue: clear typedVideo so product saves without a video
        typedVideo = '';
      } else {
        // try to quickly verify the URL is reachable/playable
        const playable = await isPlayableVideoUrl(typedVideo).catch(()=>false);
        if (!playable) {
          const proceed = confirm('Could not verify the typed video URL is accessible or playable from this browser (CORS or network issue). Save anyway?');
          if (!proceed) return;
        }
      }
    }

    const finalImages = [...uploadedImages, ...typedImages];
    const finalVideo = hostedVideo || typedVideo || '';

    // Prevent attempting to persist large data-URL videos to localStorage (will exceed quota)
    const adminErrEl = $('#adminSaveError');
    if (finalVideo && finalVideo.startsWith('data:')){
      const size = dataUrlSizeBytes(finalVideo);
      // refuse video data URLs outright — typically huge
      if (adminErrEl){
        adminErrEl.style.display = 'block';
        adminErrEl.textContent = 'Save blocked: video is a data URL (local fallback). Storing large videos in localStorage exceeds browser storage limits. Please run the local upload server or provide an external hosted video URL (HTTPS).';
      }
      console.error('Blocked save: attempted to store video as data URL (size bytes):', size);
      return;
    }

    // Strip or warn about overly large image data URLs to avoid quota issues
    const MAX_IMAGE_DATA_BYTES = 300 * 1024; // 300KB per image
    for (let i = finalImages.length - 1; i >= 0; i--) {
      const img = finalImages[i];
      if (img && img.startsWith && img.startsWith('data:')){
        if (isDataUrlTooLarge(img, MAX_IMAGE_DATA_BYTES)){
          // remove the very large image to avoid quota problems
          finalImages.splice(i, 1);
          if (adminErrEl){
            adminErrEl.style.display = 'block';
            adminErrEl.textContent = 'One or more uploaded images were too large and were removed to avoid storage quota errors. Consider hosting them or resizing before uploading.';
          }
          console.warn('Removed oversized image data URL at index', i, 'size:', dataUrlSizeBytes(img));
        }
      }
    }

    // If we have a video but no images, try to capture a poster (first frame) and use it as thumbnail
    if (finalVideo && finalImages.length === 0) {
      try {
        const tmpImg = document.createElement('img');
        await createVideoThumbnail(finalVideo, tmpImg);
        // tmpImg.src should now be dataURL
        if (tmpImg.src) finalImages.unshift(tmpImg.src);
      } catch (e) {
        // ignore poster capture failures
      }
    }

    const p = {
      id,
      title: $('#pTitle').value || 'Untitled product',
      category: $('#pCategory').value || 'Accessories',
      price: parseFloat($('#pPrice').value) || 0,
      discount: parseInt($('#pDiscount').value)||0,
      stock: parseInt($('#pStock').value)||0,
      images: finalImages,
      poster: finalImages[0] || '',
      video: finalVideo,
      tags: ($('#pTags').value||'').split(',').map(s=>s.trim()).filter(Boolean),
      description: $('#pDesc').value || '',
      soldOut: !!$('#pSoldOut').checked
    };

    // if soldOut checkbox is checked, set stock to 0 for clarity
    if (p.soldOut) p.stock = 0;

    const idx = store.products.findIndex(x=>x.id===id);
    if (idx >= 0) store.products[idx] = p;
    else store.products.unshift(p); // new at top

    // attempt to persist; handle quota errors gracefully with a helpful message
    try {
      saveStore(store);
    } catch (e) {
      console.error('Saving store failed', e);
      if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22)){
        if (adminErrEl){
          adminErrEl.style.display = 'block';
          adminErrEl.textContent = 'Saving failed: localStorage quota exceeded. This often happens when trying to store large video data URLs. Provide a hosted video URL or run the local upload server and upload the file instead.';
        }
        // do not proceed to render — abort so admin can fix inputs
        return;
      }
      throw e;
    }
    renderAdminProducts();
    renderProducts();
    clearAdminForm();

    // success - clear any admin error UI
    if (adminErrEl){ adminErrEl.style.display = 'none'; adminErrEl.textContent = ''; }
    alert('Product saved.');
  } catch (err) {
    // log detailed error to console and show message in admin area for easier diagnosis
    console.error('Admin save failed:', err);
    if (adminErrEl){
      const msg = (err && err.message) ? err.message : String(err);
      adminErrEl.textContent = 'Save failed: ' + msg + ' — check console for details.';
      adminErrEl.style.display = 'block';
    }
    alert('Could not save product — see admin error box or console for details.');
  }
});

$('#clearProductBtn')?.addEventListener('click', clearAdminForm);

function clearAdminForm(){
  $('#pId').value=''; $('#pTitle').value=''; $('#pCategory').value=''; $('#pPrice').value=''; $('#pDiscount').value=''; $('#pStock').value='';
  $('#pImages').value=''; $('#pVideo').value=''; $('#pTags').value=''; $('#pDesc').value=''; $('#pSoldOut').checked=false;
  if (imageFileInput) imageFileInput.value = ''; if (videoFileInput) videoFileInput.value = '';
  if (imagePreviewWrap) imagePreviewWrap.innerHTML = ''; if (videoPreviewWrap) videoPreviewWrap.innerHTML = '';
}

// -----------------------------
// FILTERS
// -----------------------------
function filterByCategory(cat){
  const all = $('#featuredGrid');
  if (!all) return;
  all.innerHTML = '';
  store.products.filter(p=>p.category===cat).forEach(p=> all.appendChild(createProductCard(p)));
  attachCardEvents();
}

// -----------------------------
// UI wiring: global panels, closers, cart controls
// -----------------------------
document.querySelectorAll('[data-close]').forEach(btn=> btn.addEventListener('click', (e)=>{
  const modal = btn.closest('.modal');
  modal.classList.add('hidden');
  // stop video playback when closing video modal
  if (modal && modal.id === 'videoModal') { const fv = $('#fullVideo'); if (fv){ fv.pause(); fv.src = ""; } }
  disableFocusTrap(modal);
}));

$('#cartBtn')?.addEventListener('click', ()=> showCartModal());
$('#checkoutBtn')?.addEventListener('click', ()=> {
  if (!cart.length) { alert('Cart empty'); return; }
  alert('Checkout mocked — cart will be cleared.');
  cart = []; saveCart(); fillCartItems(); updateCartCount(); $('#cartModal').classList.add('hidden');
});
$('#clearCartBtn')?.addEventListener('click', ()=> { if(confirm('Clear cart?')){ cart=[]; saveCart(); fillCartItems(); updateCartCount(); } });

// close modal on overlay click
window.addEventListener('click', (e)=> {
  if (e.target.classList.contains('modal')) {
    e.target.classList.add('hidden');
    const fv = $('#fullVideo'); if (fv) { fv.pause(); fv.src = ""; }
  }
});

// -----------------------------
// Accessibility: focus trap for modals and global keyboard handlers
// -----------------------------
const modalFocusHandlers = new WeakMap();
function enableFocusTrap(modal){
  if (!modal) return;
  const handler = (e)=>{
    if (e.key === 'Escape') { modal.classList.add('hidden'); const fv = $('#fullVideo'); if (fv) { fv.pause(); fv.src = ""; } disableFocusTrap(modal); return; }
    if (e.key === 'Tab'){
      const focusable = Array.from(modal.querySelectorAll('a,button,input,textarea,select,[tabindex]:not([tabindex="-1"])')).filter(el=> !el.disabled && el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length-1];
      if (e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
    }
  };
  modal.addEventListener('keydown', handler);
  modalFocusHandlers.set(modal, handler);
  // move focus into modal
  setTimeout(()=>{
    const first = modal.querySelector('button, [tabindex], input, textarea, select');
    if (first) first.focus();
  }, 10);
}
function disableFocusTrap(modal){ if (!modal) return; const h = modalFocusHandlers.get(modal); if (h) modal.removeEventListener('keydown', h); modalFocusHandlers.delete(modal); }

// init UI
function init(){
  document.title = SITE_NAME;
  renderCategories();
  renderProducts();
  // hero CTA
  $('#ctaShop')?.addEventListener('click', ()=> {
    const el = document.querySelector('.featured');
    if (el) window.scrollTo({ top: el.offsetTop - 40, behavior: 'smooth' });
  });
  // wire search & sort
  $('#searchInput')?.addEventListener('input', debounce(()=> applySearchAndSort(), 200));
  $('#sortSelect')?.addEventListener('change', ()=> applySearchAndSort());
}
init();



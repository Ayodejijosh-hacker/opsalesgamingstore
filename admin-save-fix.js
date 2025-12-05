// admin-save-fix.js
// This script replaces the admin Save Product button (removes old listeners by cloning the node)
// and attaches a safer save handler that ignores pasted local paths and allows saving.

(function(){
  // wait until DOM is ready — defer script tag ensures this runs after DOM
  const oldBtn = document.getElementById('saveProductBtn');
  if (!oldBtn) return;
  // clone to remove existing event listeners
  const newBtn = oldBtn.cloneNode(true);
  oldBtn.parentNode.replaceChild(newBtn, oldBtn);

  newBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    // gather form values
    const id = document.getElementById('pId').value || ('p_' + Math.random().toString(36).slice(2,9));
    const title = document.getElementById('pTitle').value || 'Untitled product';
    const category = document.getElementById('pCategory').value || 'Accessories';
    const price = parseFloat(document.getElementById('pPrice').value) || 0;
    const discount = parseInt(document.getElementById('pDiscount').value) || 0;
    const stock = parseInt(document.getElementById('pStock').value) || 0;
    const tags = (document.getElementById('pTags').value||'').split(',').map(s=>s.trim()).filter(Boolean);
    const desc = document.getElementById('pDesc').value || '';
    const soldOut = !!document.getElementById('pSoldOut').checked;

    const imageInput = document.getElementById('pImageUpload');
    const videoInput = document.getElementById('pVideoUpload');

    const uploadedImages = [];
    if (imageInput && imageInput.files && imageInput.files.length){
      for (const f of Array.from(imageInput.files)){
        try {
          const hosted = (typeof uploadFileToHosts === 'function') ? await uploadFileToHosts(f) : null;
          if (hosted) uploadedImages.push(hosted);
          else uploadedImages.push(await fileToDataURL(f));
        } catch(err){
          uploadedImages.push(await fileToDataURL(f));
        }
      }
    }

    let hostedVideo = '';
    if (videoInput && videoInput.files && videoInput.files[0]){
      const f = videoInput.files[0];
      try {
        const hosted = (typeof uploadFileToHosts === 'function') ? await uploadFileToHosts(f) : null;
        hostedVideo = hosted || await fileToDataURL(f);
      } catch(err){
        hostedVideo = await fileToDataURL(f);
      }
    }

    const typedImages = (document.getElementById('pImages').value||'').split(',').map(s=>s.trim()).filter(Boolean);
    let typedVideo = (document.getElementById('pVideo').value||'').trim();

    if (typedVideo){
      const isLocalPath = /^([a-zA-Z]:\\|\\\\|file:|[a-zA-Z]:\/)/.test(typedVideo);
      if (isLocalPath){
        const keep = confirm('The video path you entered looks like a local filesystem path (for example, a Windows drive or network path). Save the product without the video (OK) or Cancel to fix the URL/upload?');
        if (!keep) return;
        typedVideo = '';
      } else {
        let playable = false;
        if (typeof isPlayableVideoUrl === 'function'){
          try { playable = await isPlayableVideoUrl(typedVideo).catch(()=>false); } catch(e){ playable = false; }
        }
        if (!playable){
          const proceed = confirm('Could not verify the typed video URL is accessible/playable from this browser (CORS or network). Save anyway?');
          if (!proceed) return;
        }
      }
    }

    const finalImages = [...uploadedImages, ...typedImages];
    const finalVideo = hostedVideo || typedVideo || '';

    // admin error element (shared with main admin UI)
    const adminErrEl = document.getElementById('adminSaveError');
    // Prevent saving large video data URLs which will blow past localStorage quota
    if (finalVideo && finalVideo.startsWith('data:')){
      console.error('Blocked admin-save-fix: refusing to save video data URL');
      if (adminErrEl){
        adminErrEl.style.display = 'block';
        adminErrEl.textContent = 'Save blocked: video is a local data URL. Do not save videos as data URLs — run the local upload server or provide a hosted URL.';
      } else {
        alert('Save blocked: video is a local data URL. Do not save videos as data URLs — run the local upload server or provide a hosted URL.');
      }
      return;
    }

    // Remove oversized image data URLs to avoid quota errors (best-effort)
    try {
      const MAX_IMAGE_DATA_BYTES = 300 * 1024;
      for (let i = finalImages.length - 1; i >= 0; i--) {
        const img = finalImages[i];
        if (img && img.startsWith && img.startsWith('data:')){
          if (typeof dataUrlSizeBytes === 'function' && dataUrlSizeBytes(img) > MAX_IMAGE_DATA_BYTES){
            finalImages.splice(i,1);
            if (adminErrEl){ adminErrEl.style.display='block'; adminErrEl.textContent = 'One or more uploaded images were removed because they were too large to store locally.'; }
          }
        }
      }
    } catch(e){ /* ignore */ }

    const p = {
      id,
      title,
      category,
      price,
      discount,
      stock,
      images: finalImages,
      video: finalVideo,
      tags,
      description: desc,
      soldOut
    };

    // if soldOut checkbox is checked, set stock to 0 for clarity
    if (p.soldOut) p.stock = 0;

    // insert/update into global store (from app.js)
    try {
      if (!window.store) window.store = { products: [], categories: [] };
      const idx = store.products.findIndex(x=>x.id===p.id);
      if (idx >= 0) store.products[idx] = p; else store.products.unshift(p);
      if (typeof saveStore === 'function') saveStore(store);
      if (typeof renderAdminProducts === 'function') renderAdminProducts();
      if (typeof renderProducts === 'function') renderProducts();
      // clear form
      document.getElementById('pId').value=''; document.getElementById('pTitle').value=''; document.getElementById('pCategory').value=''; document.getElementById('pPrice').value=''; document.getElementById('pDiscount').value=''; document.getElementById('pStock').value='';
      document.getElementById('pImages').value=''; document.getElementById('pVideo').value=''; document.getElementById('pTags').value=''; document.getElementById('pDesc').value=''; document.getElementById('pSoldOut').checked=false;
      if (imageInput) imageInput.value=''; if (videoInput) videoInput.value='';
      const imgPrev = document.getElementById('pImagePreviews'); if (imgPrev) imgPrev.innerHTML='';
      const vidPrev = document.getElementById('pVideoPreview'); if (vidPrev) vidPrev.innerHTML='';
      alert('Product saved.');
    } catch(err){
      console.error('Save product failed', err);
      alert('Failed to save product — check console for errors.');
    }
  });
})();

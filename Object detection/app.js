(() => {
  const fileInput = document.getElementById('fileInput');
  const dropzone = document.getElementById('dropzone');
  const browseButton = document.getElementById('browseButton');
  const cameraButton = document.getElementById('cameraButton');
  const cameraFeed = document.getElementById('cameraFeed');
  const cameraSelect = document.getElementById('cameraSelect');
  const stopCameraButton = document.getElementById('stopCamera');
  const clearButton = document.getElementById('clearButton');
  const detectButton = document.getElementById('detectButton');
  const preview = document.getElementById('preview');
  const overlay = document.getElementById('overlay');
  const ctx = overlay.getContext('2d');
  const previewWrap = document.getElementById('previewWrap');
  const emptyState = document.getElementById('emptyState');
  const loadingState = document.getElementById('loadingState');
  const fileInfo = document.getElementById('fileInfo');
  const imageBadge = document.getElementById('imageBadge');
  const resultsEmpty = document.getElementById('resultsEmpty');
  const resultsContent = document.getElementById('resultsContent');
  const objectList = document.getElementById('objectList');
  const resultCount = document.getElementById('resultCount');
  const thresholdRange = document.getElementById('thresholdRange');
  const thresholdValue = document.getElementById('thresholdValue');
  let imageUrl = null;
  let model = null;
  let busy = false;
  let cameraStream = null;
  let cameraActive = false;
  let cameraTimer = null;
  let errorVisible = false;
  let errorTimer = null;
  let cameraRequestId = 0;

  function openPicker() { if (!busy) fileInput.click(); }
  browseButton.addEventListener('click', e => { e.stopPropagation(); openPicker(); });
  cameraButton.addEventListener('click', e => { e.stopPropagation(); startCamera(); });
  stopCameraButton.addEventListener('click', e => { e.stopPropagation(); stopCamera(); });
  cameraSelect.addEventListener('change', () => {
    const selectedDevice = cameraSelect.value;
    stopCamera();
    startCamera(selectedDevice);
  });
  dropzone.addEventListener('click', e => { if (e.target !== browseButton) openPicker(); });
  dropzone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPicker(); } });
  fileInput.addEventListener('change', () => { if (fileInput.files?.[0]) useFile(fileInput.files[0]); });
  clearButton.addEventListener('click', e => { e.stopPropagation(); reset(); });
  detectButton.addEventListener('click', e => { e.stopPropagation(); detect(); });
  thresholdRange.addEventListener('input', () => { thresholdValue.textContent = `${thresholdRange.value}%`; });
  ['dragenter','dragover'].forEach(name => dropzone.addEventListener(name, e => { e.preventDefault(); e.stopPropagation(); dropzone.classList.add('dragging'); }));
  ['dragleave','drop'].forEach(name => dropzone.addEventListener(name, e => { e.preventDefault(); e.stopPropagation(); dropzone.classList.remove('dragging'); }));
  dropzone.addEventListener('drop', e => { const file = e.dataTransfer.files?.[0]; if (file) useFile(file); });
  window.addEventListener('resize', () => { if ((preview.complete && preview.naturalWidth) || cameraFeed.videoWidth) drawDetections(lastPredictions); });
  let lastPredictions = [];

  function useFile(file) {
    if (busy) return;
    if (!file.type.startsWith('image/')) return showError('Choose a JPG, PNG, or WEBP image.');
    if (file.size > 20 * 1024 * 1024) return showError('That image is over the 20 MB limit.');
    clearError();
    stopCamera();
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = URL.createObjectURL(file);
    preview.onload = () => { resizeCanvas(); };
    preview.src = imageUrl;
    emptyState.hidden = true;
    previewWrap.hidden = false;
    loadingState.hidden = true;
    clearButton.disabled = false;
    detectButton.disabled = false;
    detectButton.classList.add('ready');
    imageBadge.textContent = 'READY TO SCAN';
    fileInfo.textContent = `${file.name} · ${formatSize(file.size)}`;
    lastPredictions = [];
    clearResults();
    ctx.clearRect(0, 0, overlay.width, overlay.height);
  }

  async function detect() {
    if ((!preview.src && !cameraActive) || busy) return;
    clearError();
    busy = true;
    detectButton.disabled = true;
    clearButton.disabled = true;
    detectButton.classList.remove('ready');
    document.getElementById('detectLabel').textContent = 'Analyzing…';
    if (!cameraActive) loadingState.hidden = false;
    const loadingTitle = document.getElementById('loadingTitle');
    const loadingText = document.getElementById('loadingText');
    try {
      if (!window.cocoSsd || !window.tf) throw new Error('The vision model could not load. Check your internet connection and reload the page.');
      if (!model) {
        loadingTitle.textContent = 'Waking up the model';
        loadingText.textContent = 'This can take a moment on first run';
        await tf.ready();
        model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      }
      loadingTitle.textContent = 'Looking for objects';
      loadingText.textContent = 'Your image is being analyzed in this browser';
      const predictions = await model.detect(cameraActive ? cameraFeed : preview, 20, Number(thresholdRange.value) / 100);
      lastPredictions = predictions;
      renderResults(predictions);
      drawDetections(predictions);
      imageBadge.textContent = `${predictions.length} ${predictions.length === 1 ? 'OBJECT' : 'OBJECTS'} FOUND`;
    } catch (error) {
      const message = error.message || 'Detection failed. Please try again.';
      if (cameraActive) stopCamera();
      showError(message);
    }
    finally {
      busy = false;
      loadingState.hidden = cameraActive || errorVisible;
      detectButton.disabled = cameraActive;
      clearButton.disabled = false;
      detectButton.classList.toggle('ready', !cameraActive);
      document.getElementById('detectLabel').textContent = cameraActive ? 'Live detection on' : 'Detect objects';
      if (cameraActive) scheduleCameraDetection();
    }
  }

  function renderResults(predictions) {
    resultsEmpty.hidden = true;
    resultsContent.hidden = false;
    resultCount.textContent = predictions.length;
    document.getElementById('summaryTotal').textContent = predictions.length;
    document.getElementById('summaryLabels').textContent = new Set(predictions.map(p => p.class)).size;
    objectList.replaceChildren();
    if (!predictions.length) {
      const message = document.createElement('p');
      message.className = 'empty-copy';
      message.style.textAlign = 'center';
      message.style.padding = '26px 4px';
      message.textContent = 'No recognizable objects found. Try a clearer image.';
      objectList.append(message);
      return;
    }
    predictions.forEach((item, index) => {
      const row = document.createElement('div'); row.className = 'object-row';
      const number = document.createElement('span'); number.className = 'object-index'; number.textContent = String(index + 1).padStart(2, '0');
      const details = document.createElement('div');
      const name = document.createElement('div'); name.className = 'object-name'; name.textContent = item.class;
      const meta = document.createElement('div'); meta.className = 'object-meta'; meta.textContent = `Object ${index + 1}`;
      details.append(name, meta);
      const confidence = document.createElement('span'); confidence.className = 'confidence'; confidence.textContent = `${Math.round(item.score * 100)}%`;
      row.append(number, details, confidence); objectList.append(row);
    });
  }

  function resizeCanvas() {
    const bounds = preview.getBoundingClientRect();
    const wrapBounds = previewWrap.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    overlay.width = wrapBounds.width * devicePixelRatio;
    overlay.height = wrapBounds.height * devicePixelRatio;
    overlay.style.width = `${wrapBounds.width}px`;
    overlay.style.height = `${wrapBounds.height}px`;
    drawDetections(lastPredictions);
  }

  function drawDetections(predictions) {
    const source = cameraActive ? cameraFeed : preview;
    const sourceWidth = cameraActive ? cameraFeed.videoWidth : preview.naturalWidth;
    const sourceHeight = cameraActive ? cameraFeed.videoHeight : preview.naturalHeight;
    if (previewWrap.hidden || !sourceWidth || !sourceHeight) return;
    const wrap = previewWrap.getBoundingClientRect();
    const img = source.getBoundingClientRect();
    overlay.width = wrap.width * devicePixelRatio;
    overlay.height = wrap.height * devicePixelRatio;
    overlay.style.width = `${wrap.width}px`;
    overlay.style.height = `${wrap.height}px`;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, wrap.width, wrap.height);
    const scale = Math.min(img.width / sourceWidth, img.height / sourceHeight);
    const sx = scale, sy = scale;
    const offsetX = img.left - wrap.left + (img.width - sourceWidth * scale) / 2;
    const offsetY = img.top - wrap.top + (img.height - sourceHeight * scale) / 2;
    predictions.forEach((p, i) => {
      const [x,y,w,h] = p.bbox;
      const bx = offsetX + x*sx, by = offsetY + y*sy, bw = w*sx, bh = h*sy;
      const color = ['#ee8b55','#23775e','#5483bf','#bd6fa2','#c59b43'][i % 5];
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
      const label = `${p.class}  ${Math.round(p.score*100)}%`;
      ctx.font = '500 10px "DM Mono", monospace';
      const labelWidth = ctx.measureText(label).width + 12;
      const labelY = Math.max(0, by - 21);
      ctx.fillStyle = color; ctx.fillRect(bx, labelY, labelWidth, 19);
      ctx.fillStyle = '#fff'; ctx.fillText(label, bx + 6, labelY + 13);
    });
  }

  function clearResults() {
    resultsContent.hidden = true; resultsEmpty.hidden = false;
    resultCount.textContent = '—'; objectList.replaceChildren();
  }
  function reset() {
    stopCamera();
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = null; preview.removeAttribute('src'); fileInput.value = '';
    emptyState.hidden = false; previewWrap.hidden = true; loadingState.hidden = true;
    clearButton.disabled = true; detectButton.disabled = true; detectButton.classList.remove('ready');
    document.getElementById('detectLabel').textContent = 'Detect objects';
    fileInfo.textContent = 'No image selected'; imageBadge.textContent = 'READY TO SCAN';
    lastPredictions = []; ctx.clearRect(0, 0, overlay.width, overlay.height); clearResults();
  }
  function showError(message) {
    const title = document.getElementById('loadingTitle');
    const detail = document.getElementById('loadingText');
    clearTimeout(errorTimer);
    errorVisible = true;
    loadingState.hidden = false;
    title.textContent = 'Something went wrong';
    detail.textContent = message;
    errorTimer = setTimeout(() => {
      errorVisible = false;
      if (!busy) loadingState.hidden = true;
    }, 7000);
  }
  function clearError() {
    clearTimeout(errorTimer);
    errorTimer = null;
    errorVisible = false;
  }
  function formatSize(bytes) { return bytes < 1024*1024 ? `${Math.max(1,Math.round(bytes/1024))} KB` : `${(bytes/1024/1024).toFixed(1)} MB`; }

  async function startCamera(deviceId = '') {
    if (busy || cameraActive) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      showError('Camera access needs a secure page. Open the app at localhost or HTTPS, then try again.');
      return;
    }
    clearError();
    stopCamera();
    const requestId = ++cameraRequestId;
    loadingState.hidden = false;
    document.getElementById('loadingTitle').textContent = 'Connecting to camera';
    document.getElementById('loadingText').textContent = 'Allow camera access if your browser asks';
    try {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      imageUrl = null;
      fileInput.value = '';
      const video = deviceId
        ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 } };
      const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      if (requestId !== cameraRequestId) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      cameraStream = stream;
      cameraFeed.srcObject = stream;
      cameraActive = true;
      cameraFeed.hidden = false;
      preview.hidden = true;
      emptyState.hidden = true;
      previewWrap.hidden = false;
      loadingState.hidden = true;
      clearButton.disabled = false;
      cameraButton.hidden = true;
      stopCameraButton.hidden = false;
      loadingState.hidden = false;
      detectButton.disabled = true;
      detectButton.classList.remove('ready');
      document.getElementById('detectLabel').textContent = 'Starting camera…';
      imageBadge.textContent = 'LIVE CAMERA';
      fileInfo.textContent = 'Laptop camera · live detection';
      clearResults();
      lastPredictions = [];
      await waitForVideo(cameraFeed, 12000);
      if (requestId !== cameraRequestId) return;
      await cameraFeed.play();
      await populateCameraOptions(cameraStream.getVideoTracks()[0].getSettings().deviceId || deviceId);
      resizeCanvas();
      if (!window.cocoSsd || !window.tf) throw new Error('The object model did not load. Check your internet connection, then reload the page.');
      if (!model) {
        document.getElementById('loadingTitle').textContent = 'Loading vision model';
        document.getElementById('loadingText').textContent = 'First use can take a few seconds';
        await tf.ready();
        model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      }
      if (requestId !== cameraRequestId) return;
      loadingState.hidden = true;
      detectButton.disabled = true;
      detectButton.classList.remove('ready');
      document.getElementById('detectLabel').textContent = 'Live detection on';
      scheduleCameraDetection();
    } catch (error) {
      if (requestId !== cameraRequestId) return;
      stopCamera();
      const message = cameraErrorMessage(error);
      showError(message);
    }
  }

  function waitForVideo(video, timeoutMs) {
    if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('error', onError);
        video.removeEventListener('emptied', onError);
      };
      const onReady = () => { if (video.videoWidth > 0) { cleanup(); resolve(); } };
      const onError = () => { cleanup(); reject(new Error('The camera opened, but no video frame arrived.')) };
      const timer = setTimeout(() => { cleanup(); reject(new Error('The camera did not send a video frame in time. Check that another app is not using it.')); }, timeoutMs);
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('error', onError);
      video.addEventListener('emptied', onError);
    });
  }

  async function populateCameraOptions(activeDeviceId) {
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput');
      cameraSelect.replaceChildren();
      devices.forEach((device, index) => {
        const option = document.createElement('option');
        option.value = device.deviceId;
        option.textContent = device.label || `Camera ${index + 1}`;
        cameraSelect.append(option);
      });
      cameraSelect.value = activeDeviceId;
      cameraSelect.hidden = devices.length < 2;
    } catch { cameraSelect.hidden = true; }
  }

  function cameraErrorMessage(error) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'Camera access is blocked. Allow camera access for this site in browser settings, then reload and try again.';
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') return 'No camera was found. Connect or enable a camera, then try again.';
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') return 'The camera is busy or unavailable. Close apps using the camera (such as Teams or Zoom) and try again.';
    if (error.name === 'OverconstrainedError') return 'That camera setting is unavailable. Choose another camera and try again.';
    return `Could not start camera: ${error.message || 'check browser camera permissions and try again.'}`;
  }

  function scheduleCameraDetection() {
    clearTimeout(cameraTimer);
    if (!cameraActive || busy) return;
    cameraTimer = setTimeout(() => { if (cameraActive) detect(); }, 450);
  }

  function stopCamera() {
    cameraRequestId++;
    cameraActive = false;
    loadingState.hidden = !errorVisible;
    clearTimeout(cameraTimer);
    cameraTimer = null;
    if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
    cameraFeed.srcObject = null;
    cameraFeed.hidden = true;
    stopCameraButton.hidden = true;
    cameraSelect.hidden = true;
    cameraButton.hidden = false;
    if (preview.src) preview.hidden = false;
    if (preview.src && !previewWrap.hidden) imageBadge.textContent = lastPredictions.length ? `${lastPredictions.length} ${lastPredictions.length === 1 ? 'OBJECT' : 'OBJECTS'} FOUND` : 'READY TO SCAN';
    if (fileInfo.textContent.includes('Laptop camera')) fileInfo.textContent = 'No image selected';
    document.getElementById('detectLabel').textContent = 'Detect objects';
    if (!preview.src && previewWrap.hidden === false) previewWrap.hidden = true;
    if (!preview.src && emptyState) emptyState.hidden = false;
    if (!busy && !preview.src) {
      detectButton.disabled = true;
      detectButton.classList.remove('ready');
      clearButton.disabled = true;
    }
  }
})();

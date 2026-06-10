/* ============================================
   CYBERTUBE — App Logic v2
   Uses Piped API (open-source YouTube proxy)
   No ads. No tracking. No login required.
   ============================================ */

// ── CONFIG ───────────────────────────────────
const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.in.projectsegfau.lt',
  'https://piped-api.garudalinux.org',
  'https://piped.smnz.de',
];
let instanceIdx = 0;

// ── STATE ────────────────────────────────────
let currentVideoId = null;
let prevView = 'home';
let searchHistory = JSON.parse(localStorage.getItem('ct_history') || '[]');
let descExpanded = false;

// ── BOOT ─────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  registerSW();
  loadTrending();
  setupSearch();
  renderHistory();
  setupKeyboard();
});

// ── SERVICE WORKER ───────────────────────────
function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// ── KEYBOARD SHORTCUTS ───────────────────────
function setupKeyboard() {
  document.addEventListener('keydown', e => {
    // '/' focuses search from anywhere
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      const inp = document.getElementById('search-input');
      inp.focus();
      showView('home');
    }
    // Escape closes suggestions
    if (e.key === 'Escape') hideSuggestions();
  });
}

// ── SEARCH ───────────────────────────────────
function setupSearch() {
  const input = document.getElementById('search-input');
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') doSearch();
    if (e.key === 'Escape') hideSuggestions();
  });
  input.addEventListener('input', debounce(onSearchInput, 400));
  input.addEventListener('focus', () => {
    if (input.value.length === 0) renderHistory();
    showSuggestions();
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.search-wrap')) hideSuggestions();
  });
}

async function onSearchInput() {
  const q = document.getElementById('search-input').value.trim();
  if (q.length < 2) { renderHistory(); showSuggestions(); return; }
  try {
    const data = await apiGet(`/suggestions?query=${encodeURIComponent(q)}`);
    renderSuggestions(data || []);
  } catch (_) { renderHistory(); }
}

function renderSuggestions(list) {
  const box = document.getElementById('suggestions-box');
  if (!list.length) { renderHistory(); return; }
  box.innerHTML = list.slice(0, 6).map(s =>
    `<div class="suggestion-item" onclick="selectSuggestion('${escHtml(s)}')">${escHtml(s)}</div>`
  ).join('');
  showSuggestions();
}

function renderHistory() {
  const box = document.getElementById('suggestions-box');
  if (!searchHistory.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="sug-label">// RECENT_QUERIES</div>` +
    searchHistory.slice(0, 5).map(s =>
      `<div class="suggestion-item" onclick="selectSuggestion('${escHtml(s)}')">
        <span style="color:var(--muted);margin-right:8px">↺</span>${escHtml(s)}
      </div>`
    ).join('') +
    `<div class="sug-clear" onclick="clearHistory()">CLEAR_HISTORY</div>`;
  showSuggestions();
}

function selectSuggestion(val) {
  document.getElementById('search-input').value = val;
  hideSuggestions();
  doSearch();
}

function showSuggestions() {
  const box = document.getElementById('suggestions-box');
  if (box.innerHTML) box.classList.add('visible');
}

function hideSuggestions() {
  document.getElementById('suggestions-box').classList.remove('visible');
}

function clearHistory() {
  searchHistory = [];
  localStorage.setItem('ct_history', '[]');
  hideSuggestions();
}

async function doSearch() {
  const query = document.getElementById('search-input').value.trim();
  if (!query) { showToast('ENTER_QUERY_FIRST //'); return; }
  hideSuggestions();

  // Save to history
  searchHistory = [query, ...searchHistory.filter(h => h !== query)].slice(0, 10);
  localStorage.setItem('ct_history', JSON.stringify(searchHistory));

  showView('results');
  document.getElementById('results-label').textContent = `RESULTS // "${query.toUpperCase()}"`;
  const grid = document.getElementById('results-grid');
  grid.innerHTML = loadingHTML('SCANNING_NETWORK...');

  try {
    const data = await apiGetWithFallback(`/search?q=${encodeURIComponent(query)}&filter=videos`);
    const videos = (data.items || []).filter(i => i.type === 'stream');
    if (!videos.length) { grid.innerHTML = emptyHTML('NO_SIGNAL_FOUND //'); return; }
    grid.innerHTML = '';
    videos.forEach(v => grid.appendChild(makeCard(v)));
  } catch (e) {
    grid.innerHTML = errorHTML();
  }
}

// ── TRENDING ─────────────────────────────────
async function loadTrending() {
  const grid = document.getElementById('trending-grid');
  grid.innerHTML = loadingHTML('FETCHING_SIGNAL...');
  try {
    const data = await apiGetWithFallback('/trending?region=US');
    const videos = (data || []).slice(0, 24);
    if (!videos.length) { grid.innerHTML = emptyHTML('NO_TRENDING_DATA //'); return; }
    grid.innerHTML = '';
    videos.forEach(v => grid.appendChild(makeCard(v)));
  } catch (e) {
    grid.innerHTML = errorHTML();
  }
}

// ── PLAY VIDEO ───────────────────────────────
async function playVideo(videoId, fromRelated) {
  if (!videoId) return;
  currentVideoId = videoId;
  prevView = fromRelated ? 'player' : 'results';
  showView('player');
  descExpanded = false;

  const playerEl  = document.getElementById('video-player');
  const loadingEl = document.getElementById('player-loading');
  const titleEl   = document.getElementById('video-title');
  const chanEl    = document.getElementById('video-channel');
  const viewsEl   = document.getElementById('video-views');
  const dateEl    = document.getElementById('video-date');
  const descEl    = document.getElementById('video-desc');
  const relList   = document.getElementById('related-grid');
  const chanLink  = document.getElementById('channel-link');

  // Reset
  playerEl.pause();
  playerEl.removeAttribute('src');
  loadingEl.classList.remove('hidden');
  loadingEl.querySelector('span').textContent = 'DECRYPTING_STREAM...';
  titleEl.textContent = '—';
  chanEl.textContent = '';
  viewsEl.textContent = '';
  dateEl.textContent = '';
  descEl.textContent = '';
  descEl.classList.add('collapsed');
  document.querySelector('.desc-toggle').textContent = 'SHOW_MORE ▾';
  relList.innerHTML = loadingHTML('LOADING_SIGNALS...');

  try {
    const data = await apiGetWithFallback(`/streams/${videoId}`);

    // Metadata
    titleEl.textContent = data.title || 'Unknown Title';
    chanEl.textContent  = data.uploader || '';
    viewsEl.textContent = formatViews(data.views);
    dateEl.textContent  = data.uploadDate || '';
    descEl.textContent  = data.description || '';
    if (chanLink && data.uploaderUrl) {
      const chanId = data.uploaderUrl.split('/').pop();
      chanLink.onclick = () => loadChannel(chanId, data.uploader);
    }

    // Update page title
    document.title = `${data.title || 'Watch'} // CyberTube`;

    // ── Stream selection ──
    const hlsUrl = data.hls;
    const mp4Streams = (data.videoStreams || [])
      .filter(s => s.mimeType && s.mimeType.includes('video/mp4'))
      .sort((a, b) => parseInt(b.quality) - parseInt(a.quality));
    const bestMp4 = mp4Streams[0];

    if (!hlsUrl && !bestMp4) {
      loadingEl.querySelector('span').textContent = 'STREAM_NOT_FOUND //';
      showToast('NO_STREAM_AVAILABLE — TRY_ANOTHER //');
      return;
    }

    if (hlsUrl && !playerEl.canPlayType('application/vnd.apple.mpegurl')) {
      await loadHlsJs();
      if (window.Hls && Hls.isSupported()) {
        if (window._hls) { window._hls.destroy(); window._hls = null; }
        const hls = new Hls({ enableWorker: false, startLevel: -1 });
        window._hls = hls;
        hls.loadSource(hlsUrl);
        hls.attachMedia(playerEl);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          loadingEl.classList.add('hidden');
          playerEl.play().catch(() => {});
        });
        hls.on(Hls.Events.ERROR, (ev, d) => {
          if (d.fatal && bestMp4) {
            hls.destroy();
            playerEl.src = bestMp4.url;
            playerEl.load();
            loadingEl.classList.add('hidden');
            playerEl.play().catch(() => {});
          }
        });
      } else {
        playerEl.src = bestMp4 ? bestMp4.url : hlsUrl;
        playerEl.load();
        loadingEl.classList.add('hidden');
        playerEl.play().catch(() => {});
      }
    } else {
      const src = hlsUrl || bestMp4.url;
      playerEl.src = src;
      playerEl.load();
      playerEl.addEventListener('canplay', () => loadingEl.classList.add('hidden'), { once: true });
      playerEl.addEventListener('error', () => {
        loadingEl.querySelector('span').textContent = 'STREAM_ERROR — TRYING_FALLBACK...';
        if (bestMp4 && playerEl.src !== bestMp4.url) {
          playerEl.src = bestMp4.url;
          playerEl.load();
          playerEl.addEventListener('canplay', () => loadingEl.classList.add('hidden'), { once: true });
        }
      }, { once: true });
      playerEl.play().catch(() => {});
    }

    // Related videos
    const related = (data.relatedStreams || []).slice(0, 18);
    relList.innerHTML = '';
    if (related.length) {
      related.forEach(v => relList.appendChild(makeRelatedCard(v)));
    } else {
      relList.innerHTML = `<p class="no-related">NO_RELATED_SIGNALS //</p>`;
    }

  } catch (e) {
    loadingEl.querySelector('span').textContent = 'STREAM_ERROR //';
    showToast('FAILED_TO_LOAD — CHECK_CONNECTION //');
    console.error(e);
  }
}

// ── CHANNEL VIEW ─────────────────────────────
async function loadChannel(channelId, channelName) {
  showView('channel');
  document.getElementById('channel-name-display').textContent = channelName || 'CHANNEL';
  const grid = document.getElementById('channel-grid');
  grid.innerHTML = loadingHTML('SCANNING_CHANNEL...');
  try {
    const data = await apiGetWithFallback(`/channel/${channelId}`);
    const videos = (data.relatedStreams || data.videos || []);
    document.getElementById('channel-name-display').textContent =
      (data.name || channelName || 'CHANNEL').toUpperCase();
    document.getElementById('channel-subs').textContent =
      data.subscriberCount ? formatViews(data.subscriberCount).replace(' views', ' SUBSCRIBERS') : '';
    if (!videos.length) { grid.innerHTML = emptyHTML('NO_VIDEOS_FOUND //'); return; }
    grid.innerHTML = '';
    videos.forEach(v => grid.appendChild(makeCard(v)));
  } catch (e) {
    grid.innerHTML = errorHTML();
  }
}

// ── HLS.JS LOADER ────────────────────────────
function loadHlsJs() {
  return new Promise(resolve => {
    if (window.Hls) { resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.7/hls.min.js';
    s.onload = resolve;
    s.onerror = resolve;
    document.head.appendChild(s);
  });
}

// ── CARD BUILDERS ────────────────────────────
function makeCard(v) {
  const el = document.createElement('div');
  el.className = 'video-card';
  const id    = extractId(v.url || v.videoId || '');
  const thumb = v.thumbnail || '';
  const dur   = formatDuration(v.duration);
  el.innerHTML = `
    <div class="card-thumb">
      <img src="${thumb}" alt="${escAttr(v.title || '')}" loading="lazy"
           onerror="this.src='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 9%22%3E%3Crect fill=%22%231a1a2e%22 width=%2216%22 height=%229%22/%3E%3C/svg%3E'"/>
      ${dur ? `<span class="card-duration">${dur}</span>` : ''}
      <div class="card-overlay"><div class="play-btn">▶</div></div>
    </div>
    <div class="card-body">
      <p class="card-title">${escHtml(v.title || 'Untitled')}</p>
      <div class="card-meta">
        <span class="card-channel">${escHtml(v.uploaderName || v.uploader || '')}</span>
        ${v.views ? `<span>${formatViews(v.views)}</span>` : ''}
        ${v.uploadedDate || v.uploadDate ? `<span>${v.uploadedDate || v.uploadDate}</span>` : ''}
      </div>
    </div>`;
  if (id) el.addEventListener('click', () => playVideo(id, false));
  return el;
}

function makeRelatedCard(v) {
  const el  = document.createElement('div');
  el.className = 'related-card';
  const id    = extractId(v.url || v.videoId || '');
  const thumb = v.thumbnail || '';
  const dur   = formatDuration(v.duration);
  el.innerHTML = `
    <div class="related-thumb">
      <img src="${thumb}" alt="" loading="lazy"
           onerror="this.src='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 9%22%3E%3Crect fill=%22%231a1a2e%22 width=%2216%22 height=%229%22/%3E%3C/svg%3E'"/>
      ${dur ? `<span class="related-dur">${dur}</span>` : ''}
    </div>
    <div class="related-info">
      <p class="related-title">${escHtml(v.title || 'Untitled')}</p>
      <p class="related-meta">${escHtml(v.uploaderName || v.uploader || '')}${v.views ? ' · ' + formatViews(v.views) : ''}</p>
    </div>`;
  if (id) el.addEventListener('click', () => playVideo(id, true));
  return el;
}

// ── VIEW MANAGER ─────────────────────────────
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById(`view-${name}`);
  if (target) target.classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'home') document.title = 'CyberTube // AD_FREE';
}

function goHome() {
  stopPlayer();
  showView('home');
}

function goBack() {
  stopPlayer();
  const target = (prevView === 'player') ? 'results' : (prevView || 'home');
  showView(target);
}

function stopPlayer() {
  const v = document.getElementById('video-player');
  v.pause();
  v.removeAttribute('src');
  v.load();
  if (window._hls) { window._hls.destroy(); window._hls = null; }
  document.title = 'CyberTube // AD_FREE';
}

function toggleDesc() {
  const desc = document.getElementById('video-desc');
  const btn  = document.querySelector('.desc-toggle');
  descExpanded = !descExpanded;
  desc.classList.toggle('collapsed', !descExpanded);
  btn.textContent = descExpanded ? 'SHOW_LESS ▴' : 'SHOW_MORE ▾';
}

// ── API ──────────────────────────────────────
async function apiGet(path, idx) {
  const base = PIPED_INSTANCES[idx !== undefined ? idx : instanceIdx];
  const res  = await fetch(`${base}${path}`, {
    headers: { 'Accept': 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function apiGetWithFallback(path) {
  for (let i = 0; i < PIPED_INSTANCES.length; i++) {
    try {
      const data = await apiGet(path, i);
      instanceIdx = i; // remember last working instance
      return data;
    } catch (e) {
      if (i === PIPED_INSTANCES.length - 1) throw e;
    }
  }
}

// ── HELPERS ──────────────────────────────────
function extractId(raw) {
  if (!raw) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  const m = raw.match(/(?:v=|\/watch\/|youtu\.be\/|\/videos\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : (raw.split('/').pop()?.slice(0, 11) || null);
}

function formatDuration(secs) {
  if (!secs || secs < 0) return '';
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h > 0
    ? `${h}:${pad(m)}:${pad(s)}`
    : `${m}:${pad(s)}`;
}

function pad(n) { return String(n).padStart(2, '0'); }

function formatViews(n) {
  if (!n && n !== 0) return '';
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B views';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M views';
  if (n >= 1e3) return Math.round(n / 1e3) + 'K views';
  return n + ' views';
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function escAttr(s) {
  return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;');
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3200);
}

function loadingHTML(msg = 'LOADING...') {
  return `<div class="loading-state"><div class="loader"></div><span>${msg}</span></div>`;
}
function emptyHTML(msg) {
  return `<div class="loading-state"><span>${msg}</span></div>`;
}
function errorHTML() {
  return `<div class="loading-state">
    <span style="color:var(--magenta)">SIGNAL_LOST — API_UNREACHABLE //</span>
    <span style="color:var(--muted);font-size:0.65rem;margin-top:8px;text-align:center;line-height:1.6">
      All Piped instances are down or blocked.<br/>Try again in a moment.
    </span>
    <button onclick="location.reload()" style="margin-top:12px;font-family:var(--font-mono);font-size:0.65rem;color:var(--cyan);background:transparent;border:1px solid var(--border);padding:8px 16px;border-radius:3px;cursor:pointer;letter-spacing:0.08em">RETRY //</button>
  </div>`;
}

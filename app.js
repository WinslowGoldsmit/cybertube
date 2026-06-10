/* ============================================
   CYBERTUBE — YouTube Data API v3
   Free, reliable, works from GitHub Pages
   ============================================ */

const YT_KEY = 'AIzaSyCHqC8qCJLO9GeJqoa_FP5RRly58owpQUg';
const YT = 'https://www.googleapis.com/youtube/v3';

// ── STATE ────────────────────────────────────
let prevView = 'home';
let descExpanded = false;
let searchHistory = JSON.parse(localStorage.getItem('ct_history') || '[]');

// ── BOOT ─────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  registerSW();
  loadTrending();
  setupSearch();
  setupKeyboard();
});

function registerSW() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// ── KEYBOARD ─────────────────────────────────
function setupKeyboard() {
  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
      e.preventDefault();
      document.getElementById('search-input').focus();
      showView('home');
    }
    if (e.key === 'Escape') hideSuggestions();
  });
}

// ── SEARCH SETUP ─────────────────────────────
function setupSearch() {
  const input = document.getElementById('search-input');
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') doSearch();
    if (e.key === 'Escape') hideSuggestions();
  });
  input.addEventListener('focus', () => { renderHistory(); showSuggestions(); });
  document.addEventListener('click', e => {
    if (!e.target.closest('.header-search-wrap')) hideSuggestions();
  });
}

function renderHistory() {
  const box = document.getElementById('suggestions-box');
  if (!searchHistory.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="sug-label">// RECENT_QUERIES</div>` +
    searchHistory.slice(0, 5).map(s =>
      `<div class="suggestion-item" onclick="selectSuggestion('${escAttr(s)}')">
        <span style="color:var(--muted);margin-right:8px">↺</span>${escHtml(s)}
      </div>`
    ).join('') +
    `<div class="sug-clear" onclick="clearHistory()">CLEAR_HISTORY</div>`;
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

// ── SEARCH ───────────────────────────────────
async function doSearch() {
  const query = document.getElementById('search-input').value.trim();
  if (!query) { showToast('ENTER_QUERY_FIRST //'); return; }
  hideSuggestions();

  searchHistory = [query, ...searchHistory.filter(h => h !== query)].slice(0, 10);
  localStorage.setItem('ct_history', JSON.stringify(searchHistory));

  showView('results');
  document.getElementById('results-label').textContent = `RESULTS // "${query.toUpperCase()}"`;
  const grid = document.getElementById('results-grid');
  grid.innerHTML = loadingHTML('SCANNING_NETWORK...');

  try {
    const res = await fetch(`${YT}/search?part=snippet&q=${encodeURIComponent(query)}&type=video&maxResults=24&key=${YT_KEY}`);
    const data = await res.json();
    if (data.error) throw new Error(data.error.message);
    const items = data.items || [];
    if (!items.length) { grid.innerHTML = emptyHTML('NO_SIGNAL_FOUND //'); return; }
    grid.innerHTML = '';
    items.forEach(v => grid.appendChild(makeSearchCard(v)));
  } catch (e) {
    grid.innerHTML = errorHTML(e.message);
  }
}

// ── TRENDING ─────────────────────────────────
async function loadTrending() {
  const grid = document.getElementById('trending-grid');
  grid.innerHTML = loadingHTML('FETCHING_SIGNAL...');
  try {
    const res = await fetch(`${YT}/videos?part=snippet,statistics,contentDetails&chart=mostPopular&regionCode=IN&maxResults=24&key=${YT_KEY}`);
    const data = await res.json();
    if (data.error) throw new Error(data.error.message);
    const items = data.items || [];
    if (!items.length) { grid.innerHTML = emptyHTML('NO_TRENDING_DATA //'); return; }
    grid.innerHTML = '';
    items.forEach(v => grid.appendChild(makeTrendingCard(v)));
  } catch (e) {
    grid.innerHTML = errorHTML(e.message);
  }
}

// ── PLAY VIDEO ───────────────────────────────
async function playVideo(videoId) {
  if (!videoId) return;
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

  // Reset UI
  playerEl.pause();
  playerEl.removeAttribute('src');
  loadingEl.classList.remove('hidden');
  loadingEl.querySelector('span').textContent = 'LOADING_STREAM...';
  titleEl.textContent = '—';
  chanEl.textContent = '';
  viewsEl.textContent = '';
  dateEl.textContent = '';
  descEl.textContent = '';
  descEl.classList.add('collapsed');
  document.querySelector('.desc-toggle').textContent = 'SHOW_MORE ▾';
  relList.innerHTML = loadingHTML('LOADING_SIGNALS...');

  try {
    // Get video details
    const res = await fetch(`${YT}/videos?part=snippet,statistics,contentDetails&id=${videoId}&key=${YT_KEY}`);
    const data = await res.json();
    const v = data.items?.[0];
    if (!v) throw new Error('Video not found');

    const sn = v.snippet;
    titleEl.textContent = sn.title || 'Unknown';
    chanEl.textContent  = sn.channelTitle || '';
    viewsEl.textContent = formatViews(parseInt(v.statistics?.viewCount || 0));
    dateEl.textContent  = sn.publishedAt?.slice(0, 10) || '';
    descEl.textContent  = sn.description || '';
    document.title      = `${sn.title} // CyberTube`;

    // Embed YouTube iframe (no ads with nocookie domain)
    loadingEl.classList.add('hidden');
    playerEl.style.display = 'none';

    // Remove old iframe if any
    const old = document.getElementById('yt-iframe');
    if (old) old.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'yt-iframe';
    iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1`;
    iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    iframe.allowFullscreen = true;
    iframe.style.cssText = 'width:100%;height:100%;border:none;position:absolute;top:0;left:0;z-index:1;';
    document.querySelector('.player-wrap').appendChild(iframe);

    // Load related videos
    const relRes = await fetch(`${YT}/search?part=snippet&relatedToVideoId=${videoId}&type=video&maxResults=15&key=${YT_KEY}`);
    const relData = await relRes.json();
    const related = relData.items || [];
    relList.innerHTML = '';
    if (related.length) {
      related.forEach(rv => relList.appendChild(makeRelatedCard(rv)));
    } else {
      relList.innerHTML = `<p class="no-related">NO_RELATED_SIGNALS //</p>`;
    }

  } catch (e) {
    loadingEl.querySelector('span').textContent = 'ERROR: ' + e.message;
    showToast('FAILED_TO_LOAD //');
  }
}

// ── CARD BUILDERS ────────────────────────────
function makeTrendingCard(v) {
  const el = document.createElement('div');
  el.className = 'video-card';
  const id    = v.id;
  const sn    = v.snippet;
  const thumb = sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url || '';
  const dur   = formatDuration(v.contentDetails?.duration || '');
  const views = formatViews(parseInt(v.statistics?.viewCount || 0));
  el.innerHTML = `
    <div class="card-thumb">
      <img src="${thumb}" alt="${escAttr(sn.title || '')}" loading="lazy"/>
      ${dur ? `<span class="card-duration">${dur}</span>` : ''}
      <div class="card-overlay"><div class="play-btn">▶</div></div>
    </div>
    <div class="card-body">
      <p class="card-title">${escHtml(sn.title || 'Untitled')}</p>
      <div class="card-meta">
        <span class="card-channel">${escHtml(sn.channelTitle || '')}</span>
        ${views ? `<span>${views}</span>` : ''}
        <span>${sn.publishedAt?.slice(0, 10) || ''}</span>
      </div>
    </div>`;
  el.addEventListener('click', () => playVideo(id));
  return el;
}

function makeSearchCard(v) {
  const el = document.createElement('div');
  el.className = 'video-card';
  const id    = v.id?.videoId;
  const sn    = v.snippet;
  const thumb = sn.thumbnails?.medium?.url || '';
  el.innerHTML = `
    <div class="card-thumb">
      <img src="${thumb}" alt="${escAttr(sn.title || '')}" loading="lazy"/>
      <div class="card-overlay"><div class="play-btn">▶</div></div>
    </div>
    <div class="card-body">
      <p class="card-title">${escHtml(sn.title || 'Untitled')}</p>
      <div class="card-meta">
        <span class="card-channel">${escHtml(sn.channelTitle || '')}</span>
        <span>${sn.publishedAt?.slice(0, 10) || ''}</span>
      </div>
    </div>`;
  if (id) el.addEventListener('click', () => playVideo(id));
  return el;
}

function makeRelatedCard(v) {
  const el  = document.createElement('div');
  el.className = 'related-card';
  const id    = v.id?.videoId;
  const sn    = v.snippet;
  const thumb = sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url || '';
  el.innerHTML = `
    <div class="related-thumb">
      <img src="${thumb}" alt="" loading="lazy"/>
    </div>
    <div class="related-info">
      <p class="related-title">${escHtml(sn.title || 'Untitled')}</p>
      <p class="related-meta">${escHtml(sn.channelTitle || '')}</p>
    </div>`;
  if (id) el.addEventListener('click', () => playVideo(id));
  return el;
}

// ── VIEW MANAGER ─────────────────────────────
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${name}`)?.classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name !== 'player') {
    // Stop player when leaving
    const iframe = document.getElementById('yt-iframe');
    if (iframe) iframe.remove();
    const vid = document.getElementById('video-player');
    vid.style.display = '';
    document.title = 'CyberTube // AD_FREE';
  }
}

function goHome() { prevView = 'home'; showView('home'); }
function goBack() { showView(prevView === 'results' ? 'results' : 'home'); }

function toggleDesc() {
  const desc = document.getElementById('video-desc');
  const btn  = document.querySelector('.desc-toggle');
  descExpanded = !descExpanded;
  desc.classList.toggle('collapsed', !descExpanded);
  btn.textContent = descExpanded ? 'SHOW_LESS ▴' : 'SHOW_MORE ▾';
}

// ── HELPERS ──────────────────────────────────
function formatDuration(iso) {
  if (!iso) return '';
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return '';
  const h = parseInt(m[1] || 0);
  const min = parseInt(m[2] || 0);
  const s = parseInt(m[3] || 0);
  return h > 0 ? `${h}:${pad(min)}:${pad(s)}` : `${min}:${pad(s)}`;
}
function pad(n) { return String(n).padStart(2, '0'); }
function formatViews(n) {
  if (!n) return '';
  if (n >= 1e9) return (n/1e9).toFixed(1)+'B views';
  if (n >= 1e6) return (n/1e6).toFixed(1)+'M views';
  if (n >= 1e3) return Math.round(n/1e3)+'K views';
  return n+' views';
}
function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function escAttr(s) {
  return String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;');
}
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3200);
}
function loadingHTML(msg) {
  return `<div class="loading-state"><div class="loader"></div><span>${msg}</span></div>`;
}
function emptyHTML(msg) {
  return `<div class="loading-state"><span>${msg}</span></div>`;
}
function errorHTML(msg) {
  return `<div class="loading-state">
    <span style="color:var(--magenta)">SIGNAL_LOST //</span>
    <span style="color:var(--muted);font-size:0.65rem;margin-top:8px;text-align:center;line-height:1.6">${msg || 'Unknown error'}</span>
    <button onclick="location.reload()" style="margin-top:12px;font-family:var(--font-mono);font-size:0.65rem;color:var(--cyan);background:transparent;border:1px solid var(--border);padding:8px 16px;border-radius:3px;cursor:pointer;letter-spacing:0.08em">RETRY //</button>
  </div>`;
}

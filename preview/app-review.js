function hr(){ return `<div style="border-top:1px solid var(--cream3);margin:6px 0;"></div>`; }


// ══════════════════════════════════════
// STATE
// ══════════════════════════════════════
let currentRole = null; // 'admin' | 'client' | 'engineer'
let currentUser = null;
let currentProjectId = null;
let currentProjectData = null;
let currentTab = 'overview';
let publicGalleryItems = [];
let publicGalleryPage = 0;
let fb = null; // firebase functions

// ══════════════════════════════════════
// NAVIGATION HISTORY (back button support)
// ══════════════════════════════════════
let _navHistory = [];
let _navSuppressNext = false;

function _pushNavState(state) {
  try {
    history.pushState(state, '');
  } catch(e) {}
}

function _navigateTo(screenId, extra) {
  const state = {screen: screenId, ...extra};
  _pushNavState(state);
  show(screenId);
}

window.addEventListener('popstate', function(e) {
  if(_navSuppressNext) { _navSuppressNext = false; return; }
  const s = e.state;
  if(!s || !s.screen) {
    // Go to public screen, do not exit app
    if(currentRole) {
      // stay in app — push back the state
      _navSuppressNext = true;
      history.pushState({screen: 'publicScreen'}, '');
      if(currentRole === 'admin') showAdminDashboard();
      else if(currentRole === 'engineer') showEngineerDashboard(currentEngineer);
      else if(currentRole === 'client') { show('dashScreen'); }
    } else {
      show('publicScreen');
    }
    return;
  }
  if(s.screen === 'dashScreen') {
    if(s.tab && currentProjectId && currentProjectData) {
      show('dashScreen');
      switchTab(s.tab);
    } else if(s.projectId && currentProjectData) {
      show('dashScreen');
      switchTab('overview');
    } else {
      // go back to projects list
      if(currentRole === 'admin') showAdminDashboard();
      else if(currentRole === 'engineer') showEngineerDashboard(currentEngineer);
      else if(currentRole === 'client') { show('dashScreen'); }
    }
  } else if(s.screen === 'publicScreen') {
    show('publicScreen');
  } else if(s.screen === 'serviceDetailScreen') {
    if(s.service) renderServiceDetail(s.service);
    show('serviceDetailScreen');
  } else if(s.screen === 'reportScreen') {
    show('reportScreen');
  } else if(s.screen === 'allProjectsScreen') {
    show('allProjectsScreen');
    renderAllProjectsGrid();
  } else {
    show(s.screen);
  }
});

// ══════════════════════════════════════
// AUTO-LOGIN FROM LOCALSTORAGE
// ══════════════════════════════════════
const LS_SESSION_KEY  = 'mafifi_session';      // {role, projectId|engId, at} — never a code, never a password
const LS_ENG_USER_KEY = 'mafifi_eng_user';     // engineer username only, for prefill
const LS_LEGACY_CLIENT = 'mafifi_saved_client_code';   // purged: used to hold the client code
const LS_LEGACY_ENG    = 'mafifi_saved_eng_creds';     // purged: used to hold the engineer password

function rememberChecked(id) {
  const el = document.getElementById(id);
  return !!(el && el.checked);
}
function saveSession(obj, remember) {
  try {
    const payload = JSON.stringify(obj);
    if (remember) { localStorage.setItem(LS_SESSION_KEY, payload); sessionStorage.removeItem(LS_SESSION_KEY); }
    else { sessionStorage.setItem(LS_SESSION_KEY, payload); localStorage.removeItem(LS_SESSION_KEY); }
  } catch (e) {}
}
function readSession() {
  try {
    const raw = sessionStorage.getItem(LS_SESSION_KEY) || localStorage.getItem(LS_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}
function clearSession() {
  try { localStorage.removeItem(LS_SESSION_KEY); sessionStorage.removeItem(LS_SESSION_KEY); } catch (e) {}
}
function purgeLegacyStores() {
  try { localStorage.removeItem(LS_LEGACY_CLIENT); localStorage.removeItem(LS_LEGACY_ENG); } catch (e) {}
}
function prefillEngineerUser() {
  try {
    const u = localStorage.getItem(LS_ENG_USER_KEY);
    const el = document.getElementById('engUser');
    if (u && el && !el.value) el.value = u;
  } catch (e) {}
}

async function tryAutoLogin() {
  purgeLegacyStores();
  prefillEngineerUser();
  updateForgetDeviceButton();

  // Restore a remembered session without ever keeping the client code or any password.
  const sess = readSession();
  if (sess && sess.role === 'client' && sess.projectId) {
    try {
      const d = await fb.getDoc(fb.doc(fb.db, 'projects', sess.projectId));
      if (d.exists()) {
        const p = d.data();
        currentRole = 'client'; currentProjectId = d.id; currentProjectData = p;
        window.syncHasratSpecsFromCloud();
        setNavUser('عميل', p.meta?.clientName || 'العميل');
        await showClientProject(d.id, p);
        return;
      }
    } catch (e) { /* ignore */ }
    clearSession();
  }

  if (sess && sess.role === 'engineer' && sess.engId) {
    try {
      const snap = await fb.getDocs(fb.collection(fb.db, 'engineers'));
      const d = snap.docs.find(x => x.id === sess.engId);
      if (d && d.data().active !== false) {
        const eng = d.data();
        currentRole = 'engineer';
        currentEngineer = { id: d.id, ...eng };
        setNavUser('Engineer', eng.name || eng.username);
        await showEngineerDashboard(eng);
        return;
      }
    } catch (e) { /* ignore */ }
    clearSession();
  }

  // Admin: Firebase persistence decides whether this survives the browser closing.
  if (fb && fb.auth && fb.auth.currentUser) {
    currentRole = 'admin'; currentUser = fb.auth.currentUser;
    setNavUser('Admin', (fb.auth.currentUser.email || 'Admin').split('@')[0]);
    try { await window.syncHasratSpecsFromCloud(); } catch (e) {}
    await showAdminDashboard();
    return;
  }

  updateForgetDeviceButton();
}

// ══════════════════════════════════════
// FIREBASE INIT
// ══════════════════════════════════════
function _onFirebaseReady() {
  fb = window._fb;
  loadPublicGallery();
  tryAutoLogin();
  setTimeout(() => { window.syncHasratSpecsFromCloud(); }, 1200);
}
window.addEventListener('firebase-ready', _onFirebaseReady);
// The Firebase module in <head> can finish before this file runs, so also check now.
if (window._fb) _onFirebaseReady();

// ══════════════════════════════════════
// NAVBAR SCROLL
// ══════════════════════════════════════
window.addEventListener('scroll', () => {
  document.getElementById('navbar').classList.toggle('scrolled', window.scrollY > 40);
});

// ══════════════════════════════════════
// PUBLIC GALLERY (portfolio pages — from Firestore)
// Images shown here come ONLY from what's uploaded via the
// Portfolio admin editor (Firestore 'portfolio' collection).
// No hardcoded/static fallback images.
// ══════════════════════════════════════
const HOMEPAGE_GALLERY_LIMIT = 6; // one cover image per project, kept short & uncluttered

async function loadPublicGallery() {
  try {
    if(!fb) throw new Error('no fb');
    const snap = await fb.getDocs(fb.query(fb.collection(fb.db,'portfolio'), fb.orderBy('createdAt','desc')));
    publicGalleryItems = snap.docs.map(d => ({id:d.id,...d.data()})).filter(p => (p.images||[]).length);
  } catch(e) {
    publicGalleryItems = [];
  }
  renderPublicGallery();
  if(document.getElementById('allProjectsScreen')?.classList.contains('active')) {
    renderAllProjectsGrid();
  }
}

function galleryItemCardHTML(item) {
  const cover = item.images?.[0]?.url || item.url || '';
  const count = item.images?.length || 0;
  return `<img src="${cover}" alt="${item.title||''}" loading="lazy">
      <div class="overlay">
        <div>
          <div class="overlay-text">${item.title||''}</div>
          ${count>1 ? `<div style="color:#fff;font-size:11px;opacity:.85;margin-top:3px;">📷 ${count} صور</div>` : ''}
        </div>
      </div>`;
}

/* ── public gallery: every photo of finished work, nothing else ──
   Hard rules for this page, because any visitor can read it:
   1. photographs only: the URL must be an image file (jpg/png/webp/avif/heic/gif)
      or a Cloudinary image upload path. Anything else is skipped, never shown.
   2. invoices, receipts, statements, contracts and documents never appear, whatever
      they are stored as: a name or URL matching the pattern below is skipped.
   3. no client name, price or project total is ever rendered. The only caption is the
      space type (شقة / فيلا / دوبلكس …) read from the portfolio entry's own title. */
const PUBLIC_HIDE_RE = /invoice|receipt|statement|contract|فاتور|ايصال|إيصال|عقد|كشف|مستند|document|\.pdf|\bdocx?\b/i;
const PUBLIC_SPACE_TYPES = [
  ['دوبلكس','دوبلكس'], ['duplex','دوبلكس'],
  ['شقة','شقة'], ['شقق','شقة'], ['apartment','شقة'],
  ['فيلا','فيلا'], ['فلل','فيلا'], ['villa','فيلا'],
  ['شاليه','شاليه'], ['chalet','شاليه'],
  ['محل','محل تجاري'], ['shop','محل تجاري'], ['store','محل تجاري'],
  ['مكتب','مكتب'], ['office','مكتب'],
  ['عيادة','عيادة'], ['clinic','عيادة'],
  ['مطعم','مطعم'], ['كافيه','كافيه'], ['cafe','كافيه']
];

function publicSpaceType(item) {
  const t = String(item && item.title || '') + ' ' + String(item && item.description || '');
  for (const pair of PUBLIC_SPACE_TYPES) if (t.indexOf(pair[0]) !== -1) return pair[1];
  return '';
}

function isPublicPhoto(img) {
  const url = String(img && img.url || '');
  if (!/^https?:\/\//i.test(url)) return false;
  let decoded = url;
  try { decoded = decodeURIComponent(url); } catch (e) {}
  const hay = decoded + ' ' + String(img && img.name || '');
  if (PUBLIC_HIDE_RE.test(hay)) return false;
  return /\.(jpe?g|png|webp|avif|heic|gif)(\?|$)/i.test(decoded) || /\/image\/upload\//i.test(url);
}

/* a grid-sized version of a Cloudinary photo, so the front page stays light */
function publicThumbUrl(url) {
  const u = String(url || '');
  return /\/image\/upload\//i.test(u) ? u.replace('/image/upload/', '/image/upload/w_700,c_limit/') : u;
}

function publicGalleryPhotos() {
  const out = [];
  publicGalleryItems.forEach(item => {
    const type = publicSpaceType(item);
    (item.images || []).forEach(img => {
      if (!isPublicPhoto(img)) return;
      out.push({ url: String(img.url), thumb: publicThumbUrl(img.url), type: type, projectId: item.id });
    });
  });
  return out;
}

function escAttr(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function renderPublicGallery() {
  const container = document.getElementById('publicGallery');
  const placeholder = document.getElementById('galleryPlaceholder');
  if(placeholder) placeholder.remove();
  if(!container) return;
  const photos = publicGalleryPhotos();
  if(!photos.length) {
    container.innerHTML = '<div class="all-projects-empty" style="grid-column:1/-1;">لا توجد أعمال منشورة حتى الآن</div>';
    return;
  }
  container.innerHTML = photos.map((p, i) => `<div class="gallery-masonry-item" data-photo="${i}" role="button" tabindex="0">
      <img src="${escAttr(p.thumb)}" alt="${p.type ? escAttr(p.type + ' — أعمال منفذة') : 'عمل منفذ'}" loading="lazy" decoding="async">
      ${p.type ? `<div class="overlay"><div class="overlay-text">${escAttr(p.type)}</div></div>` : ''}
    </div>`).join('');
  container.querySelectorAll('[data-photo]').forEach(el => {
    const open = () => openLightbox(photos[Number(el.dataset.photo)].url);
    el.addEventListener('click', open);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
}

/* photo lightbox for the public page (the markup is already in the page) */
function openLightbox(url) {
  const lb = document.getElementById('lightbox'), img = document.getElementById('lbImg');
  if(!lb || !img) return;
  img.src = url;
  lb.classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeLightbox() {
  const lb = document.getElementById('lightbox'), img = document.getElementById('lbImg');
  if(!lb) return;
  lb.classList.remove('open');
  if(img) img.src = '';
  document.body.style.overflow = '';
}
window.openLightbox = openLightbox;
window.closeLightbox = closeLightbox;
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLightbox(); });

// ══════════════════════════════════════
// ALL PROJECTS — dedicated page (every project, grid or list)
// ══════════════════════════════════════
let allProjectsView = 'grid';

function showAllProjectsScreen() {
  show('allProjectsScreen');
  if (typeof _pushNavState === 'function') {
    _pushNavState({screen:'allProjectsScreen'});
  } else if (history && history.pushState) {
    history.pushState({screen:'allProjectsScreen'}, '');
  }
  renderAllProjectsGrid();
}

function backToPublicFromAllProjects() {
  show('publicScreen');
  setTimeout(()=>scrollToSection('gallery'), 80);
}

function setAllProjectsView(view) {
  allProjectsView = view;
  document.getElementById('allProjectsGridBtn')?.classList.toggle('active', view === 'grid');
  document.getElementById('allProjectsListBtn')?.classList.toggle('active', view === 'list');
  renderAllProjectsGrid();
}

function renderAllProjectsGrid() {
  const container = document.getElementById('allProjectsContainer');
  if(!container) return;
  if(!publicGalleryItems.length) {
    container.className = 'gallery-grid';
    container.innerHTML = '<div class="all-projects-empty" style="grid-column:1/-1;">لا توجد أعمال منشورة حتى الآن</div>';
    return;
  }
  if(allProjectsView === 'list') {
    container.className = 'all-projects-list';
    container.innerHTML = publicGalleryItems.map(item => {
      const cover = item.images?.[0]?.url || item.url || '';
      const count = item.images?.length || 0;
      return `<div class="all-projects-list-item" onclick="openPortfolioView('${item.id}')">
        <img src="${cover}" alt="${item.title||''}" loading="lazy">
        <div style="flex:1;min-width:0;">
          <div class="all-projects-list-title">${item.title||''}</div>
          <div class="all-projects-list-desc">${(item.description||'').replace(/</g,'&lt;')}</div>
          ${count>1 ? `<div style="color:var(--text3);font-size:11px;margin-top:4px;">📷 ${count} صور</div>` : ''}
        </div>
      </div>`;
    }).join('');
  } else {
    container.className = 'gallery-grid';
    container.innerHTML = '';
    publicGalleryItems.forEach(item => {
      const div = document.createElement('div');
      div.className = 'gallery-masonry-item';
      div.onclick = () => openPortfolioView(item.id);
      div.innerHTML = galleryItemCardHTML(item);
      container.appendChild(div);
    });
  }
}

// ── PUBLIC PORTFOLIO — detail view (for any visitor) ──
let portfolioViewItem = null;
let portfolioViewIndex = 0;

window.openPortfolioView = (id) => {
  const item = publicGalleryItems.find(p => p.id === id);
  if(!item) return;
  portfolioViewItem = item;
  portfolioViewIndex = 0;
  document.getElementById('portfolioViewModal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'portfolioViewModal';
  modal.className = 'modal-overlay open';
  modal.onclick = (e) => { if(e.target === modal) modal.remove(); };
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:720px;max-height:90vh;overflow-y:auto;padding:0;">
      <button class="modal-close" style="z-index:5;" onclick="document.getElementById('portfolioViewModal').remove()">✕</button>
      <div id="pfvImgWrap" style="position:relative;background:#000;border-radius:16px 16px 0 0;overflow:hidden;">
        <img id="pfvImg" src="" alt="${(item.title||'').replace(/"/g,'&quot;')}" style="width:100%;max-height:60vh;object-fit:contain;display:block;background:#0e0c09;">
      </div>
      <div id="pfvNav" style="display:flex;justify-content:center;gap:6px;padding:12px 0 0;"></div>
      <div style="padding:20px 26px 26px;">
        <div style="font-size:18px;font-weight:900;color:var(--text);margin-bottom:8px;">${item.title||''}</div>
        <div style="font-size:14px;color:var(--text2);line-height:1.9;white-space:pre-wrap;">${(item.description||'').replace(/</g,'&lt;')}</div>
      </div>
    </div>`;
  document.body.appendChild(modal);
  renderPortfolioViewImage();
};

function renderPortfolioViewImage() {
  if(!portfolioViewItem) return;
  const imgs = portfolioViewItem.images || [];
  const img = document.getElementById('pfvImg');
  if(img) img.src = imgs[portfolioViewIndex]?.url || '';
  const wrap = document.getElementById('pfvImgWrap');
  if(wrap) {
    wrap.querySelectorAll('.pfv-arrow').forEach(el => el.remove());
    if(imgs.length > 1) {
      wrap.insertAdjacentHTML('beforeend', `
        <button class="pfv-arrow" onclick="event.stopPropagation();portfolioViewIndex=(portfolioViewIndex-1+${imgs.length})%${imgs.length};renderPortfolioViewImage()" style="position:absolute;top:50%;right:12px;transform:translateY(-50%);width:38px;height:38px;border-radius:50%;background:rgba(0,0,0,0.5);color:#fff;border:none;font-size:18px;cursor:pointer;">›</button>
        <button class="pfv-arrow" onclick="event.stopPropagation();portfolioViewIndex=(portfolioViewIndex+1)%${imgs.length};renderPortfolioViewImage()" style="position:absolute;top:50%;left:12px;transform:translateY(-50%);width:38px;height:38px;border-radius:50%;background:rgba(0,0,0,0.5);color:#fff;border:none;font-size:18px;cursor:pointer;">‹</button>`);
    }
  }
  const nav = document.getElementById('pfvNav');
  if(nav) {
    nav.innerHTML = imgs.map((_,i) => `<span onclick="portfolioViewIndex=${i};renderPortfolioViewImage()" style="width:${i===portfolioViewIndex?'20px':'7px'};height:7px;border-radius:4px;background:${i===portfolioViewIndex?'var(--gold)':'var(--cream3)'};cursor:pointer;transition:all .25s;display:inline-block;"></span>`).join('');
  }
}

// ══════════════════════════════════════
// LOGIN
// ══════════════════════════════════════
function openLoginModal() { openModal('loginModal'); }

// switchLoginTab defined below

async function loginAdmin() {
  const email = document.getElementById('adminEmail').value.trim();
  const pass = document.getElementById('adminPass').value;
  try {
    try {
      await fb.setPersistence(fb.auth, rememberChecked('adminRemember') ? fb.browserLocalPersistence : fb.browserSessionPersistence);
    } catch (e) {}
    const cred = await fb.signInWithEmailAndPassword(fb.auth, email, pass);
    currentRole = 'admin'; currentUser = cred.user;
    await window.syncHasratSpecsFromCloud();
    closeModal('loginModal');
    setNavUser('Admin', email.split('@')[0]);
    await showAdminDashboard();
  } catch(e) {
    document.getElementById('loginError').style.display = 'block';
  }
}

async function loginClient() {
  const code = document.getElementById('clientCode').value.trim().toUpperCase();
  if(!code) { document.getElementById('loginError').style.display='block'; return; }
  try {
    const snap = await fb.getDocs(fb.query(fb.collection(fb.db,'projects')));
    for(const d of snap.docs) {
      const p = d.data();
      if(p.meta?.clientCode?.toUpperCase() === code) {
        currentRole = 'client'; currentProjectId = d.id; currentProjectData = p;
        window.syncHasratSpecsFromCloud();
        // The code itself is never stored; only which project this device may resume.
        saveSession({ role: 'client', projectId: d.id, at: Date.now() }, rememberChecked('clientRemember'));
        updateForgetDeviceButton();
        closeModal('loginModal');
        setNavUser('عميل', p.meta.clientName||'العميل');
        await showClientProject(d.id, p);
        return;
      }
    }
    document.getElementById('loginError').style.display='block';
  } catch(e) {
    document.getElementById('loginError').style.display='block';
    console.error(e);
  }
}

function doLogout() {
  if(fb) fb.signOut(fb.auth);
  clearSession();
  purgeLegacyStores();
  currentRole = null; currentUser = null; currentProjectId = null; currentProjectData = null;
  document.getElementById('navGuestActions').style.display = 'flex';
  document.getElementById('navUserActions').style.display = 'none';
  document.getElementById('publicNavLinks').style.display = 'flex';
  updateForgetDeviceButton();
  show('publicScreen');
}

function setNavUser(role, name) {
  document.getElementById('navGuestActions').style.display = 'none';
  document.getElementById('navUserActions').style.display = 'flex';
  document.getElementById('publicNavLinks').style.display = 'none';
  document.getElementById('navRoleBadge').textContent = role;
  document.getElementById('navUserName').textContent = name;
  updateForgetDeviceButton();
}

function updateForgetDeviceButton() {
  const btn = document.getElementById('forgetDeviceBtn');
  if(!btn) return;
  const hasSavedDevice = !!(readSession() || localStorage.getItem(LS_ENG_USER_KEY));
  btn.style.display = hasSavedDevice && currentRole ? 'inline-flex' : 'none';
}

function forgetDevice() {
  clearSession();
  purgeLegacyStores();
  try { localStorage.removeItem(LS_ENG_USER_KEY); } catch(e) {}
  updateForgetDeviceButton();
  toast('✓ تم نسيان هذا الجهاز. ستحتاج لتسجيل الدخول يدويًا في المرة القادمة','success');
}
window.forgetDevice = forgetDevice;

// ══════════════════════════════════════
// ADMIN DASHBOARD — PROJECTS LIST
// ══════════════════════════════════════
// زيارات المشاريع: سجل مشترك في audit_log بنفس شكل التطبيق
// عدد أيام نافذة "الزيارات المتكررة" — غيّر الرقم ده بس لو عايز مدة تانية
const REPEAT_WINDOW_DAYS = 30;
async function fetchRecentRepeatProjects(projects, limit){
  limit = limit || 3;
  try{
    if(!fb || !fb.db || !fb.where) return [];
    // نفس قراءة التطبيق: كل سطور project_open، من غير حد أعلى
    const q = fb.query(fb.collection(fb.db,'audit_log'), fb.where('action','==','project_open'));
    const snap = await fb.getDocs(q);
    const byId = new Map();
    const cutoff = Date.now() - (REPEAT_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    snap.docs.forEach(d => {
      const v = d.data() || {};
      if(v.action !== 'project_open') return;
      const at = Number(v.at) || 0;
      if(!at || at < cutoff) return; // برّه آخر ٣٠ يوم
      const id = v.projectId;
      if(!id) return;
      const cur = byId.get(id) || {n:0, last:0};
      cur.n = cur.n + 1;
      cur.last = Math.max(cur.last, Number(v.at)||0);
      byId.set(id, cur);
    });
    const byProj = new Map((projects||[]).map(p => [p.id, p]));
    return [...byId.entries()]
      .filter(([id]) => byProj.has(id))
      .map(([id, c]) => ({p: byProj.get(id), n: c.n, last: c.last}))
      .filter(x => x.n >= 2)
      .sort((a,b) => (b.n - a.n) || (b.last - a.last))
      .slice(0, limit);
  }catch(e){ console.warn('audit_log read failed', e); return []; }
}
// لون شريط نسبة الإنجاز — قاعدة واحدة لكل الأشرطة في الموقع
// ١٠٠ وفوق: أخضر · ٩٠ لأقل من ١٠٠: أزرق · ٥٠ لأقل من ٩٠: أصفر · أقل من ٥٠: برتقالي
function progColor(pct){
  const n = Number(pct) || 0;
  if (n >= 100) return '#059669';
  if (n >= 90)  return '#2563eb';
  if (n >= 50)  return '#eab308';
  return '#ea580c';
}
function logProjectOpenWeb(id, p){
  try{
    const u = fb && fb.auth && fb.auth.currentUser;
    if(!u || !id) return;
    fb.addDoc(fb.collection(fb.db,'audit_log'), {
      at: Date.now(),
      actor: u.uid,
      actorName: String(u.email || 'Admin').slice(0,120),
      role: currentRole || 'admin',
      action: 'project_open',
      target: String(p?.meta?.name || '').slice(0,200),
      projectId: id,
      platform: 'web'
    }).catch(()=>{});
  }catch(e){}
}
async function showAdminDashboard() {
  document.getElementById('backBtnRight').style.display = 'none';
  document.getElementById('backBtnLeft').style.display = 'none';
  document.getElementById('dashRoleLabel').textContent = 'Admin Dashboard';
  document.getElementById('dashTitle').textContent = 'إدارة المشاريع';
  document.getElementById('dashSub').textContent = 'أضف وتابع جميع مشاريع العملاء';
  document.getElementById('dashTabs').style.display = 'none';
  document.getElementById('dashHeroActions').innerHTML = `
    <button class="btn-primary" style="font-size:13px;padding:10px 22px;" onclick="openModal('addProjModal')">+ مشروع جديد</button>
    <button class="btn-sm btn-sm-outline" style="font-size:13px;padding:10px 20px;" onclick="openAdminManagerModal()">🏢 إدارة الموقع</button>`;
  show('dashScreen');
  _pushNavState({screen:'dashScreen'});
  const body = document.getElementById('dashBody');
  body.innerHTML = '<div class="spinner"></div>';
  const snap = await fb.getDocs(fb.collection(fb.db,'projects'));
  const projects = snap.docs.map(d => ({id:d.id,...d.data()}));

  // تذكير راتب المهندس يوم 28
  const today = new Date();
  let salaryReminderHtml = '';
  if(today.getDate() === 28) {
    try {
      const engSnap = await fb.getDocs(fb.collection(fb.db,'engineers'));
      const projSnapSalary = await fb.getDocs(fb.collection(fb.db,'projects'));
      const activeEngs = engSnap.docs.map(d=>({id:d.id,...d.data()})).filter(e=>e.active!==false);
      // مهندسون براتب شهري
      const monthlyEngs = activeEngs.filter(e=>e.salary?.value>0);
      // مهندسون بمشاريع فيها راتب مرتبط بالمشروع
      const projSalaries = [];
      projSnapSalary.docs.forEach(d => {
        const p = d.data();
        if(p.meta?.engSalaryValue>0 && p.meta?.engSalaryType) {
          projSalaries.push({name: p.meta?.engineerName||'Project Engineer', proj: p.meta?.name||'مشروع', type: p.meta.engSalaryType, val: p.meta.engSalaryValue});
        }
      });
      if(monthlyEngs.length || projSalaries.length) {
        const engListMonthly = monthlyEngs.map(e=>`<span style="background:rgba(201,168,76,0.15);border:1px solid rgba(201,168,76,0.3);border-radius:20px;padding:3px 12px;font-size:12px;font-weight:700;">${e.name||e.username} — ${e.salary?.type==='monthly'?'شهري':'بالمشروع'}: ${Math.round(e.salary?.value||0).toLocaleString('ar-EG-u-nu-latn')} ج.م</span>`).join(' ');
        const engListProj = projSalaries.map(s=>`<span style="background:rgba(5,150,105,0.1);border:1px solid rgba(5,150,105,0.3);border-radius:20px;padding:3px 12px;font-size:12px;font-weight:700;">${s.name} [${s.proj}] — ${s.type==='monthly'?'شهري':'بالمشروع'}: ${Math.round(s.val).toLocaleString('ar-EG-u-nu-latn')} ج.م</span>`).join(' ');
        salaryReminderHtml = `<div style="background:linear-gradient(135deg,rgba(201,168,76,0.12),rgba(201,168,76,0.04));border:2px solid rgba(201,168,76,0.4);border-radius:14px;padding:16px 20px;margin-bottom:20px;display:flex;align-items:flex-start;gap:14px;">
          <div style="font-size:28px;flex-shrink:0;">🔔</div>
          <div>
            <div style="font-size:14px;font-weight:900;color:var(--gold);margin-bottom:6px;">Reminder: Engineer Salaries Due — Day 28</div>
            <div style="font-size:12px;color:var(--text2);margin-bottom:8px;">Engineers due this month:</div>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">${engListMonthly}${engListProj}</div>
          </div>
        </div>`;
      }
    } catch(e) { /* ignore */ }
  }

  const dupProjects = projects.filter(p => p.meta?.duplicatedFromId);
  const dupCount = dupProjects.length;

  const doneCount = projects.filter(p => (Number(p.meta?.progress)||0) >= 100).length;
  const activeCount = projects.length - doneCount;
  const recent = await fetchRecentRepeatProjects(projects, 3);
  const recentHtml = recent.length ? `
    <div style="margin:0 0 18px;">
      <div style="font-size:13px;font-weight:900;color:var(--gold);margin-bottom:8px;">🔁 آخر ٣ مشاريع بزيارات متكررة · آخر ٣٠ يوم</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        ${recent.map(x => `
          <button onclick="openAdminProject('${x.p.id}', window._allProjects.find(q=>q.id==='${x.p.id}'))"
            style="display:flex;flex-direction:column;gap:2px;text-align:right;padding:10px 14px;border-radius:12px;border:1px solid var(--cream3);background:var(--cream2);font-family:Cairo;cursor:pointer;min-width:180px;">
            <span style="font-size:13px;font-weight:900;color:var(--text);">${x.p.meta?.name||'مشروع'}</span>
            <span style="font-size:11px;color:var(--text3);">${x.p.meta?.clientName||'—'} · ${x.n} زيارة</span>
          </button>`).join('')}
      </div>
    </div>` : '';

  body.innerHTML = salaryReminderHtml + `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;">
      <button onclick="renderProjGrid(window._allProjects,'done')"
        style="text-align:right;padding:14px 16px;border-radius:14px;border:1.5px solid rgba(5,150,105,0.35);background:rgba(5,150,105,0.07);font-family:Cairo;cursor:pointer;">
        <div style="font-size:26px;font-weight:900;color:#059669;">${doneCount}</div>
        <div style="font-size:12px;font-weight:700;color:var(--text2);">✅ مكتملة</div>
      </button>
      <button onclick="renderProjGrid(window._allProjects,'active')"
        style="text-align:right;padding:14px 16px;border-radius:14px;border:1.5px solid rgba(201,168,76,0.45);background:rgba(201,168,76,0.08);font-family:Cairo;cursor:pointer;">
        <div style="font-size:26px;font-weight:900;color:var(--gold);">${activeCount}</div>
        <div style="font-size:12px;font-weight:700;color:var(--text2);">🔧 قيد التنفيذ</div>
      </button>
    </div>
    ${recentHtml}
    <div style="display:flex;gap:8px;margin-bottom:18px;flex-wrap:wrap;align-items:center;">
      <button id="filterAll" onclick="renderProjGrid(window._allProjects,'all')"
        style="padding:8px 18px;border-radius:20px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;border:none;background:var(--gold);color:#fff;">
        كل المشاريع (${projects.length})
      </button>
      <button id="filterDup" onclick="renderProjGrid(window._allProjects,'dup')"
        style="padding:8px 18px;border-radius:20px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;border:1.5px solid rgba(37,99,235,0.4);background:rgba(37,99,235,0.07);color:#2563eb;">
        📋 Duplicated (${dupCount})
      </button>
    </div>
    <div class="projects-grid" id="projGrid"></div>`;

  window._allProjects = projects;
  window._activeFilter = 'all';
  renderProjGrid(projects, 'all');
}

function renderProjGrid(projects, filter) {
  window._activeFilter = filter;
  // تحديث أزرار الفلتر
  const btnAll = document.getElementById('filterAll');
  const btnDup = document.getElementById('filterDup');
  if(btnAll && btnDup) {
    if(filter !== 'dup') {
      btnAll.style.background='var(--gold)'; btnAll.style.color='#fff'; btnAll.style.border='none';
      btnDup.style.background='rgba(37,99,235,0.07)'; btnDup.style.color='#2563eb'; btnDup.style.border='1.5px solid rgba(37,99,235,0.4)';
    } else {
      btnDup.style.background='#2563eb'; btnDup.style.color='#fff'; btnDup.style.border='none';
      btnAll.style.background='var(--cream2)'; btnAll.style.color='var(--text2)'; btnAll.style.border='1px solid var(--cream3)';
    }
  }

  const list = filter === 'dup' ? projects.filter(p => p.meta?.duplicatedFromId)
    : filter === 'done' ? projects.filter(p => (Number(p.meta?.progress)||0) >= 100)
    : filter === 'active' ? projects.filter(p => (Number(p.meta?.progress)||0) < 100)
    : projects;
  const grid = document.getElementById('projGrid');
  if(!grid) return;
  grid.innerHTML = '';

  if(!list.length) {
    grid.innerHTML = filter === 'dup'
      ? '<div style="color:var(--text3);font-size:14px;padding:40px;text-align:center;">لا توجد مشاريع منسوخة بعد.</div>'
      : '<div style="color:var(--text3);font-size:14px;padding:40px;text-align:center;">لا توجد مشاريع بعد.</div>';
  }

  list.forEach(p => {
    const pct = p.meta?.progress || 0;
    const card = document.createElement('div');
    card.className = 'proj-card';
    const pbarColor = progColor(pct);
    const dupBadge = p.meta?.duplicatedFromName
      ? `<div style="font-size:10px;color:#2563eb;font-weight:700;margin-top:3px;display:flex;align-items:center;gap:4px;">
           <span style="background:rgba(37,99,235,0.1);border:1px solid rgba(37,99,235,0.25);border-radius:10px;padding:1px 8px;">
             📋 نسخة من: ${p.meta.duplicatedFromName}
           </span>
         </div>`
      : '';
    card.innerHTML = `
      <div class="proj-icon">🏗️</div>
      <div class="proj-name">${p.meta?.name||'مشروع'}</div>
      ${dupBadge}
      <div class="proj-meta" style="margin-top:${dupBadge?'4px':'0'}">${p.meta?.clientName||'—'} · إنجاز ${pct}%</div>
      <div class="pbar"><div class="pbar-fill" style="width:0%;background:${pbarColor};transition:width 0.8s cubic-bezier(.4,0,.2,1)"></div></div>
      <div class="proj-pct" style="color:${pbarColor}">${pct}%</div>
      <div class="proj-arrow">←</div>
      <button class="proj-dup-btn" title="نسخ المشروع" onclick="event.stopPropagation();quickDuplicateProject('${p.id}')">📋</button>`;
    setTimeout(() => { const fill = card.querySelector('.pbar-fill'); if(fill) fill.style.width = pct+'%'; }, 80);
    card.onclick = () => openAdminProject(p.id, p);
    grid.appendChild(card);
  });

  if(filter === 'all') {
    const addBtn = document.createElement('button');
    addBtn.className = 'add-proj-btn';
    addBtn.innerHTML = '<span style="font-size:22px;">+</span> مشروع جديد';
    addBtn.onclick = () => openModal('addProjModal');
    grid.appendChild(addBtn);
  }
}

async function createProject() {
  const name = document.getElementById('np-name').value.trim();
  const clientName = document.getElementById('np-client').value.trim();
  const code = document.getElementById('np-code').value.trim().toUpperCase();
  const value = 0;
  if(!name) { toast('أدخل اسم المشروع','error'); return; }
  try {
    await fb.addDoc(fb.collection(fb.db,'projects'), {
      meta: {name, clientName, clientCode:code, progress:0, clientPaid:0, totalValue:value, notes:'', createdAt: Date.now()},
      finish: [], furn: [], gallery: [], spaces: [], height: 280
    });
    closeModal('addProjModal');
    ['np-name','np-client','np-code'].forEach(id => document.getElementById(id).value = '');
    toast('✓ تم إنشاء المشروع','success');
    await showAdminDashboard();
  } catch(e) { toast('خطأ في الإنشاء','error'); console.error(e); }
}

function openAdminManagerModal() {
  document.getElementById('companyManagerModal')?.remove();
  document.getElementById('adminManagerModal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'adminManagerModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:560px;max-height:85vh;overflow-y:auto;">
      <button class="modal-close" onclick="document.getElementById('adminManagerModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">🏢 إدارة الموقع</div>
      
      <div style="font-size:11px;font-weight:700;color:var(--text3);letter-spacing:1px;margin-bottom:8px;">👥 إدارة الأشخاص</div>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px;">
        <button onclick="document.getElementById('adminManagerModal').remove();switchToEngAdminTab()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">👷</span>
          <div style="text-align:right;"><div>Add / Remove / Edit Engineer</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">Manage engineer accounts & permissions</div></div>
        </button>
        <button onclick="document.getElementById('adminManagerModal').remove();openClientsManagerModal()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">👤</span>
          <div style="text-align:right;"><div>Add / Remove / Edit Client</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">Manage client data & access codes</div></div>
        </button>
        <button onclick="document.getElementById('adminManagerModal').remove();openSalaryManagementModal()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">💰</span>
          <div style="text-align:right;"><div>Engineer Salary (per project or monthly)</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">Set & track engineer salaries</div></div>
        </button>
        <button onclick="document.getElementById('adminManagerModal').remove();openCrewGlobalManagement()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">👷‍♂️</span>
          <div style="text-align:right;"><div>Manage Project Crew</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">Manage work crews & contractors</div></div>
        </button>
      </div>

      <div style="font-size:11px;font-weight:700;color:var(--text3);letter-spacing:1px;margin-bottom:8px;">🌍 الموقع العام</div>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px;">
        <button onclick="document.getElementById('adminManagerModal').remove();openPublicGalleryManagerModal()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">🖼️</span>
          <div style="text-align:right;"><div>معرض الأعمال العام (Portfolio)</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">أضف صفحة مشروع بصور ووصف تظهر لكل زوار الموقع</div></div>
        </button>
      </div>

      <div style="font-size:11px;font-weight:700;color:var(--text3);letter-spacing:1px;margin-bottom:8px;">⚙️ الإعدادات والتقارير</div>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px;">
        <button onclick="document.getElementById('adminManagerModal').remove();openCurrentProjectClientPerms()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">👁️</span>
          <div style="text-align:right;"><div>Client Settings</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">Control what the client sees in their panel</div></div>
        </button>
        <button onclick="document.getElementById('adminManagerModal').remove();openSupRatesModal()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">📐</span>
          <div style="text-align:right;"><div>نسب المكتب (تشطيب/فرش)</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">تعديل نسبة المكتب لكل مشروع بشكل مستقل</div></div>
        </button>
        <button onclick="document.getElementById('adminManagerModal').remove();openGlobalSettings()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">⚙️</span>
          <div style="text-align:right;"><div>تعديل الإعدادات والتسعير</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">إعدادات التسعير والحصر والمقايسة</div></div>
        </button>
        <button onclick="document.getElementById('adminManagerModal').remove();openGeneralReportSelector()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">📊</span>
          <div style="text-align:right;"><div>General Report</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">تقرير عام لجميع المشاريع النشطة</div></div>
        </button>
        <button onclick="document.getElementById('adminManagerModal').remove();openClientReportWithOptions()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">📋</span>
          <div style="text-align:right;"><div>Client Report</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">تقرير خاص بالعميل للمشروع الحالي</div></div>
        </button>
        <button onclick="document.getElementById('adminManagerModal').remove();openWeeklyReport()" style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;cursor:pointer;font-family:Cairo;font-size:14px;font-weight:700;color:var(--text);text-align:right;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)'">
          <span style="font-size:24px;">📅</span>
          <div style="text-align:right;"><div>Weekly General Report</div><div style="font-size:11px;color:var(--text3);font-weight:400;margin-top:2px;">التقرير الأسبوعي الشامل لجميع التطورات</div></div>
        </button>
      </div>

      <div class="modal-actions" style="margin-top:8px;">
        <button class="btn-cancel" onclick="document.getElementById('adminManagerModal').remove()">إغلاق</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

// ══════════════════════════════════════
// PUBLIC GALLERY (PORTFOLIO) — ADMIN MANAGEMENT
// ══════════════════════════════════════
let portfolioAdminList = [];
let portfolioEditItem = null; // {id, title, description, images:[{url,path,name}]}

async function openPublicGalleryManagerModal() {
  document.getElementById('publicGalleryManagerModal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'publicGalleryManagerModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:680px;max-height:88vh;overflow-y:auto;">
      <button class="modal-close" onclick="document.getElementById('publicGalleryManagerModal').remove()">✕</button>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:6px;flex-wrap:wrap;">
        <div style="font-size:16px;font-weight:700;color:var(--gold);">🖼️ معرض الأعمال العام</div>
        <button class="btn-primary" style="font-size:13px;padding:9px 18px;" onclick="openPortfolioEditor(null)">+ إضافة مشروع للمعرض</button>
      </div>
      <div style="font-size:12px;color:var(--text3);margin-bottom:16px;">أي مشروع تضيفه هنا هيظهر لكل حد يفتح الموقع في قسم "أعمالنا" — الصور بتتخزن في Firebase Storage وتبقى متاحة أونلاين لأي زائر من أي مكان.</div>
      <div id="pfAdminList"><div class="spinner"></div></div>
    </div>`;
  document.body.appendChild(modal);
  await renderPublicGalleryAdminList();
}

async function renderPublicGalleryAdminList() {
  const wrap = document.getElementById('pfAdminList');
  if(!wrap) return;
  wrap.innerHTML = '<div class="spinner"></div>';
  try {
    const snap = await fb.getDocs(fb.query(fb.collection(fb.db,'portfolio'), fb.orderBy('createdAt','desc')));
    portfolioAdminList = snap.docs.map(d => ({id:d.id,...d.data()}));
  } catch(e) { portfolioAdminList = []; }

  if(!portfolioAdminList.length) {
    wrap.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text3);font-size:13px;">لا يوجد أي مشروع في المعرض العام حتى الآن — اضغط "إضافة مشروع للمعرض"</div>';
    return;
  }
  wrap.innerHTML = `<div style="display:flex;flex-direction:column;gap:10px;">
    ${portfolioAdminList.map(p => `
      <div style="display:flex;align-items:center;gap:14px;background:var(--cream2);border:1px solid var(--cream3);border-radius:12px;padding:10px 14px;">
        <img src="${p.images?.[0]?.url||''}" style="width:64px;height:64px;object-fit:cover;border-radius:8px;flex-shrink:0;background:var(--cream3);">
        <div style="flex:1;min-width:0;">
          <div style="font-weight:700;font-size:14px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${p.title||'(بدون عنوان)'}</div>
          <div style="font-size:12px;color:var(--text3);">${(p.images||[]).length} صورة</div>
        </div>
        <button class="btn-sm btn-sm-outline" style="font-size:12px;padding:7px 14px;" onclick="openPortfolioEditor('${p.id}')">تعديل</button>
        <button class="btn-sm" style="font-size:12px;padding:7px 14px;background:rgba(220,38,38,0.1);color:#dc2626;border:1px solid rgba(220,38,38,0.3);" onclick="deletePortfolioEntry('${p.id}')">حذف</button>
      </div>
    `).join('')}
  </div>`;
}

function openPortfolioEditor(id) {
  portfolioEditItem = id ? JSON.parse(JSON.stringify(portfolioAdminList.find(p=>p.id===id))) : {id:null, title:'', description:'', images:[]};
  document.getElementById('portfolioEditorModal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'portfolioEditorModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:640px;max-height:88vh;overflow-y:auto;">
      <button class="modal-close" onclick="document.getElementById('portfolioEditorModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:18px;">${id ? 'تعديل مشروع المعرض' : 'مشروع جديد في المعرض'}</div>
      <div class="i-group" style="margin-bottom:12px;">
        <label>اسم المشروع / العنوان</label>
        <input type="text" id="pfTitle" value="${(portfolioEditItem.title||'').replace(/"/g,'&quot;')}" placeholder="مثال: فيلا التجمع الخامس">
      </div>
      <div class="i-group" style="margin-bottom:16px;">
        <label>الوصف</label>
        <textarea id="pfDesc" placeholder="وصف مختصر للمشروع، نوع التشطيب، الخامات المستخدمة...">${portfolioEditItem.description||''}</textarea>
      </div>
      <div style="font-size:11px;color:var(--text3);font-weight:700;margin-bottom:8px;">الصور <span style="font-weight:400;">(اكتب عنوان المشروع الأول قبل ما ترفع الصور — بيساعد في ظهورها في بحث الصور بجوجل)</span></div>
      <div class="g-grid" id="pfImgGrid"></div>
      <div class="upload-progress" id="pfUploadProgressWrap" style="display:none;"><div class="upload-progress-bar" id="pfUploadProgressBar"></div></div>
      <input type="file" id="pfImgInput" accept="image/*" multiple style="display:none" onchange="handlePortfolioImageUpload(event)">
      <div class="modal-actions" style="margin-top:20px;">
        <button class="btn-cancel" onclick="document.getElementById('portfolioEditorModal').remove()">إلغاء</button>
        <button class="btn-primary" onclick="savePortfolioEntry()">💾 حفظ</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  renderPortfolioImgGrid();
}

function renderPortfolioImgGrid() {
  const grid = document.getElementById('pfImgGrid');
  if(!grid) return;
  const imgs = portfolioEditItem.images || [];
  grid.innerHTML = `
    <div class="g-upload" onclick="document.getElementById('pfImgInput').click()"><div class="g-upload-icon">📷</div><div>رفع صور</div><div style="font-size:11px;color:var(--text3);">JPG / PNG / WebP</div></div>
    ${imgs.map((img,i) => `
      <div class="g-item">
        <img src="${img.url}" alt="صورة">
        <button class="g-del" onclick="deletePortfolioImage(${i})">🗑 حذف</button>
      </div>
    `).join('')}`;
}

// صور المعرض العام بتتخزن على Cloudinary (أسرع وأخف على الموقع) — بيانات المشروع (العنوان والوصف) بتفضل في Firestore
const CLOUDINARY_CLOUD_NAME = 'dsqakws4y';
const CLOUDINARY_UPLOAD_PRESET = 'mai_portfolio';

// بيحوّل اسم المشروع لصيغة صالحة كرابط (SEO-friendly) — بيحافظ على العربي والإنجليزي والأرقام بس
function slugifyForUrl(str) {
  return (str || 'مشروع')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\u0600-\u06FF\u0750-\u077Fa-zA-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'مشروع';
}

window.handlePortfolioImageUpload = async (e) => {
  const files = Array.from(e.target.files);
  if(!files.length) return;
  if(!portfolioEditItem.id) portfolioEditItem.id = fb.doc(fb.collection(fb.db,'portfolio')).id;
  const titleNow = document.getElementById('pfTitle')?.value || portfolioEditItem.title || '';
  const slug = slugifyForUrl(titleNow);
  const progressWrap = document.getElementById('pfUploadProgressWrap');
  const progressBar = document.getElementById('pfUploadProgressBar');
  if(progressWrap) progressWrap.style.display = 'block';
  let uploaded = 0;
  for(const file of files) {
    try {
      // اسم رابط وصفي فيه اسم المشروع بدل ID عشوائي — أفضل لظهور الصور في بحث الصور بجوجل
      const fileSlug = slugifyForUrl(file.name.replace(/\.[^.]+$/, ''));
      const publicId = `${slug}-${fileSlug}-${Date.now()}`;
      const formData = new FormData();
      formData.append('file', file);
      formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
      formData.append('folder', `portfolio/${slug}`);
      formData.append('public_id', publicId);
      const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`, { method:'POST', body: formData });
      const data = await res.json();
      if(!res.ok || !data.secure_url) throw new Error(data.error?.message || 'upload failed');
      // رابط بيرجع بصيغة وجودة محسّنة تلقائيًا (أخف على تحميل الموقع)
      const url = data.secure_url.replace('/upload/', '/upload/f_auto,q_auto/');
      if(!portfolioEditItem.images) portfolioEditItem.images = [];
      portfolioEditItem.images.push({url, publicId: data.public_id, name:file.name});
    } catch(err) {
      console.error('Portfolio upload error:', err);
      toast('حصل خطأ أثناء رفع صورة','error');
    }
    uploaded++;
    if(progressBar) progressBar.style.width = `${(uploaded/files.length)*100}%`;
  }
  if(progressWrap) setTimeout(()=>{ progressWrap.style.display='none'; progressBar.style.width='0%'; }, 500);
  renderPortfolioImgGrid();
  e.target.value = '';
};

window.deletePortfolioImage = async (i) => {
  // بيتشال من عرض المعرض بس؛ الحذف الفعلي من Cloudinary محتاج توقيع سيرفر (Unsigned preset مبيسمحش بيه)
  // ده مش هيأثر على استهلاكك: مساحة الصور صغيرة جدًا مقارنة بالباقة المجانية
  portfolioEditItem.images.splice(i,1);
  renderPortfolioImgGrid();
};

async function savePortfolioEntry() {
  const title = document.getElementById('pfTitle').value.trim();
  const description = document.getElementById('pfDesc').value.trim();
  if(!title) { toast('لازم تكتب اسم/عنوان المشروع','error'); return; }
  if(!(portfolioEditItem.images||[]).length) { toast('لازم ترفع صورة واحدة على الأقل','error'); return; }
  try {
    const data = { title, description, images: portfolioEditItem.images, createdAt: portfolioEditItem.createdAt || Date.now() };
    if(portfolioEditItem.id) {
      await fb.setDoc(fb.doc(fb.db,'portfolio',portfolioEditItem.id), data);
    } else {
      const ref = await fb.addDoc(fb.collection(fb.db,'portfolio'), data);
      portfolioEditItem.id = ref.id;
    }
    toast('✓ تم حفظ المشروع في المعرض العام','success');
    document.getElementById('portfolioEditorModal').remove();
    await renderPublicGalleryAdminList();
    publicGalleryPage = 0;
    loadPublicGallery();
  } catch(err) {
    console.error(err);
    toast('حصل خطأ أثناء الحفظ','error');
  }
}

window.deletePortfolioEntry = async (id) => {
  if(!confirm('متأكد إنك عايز تحذف المشروع ده من المعرض العام؟')) return;
  try {
    // الصور نفسها فايلات صغيرة جدًا على Cloudinary ومش بتتحسب من مساحة Firebase — حذف الوثيقة كفاية لإخفاء المشروع من الموقع
    await fb.deleteDoc(fb.doc(fb.db,'portfolio',id));
    toast('تم حذف المشروع من المعرض');
    await renderPublicGalleryAdminList();
    publicGalleryPage = 0;
    loadPublicGallery();
  } catch(err) {
    console.error(err);
    toast('حصل خطأ أثناء الحذف','error');
  }
};

function switchToEngAdminTab() {
  // Navigate to engineers tab in current project OR show global engineers management
  if(currentProjectId && currentProjectData) {
    switchTab('engineers');
  } else {
    openGlobalEngineersModal();
  }
}

async function openGlobalEngineersModal() {
  const modal = document.createElement('div');
  modal.id = 'globalEngModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `<div class="modal modal-wrapper" style="max-width:600px;"><button class="modal-close" onclick="document.getElementById('globalEngModal').remove()">✕</button><div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:16px;">👷 إدارة المهندسين</div><div class="spinner"></div></div>`;
  document.body.appendChild(modal);
  const body = modal.querySelector('.modal-wrapper');
  const [engSnap, projSnap] = await Promise.all([
    fb.getDocs(fb.collection(fb.db,'engineers')),
    fb.getDocs(fb.collection(fb.db,'projects'))
  ]);
  const engineers = engSnap.docs.map(d => ({id:d.id,...d.data()}));
  const projects = projSnap.docs.map(d => ({id:d.id, name: d.data().meta?.name||'مشروع'}));
  window._allProjects = projects;
  const rows = engineers.map(eng => {
    const projNames = (eng.allowedProjects||[]).map(pid => { const p = projects.find(x=>x.id===pid); return p?`<span style="background:rgba(201,168,76,0.1);border:1px solid rgba(201,168,76,0.3);padding:1px 6px;border-radius:10px;font-size:10px;">${p.name}</span>`:''; }).join(' ');
    const s = eng.active!==false;
    return `<tr><td style="font-weight:700;">${eng.name||'—'}</td><td style="color:var(--text3);">${eng.username||'—'}</td><td><span style="color:${s?'#059669':'#dc2626'};font-weight:700;font-size:12px;">● ${s?'نشط':'موقوف'}</span></td><td style="text-align:right;">${projNames||'—'}</td><td><button class="btn-sm btn-sm-outline" style="font-size:10px;" onclick="editEngineer('${eng.id}')">✏️</button> <button class="btn-sm" style="font-size:10px;background:rgba(220,38,38,0.1);border:1px solid rgba(220,38,38,0.2);color:#dc2626;" onclick="deleteEngineer('${eng.id}','${eng.name||''}')">🗑</button></td></tr>`;
  }).join('');
  body.innerHTML = `
    <button class="modal-close" onclick="document.getElementById('globalEngModal').remove()">✕</button>
    <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:16px;">👷 إدارة المهندسين <button class="btn-sm btn-sm-gold" style="margin-right:10px;font-size:11px;" onclick="document.getElementById('globalEngModal').remove();openAddEngineerModal()">+ إضافة مهندس</button></div>
    ${engineers.length ? `<div class="d-table-wrap"><table class="d-table"><tr><th>الاسم</th><th>المستخدم</th><th>الحالة</th><th>المشاريع</th><th>إجراءات</th></tr>${rows}</table></div>` : '<div style="text-align:center;padding:40px;color:var(--text3);">No engineers found</div>'}
    <div class="modal-actions"><button class="btn-cancel" onclick="document.getElementById('globalEngModal').remove()">إغلاق</button></div>
  `;
}

async function openClientsManagerModal() {
  const modal = document.createElement('div');
  modal.id = 'clientsManagerModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `<div class="modal modal-wrapper" style="max-width:620px;max-height:80vh;overflow-y:auto;"><button class="modal-close" onclick="document.getElementById('clientsManagerModal').remove()">✕</button><div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:16px;">👤 Client Management</div><div class="spinner"></div></div>`;
  document.body.appendChild(modal);
  const body = modal.querySelector('.modal-wrapper');
  const snap = await fb.getDocs(fb.collection(fb.db,'projects'));
  const projects = snap.docs.map(d => ({id:d.id,...d.data()}));
  const rows = projects.map(p => {
    const m = p.meta||{};
    const isDeactivated = m.clientDeactivated === true;
    return `<tr style="${isDeactivated?'opacity:0.6;':''}">
      <td style="font-weight:700;">${m.clientName||'—'}</td>
      <td style="color:var(--text3);font-size:12px;">${m.clientCode||'—'}</td>
      <td style="font-size:12px;">${m.clientPhone||'—'}</td>
      <td style="font-size:12px;color:var(--gold);">${m.name||'—'}</td>
      <td style="font-size:12px;"><span style="color:${isDeactivated?'#dc2626':'#059669'};font-weight:700;">● ${isDeactivated?'موقوف':'نشط'}</span></td>
      <td>
        <button class="btn-sm btn-sm-outline" style="font-size:10px;" onclick="editClientFromManager('${p.id}')">✏️ تعديل</button>
        ${!isDeactivated 
          ? `<button class="btn-sm" style="font-size:10px;background:rgba(220,38,38,0.1);border:1px solid rgba(220,38,38,0.2);color:#dc2626;margin-right:4px;" onclick="deactivateClient('${p.id}','${m.clientName||''}')">⏸ إيقاف</button>`
          : `<button class="btn-sm btn-sm-outline" style="font-size:10px;color:#059669;border-color:#059669;" onclick="reactivateClient('${p.id}')">▶ تفعيل</button>`
        }
      </td>
    </tr>`;
  }).join('');
  body.innerHTML = `
    <button class="modal-close" onclick="document.getElementById('clientsManagerModal').remove()">✕</button>
    <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:16px;">👤 Client Management</div>
    <div style="font-size:12px;color:var(--text3);margin-bottom:14px;">To add a new client, create a new project. Soft Delete disables client access while preserving all data.</div>
    ${projects.length ? `<div class="d-table-wrap"><table class="d-table"><tr><th>Client Name</th><th>الكود</th><th>الموبايل</th><th>المشروع</th><th>الحالة</th><th>إجراءات</th></tr>${rows}</table></div>` : '<div style="text-align:center;padding:40px;color:var(--text3);">لا يوجد عملاء</div>'}
    <div class="modal-actions"><button class="btn-cancel" onclick="document.getElementById('clientsManagerModal').remove()">إغلاق</button></div>
  `;
}

async function deactivateClient(projId, clientName) {
  if(!confirm(`إيقاف وصول العميل "${clientName}"؟\nسيتم منع دخوله فقط، مع الحفاظ على جميع بيانات المشروع.`)) return;
  const snap = await fb.getDoc(fb.doc(fb.db,'projects',projId));
  if(!snap.exists()) return;
  const p = snap.data();
  if(!p.meta) p.meta = {};
  p.meta.clientDeactivated = true;
  p.meta.oldClientCode = p.meta.clientCode;
  p.meta.clientCode = '__DISABLED_' + Date.now(); // كود غير صالح
  await fb.setDoc(fb.doc(fb.db,'projects',projId), p);
  toast('✓ Client access disabled (Soft Delete)','success');
  document.getElementById('clientsManagerModal')?.remove();
  openClientsManagerModal();
}

async function reactivateClient(projId) {
  const snap = await fb.getDoc(fb.doc(fb.db,'projects',projId));
  if(!snap.exists()) return;
  const p = snap.data();
  if(!p.meta) p.meta = {};
  p.meta.clientDeactivated = false;
  if(p.meta.oldClientCode) {
    p.meta.clientCode = p.meta.oldClientCode;
    delete p.meta.oldClientCode;
  }
  await fb.setDoc(fb.doc(fb.db,'projects',projId), p);
  toast('✓ Client access reactivated','success');
  document.getElementById('clientsManagerModal')?.remove();
  openClientsManagerModal();
}

async function editClientFromManager(projId) {
  const snap = await fb.getDoc(fb.doc(fb.db,'projects',projId));
  if(!snap.exists()) return;
  const p = snap.data();
  const m = p.meta||{};
  const modal = document.createElement('div');
  modal.id = 'editClientModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:440px;">
      <button class="modal-close" onclick="document.getElementById('editClientModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">✏️ Edit Client Data</div>
      <div class="form-g"><label>اسم Client</label><input id="ec-name" value="${m.clientName||''}"></div>
      <div class="form-g"><label>كود الدخول</label><input id="ec-code" value="${m.clientCode||''}"></div>
      <div class="form-g"><label>موبايل</label><input id="ec-phone" value="${m.clientPhone||''}"></div>
      <div class="form-g"><label>واتساب</label><input id="ec-wa" value="${m.clientWhatsapp||''}"></div>
      <div style="background:rgba(220,38,38,0.05);border:1px solid rgba(220,38,38,0.2);border-radius:8px;padding:12px;margin-bottom:14px;font-size:12px;color:var(--text2);">
        ⚠️ Soft Delete: Project data is preserved — only client access is disabled by changing the code.
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('editClientModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="saveClientEdit('${projId}')">حفظ ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function saveClientEdit(projId) {
  const snap = await fb.getDoc(fb.doc(fb.db,'projects',projId));
  if(!snap.exists()) return;
  const p = snap.data();
  if(!p.meta) p.meta = {};
  p.meta.clientName = document.getElementById('ec-name').value.trim();
  p.meta.clientCode = document.getElementById('ec-code').value.trim().toUpperCase();
  p.meta.clientPhone = document.getElementById('ec-phone').value.trim();
  p.meta.clientWhatsapp = document.getElementById('ec-wa').value.trim();
  await fb.setDoc(fb.doc(fb.db,'projects',projId), p);
  document.getElementById('editClientModal')?.remove();
  document.getElementById('clientsManagerModal')?.remove();
  toast('✓ Client data updated','success');
}

function openGlobalSettings() {
  if(currentProjectId && currentProjectData) {
    openHasratSettingsModal();
  } else {
    toast('افتح مشروعاً أولاً لتعديل إعدادات التسعير','error');
  }
}

function openCurrentProjectClientPerms() {
  if(currentProjectId && currentProjectData) {
    openClientPermissionsModal();
  } else {
    toast('Open a project first to edit client settings','error');
  }
}

function openGeneralReportSelector() {
  if(currentProjectId && currentProjectData) {
    openReport('office');
  } else {
    toast('افتح مشروعاً أولاً لفتح General Report','');
  }
}

function openCrewGlobalManagement() {
  if(currentProjectId && currentProjectData) {
    switchTab('crew');
  } else {
    toast('افتح مشروعاً أولاً لإدارة طاقم العمل','error');
  }
}

async function openSalaryManagementModal() {
  const modal = document.createElement('div');
  modal.id = 'salaryModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `<div class="modal modal-wrapper" style="max-width:580px;max-height:85vh;overflow-y:auto;"><button class="modal-close" onclick="document.getElementById('salaryModal').remove()">✕</button><div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:16px;">💰 Engineer Salaries</div><div class="spinner"></div></div>`;
  document.body.appendChild(modal);
  const body = modal.querySelector('.modal-wrapper');
  const [engSnap, projSnap] = await Promise.all([
    fb.getDocs(fb.collection(fb.db,'engineers')),
    fb.getDocs(fb.collection(fb.db,'projects'))
  ]);
  const engineers = engSnap.docs.map(d => ({id:d.id,...d.data()})).filter(e=>e.active!==false);
  const projects = projSnap.docs.map(d => ({id:d.id, name: d.data().meta?.name||'مشروع'}));
  const rows = engineers.map(eng => {
    const salary = eng.salary || {};
    return `
      <div class="d-card" style="margin-bottom:12px;">
        <div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:12px;">👷 ${eng.name||'Engineer'}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px;">
          <div class="form-g" style="margin:0;">
            <label style="font-size:11px;">نوع الراتب</label>
            <select id="sal-type-${eng.id}" style="padding:8px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;width:100%;">
              <option value="monthly" ${salary.type==='monthly'?'selected':''}>شهري</option>
              <option value="project" ${salary.type==='project'?'selected':''}>بالمشروع</option>
              <option value="percentage" ${salary.type==='percentage'?'selected':''}>نسبة % من المشروع</option>
            </select>
          </div>
          <div class="form-g" style="margin:0;">
            <label style="font-size:11px;">القيمة (ج.م أو %)</label>
            <input type="number" id="sal-val-${eng.id}" value="${salary.value||0}" style="padding:8px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;width:100%;">
          </div>
        </div>
        <div class="form-g" style="margin:0 0 8px;">
          <label style="font-size:11px;">ملاحظات الراتب</label>
          <input type="text" id="sal-note-${eng.id}" value="${salary.note||''}" placeholder="راتب شهر يناير / مشروع فيلا..." style="padding:8px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;width:100%;">
        </div>
        <button onclick="saveSalaryInfo('${eng.id}')" style="background:linear-gradient(135deg,var(--gold),var(--gold-dk));color:#fff;border:none;border-radius:8px;padding:8px 20px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;">حفظ ✓</button>
      </div>`;
  }).join('');
  body.innerHTML = `
    <button class="modal-close" onclick="document.getElementById('salaryModal').remove()">✕</button>
    <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:16px;">💰 Engineer Salaries</div>
    ${engineers.length ? rows : '<div style="text-align:center;padding:40px;color:var(--text3);">No active engineers</div>'}
    <div class="modal-actions"><button class="btn-cancel" onclick="document.getElementById('salaryModal').remove()">إغلاق</button></div>
  `;
}

async function saveSalaryInfo(engId) {
  const type = document.getElementById('sal-type-'+engId)?.value||'monthly';
  const value = Number(document.getElementById('sal-val-'+engId)?.value)||0;
  const note = document.getElementById('sal-note-'+engId)?.value.trim()||'';
  try {
    await fb.updateDoc(fb.doc(fb.db,'engineers',engId), { salary: {type,value,note,updatedAt:Date.now()} });
    toast('✓ تم حفظ بيانات الراتب','success');
  } catch(e) { toast('خطأ في الحفظ','error'); }
}

// Keep old name for compatibility
function openCompanyManagerModal() { openAdminManagerModal(); }

// ══════════════════════════════════════
// ADMIN PROJECT VIEW
// ══════════════════════════════════════
async function openAdminProject(id, p) {
  logProjectOpenWeb(id, p);
  currentProjectId = id; currentProjectData = p;
  // تهيئة الباب المصفح لو مش موجود
  if(!currentProjectData.armoredDoor) {
    currentProjectData.armoredDoor = {price:0, subType:'مفصلي', width:1.0, height:2.10, note:''};
  }
  // إضافة فتحات افتراضية للغرف اللي ما عندهاش فتحات
  let needsSave = false;
  (currentProjectData.spaces||[]).forEach(sp => {
    if(!sp.openings || sp.openings.length === 0) {
      sp.openings = getDefaultOpenings(sp.type || 'room');
      needsSave = true;
    }
  });
  if(needsSave) await saveCurrentProject();
  renderProjectUI('admin');
}

async function showClientProject(id, p) {
  currentProjectId = id; currentProjectData = p;
  renderProjectUI('client');
}

function renderProjectUI(role) {
  // Show back buttons
  document.getElementById('backBtnRight').style.display = 'flex';
  document.getElementById('backBtnLeft').style.display = 'flex';
  
  const p = currentProjectData;
  document.getElementById('dashTitle').textContent = p.meta?.name || 'مشروع';
  document.getElementById('dashSub').textContent = '';
  document.getElementById('dashRoleLabel').textContent = role === 'admin' ? 'Admin' : role === 'engineer' ? 'Engineer' : 'Client';
  const actions = document.getElementById('dashHeroActions');
  actions.innerHTML = `
    ${role==='admin' ? `<button class="btn-sm btn-sm-gold hero-action-btn" onclick="openReport('office')">&#x1F4CA; Report</button>` : ''}
    <button class="btn-sm hero-action-ghost hero-action-btn" onclick="${role==='client' ? "openReport('client')" : 'openClientReportWithOptions()'}">&#x1F4CB; Client Report</button>
    ${role==='engineer' ? `<button class="btn-sm hero-action-ghost hero-action-btn" onclick="openReport('client')">&#x1F4CB; Client Report</button>` : ''}
    ${role==='admin' ? `
    <div class="hero-dropdown-wrap" id="adminToolsWrap">
      <button class="btn-sm hero-action-ghost hero-action-btn hero-dropdown-trigger" onclick="toggleHiddenAdminTools(this)">
        &#x2699;&#xFE0F; Tools
      </button>
      <div id="hiddenAdminTools" class="hero-dropdown-menu" style="display:none;">
        <div class="hero-dropdown-section">Reports</div>
        <button class="hero-dropdown-item" onclick="switchTab('spaces');setTimeout(()=>openSpacesReport(),100)">&#x1F4D0; Spaces Report</button>
        <button class="hero-dropdown-item" onclick="openWeeklyReport()">&#x1F4C5; Weekly Report</button>
        <div class="hero-dropdown-divider"></div>
        <div class="hero-dropdown-section">Settings</div>
        <button class="hero-dropdown-item" onclick="openClientPermissionsModal()">&#x1F464; Client Settings</button>
        <button class="hero-dropdown-item" onclick="openEditBoqModal()">&#x270F;&#xFE0F; Edit BOQ</button>
        <button class="hero-dropdown-item" onclick="openEditPricesModal()">&#x1F4B0; Edit Prices</button>
        <button class="hero-dropdown-item" onclick="openCrewRequestsAdmin()">&#x1F514; Crew Requests</button>
        <button class="hero-dropdown-item" onclick="openSupRatesModal()">&#x1F4D0; Office Rates</button>
      </div>
    </div>` : ''}
  `;
  _pushNavState({screen:'dashScreen', projectId: currentProjectId});
  const tabs = document.getElementById('dashTabs');
  tabs.style.display = 'flex';
  const clientPermsFilter = (role === 'client') ? (currentProjectData?.meta?.clientPerms || {}) : null;
  const engAllowedTabs = (role === 'engineer' && currentEngineer?.allowedTabs) ? currentEngineer.allowedTabs : null;
  const tabDefs = [
    // ── العميل يشوف ──
    {key:'overview',      label:'🏠 نظرة عامة',         roles:['admin','engineer','client']},
    {key:'clientaccounts',label:'💳 حساباتي',            roles:['client']},
    {key:'finish',        label:'🪟 التشطيبات',           roles:['admin','engineer','client'], clientPerm:'finish'},
    {key:'furn',          label:'🛋️ الفرش',              roles:['admin','engineer','client'], clientPerm:'furn'},
    {key:'gallery',       label:'📷 الصور',              roles:['admin','engineer','client'], clientPerm:'gallery'},
    {key:'setup',         label:'🧾 اختيارات التأسيس',   roles:['admin','engineer','client'], clientPerm:'setup'},
    // ── تنفيذ ──
    {key:'spaces',        label:'📐 مسطحات وفتحات',      roles:['admin','engineer']},
    {key:'hasrat',        label:'🧮 الحصر',              roles:['admin','engineer']},
    {key:'approx',        label:'📊 حسابات تقريبية',     roles:['admin','engineer']},
    {key:'crew',          label:'👷‍♂️ طاقم العمل',        roles:['admin','engineer']},
    {key:'invoices',      label:'🧾 فواتير',             roles:['admin','engineer']},
    // ── إدارة Admin ──
    {key:'payments',      label:'💰 Client Payments',    roles:['admin']},
    {key:'accounts',      label:'📊 حسابات',             roles:['admin']},
    {key:'engineers',     label:'👷 المهندسون',           roles:['admin']},
    {key:'info',          label:'📋 بيانات',             roles:['admin']},
  ].filter(t => {
    if(!t.roles.includes(role)) return false;
    if(role === 'engineer' && engAllowedTabs) return engAllowedTabs.includes(t.key);
    if(role === 'client' && clientPermsFilter && t.clientPerm) return clientPermsFilter[t.clientPerm] !== false;
    return true;
  });
  tabs.innerHTML = tabDefs.map(t => `<button class="dt${t.key==='overview'?' active':''}" data-tab="${t.key}" onclick="switchTab('${t.key}')">${t.label}</button>`).join('');
  show('dashScreen');
  switchTab('overview');
}

function goBackToProjects() {
  currentProjectId = null; currentProjectData = null;
  document.getElementById('dashTabs').style.display = 'none';
  document.getElementById('backBtnRight').style.display = 'none';
  document.getElementById('backBtnLeft').style.display = 'none';
  if(currentRole === 'admin') showAdminDashboard();
  else doLogout();
}

function switchTab(tab) {
  currentTab = tab;
  const tabLabel = {overview:'نظرة',finish:'التشطيبات',furn:'الفرش',gallery:'الصور',payments:'دفعات',info:'بيانات',spaces:'مسطحات',approx:'حسابات تقريبية',hasrat:'الحصر',crew:'طاقم',engineers:'المهندسون',accounts:'حسابات',clientaccounts:'حساباتي',invoices:'فواتير'}[tab]||'';
  document.querySelectorAll('.dt').forEach(b => {
    b.classList.toggle('active', (b.dataset && b.dataset.tab) ? b.dataset.tab === tab : b.textContent.includes(tabLabel));
  });
  const body = document.getElementById('dashBody');
  body.innerHTML = '';
  if(tab === 'overview') renderOverviewTab(body);
  else if(tab === 'finish') renderItemsTab(body, 'finish');
  else if(tab === 'furn') renderItemsTab(body, 'furn');
  else if(tab === 'spaces') renderSpacesTab(body);
  else if(tab === 'approx') renderApproxCalcTab(body);
  else if(tab === 'hasrat') renderHasratTab(body);
  else if(tab === 'gallery') renderGalleryTab(body);
  else if(tab === 'payments') renderPaymentsTab(body);
  else if(tab === 'info') renderInfoTab(body);
  else if(tab === 'engineers') renderEngineersTab(body);
  else if(tab === 'crew') renderCrewTab(body);
  else if(tab === 'accounts') renderAccountsTab(body);
  else if(tab === 'clientaccounts') renderClientAccountsTab(body);
  else if(tab === 'invoices') renderInvoicesTab(body);
  else if(tab === 'setup') renderSetupChoicesTab(body);
}

// ── ACCOUNTS TAB ──
function renderAccountsTab(body) {
  const p = currentProjectData;
  const finish = p.finish || [];
  const furn   = p.furn   || [];
  const all    = [...finish, ...furn];

  // حسابات التشطيبات
  let finishTotal=0, finishPaid=0, finishCompleted=0, finishPartial=0, finishPending=0;
  let finishCompletedCost=0, finishPartialCost=0, finishPendingCost=0, finishSupplyExec=0;
  finish.forEach((x,i) => {
    const cost=getItemTotalCost('finish', x, i), lt=getItemLineTotal('finish', x, i), sv=getClientSupplyValue(x); const paid=Number(x.paid)||0;
    finishTotal+=lt; finishPaid+=paid;
    if(paid>=cost && cost>0){ finishCompleted++; finishCompletedCost+=lt; finishSupplyExec+= x.clientSupply ? cost : sv; }
    else if(paid>0){ finishPartial++; finishPartialCost+=lt; finishSupplyExec+= x.clientSupply ? cost : sv; }
    else { finishPending++; finishPendingCost+=cost; }
  });
  const finishRemaining = finish.reduce((a,x,i)=>a+getItemTotalCost('finish',x,i),0) - finishPaid;

  // حسابات الفرش
  let furnTotal=0, furnPaid=0, furnCompleted=0, furnPartial=0, furnPending=0;
  let furnCompletedCost=0, furnPartialCost=0, furnPendingCost=0, furnSupplyExec=0;
  furn.forEach((x,i) => {
    const cost=getItemTotalCost('furn', x, i), lt=getItemLineTotal('furn', x, i), sv=getClientSupplyValue(x); const paid=Number(x.paid)||0;
    furnTotal+=lt; furnPaid+=paid;
    if(paid>=cost && cost>0){ furnCompleted++; furnCompletedCost+=lt; furnSupplyExec+= x.clientSupply ? cost : sv; }
    else if(paid>0){ furnPartial++; furnPartialCost+=lt; furnSupplyExec+= x.clientSupply ? cost : sv; }
    else { furnPending++; furnPendingCost+=cost; }
  });
  const furnRemaining = furn.reduce((a,x,i)=>a+getItemTotalCost('furn',x,i),0) - furnPaid;

  // إجماليات
  const totalCost = finishTotal + furnTotal;
  const totalPaid = finishPaid + furnPaid;
  const totalRemaining = finishRemaining + furnRemaining;
  const clientPaid = p.meta?.clientPaid || 0;
  const totalCompletedCost = finishCompletedCost + furnCompletedCost;
  const totalPartialCost   = finishPartialCost   + furnPartialCost;
  const totalPendingCost   = finishPendingCost   + furnPendingCost;
  // توريد العميل: قيمته ما تتخصمش من رصيد العميل، لكنها تفضل في حساب النسبة
  const clientSupplyExecCost = finishSupplyExec + furnSupplyExec;

  // نسب الإشراف والتنفيذ (قابلة للتعديل لكل مشروع)
  const finishSupRate = parseFloat(p.meta?.finishSupRate ?? 0.20);
  const furnSupRate   = parseFloat(p.meta?.furnSupRate   ?? 0.10);
  const finishActiveCost = finishCompletedCost + finishPartialCost;
  const furnActiveCost   = furnCompletedCost   + furnPartialCost;
  const finishSupCurrent = finishActiveCost * finishSupRate;
  const furnSupCurrent   = furnActiveCost   * furnSupRate;
  const totalSupCurrent  = finishSupCurrent + furnSupCurrent;

  // رصيد العميل: في وضع «من الدفعات» النسبة كاملة بتتخصم منه مرة واحدة
  const clientBalance = clientPaid - (totalCompletedCost + totalPartialCost - clientSupplyExecCost)
    + clientReturnsCredit(p) - supBalanceDeduction(p, totalSupCurrent);
  const balanceColor = clientBalance >= 0 ? '#059669' : '#dc2626';
  const balanceLabel = clientBalance >= 0 ? 'رصيد للعميل' : 'مديونية على العميل';
  const finishSupTotal   = finishTotal * finishSupRate;
  const furnSupTotal     = furnTotal   * furnSupRate;
  const totalSupTotal    = finishSupTotal + furnSupTotal;

  // المطلوب من المقاولين/موردين للبنود المنفذة جزئياً
  const finishPartialDue = finish.reduce((s,x,i)=>{ const cost=getItemTotalCost('finish',x,i), paid=Number(x.paid)||0; return paid>0 && paid<cost ? s+cost-paid : s; },0);
  const furnPartialDue   = furn.reduce((s,x,i)=>{ const cost=getItemTotalCost('furn',x,i), paid=Number(x.paid)||0; return paid>0 && paid<cost ? s+cost-paid : s; },0);

  // المطلوب من العميل للبنود المعلقة
  const finishPendingDue = finishPendingCost;
  const furnPendingDue   = furnPendingCost;

  // نسبة الإنجاز
  const pct = p.meta?.progress || 0;

  // النسبة — المحصّلة والمتبقي (وضع «من الدفعات» بيدي النسبة كاملة ومفيش متبقي)
  const supCollected = supCollectedOf(p, totalSupCurrent);
  const supRemaining = supRemainingOf(p, totalSupCurrent);

  // المطلوب من العميل = البنود المعلقة + المتبقي من النسبة
  const scheduledDue = getScheduledPaymentDue(p);
  const scheduledDueAmount = scheduledDue.amount || 0;
  const clientDueTotal = finishPendingCost + furnPendingCost + supRemaining + scheduledDueAmount;
  const clientAvailableBalance = Math.max(clientBalance, 0);
  const clientDueAfterBalance = Math.max(clientDueTotal - clientAvailableBalance, 0);

  // بنود الفرش والتشطيبات المعلقة (تفصيل)
  const finishPendingItems = finish.filter(x=>(Number(x.paid)||0)===0 && (Number(x.cost)||0)>0);
  const furnPendingItems   = furn.filter(x=>(Number(x.paid)||0)===0 && (Number(x.cost)||0)>0);
  const finishItemRowsAcc = finishPendingItems.map(x=>`
    <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0 4px 8px;border-bottom:1px dashed var(--cream3);">
      <span style="color:var(--text2);">↳ ${x.name||'—'}</span>
      <span style="font-weight:700;color:#dc2626;">${fmt(Number(x.cost)||0)}</span>
    </div>`).join('');
  const furnItemRowsAcc = furnPendingItems.map(x=>`
    <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0 4px 8px;border-bottom:1px dashed var(--cream3);">
      <span style="color:var(--text2);">↳ ${x.name||'—'}</span>
      <span style="font-weight:700;color:#dc2626;">${fmt(Number(x.cost)||0)}</span>
    </div>`).join('');

  const sCard = (val, lbl, color='') => `<div class="s-card"><div class="s-val" style="color:${color||'var(--gold)'};">${val}</div><div class="s-lbl">${lbl}</div></div>`;

  body.innerHTML = `
    <!-- إرسال واتساب -->
    <div class="d-card" style="border-color:rgba(37,211,102,0.4);background:rgba(37,211,102,0.04);">
      <div class="d-card-title" style="color:#25d366;">📊 التقارير</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <button onclick="openClientReportWithOptions()" style="background:linear-gradient(135deg,var(--gold),var(--gold-dk));color:#fff;border:none;border-radius:8px;padding:9px 16px;font-family:Cairo;font-size:12px;font-weight:700;cursor:pointer;">📋 Client Report</button>
        <button onclick="openReport('office')" style="background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;border:none;border-radius:8px;padding:9px 16px;font-family:Cairo;font-size:12px;font-weight:700;cursor:pointer;">📊 General Report</button>
        <button onclick="openWeeklyReport()" style="background:linear-gradient(135deg,#6366f1,#4f46e5);color:#fff;border:none;border-radius:8px;padding:9px 16px;font-family:Cairo;font-size:12px;font-weight:700;cursor:pointer;">📅 Weekly Report</button>
        <button onclick="sendWhatsappReport()" style="background:linear-gradient(135deg,#6f7f3f,#2f5d3a);color:#fff;border:none;border-radius:8px;padding:9px 16px;font-family:Cairo;font-size:12px;font-weight:700;cursor:pointer;">📲 واتساب</button>
      </div>
    </div>

    <!-- ملخص عام -->
    <div class="d-card">
      <div class="d-card-title">📊 ملخص عام للمشروع</div>
      <div class="stat-g">
        ${sCard(fmt(finishTotal), 'إجمالي التشطيبات', 'var(--gold)')}
        ${sCard(fmt(furnTotal), 'إجمالي الفرش', 'var(--gold)')}
        ${sCard(fmt(totalCost), 'إجمالي المشروع', 'var(--text)')}
        ${sCard(fmt(clientPaid), 'Client Payments', '#059669')}
        ${sCard(fmt(Math.abs(clientBalance)), balanceLabel, balanceColor)}
      </div>
    </div>

    <!-- البنود المنفذة بالكامل -->
    <div class="d-card">
      <div class="d-card-title" style="color:#059669;">✅ البنود المنفذة بالكامل</div>
      <div class="stat-g">
        ${sCard(finishCompleted + ' بند', 'تشطيبات مكتملة', '#059669')}
        ${sCard(furnCompleted + ' بند', 'فرش مكتمل', '#059669')}
        ${sCard(fmt(finishCompletedCost), 'قيمة تشطيبات مكتملة', '#059669')}
        ${sCard(fmt(furnCompletedCost), 'قيمة فرش مكتمل', '#059669')}
        ${sCard(fmt(totalCompletedCost), 'إجمالي المكتمل', '#059669')}
      </div>
    </div>

    <!-- البنود المنفذة جزئياً -->
    <div class="d-card">
      <div class="d-card-title" style="color:#d97706;">🔄 البنود المنفذة جزئياً</div>
      <div class="stat-g">
        ${sCard(finishPartial + ' بند', 'تشطيبات جزئية', '#d97706')}
        ${sCard(furnPartial + ' بند', 'فرش جزئي', '#d97706')}
        ${sCard(fmt(finishPartialCost), 'قيمة تشطيبات جزئية', '#d97706')}
        ${sCard(fmt(furnPartialCost), 'قيمة فرش جزئي', '#d97706')}
        ${sCard(fmt(totalPartialCost), 'إجمالي الجزئي', '#d97706')}
      </div>
    </div>

    <!-- البنود المعلقة -->
    <div class="d-card">
      <div class="d-card-title" style="color:#dc2626;">⏳ البنود المعلقة</div>
      <div class="stat-g">
        ${sCard(finishPending + ' بند', 'تشطيبات معلقة', '#dc2626')}
        ${sCard(furnPending + ' بند', 'فرش معلق', '#dc2626')}
        ${sCard(fmt(finishPendingCost), 'قيمة تشطيبات معلقة', '#dc2626')}
        ${sCard(fmt(furnPendingCost), 'قيمة فرش معلق', '#dc2626')}
        ${sCard(fmt(totalPendingCost), 'إجمالي المعلق', '#dc2626')}
      </div>
    </div>

    <!-- المدفوع والمتبقي -->
    <div class="d-card">
      <div class="d-card-title">💳 المدفوع والمتبقي للمقاولين/الموردين</div>
      <div class="stat-g">
        ${sCard(fmt(finishPaid), 'مدفوع تشطيبات', '#059669')}
        ${sCard(fmt(finishRemaining), 'متبقي تشطيبات', '#dc2626')}
        ${sCard(fmt(furnPaid), 'مدفوع فرش', '#059669')}
        ${sCard(fmt(furnRemaining), 'متبقي فرش', '#dc2626')}
        ${sCard(fmt(totalPaid), 'إجمالي المدفوع', '#059669')}
        ${sCard(fmt(totalRemaining), 'إجمالي المتبقي', '#dc2626')}
      </div>
    </div>

    <!-- المطلوب من المقاولين للبنود الجزئية -->
    <div class="d-card">
      <div class="d-card-title" style="color:#d97706;">🔧 المطلوب سداده للمقاولين/الموردين (بنود جزئية)</div>
      <div class="stat-g">
        ${sCard(fmt(finishPartialDue), 'متبقي تشطيبات جزئية', '#d97706')}
        ${sCard(fmt(furnPartialDue), 'متبقي فرش جزئي', '#d97706')}
        ${sCard(fmt(finishPartialDue + furnPartialDue), 'إجمالي المطلوب للمقاولين', '#dc2626')}
      </div>
    </div>

    <!-- المطلوب من العميل للبنود المعلقة -->
    <div class="d-card">
      <div class="d-card-title" style="color:#dc2626;">💰 Client Balance Due (Pending Items)</div>
      <div class="stat-g">
        ${sCard(fmt(finishPendingDue), 'تشطيبات معلقة', '#dc2626')}
        ${sCard(fmt(furnPendingDue), 'فرش معلق', '#dc2626')}
        ${sCard(fmt(finishPendingDue + furnPendingDue), 'إجمالي البنود المعلقة', '#dc2626')}
      </div>
    </div>

    <!-- نسبة الإشراف والتنفيذ -->
    <div class="d-card">
      <div class="d-card-title" style="color:var(--gold);">📐 نسبة الإشراف والتنفيذ</div>
      <div class="stat-g">
        ${sCard(fmt(finishSupCurrent), `إشراف تشطيبات حالي (${Math.round(finishSupRate*100)}%)`, 'var(--gold)')}
        ${sCard(fmt(furnSupCurrent), `إشراف فرش حالي (${Math.round(furnSupRate*100)}%)`, 'var(--gold)')}
        ${sCard(fmt(totalSupCurrent), 'إجمالي النسبة الحالية', 'var(--gold)')}
        ${sCard(fmt(supCollected), 'النسبة المحصّلة', '#059669')}
        ${sCard(fmt(supRemaining), 'المتبقي من النسبة', '#dc2626')}
        ${scheduledDueAmount ? sCard(fmt(scheduledDueAmount), 'دفعة مجدولة مستحقة', '#dc2626') : ''}
        ${sCard(fmt(finishSupTotal), `إشراف تشطيبات إجمالي (${Math.round(finishSupRate*100)}%)`, 'var(--text3)')}
        ${sCard(fmt(furnSupTotal), `إشراف فرش إجمالي (${Math.round(furnSupRate*100)}%)`, 'var(--text3)')}
        ${sCard(fmt(totalSupTotal), 'إجمالي إشراف كامل', 'var(--text3)')}
      </div>
      <div style="background:var(--cream2);border-radius:8px;padding:12px 16px;margin-top:8px;font-size:12px;color:var(--text2);">
        💡 نسبة الإشراف: <strong>${Math.round(finishSupRate*100)}%</strong> على التشطيبات | <strong>${Math.round(furnSupRate*100)}%</strong> على الفرش — تُحسب على قيمة البنود المنفذة (مكتملة + جزئية)
        &nbsp;|&nbsp; <a href="#" onclick="openSupRatesModal();return false;" style="color:var(--gold);font-weight:700;text-decoration:none;">✏️ تعديل النسب</a>
      </div>
    </div>

    <!-- Client Accounts (Admin) -->
    <div class="d-card" style="border-color:rgba(37,99,235,0.3);background:rgba(37,99,235,0.02);">
      <div class="d-card-title" style="color:#2563eb;">👤 Client Accounts</div>
      <div style="text-align:center;padding:14px 0 16px;">
        <div style="font-size:36px;font-weight:900;color:#dc2626;">${fmt(clientDueAfterBalance)}</div>
        <div style="font-size:12px;color:var(--text3);margin-top:4px;">Total due from client after balance deduction</div>
      </div>
      <div class="stat-g">
        ${sCard(fmt(clientDueTotal), 'المطلوب قبل خصم الرصيد', 'var(--text3)')}
        ${sCard(fmt(clientAvailableBalance), 'الرصيد المخصوم من العميل', '#059669')}
        ${sCard(fmt(clientDueAfterBalance), 'Client Remaining Balance', '#dc2626')}
      </div>
      <div style="background:var(--cream2);border-radius:10px;padding:14px;margin-top:4px;">
        <div style="font-size:11px;font-weight:700;color:var(--text3);letter-spacing:1px;margin-bottom:12px;">⚙️ Client Due Breakdown</div>

        <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;padding:7px 0;border-bottom:1px solid var(--cream3);">
          <span style="font-weight:700;color:var(--gold);">📐 نسبة الإشراف المتبقية</span>
          <span style="font-weight:900;color:#dc2626;">${fmt(supRemaining)}</span>
        </div>
        <div style="font-size:11px;color:var(--text3);padding:4px 0 8px;border-bottom:1px solid var(--cream3);">
          إجمالي نسبة إشراف: ${fmt(totalSupCurrent)} — نسبة إشراف: ${fmt(supCollected)} — المتبقي: ${fmt(supRemaining)}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;padding:8px 0 4px;">
          <span style="font-weight:700;">🪟 تشطيبات معلقة</span>
          <span style="font-weight:900;color:#dc2626;">${fmt(finishPendingCost)}</span>
        </div>
        ${finishItemRowsAcc || '<div style="font-size:12px;color:var(--text3);padding:4px 0 4px 8px;">لا توجد تشطيبات معلقة</div>'}

        <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;padding:8px 0 4px;border-top:1px solid var(--cream3);margin-top:6px;">
          <span style="font-weight:700;">🛋️ فرش معلق</span>
          <span style="font-weight:900;color:#dc2626;">${fmt(furnPendingCost)}</span>
        </div>
        ${furnItemRowsAcc || '<div style="font-size:12px;color:var(--text3);padding:4px 0 4px 8px;">لا يوجد فرش معلق</div>'}

        <div style="display:flex;justify-content:space-between;font-size:13px;padding:10px 0 0;border-top:2px solid rgba(220,38,38,0.2);margin-top:8px;font-weight:700;color:var(--text2);">
          <span>الإجمالي قبل الخصم</span><span>${fmt(clientDueTotal)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:13px;padding:6px 0;font-weight:700;color:#059669;">
          <span>خصم رصيد العميل</span><span>— ${fmt(clientAvailableBalance)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:15px;padding:8px 0 0;border-top:2px solid rgba(220,38,38,0.2);font-weight:900;color:#dc2626;">
          <span>الإجمالي بعد الخصم</span><span>${fmt(clientDueAfterBalance)}</span>
        </div>
      </div>
    </div>

    <!-- نسبة الإنجاز -->
    <div class="d-card">
      <div class="d-card-title">📈 نسبة الإنجاز</div>
      <div style="display:flex;align-items:center;gap:14px;">
        <div style="flex:1;"><div class="pbar-wrap"><div class="pbar-inner" style="width:${pct}%;background:${progColor(pct)}"></div></div></div>
        <div style="font-size:22px;font-weight:900;color:${progColor(pct)}">${pct}%</div>
      </div>
    </div>
  `;
}

// ── CLIENT ACCOUNTS TAB ── (للعميل فقط — بدون تفاصيل أرباح)
function renderClientAccountsTab(body) {
  const p = currentProjectData;
  const isAdmin = currentRole === 'admin';
  const _perms = (p.meta && p.meta.clientPerms) || {};
  const showPays = isAdmin || _perms.payments !== false;
  const showBalance = isAdmin || _perms.balance !== false;
  const finish = p.finish || [];
  const furn   = p.furn   || [];
  const finishSupRate = parseFloat(p.meta?.finishSupRate ?? 0.20);
  const furnSupRate   = parseFloat(p.meta?.furnSupRate   ?? 0.10);

  let completedCost = 0, inProgressCost = 0, pendingCost = 0;
  [...finish, ...furn].forEach(x => {
    const cost = Number(x.cost)||0; const paid = Number(x.paid)||0;
    if(paid >= cost && cost > 0) completedCost += cost;
    else if(paid > 0) inProgressCost += cost;
    else pendingCost += cost;
  });

  let finishActiveCost = 0, furnActiveCost = 0, finishPendingCost2 = 0, furnPendingCost2 = 0;
  // نفس قاعدة كارت المكتب: البند المنفذ بيدخل بخط إجماليه (خامات + مصنعية المقاول + توريد العميل)
  finish.forEach((x,i) => {
    const cost=getItemTotalCost('finish', x, i), lt=getItemLineTotal('finish', x, i), paid=Number(x.paid)||0;
    if(paid>=cost&&cost>0) finishActiveCost+=lt;
    else if(paid>0) finishActiveCost+=lt;
    else finishPendingCost2+=cost;
  });
  furn.forEach((x,i) => {
    const cost=getItemTotalCost('furn', x, i), lt=getItemLineTotal('furn', x, i), paid=Number(x.paid)||0;
    if(paid>=cost&&cost>0) furnActiveCost+=lt;
    else if(paid>0) furnActiveCost+=lt;
    else furnPendingCost2+=cost;
  });

  const totalSupCurrent = finishActiveCost * finishSupRate + furnActiveCost * furnSupRate;
  const supCollected = supCollectedOf(p, totalSupCurrent);
  const supRemaining = supRemainingOf(p, totalSupCurrent);
  const scheduledDue = getScheduledPaymentDue(p);
  const scheduledDueAmount = scheduledDue.amount || 0;
  const clientDueTotal = finishPendingCost2 + furnPendingCost2 + supRemaining + scheduledDueAmount;
  const clientPaid = p.meta?.clientPaid || 0;
  /* رصيد العميل عند المكتب = اللي دفعه − اللي اتصرف فعلاً على شغله، وخط الإجمالي لكل بند بدأ
     هو اللي بيحسب المصنعية. نفس تعبير تاب حسابات المكتب ورسالة الواتساب. */
  const activeLineTotals = finishActiveCost + furnActiveCost;
  const clientBalance = clientPaid - (activeLineTotals - clientSupplyActiveCost())
    + clientReturnsCredit(p) - supBalanceDeduction(p, totalSupCurrent);
  const clientAvailableBalance = Math.max(clientBalance, 0);
  const clientDueAfterBalance = Math.max(clientDueTotal - clientAvailableBalance, 0);

  /* توريد العميل: كل بند أو دفعة معلّمة توريد عميل، وبيتحسب سواء البند بدأ ولا لأ. */
  let csWhole = 0, csMat = 0, csLab = 0, csOther = 0;
  [['finish', finish], ['furn', furn]].forEach(([type, arr]) => {
    (arr || []).forEach((x, i) => {
      if (!x) return;
      if (x.clientSupply) { csWhole += getItemTotalCost(type, x, i); return; }
      clientSupplyEntries(x).forEach(pay => {
        const amt = Math.max(0, Number(pay.amount) || 0);
        if (pay.kind === 'labor') csLab += amt;
        else if (pay.kind === 'material') csMat += amt;
        else csOther += amt;
      });
      csOther += Math.max(0, Number(x.clientSupplyValue) || 0);
    });
  });
  const csTotal = csWhole + csMat + csLab + csOther;

  body.innerHTML = `
    <div class="client-banner"><div class="cb-icon">💳</div><div><div class="cb-title">حساباتك مع المكتب</div><div class="cb-sub">ملخص المطلوب والمدفوع</div></div></div>
    ${showPays ? `
    <div class="d-card" style="border-color:rgba(220,38,38,0.3);background:rgba(220,38,38,0.03);">
      <div class="d-card-title" style="color:#dc2626;">💰 المطلوب منك</div>
      <div style="text-align:center;padding:18px 0 14px;">
        <div style="font-size:38px;font-weight:900;color:#dc2626;">${fmt(clientDueAfterBalance)}</div>
        <div style="font-size:12px;color:var(--text3);margin-top:4px;">بعد خصم الرصيد المتاح</div>
      </div>
      <div class="stat-g" style="margin-top:8px;">
        <div class="s-card" style="background:rgba(220,38,38,0.06);">
          <div class="s-val" style="color:#dc2626;">${fmt(finishPendingCost2)}</div>
          <div class="s-lbl">المطلوب لبند تشطيبات</div>
        </div>
        <div class="s-card" style="background:rgba(220,38,38,0.06);">
          <div class="s-val" style="color:#dc2626;">${fmt(furnPendingCost2)}</div>
          <div class="s-lbl">المطلوب لبند الفرش</div>
        </div>
        <div class="s-card" style="background:rgba(5,150,105,0.08);">
          <div class="s-val" style="color:#059669;">${fmt(supCollected)}</div>
          <div class="s-lbl">النسبة المحصّلة</div>
        </div>
        <div class="s-card" style="background:rgba(201,168,76,0.10);">
          <div class="s-val" style="color:var(--gold);">${fmt(supRemaining)}</div>
          <div class="s-lbl">المتبقي من نسبة الإشراف والتنفيذ</div>
        </div>
        <div class="s-card" style="background:var(--cream2);">
          <div class="s-val" style="color:var(--text);">${fmt(totalSupCurrent)}</div>
          <div class="s-lbl">إجمالي نسبة إشراف</div>
        </div>
        ${scheduledDueAmount ? `<div class="s-card" style="background:rgba(220,38,38,0.06);"><div class="s-val" style="color:#dc2626;">${fmt(scheduledDueAmount)}</div><div class="s-lbl">دفعة مجدولة مستحقة</div></div>` : ''}
        ${showBalance ? `<div class="s-card" style="background:rgba(5,150,105,0.08);"><div class="s-val" style="color:#059669;">${fmt(clientAvailableBalance)}</div><div class="s-lbl">رصيد العميل عند المكتب</div></div>` : ''}
      </div>
    </div>` : ''}
    ${(!showPays && showBalance) ? `<div class="d-card">
      <div class="d-card-title" style="color:#059669;">💳 رصيد العميل عند المكتب</div>
      <div style="text-align:center;padding:18px 0 14px;"><div style="font-size:38px;font-weight:900;color:#059669;">${fmt(clientAvailableBalance)}</div><div style="font-size:12px;color:var(--text3);margin-top:4px;">المتبقي من مدفوعاتك عند المكتب</div></div>
    </div>` : ''}
    <div class="d-card">
      <div class="d-card-title" style="color:#b45309;">📦 إجمالي توريدات العميل</div>
      <div style="text-align:center;padding:14px 0 10px;">
        <div style="font-size:32px;font-weight:900;color:#b45309;">${fmt(csTotal)}</div>
        <div style="font-size:12px;color:var(--text3);margin-top:4px;">حاجات جبتها إنت على حسابك في المشروع</div>
      </div>
      <div class="stat-g">
        ${csMat ? `<div class="s-card" style="background:rgba(180,83,9,0.07);"><div class="s-val" style="color:#b45309;">${fmt(csMat)}</div><div class="s-lbl">خامات</div></div>` : ''}
        ${csLab ? `<div class="s-card" style="background:rgba(180,83,9,0.07);"><div class="s-val" style="color:#b45309;">${fmt(csLab)}</div><div class="s-lbl">مصنعيات</div></div>` : ''}
        ${csWhole ? `<div class="s-card" style="background:rgba(180,83,9,0.07);"><div class="s-val" style="color:#b45309;">${fmt(csWhole)}</div><div class="s-lbl">بنود توريد كاملة</div></div>` : ''}
        ${csOther ? `<div class="s-card" style="background:rgba(180,83,9,0.07);"><div class="s-val" style="color:#b45309;">${fmt(csOther)}</div><div class="s-lbl">أخرى</div></div>` : ''}
      </div>
    </div>
    <div class="stat-g">
      ${showPays ? `<div class="s-card" style="background:rgba(5,150,105,0.08);">
        <div class="s-val" style="color:#059669;">${fmt(clientPaid)}</div>
        <div class="s-lbl">إجمالي ما دفعته</div>
      </div>` : ''}
      <div class="s-card">
        <div class="s-val" style="color:var(--gold);">${p.meta?.progress||0}%</div>
        <div class="s-lbl">نسبة الإنجاز</div>
      </div>
    </div>
    ${showPays ? `<div class="d-card">
      <div class="d-card-title">📋 تفصيل دفعاتك</div>
      ${(p.payments||[]).length ? `
      <div class="d-table-wrap"><table class="d-table">
          <tr><th>التاريخ</th><th>المبلغ</th><th>ملاحظة</th></tr>
          ${(p.payments||[]).map(x=>`<tr><td style="text-align:right;padding-right:12px;">${x.date||'—'}</td><td style="color:#059669;font-weight:700;">${fmt(x.amount)}</td><td style="font-size:12px;color:var(--text2);">${x.note||'—'}</td></tr>`).join('')}
          <tr style="background:var(--cream2);font-weight:700;">
            <td style="text-align:right;padding-right:12px;">الإجمالي</td>
            <td style="color:#059669;">${fmt(clientPaid)}</td><td></td>
          </tr>
        </table></div>
      ` : '<div style="text-align:center;padding:20px;color:var(--text3);">لا توجد دفعات مسجلة بعد</div>'}
    </div>` : ''}
  `;
}

// ── WHATSAPP REPORT ──
window.sendWhatsappReport = function() {
  if (!laborFactorKnown()) { toast('⚠️ ' + LABOR_LOCATION_PROMPT + ' الأول — رسالة العميل فيها مصنعية، مش هتطلع من غير مكان.', 'error'); return; }
  const p = currentProjectData;
  const waNum = (p.meta?.clientWhatsapp || p.meta?.clientPhone || '').replace(/\D/g,'');
  if(!waNum) { toast('❌ رقم واتساب العميل غير موجود — أضفه في تاب البيانات', 'error'); return; }

  const finish = p.finish || [];
  const furn   = p.furn   || [];
  let finishTotal=0, finishCompletedCost=0, finishPartialCost=0, finishPendingCost=0;
  finish.forEach((x,i) => {
    const cost=getItemTotalCost('finish', x, i), lt=getItemLineTotal('finish', x, i); const paid=Number(x.paid)||0;
    finishTotal+=lt;
    if(paid>=cost && cost>0) finishCompletedCost+=lt;
    else if(paid>0) finishPartialCost+=lt;
    else finishPendingCost+=cost;
  });
  let furnTotal=0, furnCompletedCost=0, furnPartialCost=0, furnPendingCost=0;
  furn.forEach((x,i) => {
    const cost=getItemTotalCost('furn', x, i), lt=getItemLineTotal('furn', x, i); const paid=Number(x.paid)||0;
    furnTotal+=lt;
    if(paid>=cost && cost>0) furnCompletedCost+=lt;
    else if(paid>0) furnPartialCost+=lt;
    else furnPendingCost+=cost;
  });
  const totalCost = finishTotal + furnTotal;
  const clientPaid = p.meta?.clientPaid || 0;
  const totalActiveCost = finishCompletedCost + furnCompletedCost + finishPartialCost + furnPartialCost;
  const waSupCurrent = (finishCompletedCost + finishPartialCost) * parseFloat(p.meta?.finishSupRate ?? 0.20)
    + (furnCompletedCost + furnPartialCost) * parseFloat(p.meta?.furnSupRate ?? 0.10);
  const clientBalance = clientPaid - (totalActiveCost - clientSupplyActiveCost(p))
    + clientReturnsCredit(p) - supBalanceDeduction(p, waSupCurrent);
  const balanceLabel = clientBalance >= 0 ? '✅ رصيد لصالح العميل' : '⚠️ رصيد مدين على العميل';
  const pct = p.meta?.progress || 0;
  const fmtNum = n => Math.round(n||0).toLocaleString('ar-EG-u-nu-latn');
  const today = new Date().toLocaleDateString('ar-EG-u-nu-latn',{year:'numeric',month:'long',day:'numeric'});

  const msg = `🏗️ *تقرير مشروع — ${p.meta?.name||''}*
📅 ${today}
👤 العميل: ${p.meta?.clientName||''}
━━━━━━━━━━━━━━━

📊 *ملخص المشروع*
• إجمالي التشطيبات: ${fmtNum(finishTotal)} ج.م
• إجمالي الفرش: ${fmtNum(furnTotal)} ج.م
• إجمالي المشروع: ${fmtNum(totalCost)} ج.م
• نسبة الإنجاز: ${pct}%

━━━━━━━━━━━━━━━
💰 *الحسابات المالية*
• إجمالي دفعاتك: ${fmtNum(clientPaid)} ج.م
• البنود المنجزة والجزئية: ${fmtNum(totalActiveCost)} ج.م
• ${balanceLabel}: ${fmtNum(Math.abs(clientBalance))} ج.م

━━━━━━━━━━━━━━━
✅ *التشطيبات*
• منجز بالكامل: ${fmtNum(finishCompletedCost)} ج.م
• قيد التنفيذ: ${fmtNum(finishPartialCost)} ج.م
• معلق: ${fmtNum(finishPendingCost)} ج.م

🛋️ *الفرش*
• منجز بالكامل: ${fmtNum(furnCompletedCost)} ج.م
• قيد التنفيذ: ${fmtNum(furnPartialCost)} ج.م
• معلق: ${fmtNum(furnPendingCost)} ج.م

━━━━━━━━━━━━━━━
_مصطفى عفيفي للتشطيبات والديكور_
📞 01115611777`;

  const encoded = encodeURIComponent(msg);
  const intlNum = waNum.startsWith('0') ? '2' + waNum : waNum;
  window.open('https://wa.me/' + intlNum + '?text=' + encoded, '_blank');
};

// ── OVERVIEW ──
function renderOverviewTab(body) {
  const p = currentProjectData || {meta:{}, finish:[], furn:[], payments:[]};
  const isAdmin = currentRole === 'admin';
  const finishArr = Array.isArray(p.finish) ? p.finish : [];
  const furnArr = Array.isArray(p.furn) ? p.furn : [];
  const paymentsArr = Array.isArray(p.payments) ? p.payments : [];
  let totalCost=0, totalPaid=0;
  finishArr.forEach((x,i)=>{ totalCost += getItemLineTotal('finish',x,i); totalPaid += Number(x.paid)||0; });
  furnArr.forEach((x,i)=>{ totalCost += getItemLineTotal('furn',x,i); totalPaid += Number(x.paid)||0; });
  const pct = p.meta?.progress || 0;
  const clientPaid = p.meta?.clientPaid || 0;
  const tv = p.meta?.totalValue || 0;

  // رصيد العميل = Client Payments - (البنود المكتملة + البنود قيد التنفيذ)
  let completedCost = 0, inProgressCost = 0;
  let ovFinishActive = 0, ovFurnActive = 0;
  finishArr.forEach((x,i) => {
    const cost = getItemTotalCost('finish', x, i), lt = getItemLineTotal('finish', x, i);
    const paid = Number(x.paid) || 0;
    if(paid >= cost && cost > 0) { completedCost += lt; ovFinishActive += lt; }
    else if(paid > 0) { inProgressCost += lt; ovFinishActive += lt; }
  });
  furnArr.forEach((x,i) => {
    const cost = getItemTotalCost('furn', x, i), lt = getItemLineTotal('furn', x, i);
    const paid = Number(x.paid) || 0;
    if(paid >= cost && cost > 0) { completedCost += lt; ovFurnActive += lt; }
    else if(paid > 0) { inProgressCost += lt; ovFurnActive += lt; }
  });
  const activeBndsCost = completedCost + inProgressCost;
  const ovSupCurrent = ovFinishActive * parseFloat(p.meta?.finishSupRate ?? 0.20)
    + ovFurnActive * parseFloat(p.meta?.furnSupRate ?? 0.10);
  const clientBalance = clientPaid - (activeBndsCost - clientSupplyActiveCost(p))
    + clientReturnsCredit(p) - supBalanceDeduction(p, ovSupCurrent);
  const balanceColor = clientBalance >= 0 ? '#059669' : '#dc2626';
  const balanceLabel = clientBalance >= 0 ? 'رصيد العميل' : 'رصيد مدين';
  const scheduledDue = getScheduledPaymentDue(p);
  const scheduledDueAmount = scheduledDue.amount || 0;

  const statsHtml = isAdmin ? `
    <div class="s-card"><div class="s-val">${fmt(totalCost)}</div><div class="s-lbl">إجمالي التكاليف</div></div>
    <div class="s-card"><div class="s-val" style="color:#059669">${fmt(totalPaid)}</div><div class="s-lbl">المدفوع للموردين</div></div>
    <div class="s-card"><div class="s-val" style="color:#dc2626">${fmt(Math.max(activeBndsCost-totalPaid,0))}</div><div class="s-lbl">مديونية الموردين بدون المعلق</div></div>
    <div class="s-card"><div class="s-val" style="color:#059669">${fmt(clientPaid)}</div><div class="s-lbl">المحصل من العميل</div></div>
    <div class="s-card"><div class="s-val" style="color:${balanceColor}">${fmt(Math.abs(clientBalance))}</div><div class="s-lbl">${balanceLabel}</div></div>
    ${scheduledDueAmount ? `<div class="s-card"><div class="s-val" style="color:#dc2626">${fmt(scheduledDueAmount)}</div><div class="s-lbl">دفعة مجدولة مستحقة</div></div>` : ''}
  ` : `
    <div class="s-card"><div class="s-val" style="color:#059669">${fmt(clientPaid)}</div><div class="s-lbl">إجمالي الدفعات</div></div>
    <div class="s-card"><div class="s-val" style="color:#dc2626">${fmt(activeBndsCost)}</div><div class="s-lbl">المستهلك</div></div>
  `;

  // كارت رصيد العميل
  const clientPerms = p.meta?.clientPerms || {};
    const pays = paymentsArr;
  const showPays = isAdmin || clientPerms.payments !== false;
  const showBalance = isAdmin || clientPerms.balance !== false;
  const balanceCard = showBalance ? `
    <div class="d-card" style="border-color:${clientBalance >= 0 ? 'rgba(5,150,105,0.3)' : 'rgba(220,38,38,0.3)'};background:${clientBalance >= 0 ? 'rgba(5,150,105,0.04)' : 'rgba(220,38,38,0.04)'};">
      <div class="d-card-title" style="color:${balanceColor};">💰 رصيد العميل</div>
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px;">
        <div style="display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:12px;color:var(--text3);">➕ إجمالي الدفعات: <strong style="color:#059669">${fmt(clientPaid)}</strong></div>
          <div style="font-size:12px;color:var(--text3);border-top:1px solid var(--cream3);padding-top:6px;">المستهلك: <strong style="color:#dc2626">${fmt(activeBndsCost)}</strong></div>
        </div>
        <div style="text-align:center;min-width:120px;">
          <div style="font-size:30px;font-weight:900;color:${balanceColor};">${fmt(Math.abs(clientBalance))}</div>
          <div style="font-size:11px;font-weight:700;color:${balanceColor};letter-spacing:1px;margin-top:4px;">${balanceLabel}</div>
        </div>
      </div>
    </div>` : '';

  body.innerHTML = `
    ${!isAdmin ? `<div class="client-banner"><div class="cb-icon">👋</div><div><div class="cb-title">مرحباً، ${p.meta?.clientName||''}</div><div class="cb-sub">هذا ملخص مشروعك — للتفاصيل تواصل مع المكتب</div></div></div>` : ''}
    ${!isAdmin && (p.meta?.engineerName||p.meta?.engineerPhone) && (p.meta?.clientPerms?.engineer !== false) ? `
    <div class="d-card" style="border-color:rgba(201,168,76,0.3);background:linear-gradient(135deg,rgba(201,168,76,0.06),rgba(201,168,76,0.01));">
      <div class="d-card-title" style="color:var(--gold);">🏗️ المهندس المسؤول</div>
      <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;">
        <div style="width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg,var(--gold),var(--gold-dk));display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0;">👷</div>
        <div>
          ${p.meta?.engineerName ? `<div style="font-size:16px;font-weight:900;color:var(--text);">${p.meta.engineerName}</div>` : ''}
          ${p.meta?.engineerPhone ? `<a href="tel:${p.meta.engineerPhone}" style="font-size:14px;color:var(--gold);font-weight:700;display:flex;align-items:center;gap:6px;margin-top:4px;">📞 ${p.meta.engineerPhone}</a>` : ''}
        </div>
      </div>
    </div>` : ''}
    <div class="stat-g">${statsHtml}</div>
    ${balanceCard}
    <div class="d-card">
      <div class="d-card-title">نسبة الإنجاز</div>
      <div style="display:flex;align-items:center;gap:14px;">
        <div style="flex:1;"><div class="pbar-wrap"><div class="pbar-inner" style="width:${pct}%;background:${progColor(pct)}"></div></div></div>
        <div style="font-size:20px;font-weight:900;color:${progColor(pct)}">${pct}%</div>
      </div>
    </div>
    <div class="d-card">
      <div class="d-card-title">ملخص التشطيبات</div>
      ${summaryTable(finishArr, isAdmin, 'finish')}
    </div>
    <div class="d-card">
      <div class="d-card-title">ملخص الفرش</div>
      ${summaryTable(furnArr, isAdmin, 'furn')}
    </div>
    ${(!isAdmin && currentRole !== 'engineer') ? (() => {
      if(!showPays) return '';
      const payRows = pays.map(x => `<tr>
        <td style="text-align:right;padding-right:12px;">${x.date||'—'}</td>
        <td style="color:var(--gold);font-weight:700;">${fmt(x.amount)}</td>
        <td style="font-size:12px;color:var(--text2);">${x.note||'—'}</td>
      </tr>`).join('');
      return `<div class="d-card" style="border-color:rgba(201,168,76,0.25);">
        <div class="d-card-title" style="color:#059669;">📋 سجل دفعاتي</div>
        ${pays.length ? `
        <div class="d-table-wrap"><table class="d-table">
          <tr><th>التاريخ</th><th>المبلغ</th><th>ملاحظة</th></tr>
          ${payRows}
          <tr style="background:var(--cream2);font-weight:700;">
            <td style="text-align:right;padding-right:12px;">الإجمالي</td>
            <td style="color:#059669;">${fmt(clientPaid)}</td><td></td>
          </tr>
        </table></div>` : '<div style="text-align:center;padding:20px;color:var(--text3);font-size:13px;">لا توجد دفعات مسجلة بعد</div>'}
      </div>`;
    })() : ''}
    ${isAdmin ? (() => {
      // المطلوب من العميل — Admin only في آخر النظرة العامة
      const finishSupRate = parseFloat(p.meta?.finishSupRate ?? 0.20);
      const furnSupRate   = parseFloat(p.meta?.furnSupRate   ?? 0.10);
      let finishActiveCost2=0, furnActiveCost2=0, finishPendingCost2=0, furnPendingCost2=0;
      const finishPendingItems = [], furnPendingItems = [];
      finishArr.forEach((x,i)=>{const c=getItemTotalCost('finish',x,i),lt=getItemLineTotal('finish',x,i),pd=Number(x.paid)||0;if(pd>=c&&c>0)finishActiveCost2+=lt;else if(pd>0)finishActiveCost2+=lt;else{finishPendingCost2+=c;finishPendingItems.push({...x,cost:c});}});
      furnArr.forEach((x,i)=>{const c=getItemTotalCost('furn',x,i),lt=getItemLineTotal('furn',x,i),pd=Number(x.paid)||0;if(pd>=c&&c>0)furnActiveCost2+=lt;else if(pd>0)furnActiveCost2+=lt;else{furnPendingCost2+=c;furnPendingItems.push({...x,cost:c});}});
      const totalSupCur2 = finishActiveCost2*finishSupRate + furnActiveCost2*furnSupRate;
      const supCollected2 = supCollectedOf(p, totalSupCur2);
      const supRemaining2 = supRemainingOf(p, totalSupCur2);
      const scheduledDue2 = getScheduledPaymentDue(p);
        const clientDueTotal2 = finishPendingCost2 + furnPendingCost2 + supRemaining2 + (scheduledDue2.amount||0);
      const clientAvailableBalance2 = Math.max(clientBalance, 0);
      const clientDueAfterBalance2 = Math.max(clientDueTotal2 - clientAvailableBalance2, 0);
      const clientRemaining2 = clientDueAfterBalance2;
      const finishItemRows = finishPendingItems.map(x=>`
        <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0 4px 8px;border-bottom:1px dashed var(--cream3);">
          <span style="color:var(--text2);">↳ ${x.name||'—'}</span>
          <span style="font-weight:700;color:#dc2626;">${fmt(Number(x.cost)||0)}</span>
        </div>`).join('');
      const furnItemRows = furnPendingItems.map(x=>`
        <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0 4px 8px;border-bottom:1px dashed var(--cream3);">
          <span style="color:var(--text2);">↳ ${x.name||'—'}</span>
          <span style="font-weight:700;color:#dc2626;">${fmt(Number(x.cost)||0)}</span>
        </div>`).join('');
      return `
      <div class="d-card" style="border-color:rgba(220,38,38,0.35);background:rgba(220,38,38,0.03);">
        <div class="d-card-title" style="color:#dc2626;">📋 المطلوب من العميل</div>
        <div style="text-align:center;padding:14px 0 20px;">
          <div style="font-size:38px;font-weight:900;color:#dc2626;">${fmt(clientDueAfterBalance2)}</div>
          <div style="font-size:12px;color:var(--text3);margin-top:4px;">Total due from client after balance deduction</div>
        </div>
        <div class="stat-g" style="margin-bottom:16px;">
          <div class="s-card" style="background:rgba(5,150,105,0.08);">
            <div class="s-val" style="color:#059669;">${fmt(clientAvailableBalance2)}</div>
            <div class="s-lbl">الرصيد المخصوم من العميل</div>
          </div>
          <div class="s-card" style="background:rgba(220,38,38,0.06);">
            <div class="s-val" style="color:#dc2626;">${fmt(clientRemaining2)}</div>
            <div class="s-lbl">Client Remaining Balance</div>
          </div>
        </div>
        <div style="background:var(--cream2);border-radius:10px;padding:14px;margin-top:4px;">
          <div style="font-size:11px;font-weight:700;color:var(--text3);letter-spacing:1px;margin-bottom:12px;">⚙️ تفصيل المطلوب (Admin only)</div>

          <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;padding:8px 0;border-bottom:1px solid var(--cream3);">
            <span style="font-weight:700;color:var(--gold);">📐 نسبة الإشراف المتبقية</span>
            <span style="font-weight:900;color:#dc2626;">${fmt(supRemaining2)}</span>
          </div>
          <div style="font-size:11px;color:var(--text3);padding:4px 0 8px;border-bottom:1px solid var(--cream3);">
            إجمالي النسبة: ${fmt(totalSupCur2)} — المحصل: ${fmt(supCollected2)} — المتبقي: ${fmt(supRemaining2)}
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;padding:8px 0 4px;">
            <span style="font-weight:700;">🪟 تشطيبات معلقة</span>
            <span style="font-weight:900;color:#dc2626;">${fmt(finishPendingCost2)}</span>
          </div>
          ${finishItemRows || '<div style="font-size:12px;color:var(--text3);padding:4px 0 4px 8px;">لا توجد تشطيبات معلقة</div>'}

          <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;padding:8px 0 4px;border-top:1px solid var(--cream3);margin-top:6px;">
            <span style="font-weight:700;">🛋️ فرش معلق</span>
            <span style="font-weight:900;color:#dc2626;">${fmt(furnPendingCost2)}</span>
          </div>
          ${furnItemRows || '<div style="font-size:12px;color:var(--text3);padding:4px 0 4px 8px;">لا يوجد فرش معلق</div>'}

          <div style="display:flex;justify-content:space-between;font-size:13px;padding:10px 0 0;border-top:2px solid rgba(220,38,38,0.2);margin-top:8px;font-weight:700;color:var(--text2);">
            <span>الإجمالي قبل الخصم</span><span>${fmt(clientDueTotal2)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:13px;padding:6px 0;font-weight:700;color:#059669;">
            <span>خصم رصيد العميل</span><span>— ${fmt(clientAvailableBalance2)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:15px;padding:8px 0 0;border-top:2px solid rgba(220,38,38,0.2);font-weight:900;color:#dc2626;">
            <span>الإجمالي بعد الخصم</span><span>${fmt(clientDueAfterBalance2)}</span>
          </div>
        </div>
      </div>`;
    })() : ''}
  `;
}

function summaryTable(data, isAdmin, type) {
  data = Array.isArray(data) ? data : [];
  const headers = isAdmin ? '<th>البند</th><th>التكلفة</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th>' : '<th>البند</th><th>السعر</th><th>الحالة</th>';
  // للعميل: نعرض البنود المكتملة وقيد التنفيذ فقط
  const clientData = isAdmin ? data : data.filter((x,i) => {
    const cost = getItemTotalCost(type, x, data.indexOf(x)); const paid = Number(x.paid)||0;
    return (paid >= cost && cost > 0) || (paid > 0 && paid < cost);
  });
  let totalClientCost = 0;
  clientData.forEach(x => { totalClientCost += getItemLineTotal(type, x, data.indexOf(x)); });
  const profitRate = type === 'finish' ? 0.20 : 0.10;
  const supervisionAmt = totalClientCost * profitRate;
  const rows = clientData.map(x => {
    const rowOwn = getItemTotalCost(type, x, data.indexOf(x)), rowSv = getClientSupplyValue(x), rowCost = rowOwn + rowSv;
    const rem = rowOwn-(Number(x.paid)||0);
    const badge = rem<=0 ? '<span class="badge badge-done">مكتمل</span>' : x.paid>0 ? '<span class="badge badge-partial">جزئي</span>' : '<span class="badge badge-pending">معلق</span>';
    return isAdmin
      ? `<tr><td>${x.name}</td><td>${fmt(rowCost)}${rowSv?`<div style="font-size:10px;font-weight:700;color:var(--text3);">منها توريد عميل ${fmt(rowSv)}</div>`:''}</td><td>${fmt(x.paid)}</td><td style="color:${rem>0?'#dc2626':'#059669'}">${fmt(rem)}</td><td>${badge}</td></tr>`
      : `<tr><td>${x.name}</td><td style="color:var(--gold);font-weight:700;">${fmt(rowCost)}${rowSv?`<div style="font-size:10px;font-weight:700;color:var(--text3);">منها توريد عميل ${fmt(rowSv)}</div>`:''}</td><td>${badge}</td></tr>`;
  }).join('');
  const totalRow = !isAdmin && clientData.length ? `
    <tr style="background:var(--cream2);font-weight:700;"><td>إجمالي السعر</td><td style="color:var(--gold);">${fmt(totalClientCost)}</td><td>—</td></tr>
  ` : '';
  const noDataMsg = isAdmin ? '<tr><td colspan="5" style="color:var(--text3);padding:20px;text-align:center;">لا توجد بنود</td></tr>' : '<tr><td colspan="3" style="color:var(--text3);padding:20px;text-align:center;">لا توجد بنود منفذة بعد</td></tr>';
  return `<table class="d-table"><tr>${headers}</tr>${rows||noDataMsg}${totalRow}</table>`;
}

// ── ITEMS TAB ──

// --------------------------------------
// PAYMENTS LEDGER - دفعات البند
// كل دفعة سطر مستقل بتاريخها، والمدفوع = مجموع السطور.
// البند القديم اللي فيه paid بس من غير سطور بيتحول لسطر «رصيد سابق»
// أول مرة تتسجل عليه دفعة، فمفيش رقم قديم بيضيع.
// --------------------------------------
function _payId() { return 'pay' + Date.now() + Math.random().toString(36).slice(2,5); }
function _todayISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
function itemPayments(item) {
  return Array.isArray(item?.payments) ? item.payments : [];
}
function itemPaidTotal(item) {
  if(Array.isArray(item?.payments)) {
    return item.payments.reduce((sum,pay) => pay && pay.clientSupply ? sum : sum + (Number(pay.amount)||0), 0);
  }
  return Number(item?.paid)||0;
}
function _ensurePayments(item) {
  if(Array.isArray(item.payments)) return item.payments;
  item.payments = [];
  const legacy = Number(item.paid)||0;
  if(legacy > 0) item.payments.push({id:_payId(), amount:legacy, date:'', note:'رصيد سابق'});
  return item.payments;
}
function _paySync(item) {
  item.paid = itemPaidTotal(item);
  return item.paid;
}
function _payAdjust(item, delta, note) {
  delta = Number(delta)||0;
  if(!delta) return;
  _ensurePayments(item);
  if(delta > 0) {
    item.payments.push({id:_payId(), amount:delta, date:_todayISO(), note:note||''});
  } else {
    let left = -delta;
    for(let i = item.payments.length - 1; i >= 0 && left > 0.0001; i--) {
      const amt = Number(item.payments[i].amount)||0;
      if(amt <= left + 0.0001) { left -= amt; item.payments.splice(i,1); }
      else { item.payments[i].amount = amt - left; left = 0; }
    }
  }
  _paySync(item);
}
// تسجيل دفعة جديدة: بيكتب المبلغ اللي دفعه دلوقتي بس، والإجمالي بيتجمع لوحده
window.addItemPayment = async (type, id, rawAmount, opts) => {
  const item = (currentProjectData[type]||[]).find(x => x.id === id);
  if(!item) return;
  const amount = Number(rawAmount);
  if(!(amount > 0)) { toast('اكتب المبلغ اللي دفعته','error'); return; }
  opts = opts || {};
  if(opts.clientSupply) {
    _ensurePayments(item).push({id:_payId(), amount, date:_todayISO(), note:'', name:String(opts.name||'').trim(), kind:(opts.kind==='labor'||opts.kind==='misc')?opts.kind:'material', clientSupply:true});
    _paySync(item);
  } else {
    _payAdjust(item, amount, '');
    { const last = item.payments[item.payments.length-1]; if(last) { if(opts.name) last.name = String(opts.name).trim(); last.kind = (opts.kind==='labor'||opts.kind==='misc')?opts.kind:'material'; } }
  }
  await saveCurrentProject();
  renderItemsTab(document.getElementById('dashBody'), type);
  toast(opts.clientSupply ? '✓ تم تسجيل توريد عميل ' + fmt(amount) : '✓ تم تسجيل ' + fmt(amount) + ' — إجمالي المدفوع ' + fmt(itemPaidTotal(item)), 'success');
};
// سجل الدفعات: تعديل أو حذف أي دفعة، والإجمالي بيتحسب تاني
window.addItemPaymentUI = function(type, id) {
  const g = k => document.getElementById(k + '-' + id);
  return window.addItemPayment(type, id, g('paynew').value, {name: g('paynm')?.value, kind: g('paykind')?.value, clientSupply: !!g('paycs')?.checked});
};
window.openItemPaymentsModal = function(type, id) {
  const item = (currentProjectData[type]||[]).find(x => x.id === id);
  if(!item) return;
  document.getElementById('itemPaymentsModal')?.remove();
  const pays = JSON.parse(JSON.stringify(_ensurePayments(item)));

  const overlay = document.createElement('div');
  overlay.id = 'itemPaymentsModal';
  overlay.className = 'details-modal-overlay open';

  function total() { return pays.reduce((sum,pay)=>pay.clientSupply ? sum : sum + (Number(pay.amount)||0), 0); }

  function renderModal() {
    const rows = pays.map((pay,i) => `
      <div class="details-row" data-idx="${i}">
        <input type="date" value="${pay.date||''}"
          oninput="window._payUpdate(${i},'date',this.value)">
        ${pay.name||pay.clientSupply ? `<span style="font-size:11px;font-weight:700;color:${pay.clientSupply?'var(--gold)':'var(--text3)'};white-space:nowrap;">${pay.clientSupply?'🤝 ':''}${(pay.name||'').replace(/</g,'&lt;')}</span>` : ''}
        <input type="number" value="${pay.amount||0}"
          oninput="window._payUpdate(${i},'amount',this.value)">
        <button class="details-row-del" onclick="window._payDel(${i})">✕</button>
      </div>`).join('');

    overlay.innerHTML = `
      <div class="details-modal">
        <div class="details-modal-header">
          <div class="details-modal-title">💳 دفعات البند: ${item.name||'—'}</div>
          <button class="details-modal-close" onclick="document.getElementById('itemPaymentsModal').remove()">✕</button>
        </div>

        <div class="details-section-label" style="color:#059669;">الدفعات المسجلة</div>
        <div style="display:grid;grid-template-columns:1fr 100px 36px;gap:8px;margin-bottom:4px;">
          <div style="font-size:11px;color:var(--text3);font-weight:700;padding:0 4px;">التاريخ</div>
          <div style="font-size:11px;color:var(--text3);font-weight:700;text-align:center;">المبلغ (ج)</div>
          <div></div>
        </div>
        <div id="payRows">${rows || '<div style="font-size:12px;color:var(--text3);padding:6px 4px;">لا توجد دفعات مسجلة</div>'}</div>

        <div class="details-section-label" style="color:#059669;margin-top:16px;">تسجيل دفعة جديدة</div>
        <div class="details-row">
          <input type="date" id="payNewDate" value="${_todayISO()}">
          <input type="number" id="payNewAmount" placeholder="المبلغ">
          <button class="details-row-del" style="background:rgba(5,150,105,0.1);border-color:rgba(5,150,105,0.25);color:#059669;" onclick="window._payAdd()">＋</button>
        </div>

        <div class="details-total-bar">
          <div class="details-total-row">
            <span>💰 إجمالي المدفوع</span>
            <span class="details-total-val" style="font-size:17px;">${total().toLocaleString('ar-EG-u-nu-latn')} ج</span>
          </div>
        </div>

        <button class="details-save-btn" onclick="window._paySave('${type}','${id}')">💾 حفظ الدفعات</button>
      </div>`;
  }

  window._payUpdate = function(i, key, val) {
    if(!pays[i]) return;
    pays[i][key] = key === 'amount' ? (Number(val)||0) : val;
    const bar = overlay.querySelector('.details-total-val');
    if(bar) bar.textContent = total().toLocaleString('ar-EG-u-nu-latn') + ' ج';
  };
  window._payDel = function(i) { pays.splice(i,1); renderModal(); };
  window._payAdd = function() {
    const amount = Number(overlay.querySelector('#payNewAmount')?.value);
    if(!(amount > 0)) { toast('اكتب مبلغ الدفعة','error'); return; }
    pays.push({id:_payId(), amount, date: overlay.querySelector('#payNewDate')?.value || _todayISO(), note:''});
    renderModal();
  };
  window._paySave = async function(type, id) {
    const item2 = (currentProjectData[type]||[]).find(x => x.id === id);
    if(!item2) return;
    item2.payments = pays.filter(pay => Number(pay.amount) > 0);
    _paySync(item2);
    await saveCurrentProject();
    document.getElementById('itemPaymentsModal')?.remove();
    renderItemsTab(document.getElementById('dashBody'), type);
    toast('✓ تم حفظ الدفعات — إجمالي المدفوع ' + fmt(itemPaidTotal(item2)), 'success');
  };

  overlay.addEventListener('click', e => { if(e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  renderModal();
};

function renderItemsTab(body, type) {
  const p = currentProjectData;
  const isAdmin = currentRole === 'admin';
  const isEngineer = currentRole === 'engineer';
  const data = p[type] || [];
  const label = type === 'finish' ? 'التشطيب' : 'الفرش';

  let tableHtml = '';
  if(isAdmin) {
    const profitRate = type === 'finish' ? 0.20 : 0.10;
    let totalMaterials = 0, totalLabor = 0, totalCostAll = 0, totalSupply = 0;
    data.forEach((x,i) => {
      const bd = getItemCostBreakdown(type, x, i);
      totalMaterials += bd.manual ? 0 : bd.materials;
      totalLabor     += bd.manual ? 0 : bd.labor;
      totalCostAll   += bd.lineTotal; totalSupply += bd.supply;
    });
    const profitAmt = totalCostAll * profitRate;
    const profitLabel = type==='finish' ? 'ربح 20%' : 'ربح 10%';

    const rows = data.map((x,i) => {
      const bd = getItemCostBreakdown(type, x, i);
      const paidTotal = itemPaidTotal(x);
      const rem = bd.total - paidTotal;
      const profit = bd.lineTotal * profitRate;
      const isManual = bd.manual;
      const modeColor = isManual ? '#7c3aed' : '#059669';
      const modeBg    = isManual ? 'rgba(124,58,237,0.1)' : 'rgba(5,150,105,0.1)';
      const modeBdr   = isManual ? 'rgba(124,58,237,0.3)' : 'rgba(5,150,105,0.3)';
      const modeLabel = isManual ? '📝 يدوي' : '🧮 حصر';

      // ── بناء محتوى الخامات ──
      const costInner = isManual
        ? `<input type="number" value="${Number(x.cost)||0}"
             oninput="updItem('${type}','${x.id}','cost',this.value)"
             onchange="renderItemsTab(document.getElementById('dashBody'),'${type}')"
             style="width:100%;">
           <div style="font-size:10px;margin-top:3px;color:#7c3aed;font-weight:700;">الطاقم لا يُضاف</div>
${bd.supply ? `<div style="font-size:10px;color:#b45309;font-weight:700;margin-top:3px;">🤝 توريد عميل ${fmt(bd.supply)}</div>` : ''}
           <div style="font-size:11px;color:var(--gold);font-weight:900;border-top:1px dashed var(--cream3);padding-top:2px;margin-top:2px;">=${fmt(bd.lineTotal)}</div>`
        : `<div style="font-size:10px;color:var(--text3);font-weight:700;margin-bottom:2px;">خامات</div>
           <input type="number" value="${Number(x.cost)||0}"
             oninput="updItem('${type}','${x.id}','cost',this.value)"
             onchange="renderItemsTab(document.getElementById('dashBody'),'${type}')"
             style="width:100%;">
           ${bd.labor ? `<div style="font-size:10px;color:#059669;font-weight:700;margin-top:3px;">+مصنعية ${fmt(bd.labor)}</div>` : ''}
${bd.supply ? `<div style="font-size:10px;color:#b45309;font-weight:700;margin-top:3px;">🤝 توريد عميل ${fmt(bd.supply)}</div>` : ''}
           <div style="font-size:11px;color:var(--gold);font-weight:900;border-top:1px dashed var(--cream3);padding-top:2px;margin-top:2px;">=${fmt(bd.lineTotal)}</div>`;

      return `
        <!-- ── كارد الموبايل (كولابسابل) ── -->
        <div class="item-card-mobile" id="icard-${x.id}" style="padding:0;overflow:hidden;">

          <!-- ── الصف المضغوط دايماً ظاهر ── -->
          <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;cursor:pointer;"
               onclick="toggleMobileCard('${x.id}')">
            <!-- سهم التوسيع -->
            <div id="icard-arrow-${x.id}" style="font-size:11px;color:var(--text3);transition:transform .25s;flex-shrink:0;">▼</div>
            <!-- اسم البند -->
            <div style="flex:1;min-width:0;">
              <div style="font-size:14px;font-weight:900;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${x.name||'بند جديد'}</div>
              ${x.contractor ? `<div style="font-size:11px;color:var(--text3);margin-top:1px;">${x.contractor}</div>` : ''}
            </div>
            <!-- التكلفة والمتبقي -->
            <div style="text-align:left;flex-shrink:0;" onclick="event.stopPropagation()">
              <div style="font-size:14px;font-weight:900;color:var(--gold);">${fmt(bd.lineTotal)}</div>
              <div style="font-size:10px;font-weight:700;color:${rem>0?'#dc2626':'#059669'};">${rem>0?'↓ '+fmt(rem):'✓ مكتمل'}</div>
            </div>
            <!-- زرار حذف سريع -->
            <button class="del-row" onclick="event.stopPropagation();delItem('${type}','${x.id}')" style="font-size:12px;padding:2px 8px;flex-shrink:0;">🗑</button>
          </div>

          <!-- ── المحتوى القابل للطي ── -->
          <div id="icard-body-${x.id}" style="display:none;padding:0 14px 14px;border-top:1px solid var(--cream2);">
            <!-- اسم البند قابل للتعديل -->
            <div style="padding-top:12px;margin-bottom:10px;">
              <div style="font-size:10px;color:var(--text3);margin-bottom:3px;">اسم البند</div>
              <input value="${x.name||''}"
                oninput="updItem('${type}','${x.id}','name',this.value)"
                style="font-size:14px;font-weight:700;width:100%;padding:7px 10px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;">
            </div>
            <!-- المقاول -->
            <div style="margin-bottom:10px;">
              <div style="font-size:10px;color:var(--text3);margin-bottom:3px;">المقاول</div>
              <input value="${x.contractor||''}" placeholder="اسم المقاول"
                oninput="updItem('${type}','${x.id}','contractor',this.value)"
                style="width:100%;padding:7px 10px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;">
            </div>
            <!-- الخامات والمدفوع -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
              <div style="background:var(--cream2);border-radius:8px;padding:8px 10px;">
                <div style="font-size:10px;color:var(--text3);margin-bottom:4px;">💰 الخامات / التكلفة</div>
                ${costInner}
              </div>
              <div style="background:var(--cream2);border-radius:8px;padding:8px 10px;">
                <div style="font-size:10px;color:var(--text3);margin-bottom:4px;">✅ المدفوع</div>
                <div style="font-size:14px;font-weight:900;color:#059669;">${fmt(paidTotal)}</div>
                <div style="display:flex;gap:4px;margin-top:6px;">
                  <input type="number" id="paynew-${x.id}" placeholder="دفعة جديدة" style="width:100%;font-size:12px;padding:4px 6px;">
                  <button onclick="addItemPaymentUI('${type}','${x.id}')"
                    style="font-size:11px;padding:4px 9px;border-radius:6px;cursor:pointer;font-family:Cairo;font-weight:700;white-space:nowrap;
                    background:rgba(5,150,105,0.1);color:#059669;border:1px solid rgba(5,150,105,0.3);">+ دفعة</button>
                </div>
                <div style="display:flex;gap:4px;margin-top:4px;">
                  <input type="text" id="paynm-${x.id}" placeholder="الاسم (سلك)" style="width:100%;font-size:12px;padding:4px 6px;min-width:0;">
                  <select id="paykind-${x.id}" style="font-size:12px;padding:4px 4px;"><option value="material">خامات</option><option value="labor">مصنعية</option><option value="misc">متفرقات</option></select>
                </div>
                <label style="display:flex;align-items:center;gap:6px;margin-top:5px;font-size:11.5px;font-weight:700;color:var(--text2);cursor:pointer;"><input type="checkbox" id="paycs-${x.id}" style="accent-color:var(--gold);"> 🤝 توريد العميل</label>
                ${itemPayments(x).length ? `<button onclick="openItemPaymentsModal('${type}','${x.id}')"
                  style="margin-top:6px;font-size:11px;padding:4px 9px;border-radius:6px;cursor:pointer;font-family:Cairo;font-weight:700;
                  background:#fff;color:var(--text2);border:1px solid var(--cream3);">📋 سجل الدفعات (${itemPayments(x).length})</button>` : ''}
              </div>
            </div>
            ${isAdmin ? supplierBoxHtml(type, x) + contractBoxHtml(type, x, i) : ''}
            <!-- الإجمالي والربح -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
              <div style="background:${rem>0?'rgba(220,38,38,0.06)':'rgba(5,150,105,0.06)'};border-radius:8px;padding:8px 10px;border:1px solid ${rem>0?'rgba(220,38,38,0.15)':'rgba(5,150,105,0.15)'};">
                <div style="font-size:10px;color:var(--text3);margin-bottom:2px;">الإجمالي</div>
                <div style="font-size:13px;font-weight:900;color:var(--gold);">${fmt(bd.lineTotal)}</div>
                ${bd.supply ? `<div style="font-size:10px;font-weight:700;color:#b45309;">🤝 توريد عميل ${fmt(bd.supply)}</div>` : ''}
                <div style="font-size:10px;font-weight:700;color:${rem>0?'#dc2626':'#059669'};">${rem>0?'↓ متبقي '+fmt(rem):'✓ مكتمل'}</div>
              </div>
              <div style="background:rgba(201,168,76,0.06);border-radius:8px;padding:8px 10px;border:1px solid rgba(201,168,76,0.15);">
                <div style="font-size:10px;color:var(--text3);margin-bottom:2px;">${profitLabel}</div>
                <div style="font-size:13px;font-weight:900;color:var(--gold);">${fmt(profit)}</div>
              </div>
            </div>
            <!-- التواريخ -->
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;">
              <div>
                <div style="font-size:10px;color:var(--text3);margin-bottom:3px;">📅 التعاقد</div>
                <input type="date" value="${x.contractDate||''}"
                  oninput="updItem('${type}','${x.id}','contractDate',this.value)"
                  style="width:100%;font-size:11px;padding:4px 6px;">
              </div>
              <div>
                <div style="font-size:10px;color:var(--text3);margin-bottom:3px;">📦 التسليم</div>
                <input type="date" value="${x.deliveryDate||''}"
                  oninput="updItem('${type}','${x.id}','deliveryDate',this.value)"
                  style="width:100%;font-size:11px;padding:4px 6px;">
              </div>
            </div>
            <!-- أزرار الوضع والتفاصيل -->
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button onclick="toggleItemCostMode('${type}','${x.id}')"
                style="font-size:11px;padding:6px 12px;border-radius:7px;cursor:pointer;font-family:Cairo;font-weight:700;
                background:${modeBg};color:${modeColor};border:1px solid ${modeBdr};">
                ${modeLabel}
              </button>
              <button class="item-details-btn" onclick="openItemDetailsModal('${type}','${x.id}')" style="font-size:11px;padding:6px 12px;">📋 تفاصيل البند</button>
            </div>
            ${(()=>{
              const subs = x.subDetails || [];
              if(!subs.length) return '';
              const matSubs = subs.filter(s=>s.subType==='material');
              const labSubs = subs.filter(s=>s.subType==='labor');
              const matTotal = matSubs.reduce((a,s)=>a+(Number(s.price)||0),0);
              const labTotal = labSubs.reduce((a,s)=>a+(Number(s.price)||0),0);
              return `<div style="margin-top:8px;background:rgba(201,168,76,0.06);border:1px solid rgba(201,168,76,0.2);border-radius:8px;padding:8px 10px;">
                <div style="font-size:10px;color:var(--gold);font-weight:700;margin-bottom:5px;">📋 التفاصيل (${subs.length} بند)</div>
                ${matSubs.length ? `<div style="font-size:10px;color:var(--text3);">خامات: <strong style="color:var(--text);">${fmt(matTotal)} ج</strong></div>` : ''}
                ${labSubs.length ? `<div style="font-size:10px;color:var(--text3);">مصنعيات: <strong style="color:#059669;">${fmt(labTotal)} ج</strong></div>` : ''}
                ${x.subDetailsApply ? `<div style="font-size:10px;color:var(--gold-dk);font-weight:700;margin-top:3px;">✓ مضاف للسعر</div>` : `<div style="font-size:10px;color:var(--text3);margin-top:3px;">— للعرض فقط</div>`}
              </div>`;
            })()}
          </div>
        </div>

        <!-- ── صف الجدول على الديسكتوب ── -->
        <tr class="item-row-desktop">
          <td>
            <input value="${x.name||''}" oninput="updItem('${type}','${x.id}','name',this.value)"
              style="min-width:80px;">
            <button onclick="toggleItemCostMode('${type}','${x.id}')"
              style="font-size:9px;padding:2px 7px;border-radius:4px;cursor:pointer;font-family:Cairo;font-weight:700;white-space:nowrap;margin-top:4px;display:block;
              background:${modeBg};color:${modeColor};border:1px solid ${modeBdr};">
              ${modeLabel}
            </button>
            <button class="item-details-btn" onclick="openItemDetailsModal('${type}','${x.id}')" style="margin-top:4px;display:block;">📋 تفاصيل</button>
          </td>
          <td><input value="${x.contractor||''}" placeholder="اسم المقاول" style="font-size:11px;"
            oninput="updItem('${type}','${x.id}','contractor',this.value)"></td>
          <td>${costInner}</td>
          <td>
            <div style="font-size:13px;font-weight:900;color:#059669;">${fmt(paidTotal)}</div>
            <button onclick="openItemPaymentsModal('${type}','${x.id}')"
              style="margin-top:4px;font-size:10px;padding:2px 7px;border-radius:4px;cursor:pointer;font-family:Cairo;font-weight:700;white-space:nowrap;
              background:#fff;color:var(--text2);border:1px solid var(--cream3);">💳 دفعات (${itemPayments(x).length})</button>
          </td>
          <td style="color:${rem>0?'#dc2626':'#059669'};font-size:13px;font-weight:700;">
            ${fmt(bd.lineTotal)}${bd.supply ? `<div style="font-size:10px;font-weight:700;color:#b45309;">🤝 توريد عميل ${fmt(bd.supply)}</div>` : ''}<br>
            <span style="font-size:11px;">${rem>0?'↓ '+fmt(rem):'✓'}</span>
          </td>
          <td style="color:var(--gold);font-size:12px;font-weight:700;">${fmt(profit)}</td>
          <td><input type="date" value="${x.contractDate||''}"
            oninput="updItem('${type}','${x.id}','contractDate',this.value)"
            style="font-size:11px;padding:4px 6px;"></td>
          <td><input type="date" value="${x.deliveryDate||''}"
            oninput="updItem('${type}','${x.id}','deliveryDate',this.value)"
            style="font-size:11px;padding:4px 6px;"></td>
          <td><button class="del-row" onclick="delItem('${type}','${x.id}')">🗑</button></td>
        </tr>
        ${isAdmin ? `<tr class="item-row-desktop"><td colspan="9" style="padding:6px 14px 12px;background:var(--cream2);">${supplierBoxHtml(type, x)}${contractBoxHtml(type, x, i)}</td></tr>` : ''}`;
    }).join('');

    const emptyMsg = `<tr class="item-row-desktop"><td colspan="9" style="color:var(--text3);padding:20px;">لا توجد بنود</td></tr>
                      <div class="item-card-mobile" style="color:var(--text3);padding:20px;text-align:center;">لا توجد بنود</div>`;

    tableHtml = `
      <div style="background:rgba(5,150,105,0.06);border:1px solid rgba(5,150,105,0.2);border-radius:10px;padding:10px 14px;margin-bottom:12px;font-size:12px;color:var(--text2);line-height:1.7;">
        <strong style="color:#059669;">🧮 حصر</strong> = خامات + مصنعية الطاقم &nbsp;|&nbsp;
        <strong style="color:#7c3aed;">📝 يدوي</strong> = الإجمالي المُدخل فقط
      </div>
      <!-- كاردات الموبايل -->
      <div class="items-cards-wrap">
        ${data.length ? '' : '<div style="color:var(--text3);padding:20px;text-align:center;">لا توجد بنود</div>'}
        ${rows}
      </div>
      <!-- جدول الديسكتوب -->
      <div class="d-table-wrap items-table-wrap">
        <table class="d-table">
          <tr><th>البند</th><th>المقاول</th><th>الخامات</th><th>المدفوع</th><th>الإجمالي</th><th>${profitLabel}</th><th>📅 التعاقد</th><th>📦 التسليم</th><th></th></tr>
          ${data.length ? rows : '<tr><td colspan="9" style="color:var(--text3);padding:20px;">لا توجد بنود</td></tr>'}
        </table>
      </div>
      <div style="background:linear-gradient(135deg,rgba(201,168,76,0.08),rgba(201,168,76,0.03));border:1px solid rgba(201,168,76,0.2);border-radius:10px;padding:14px 18px;margin-top:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div style="display:flex;gap:16px;flex-wrap:wrap;">
            <span style="font-size:12px;color:var(--text3);">خامات: <strong style="color:var(--text);">${fmt(totalMaterials)}</strong></span>
            <span style="font-size:12px;color:#059669;">+ مصنعية: <strong>${fmt(totalLabor)}</strong></span>
            ${totalSupply ? `<span style="font-size:12px;color:#b45309;">+ توريد عميل: <strong>${fmt(totalSupply)}</strong></span>` : ''}
            <span style="font-size:13px;font-weight:900;">= <strong style="color:var(--gold);">${fmt(totalCostAll)}</strong></span>
          </div>
          <span style="font-size:13px;font-weight:700;color:var(--gold);">ربح ${type==='finish'?'20':'10'}%: <strong>${fmt(profitAmt)}</strong></span>
        </div>
      </div>`;  } else if(isEngineer) {
    // للمهندس: يرى الكل بدون نسبة المكتب والأرباح
    let totalItemsCost = 0;
    data.forEach((x,i) => { totalItemsCost += getItemLineTotal(type, x, i); });
    const rows = data.map((x,i) => {
      const totalCost = getItemTotalCost(type, x, i);
      const rem = totalCost-(Number(x.paid)||0);
      const badge = rem<=0 ? '<span class="badge badge-done">مكتمل</span>' : x.paid>0 ? '<span class="badge badge-partial">جزئي</span>' : '<span class="badge badge-pending">معلق</span>';
      return `<tr>
        <td>${x.name||'—'}</td>
        <td style="color:var(--gold);font-weight:700;">${fmt(x.cost)}</td>
        <td style="color:#059669;font-weight:700;">${fmt(x.paid)}</td>
        <td style="color:${rem>0?'#dc2626':'#059669'};font-weight:700;">${fmt(rem)}</td>
        <td>${badge}</td>
        <td style="font-size:11px;color:var(--text3);">${x.contractDate||'—'}</td>
        <td style="font-size:11px;color:var(--text3);">${x.deliveryDate||'—'}</td>
      </tr>`;
    }).join('');
    tableHtml = `
      <div class="d-table-wrap"><table class="d-table"><tr><th>البند</th><th>التكلفة</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th><th>📅 التعاقد</th><th>📦 التسليم</th></tr>${rows||'<tr><td colspan="7" style="color:var(--text3);padding:20px;">لا توجد بنود</td></tr>'}</table></div>
      <div style="background:var(--cream2);border-radius:10px;padding:12px 18px;margin-top:12px;">
        <span style="font-size:13px;font-weight:700;color:var(--text2);">إجمالي التكاليف: <strong style="color:var(--text)">${fmt(totalItemsCost)}</strong></span>
      </div>`;
  } else {
    // للعميل: فقط البنود المكتملة وقيد التنفيذ
    const clientData = data.filter(x => {
      const cost = Number(x.cost)||0; const paid = Number(x.paid)||0;
      return (paid >= cost && cost > 0) || (paid > 0 && paid < cost);
    });
    let clientTotalCost = 0;
    clientData.forEach((x,i) => { clientTotalCost += getItemLineTotal(type, x, data.indexOf(x)); });
    const profitRate = type === 'finish' ? 0.20 : 0.10;
    const supervisionAmt = clientTotalCost * profitRate;
    const profitLabel = type === 'finish' ? 'نسبة إشراف وتنفيذ 20%' : 'نسبة إشراف وتنفيذ 10%';
    const rows = clientData.map(x => {
      const dataIdx = data.indexOf(x);
      const ownCost = getItemTotalCost(type, x, dataIdx), rowSv = getClientSupplyValue(x), totalCost = ownCost + rowSv;
      const rem = ownCost-(Number(x.paid)||0);
      const badge = rem<=0 ? '<span class="badge badge-done">مكتمل</span>' : x.paid>0 ? '<span class="badge badge-partial">جزئي</span>' : '<span class="badge badge-pending">معلق</span>';
      return `<tr><td>${x.name}</td><td style="color:var(--gold);font-weight:700;">${fmt(totalCost)}${rowSv?`<div style="font-size:10px;font-weight:700;color:var(--text3);">منها توريد عميل ${fmt(rowSv)}</div>`:''}</td><td>${badge}</td></tr>`;
    }).join('');
    tableHtml = `
      <table class="d-table"><tr><th>البند</th><th>السعر</th><th>الحالة</th></tr>${rows||'<tr><td colspan="3" style="color:var(--text3);padding:20px;">لا توجد بنود منفذة بعد</td></tr>'}
      ${clientData.length ? `
        <tr style="background:var(--cream2);font-weight:700;"><td>إجمالي السعر</td><td style="color:var(--gold);">${fmt(clientTotalCost)}</td><td>—</td></tr>
      ` : ''}
      </table>`;
  }

  body.innerHTML = `
    <div class="d-card">
      <div class="d-card-title">
        <span>بنود ${label}</span>
        ${isAdmin ? `<button class="btn-sm btn-sm-outline" onclick="addItem('${type}')">+ إضافة بند</button>` : ''}
      </div>
      ${tableHtml}
    </div>
  `;
}

// ── MOBILE CARD COLLAPSE / EXPAND ──
window.toggleMobileCard = function(id) {
  const body  = document.getElementById('icard-body-' + id);
  const arrow = document.getElementById('icard-arrow-' + id);
  if(!body) return;
  const isOpen = body.style.display !== 'none';
  body.style.display  = isOpen ? 'none' : 'block';
  if(arrow) arrow.style.transform = isOpen ? 'rotate(0deg)' : 'rotate(180deg)';
};

// ══════════════════════════════════════ — تفاصيل البند (خامات ومصنعيات)
// ══════════════════════════════════════
window.openItemDetailsModal = function(type, id) {
  const item = (currentProjectData[type]||[]).find(x => x.id === id);
  if(!item) return;

  // إزالة أي modal سابق
  document.getElementById('itemDetailsModal')?.remove();

  const subs = item.subDetails ? JSON.parse(JSON.stringify(item.subDetails)) : [];
  window._detailsSubs = subs;   // نفس النسخة اللي المودال بيعدّل فيها
  const applyToPrice = item.subDetailsApply !== false && item.subDetailsApply !== undefined ? item.subDetailsApply : false;

  const overlay = document.createElement('div');
  overlay.id = 'itemDetailsModal';
  overlay.className = 'details-modal-overlay open';

  function getMatTotal() {
    return subs.filter(s=>s.subType==='material').reduce((a,s)=>a+(Number(s.price)||0),0);
  }
  function getLabTotal() {
    return subs.filter(s=>s.subType==='labor').reduce((a,s)=>a+laborSubEff(s),0);
  }
  function getGrandTotal() { return getMatTotal() + getLabTotal(); }

  function renderModal() {
    const matSubs = subs.filter(s=>s.subType==='material');
    const labSubs = subs.filter(s=>s.subType==='labor');
    const currentApply = overlay.querySelector('#detailsApplyToggle')?.checked ?? applyToPrice;

    const matRows = subs.map((s,i) => s.subType !== 'material' ? '' : `
      <div class="details-row" data-idx="${i}">
        <input type="text" placeholder="اسم الخامة" value="${s.name||''}"
          oninput="window._detailsUpdateSub(${i},'name',this.value)"
          style="border-radius:8px 0 0 8px;">
        <input type="number" placeholder="السعر" value="${s.price||''}"
          oninput="window._detailsUpdateSub(${i},'price',this.value)">
        <button class="details-row-del" onclick="window._detailsDelSub(${i})">✕</button>
      </div>`).join('');

    const labRows = subs.map((s,i) => s.subType !== 'labor' ? '' : `
      <div class="details-row" data-idx="${i}">
        <input type="text" placeholder="اسم المصنعية" value="${s.name||''}"
          oninput="window._detailsUpdateSub(${i},'name',this.value)">
        <input type="number" placeholder="${laborSubPrice(s)===null ? LABOR_LOCATION_PROMPT : 'السعر'}" value="${laborSubPrice(s)===null ? '' : ((Math.round(laborSubPrice(s)*100)/100)||'')}"
          oninput="window._detailsUpdateLaborSub(${i},this.value)">
        <button class="details-row-del" onclick="window._detailsDelSub(${i})">✕</button>
      </div>`).join('');

    const matTotal = getMatTotal();
    const labTotal = getLabTotal();
    const grandTotal = matTotal + labTotal;
    const applyChecked = currentApply ? 'checked' : '';

    overlay.innerHTML = `
      <div class="details-modal">
        <div class="details-modal-header">
          <div class="details-modal-title">📋 تفاصيل البند: ${item.name||'—'}</div>
          <button class="details-modal-close" onclick="document.getElementById('itemDetailsModal').remove()">✕</button>
        </div>

        <!-- خامات -->
        <div class="details-section-label" style="color:#059669;">🧱 الخامات</div>
        <label style="display:flex;align-items:flex-start;gap:9px;margin:0 0 12px;padding:9px 11px;background:rgba(201,168,76,0.09);border:1px solid rgba(201,168,76,0.3);border-radius:9px;cursor:pointer;">
          <input type="checkbox" id="detailsClientSupply" ${item.clientSupply?'checked':''} style="width:17px;height:17px;margin-top:1px;accent-color:var(--gold);cursor:pointer;flex-shrink:0;">
          <span style="font-size:12.5px;font-weight:700;color:var(--text2);line-height:1.6;">🤝 توريد العميل — القيمة مش بتتخصم من رصيد العميل، وبتتحسب في النسبة زي ما هي</span>
        </label>
        <div style="display:grid;grid-template-columns:1fr 100px 36px;gap:8px;margin-bottom:4px;">
          <div style="font-size:11px;color:var(--text3);font-weight:700;padding:0 4px;">الاسم</div>
          <div style="font-size:11px;color:var(--text3);font-weight:700;text-align:center;">السعر (ج)</div>
          <div></div>
        </div>
        <div id="detailsMatRows">${matRows || '<div style="font-size:12px;color:var(--text3);padding:6px 4px;">لا توجد خامات بعد</div>'}</div>
        <button class="details-add-btn" onclick="window._detailsAddSub('material')">+ إضافة خامة</button>

        <!-- مصنعيات -->
        <div class="details-section-label" style="color:#7c3aed;margin-top:18px;">⚙️ المصنعيات</div>
        <div style="display:grid;grid-template-columns:1fr 100px 36px;gap:8px;margin-bottom:4px;">
          <div style="font-size:11px;color:var(--text3);font-weight:700;padding:0 4px;">الاسم</div>
          <div style="font-size:11px;color:var(--text3);font-weight:700;text-align:center;">السعر (ج)</div>
          <div></div>
        </div>
        <div id="detailsLabRows">${labRows || '<div style="font-size:12px;color:var(--text3);padding:6px 4px;">لا توجد مصنعيات بعد</div>'}</div>
        <button class="details-add-btn" onclick="window._detailsAddSub('labor')">+ إضافة مصنعية</button>

        <!-- المجموع -->
        <div class="details-total-bar">
          ${matTotal ? `<div class="details-total-row"><span>🧱 إجمالي الخامات</span><span class="details-total-val">${matTotal.toLocaleString('ar-EG-u-nu-latn')} ج</span></div>` : ''}
          ${labTotal ? `<div class="details-total-row"><span>⚙️ إجمالي المصنعيات</span><span class="details-total-val" style="color:#7c3aed;">${labTotal.toLocaleString('ar-EG-u-nu-latn')} ج</span></div>` : ''}
          <div class="details-total-row">
            <span>💰 الإجمالي الكلي</span>
            <span class="details-total-val" style="font-size:17px;">${grandTotal.toLocaleString('ar-EG-u-nu-latn')} ج</span>
          </div>
        </div>

        <!-- خيار إظهار في السعر -->
        <div class="details-apply-row">
          <div>
            <div class="details-apply-label">إضافة المجموع لسعر البند</div>
            <div style="font-size:11px;color:var(--text3);margin-top:2px;">إيقاف = للعرض فقط بدون تأثير على السعر</div>
          </div>
          <label class="details-toggle">
            <input type="checkbox" class="details-toggle-input" id="detailsApplyToggle" ${applyChecked}>
          </label>
        </div>

        <button class="details-save-btn" onclick="window._detailsSave('${type}','${id}')">💾 حفظ التفاصيل</button>
      </div>`;
  }

  // دوال التعديل
  window._detailsUpdateSub = function(idx, key, val) {
    if(subs[idx]) subs[idx][key] = key === 'price' ? (Number(val)||0) : val;
    // تحديث الإجماليات فقط بدون إعادة رسم كامل
    _detailsRefreshTotals();
  };
  window._detailsAddSub = function(subType) {
    subs.push({subType, name:'', price:0});
    renderModal();
  };
  window._detailsDelSub = function(idx) {
    subs.splice(idx,1);
    renderModal();
  };
  window._detailsRefreshTotals = function() {
    const matTotal = getMatTotal();
    const labTotal = getLabTotal();
    const grandTotal = matTotal + labTotal;
    const bar = overlay.querySelector('.details-total-bar');
    if(bar) bar.innerHTML = `
      ${matTotal ? `<div class="details-total-row"><span>🧱 إجمالي الخامات</span><span class="details-total-val">${matTotal.toLocaleString('ar-EG-u-nu-latn')} ج</span></div>` : ''}
      ${labTotal ? `<div class="details-total-row"><span>⚙️ إجمالي المصنعيات</span><span class="details-total-val" style="color:#7c3aed;">${labTotal.toLocaleString('ar-EG-u-nu-latn')} ج</span></div>` : ''}
      <div class="details-total-row">
        <span>💰 الإجمالي الكلي</span>
        <span class="details-total-val" style="font-size:17px;">${grandTotal.toLocaleString('ar-EG-u-nu-latn')} ج</span>
      </div>`;
  };
  window._detailsSave = async function(type, id) {
    const apply = overlay.querySelector('#detailsApplyToggle')?.checked || false;
    const item2 = (currentProjectData[type]||[]).find(x=>x.id===id);
    if(!item2) return;
    item2.subDetails = subs;
    item2.subDetailsApply = apply;
    item2.clientSupply = !!(overlay.querySelector('#detailsClientSupply')?.checked);
    // لو مفعّل: نحدّث سعر البند بالإجمالي الكلي
    if(apply && subs.length > 0) {
      const grandTotal = getGrandTotal();
      item2.cost = grandTotal;
    }
    await saveCurrentProject();
    document.getElementById('itemDetailsModal')?.remove();
    renderItemsTab(document.getElementById('dashBody'), type);
    toast(apply ? '✓ تم الحفظ والتطبيق على سعر البند' : '✓ تم الحفظ — التفاصيل للعرض فقط', 'success');
  };

  // إغلاق عند النقر خارج
  overlay.addEventListener('click', e => { if(e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  renderModal();
};

window.updItem = (type, id, key, val) => {
  const item = (currentProjectData[type]||[]).find(x => x.id === id);
  if(!item) return;
  const strKeys = ['name','contractor','costMode','contractDate','deliveryDate'];
  item[key] = strKeys.includes(key) ? val : Number(val);
  saveCurrentProject();
};

window.delItem = async (type, id) => {
  // فك ربط أي مقاول في الطاقم
  const item = (currentProjectData[type]||[]).find(x => x.id === id);
  if(item) {
    (currentProjectData.crew||[]).forEach(c => {
      if(c.linkedItemId === id || c.linkedItemName === item.name) {
        c.linkedItemId = null; c.linkedItemName = '';
      }
    });
  }
  currentProjectData[type] = (currentProjectData[type]||[]).filter(x => x.id !== id);
  await saveCurrentProject();
  renderItemsTab(document.getElementById('dashBody'), type);
  toast('تم الحذف');
};

window.addItem = async (type) => {
  const arr = currentProjectData[type] || [];
  const newId = 'i' + Date.now();
  // يدوي افتراضياً عند الإضافة اليدوية
  arr.push({id:newId, name:'بند جديد', cost:0, paid:0, costMode:'manual'});
  currentProjectData[type] = arr;
  await saveCurrentProject();
  renderItemsTab(document.getElementById('dashBody'), type);
};

// تبديل وضع تكلفة البند: hasrat ↔ manual
window.toggleItemCostMode = async (type, id) => {
  const item = (currentProjectData[type]||[]).find(x => x.id === id);
  if(!item) return;
  const wasManual = item.costMode === 'manual';
  item.costMode = wasManual ? 'hasrat' : 'manual';
  await saveCurrentProject();
  renderItemsTab(document.getElementById('dashBody'), type);
  toast(wasManual
    ? '🧮 وضع الحصر — الخامات + مصنعية الطاقم'
    : '📝 وضع يدوي — التكلفة المُدخلة هي الإجمالي');
};

// ── SPACES TAB ──


// ══════════════════════════════════════
// ══════════════════════════════════════
// AUTOFILL — نقل البنود وأسعارها وإنشاء مقاولين
// ══════════════════════════════════════
window.autofillItemsFromHasrat = async function() {
  const p = currentProjectData;
  if(!p) return;

  // ══════════════════════════════════════════════════════
  // القاعدة:
  //   خامات كل بند  → p.finish[x].cost  (costMode='hasrat')
  //   مصنعية المقاول → p.crew[c].labor   (مرتبط بالبند باسمه)
  //   getItemTotalCost = cost + labor  (بدون ازدواج)
  // ══════════════════════════════════════════════════════

  const sp = (typeof getHasratSpecs === 'function') ? getHasratSpecs() : {};
  const spaces = spacesInOrder(p.spaces || []);
  const totalFloor = spaces.reduce((s,sp2) => s + ((sp2.length||0)/100*(sp2.width||0)/100), 0);
  const totalWall  = totalFloor * 3.5;
  const paintArea  = totalWall;
  const ceilingArea = totalFloor;
  const wetSpaces  = spaces.filter(s => s.type==='bathroom'||s.type==='kitchen').length || 1;
  const acSpaces   = spaces.filter(s => s.type==='room'||s.type==='reception').length || 2;

  // ── تعريف البنود: اسم / خامات / مصنعية / اسم المقاول ──
  const ITEMS = [
    {
      name:         'نقاشة',
      contractor:   'مقاول نقاشة',
      materials:    Math.round(paintTotal_cache || totalWall * 45 + totalFloor * 30),
      labor:        Math.round((paintArea + ceilingArea) * (sp.laborPaintPerM2 || 95)),
    },
    {
      name:         'محارة وجبس',
      contractor:   'مقاول محارة',
      materials:    Math.round(plasterTotal_cache || totalWall * 35),
      labor:        Math.round(totalWall * (sp.laborPlasterPerM2 || 65)),
    },
    {
      name:         'سيراميك وبورسلين',
      contractor:   'مقاول سيراميك',
      materials:    Math.round(ceramicMat_cache || totalFloor * (sp.priceCeramic60x60 || 260)),
      labor:        Math.round(totalFloor * (sp.laborCeramic60x60 || sp.laborCeramicPerM2 || 110)),
    },
    {
      name:         'كهرباء',
      contractor:   'مقاول كهرباء',
      materials:    Math.round(elecMat_cache || totalFloor * 150),
      labor:        Math.round(sp.laborElectricalPerApartment || 8000),
    },
    {
      name:         'سباكة',
      contractor:   'مقاول سباكة',
      materials:    Math.round(plumbMat_cache || wetSpaces * 1500),
      labor:        Math.round(wetSpaces * (sp.laborPlumberPerWetSpace || 4000)),
    },
    {
      name:         'نجارة أبواب',
      contractor:   'مقاول نجارة',
      materials:    0,
      labor:        Math.round(spaces.length * 2500),
    },
    {
      name:         'ألومنيوم وزجاج',
      contractor:   'مقاول ألومنيوم',
      materials:    Math.round(totalFloor * 80),
      labor:        Math.round(totalFloor * 40),
    },
    {
      name:         'تكييف',
      contractor:   'مقاول تكييف',
      materials:    0,
      labor:        Math.round(acSpaces * (sp.laborACDrainPerUnit || 1500) + acSpaces * 500),
    },
    {
      name:         'مطبخ',
      contractor:   'مقاول مطبخ',
      materials:    Math.round(totalFloor * 200),
      labor:        Math.round(totalFloor * 100),
    },
    {
      name:         'رخام',
      contractor:   'مقاول رخام',
      materials:    Math.round(totalFloor * 0.15 * (sp.priceMarbleEgyptianM || 1500)),
      labor:        Math.round(totalFloor * 0.15 * 200),
    },
  ];

  // ── 1. إضافة / تحديث البنود (خامات فقط) ──
  if(!p.finish) p.finish = [];
  let addedItems = 0, updatedItems = 0;

  ITEMS.forEach(def => {
    const existing = p.finish.find(x => x.name === def.name);
    if(!existing) {
      p.finish.push({
        id:           'af_' + Date.now() + '_' + Math.random().toString(36).slice(2,6),
        name:         def.name,
        cost:         def.materials,   // خامات فقط
        costMode:     'hasrat',        // المصنعية من الطاقم
        paid:         0,
        contractor:   def.contractor,
        contractDate: '',
        deliveryDate: ''
      });
      addedItems++;
    } else {
      // حدّث الخامات بس لو البند بوضع حصر
      if(existing.costMode !== 'manual') {
        existing.cost     = def.materials;
        existing.costMode = 'hasrat';
        updatedItems++;
      }
    }
  });

  // ── 2. إضافة / تحديث الطاقم (مصنعية فقط) ──
  if(!p.crew) p.crew = [];
  let addedCrew = 0, updatedCrew = 0;

  ITEMS.forEach((def, idx) => {
    const finishItem = p.finish.find(x => x.name === def.name);
    const existingCrew = p.crew.find(c => c.contractorName === def.contractor || c.linkedItemName === def.name);

    if(!existingCrew) {
      p.crew.push({
        contractorName: def.contractor,
        item:           def.name,
        workType:       'finish',
        linkedItemId:   finishItem?.id || null,
        linkedItemName: def.name,
        labor:          def.labor,     // مصنعية فقط
        payments:       [],
        contractDate:   '',
        deliveryDate:   '',
        createdAt:      Date.now() + idx
      });
      addedCrew++;
    } else {
      // حدّث المصنعية وتأكد من الربط — من غير ما نلمس سطر كتبه المكتب بإيده
      if (existingCrew.laborManual !== true) existingCrew.labor = def.labor;
      existingCrew.linkedItemId   = finishItem?.id || existingCrew.linkedItemId;
      existingCrew.linkedItemName = def.name;
      existingCrew.workType       = 'finish';
      updatedCrew++;
    }
  });

  await saveCurrentProject();

  toast(
    `✅ الحصر مُعتمد — بنود: ${addedItems} جديد / ${updatedItems} محدّث | طاقم: ${addedCrew} جديد / ${updatedCrew} محدّث\n` +
    `• البنود = خامات فقط  •  الطاقم = مصنعية فقط  •  الإجمالي = الاثنان معاً`,
    'success'
  );
  switchTab('finish');
};

// متغيرات cache لنتائج الحصر — تُملأ من runHasrat
let paintTotal_cache   = 0;
let plasterTotal_cache = 0;
let ceramicMat_cache   = 0;
let elecMat_cache      = 0;
let plumbMat_cache     = 0;

// ══════════════════════════════════════════════════════════
// applyHasratToProject — يستقبل أرقاماً حقيقية من runHasrat
// خامات → p.finish[x].cost   |   مصنعية → p.crew[c].labor
// ══════════════════════════════════════════════════════════
window.applyHasratToProject = async function(
  matPaint, matPlaster, matCeramic, matElec, matPlumb,
  labPaint, labPlaster, labCeramic, labElec, labPlumb
) {
  const p = currentProjectData;
  if(!p) return;

  // جدول البنود: اسم — خامات — مقاول — مصنعية
  const DEFS = [
    { name:'نقاشة',            contractor:'مقاول نقاشة',    mat: matPaint,   lab: labPaint   },
    { name:'محارة وجبس',       contractor:'مقاول محارة',     mat: matPlaster, lab: labPlaster },
    { name:'سيراميك وبورسلين', contractor:'مقاول سيراميك',   mat: matCeramic, lab: labCeramic },
    { name:'كهرباء',            contractor:'مقاول كهرباء',    mat: matElec,    lab: labElec    },
    { name:'سباكة',             contractor:'مقاول سباكة',     mat: matPlumb,   lab: labPlumb   },
    // بنود بدون حصر مباشر — تُضاف بصفر وتُعدَّل يدوياً
    { name:'نجارة أبواب',      contractor:'مقاول نجارة',     mat: 0, lab: 0 },
    { name:'ألومنيوم وزجاج',   contractor:'مقاول ألومنيوم',  mat: 0, lab: 0 },
    { name:'تكييف',             contractor:'مقاول تكييف',     mat: 0, lab: 0 },
    { name:'مطبخ',              contractor:'مقاول مطبخ',      mat: 0, lab: 0 },
    { name:'رخام',              contractor:'مقاول رخام',      mat: 0, lab: 0 },
  ];

  if(!p.finish) p.finish = [];
  if(!p.crew)   p.crew   = [];

  let statsItems = {added:0, updated:0};
  let statsCrew  = {added:0, updated:0};

  DEFS.forEach((def, idx) => {
    // ── البند (خامات) ──
    let finishItem = p.finish.find(x => x.name === def.name);
    if(!finishItem) {
      finishItem = {
        id:           'hs_' + Date.now() + '_' + Math.random().toString(36).slice(2,5),
        name:         def.name,
        cost:         Math.round(def.mat),
        costMode:     'hasrat',
        paid:         0,
        contractor:   def.contractor,
        contractDate: '',
        deliveryDate: ''
      };
      p.finish.push(finishItem);
      statsItems.added++;
    } else if(finishItem.costMode !== 'manual') {
      finishItem.cost     = Math.round(def.mat);
      finishItem.costMode = 'hasrat';
      statsItems.updated++;
    }

    // ── الطاقم (مصنعية) ──
    let crewMember = p.crew.find(c =>
      c.contractorName === def.contractor || c.linkedItemName === def.name
    );
    if(!crewMember) {
      p.crew.push({
        contractorName: def.contractor,
        item:           def.name,
        workType:       'finish',
        linkedItemId:   finishItem.id,
        linkedItemName: def.name,
        labor:          Math.round(def.lab),
        payments:       [],
        contractDate:   '',
        deliveryDate:   '',
        createdAt:      Date.now() + idx
      });
      statsCrew.added++;
    } else {
      if (crewMember.laborManual !== true) crewMember.labor = Math.round(def.lab);
      crewMember.linkedItemId   = finishItem.id;
      crewMember.linkedItemName = def.name;
      crewMember.workType       = 'finish';
      statsCrew.updated++;
    }
  });

  await saveCurrentProject();

  toast(
    `✅ تم اعتماد الحصر!
` +
    `📦 بنود: ${statsItems.added} جديد، ${statsItems.updated} محدَّث | ` +
    `👷 طاقم: ${statsCrew.added} جديد، ${statsCrew.updated} محدَّث
` +
    `البنود = خامات فقط — الطاقم = مصنعية فقط — الإجمالي = الجمع تلقائياً`,
    'success'
  );
  switchTab('finish');
};

// ══════════════════════════════════════
// INVOICES TAB — فواتير البنود مع صور
// ══════════════════════════════════════
function renderInvoicesTab(body) {
  const p = currentProjectData;
  const isAdmin = currentRole === 'admin';
  const allItems = [
    ...(p.finish||[]).map(x=>({...x, _type:'finish', _typeLabel:'تشطيبات'})),
    ...(p.furn||[]).map(x=>({...x, _type:'furn', _typeLabel:'فرش'}))
  ];

  if(!allItems.length) {
    body.innerHTML = `<div class="d-card"><div class="hasrat-empty"><div class="hasrat-empty-icon">🧾</div><div>لا توجد بنود حتى الآن</div><div style="font-size:12px;color:var(--text3);margin-top:8px;">أضف بنود في تاب التشطيبات أو الفرش أولاً</div></div></div>`;
    return;
  }

  // Group by type
  const finishItems = allItems.filter(x=>x._type==='finish');
  const furnItems   = allItems.filter(x=>x._type==='furn');

  function renderGroup(items, groupLabel) {
    if(!items.length) return '';
    return `
    <div class="d-card" style="margin-bottom:16px;">
      <div class="d-card-title">
        <span>${groupLabel}</span>
        <span style="font-size:11px;color:var(--text3);font-weight:400;">${items.length} بند</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        ${items.map(item => renderInvoiceItem(item, isAdmin)).join('')}
      </div>
    </div>`;
  }

  body.innerHTML = `
    <div style="margin-bottom:12px;font-size:13px;color:var(--text2);">
      ارفع صور الفواتير لكل بند — يمكن رفع أكثر من صورة لكل بند.
    </div>
    ${renderGroup(finishItems, '🪟 فواتير التشطيبات')}
    ${renderGroup(furnItems, '🛋️ فواتير الفرش')}
  `;
}

function renderInvoiceItem(item, isAdmin) {
  const invoices = item.invoices || [];
  const cost = item.cost || 0;
  const paid = item.paid || 0;
  const rem = cost - paid;
  const statusColor = rem <= 0 ? '#059669' : paid > 0 ? '#d97706' : '#dc2626';
  const statusLabel = rem <= 0 ? 'مكتمل' : paid > 0 ? 'جزئي' : 'معلق';

  const imgsHtml = invoices.map((inv, ii) => `
    <div class="inv-img-wrap" style="position:relative;width:80px;height:80px;border-radius:8px;overflow:hidden;border:1px solid var(--cream3);flex-shrink:0;">
      <img src="${inv.url}" alt="صورة المشروع" style="width:100%;height:100%;object-fit:cover;cursor:pointer;" onclick="openLightbox('${inv.url}')" title="${inv.note||''}">
      ${isAdmin ? `<button onclick="deleteInvoiceImg('${item._type}','${item.id}',${ii})" style="position:absolute;top:3px;left:3px;background:rgba(220,38,38,0.85);border:none;color:#fff;border-radius:4px;font-size:10px;padding:2px 5px;cursor:pointer;">✕</button>` : ''}
    </div>`).join('');

  const uploadHtml = isAdmin ? `
    <label class="inv-upload-btn" style="width:80px;height:80px;border-radius:8px;border:1.5px dashed var(--cream3);display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;color:var(--text3);font-size:11px;font-weight:700;gap:3px;flex-shrink:0;transition:all .2s;" onmouseover="this.style.borderColor='var(--gold)';this.style.color='var(--gold)'" onmouseout="this.style.borderColor='var(--cream3)';this.style.color='var(--text3)'">
      <span style="font-size:20px;">+</span>
      <span>فاتورة</span>
      <input type="file" accept="image/*" multiple style="display:none;" onchange="uploadInvoiceImgs('${item._type}','${item.id}',this)">
    </label>` : '';

  const noteInput = isAdmin ? `
    <input type="text" placeholder="ملاحظة على الفاتورة (اختياري)" 
      id="inv-note-${item.id}"
      value="${item.invoiceNote||''}"
      oninput="updateInvoiceNote('${item._type}','${item.id}',this.value)"
      style="font-size:12px;padding:7px 10px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;color:var(--text);width:100%;margin-top:8px;">` : '';

  return `
  <div style="border:1px solid var(--cream2);border-radius:12px;padding:14px;transition:border-color .2s;" onmouseover="this.style.borderColor='rgba(201,168,76,0.35)'" onmouseout="this.style.borderColor='var(--cream2)'">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;gap:10px;flex-wrap:wrap;">
      <div style="display:flex;align-items:center;gap:10px;">
        <div style="font-size:14px;font-weight:700;color:var(--text);">${item.name || '—'}</div>
        <span style="font-size:11px;font-weight:700;color:${statusColor};background:${statusColor}18;padding:2px 9px;border-radius:20px;">${statusLabel}</span>
        ${item.contractor ? `<span style="font-size:11px;color:var(--text3);background:var(--cream2);padding:2px 8px;border-radius:20px;">${item.contractor}</span>` : ''}
      </div>
      <div style="font-size:12px;color:var(--text3);text-align:left;direction:ltr;display:flex;gap:12px;">
        <span>إجمالي: <strong style="color:var(--gold);">${cost.toLocaleString('ar-EG-u-nu-latn')} ج</strong></span>
        <span>مدفوع: <strong style="color:#059669;">${paid.toLocaleString('ar-EG-u-nu-latn')} ج</strong></span>
      </div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-start;">
      ${imgsHtml}
      ${uploadHtml}
    </div>
    ${noteInput}
    ${invoices.length === 0 && !isAdmin ? '<div style="font-size:12px;color:var(--text3);padding:8px 0;">لا توجد فواتير مرفوعة بعد</div>' : ''}
  </div>`;
}

window.uploadInvoiceImgs = async function(type, itemId, input) {
  const files = Array.from(input.files);
  if(!files.length) return;
  const item = (currentProjectData[type]||[]).find(x=>x.id===itemId);
  if(!item) return;
  if(!item.invoices) item.invoices = [];
  let uploaded = 0;
  for(const file of files) {
    try {
      const ext = file.name.split('.').pop();
      const path = `projects/${currentProjectId}/invoices/${itemId}_${Date.now()}.${ext}`;
      const storageRef = fb.ref(fb.storage, path);
      await fb.uploadBytes(storageRef, file);
      const url = await fb.getDownloadURL(storageRef);
      const note = document.getElementById(`inv-note-${itemId}`)?.value?.trim() || '';
      item.invoices.push({ url, note, uploadedAt: Date.now() });
      uploaded++;
    } catch(e) { toast('خطأ في رفع الصورة','error'); }
  }
  await saveCurrentProject();
  toast(`✅ تم رفع ${uploaded} فاتورة`, 'success');
  renderInvoicesTab(document.getElementById('dashBody'));
};

window.deleteInvoiceImg = async function(type, itemId, idx) {
  const item = (currentProjectData[type]||[]).find(x=>x.id===itemId);
  if(!item || !item.invoices) return;
  const inv = item.invoices[idx];
  if(inv?.url) {
    try {
      const ref = fb.ref(fb.storage, inv.url);
      await fb.deleteObject(ref);
    } catch(e) {}
  }
  item.invoices.splice(idx,1);
  await saveCurrentProject();
  renderInvoicesTab(document.getElementById('dashBody'));
  toast('تم حذف الفاتورة');
};

window.updateInvoiceNote = async function(type, itemId, val) {
  const item = (currentProjectData[type]||[]).find(x=>x.id===itemId);
  if(!item) return;
  item.invoiceNote = val;
  saveCurrentProject();
};

// APPROX CALC TAB — حسابات تقريبية من إجمالي المساحة
// ══════════════════════════════════════
const APPROX_AREA_RATIOS = {
  reception: 27,
  rooms: 35,
  kitchen: 8,
  bathrooms: 8,
  corridors: 12,
  balconies: 5,
  waste: 5
};

function _approxNum(id, def=0){
  const el = document.getElementById(id);
  if(!el) return def;
  const v = parseFloat(el.value);
  return Number.isFinite(v) ? v : def;
}

function _approxInt(id, def=0){
  const el = document.getElementById(id);
  if(!el || el.value === '') return def;
  const v = parseInt(el.value, 10);
  return Number.isFinite(v) ? v : def;
}

function getApproxSpecs(){
  const p = currentProjectData || {};
  const saved = p.approxSpecs || {};
  return {
    totalArea: saved.totalArea || '',
    roomCount: saved.roomCount || '',
    bathCount: saved.bathCount || '',
    kitchenCount: saved.kitchenCount || '',
    balconyCount: saved.balconyCount || '',
    corridorCount: saved.corridorCount || '',
    receptionCount: saved.receptionCount || 1
  };
}

function approxSpaceDims(areaM2, type){
  const safeArea = Math.max(Number(areaM2)||0, 0.01);
  let ratio = 1.25;
  if(type === 'reception') ratio = 1.45;
  if(type === 'kitchen') ratio = 1.35;
  if(type === 'bathroom') ratio = 1.55;
  if(type === 'corridor') ratio = 3.20;
  if(type === 'balcony') ratio = 2.20;
  const widthM = Math.max(Math.sqrt(safeArea / ratio), 0.8);
  const widthCm = Math.max(80, Math.round(widthM * 100 / 5) * 5);
  const lengthCm = Math.max(80, Math.round((safeArea / (widthCm/100)) * 100 / 5) * 5);
  return {length:lengthCm, width:widthCm};
}

function approxDefaultFloor(type){
  if(type === 'bathroom' || type === 'kitchen' || type === 'balcony') return 'ceramic60x60';
  return 'ceramic60x60';
}

function makeApproxSpace(id, name, type, areaM2, extra={}){
  const dims = approxSpaceDims(areaM2, type);
  return {
    id,
    name,
    type: type === 'corridor' ? 'reception' : type,
    approxOriginalType: type,
    approxAreaM2: Number((areaM2||0).toFixed(2)),
    length: dims.length,
    width: dims.width,
    floorTile: approxDefaultFloor(type),
    ...extra
  };
}

function buildApproxDistribution(specs){
  const total = Math.max(Number(specs.totalArea)||0, 0);
  if(!total) return {spaces:[], rows:[], totals:{}, message:'أدخل إجمالي مساحة الشقة أولاً'};

  const areas = {
    reception: total * APPROX_AREA_RATIOS.reception / 100,
    rooms: total * APPROX_AREA_RATIOS.rooms / 100,
    kitchen: total * APPROX_AREA_RATIOS.kitchen / 100,
    bathrooms: total * APPROX_AREA_RATIOS.bathrooms / 100,
    corridors: total * APPROX_AREA_RATIOS.corridors / 100,
    balconies: total * APPROX_AREA_RATIOS.balconies / 100,
    waste: total * APPROX_AREA_RATIOS.waste / 100
  };

  const roomCount = Number(specs.roomCount) > 0 ? Number(specs.roomCount) : Math.max(1, Math.round(areas.rooms / 13.5));
  const bathCount = Number(specs.bathCount) > 0 ? Number(specs.bathCount) : Math.min(4, Math.max(1, Math.round(areas.bathrooms / 4)));
  const kitchenCount = Number(specs.kitchenCount) > 0 ? Number(specs.kitchenCount) : 1;
  const balconyCount = Number(specs.balconyCount) > 0 ? Number(specs.balconyCount) : (areas.balconies >= 3 ? 1 : 0);
  const corridorCount = Number(specs.corridorCount) > 0 ? Number(specs.corridorCount) : 1;
  const receptionCount = Number(specs.receptionCount) > 0 ? Number(specs.receptionCount) : 1;

  const rows = [];
  const spaces = [];
  let idx = 1;
  const pushGroup = (type, label, count, totalArea, extraFactory) => {
    const c = Math.max(0, Math.round(count||0));
    const per = c ? totalArea / c : 0;
    rows.push({type, label, count:c, ratio:APPROX_AREA_RATIOS[type] || 0, totalArea, perArea:per});
    for(let i=1;i<=c;i++){
      const suffix = c > 1 ? ` ${i}` : '';
      const extra = typeof extraFactory === 'function' ? extraFactory(i) : {};
      spaces.push(makeApproxSpace('apx_' + Date.now() + '_' + (idx++), label + suffix, type, per, extra));
    }
  };

  pushGroup('reception', 'ريسبشن', receptionCount, areas.reception, () => ({floorTile:'ceramic60x60'}));
  pushGroup('rooms', 'غرفة نوم', roomCount, areas.rooms, () => ({type:'room', floorTile:'ceramic60x60'}));
  // Fix generated type for bedrooms because group key is rooms
  spaces.forEach(sp => { if(sp.approxOriginalType === 'rooms') { sp.type = 'room'; sp.approxOriginalType = 'room'; }});
  pushGroup('kitchen', 'مطبخ', kitchenCount, areas.kitchen, () => ({wallTile:'wall70x30', marbleLengthM:5, marbleType:'egyptian', kitchenSupplyMaterial:'goodwood', kitchenHoodType:'flat'}));
  pushGroup('bathroom', 'حمام', bathCount, areas.bathrooms, () => ({wallTile:'wall120x60', toiletType:'floor'}));
  pushGroup('corridor', 'طرقة', corridorCount, areas.corridors, () => ({floorTile:'ceramic60x60'}));
  pushGroup('balcony', 'بلكونة', balconyCount, areas.balconies, () => ({floorTile:'ceramic60x60'}));
  rows.push({type:'waste', label:'هالك/حوائط/فروق توزيع داخلية', count:0, ratio:APPROX_AREA_RATIOS.waste, totalArea:areas.waste, perArea:0});

  const distributedArea = spaces.reduce((sum, s)=>sum + (((s.length||0)/100) * ((s.width||0)/100)), 0);
  return {
    spaces,
    rows,
    totals:{total, distributedArea, roomCount, bathCount, kitchenCount, balconyCount, corridorCount, receptionCount, wasteArea:areas.waste}
  };
}

function renderApproxCalcTab(body){
  const saved = getApproxSpecs();
  const currentSpacesCount = (currentProjectData?.spaces || []).length;
  body.innerHTML = `
    <div class="d-card" style="background:linear-gradient(135deg,rgba(201,168,76,0.06),rgba(201,168,76,0.01));border-color:rgba(201,168,76,0.3);">
      <div class="d-card-title">📊 حسابات تقريبية من إجمالي مساحة الشقة</div>
      <div style="font-size:13px;color:var(--text2);line-height:1.9;margin-bottom:16px;">
        أدخل إجمالي مساحة الشقة، ولو عندك عدد غرف أو حمامات اكتبه. لو سيبت العدد فاضي الموقع هيقترح التوزيع ويعمل منه مسطحات ثم يشغّل الحصر والتسعير بنفس قواعد المشروع.
      </div>
      <div class="hasrat-specs-form">
        <div class="hs-group"><label>إجمالي مساحة الشقة م²</label><input type="number" id="apx_totalArea" min="1" step="0.5" value="${saved.totalArea}" placeholder="مثال: 120"></div>
        <div class="hs-group"><label>عدد غرف النوم — اختياري</label><input type="number" id="apx_roomCount" min="0" step="1" value="${saved.roomCount}" placeholder="لو فاضي: تلقائي"></div>
        <div class="hs-group"><label>عدد الحمامات — اختياري</label><input type="number" id="apx_bathCount" min="0" step="1" value="${saved.bathCount}" placeholder="لو فاضي: تلقائي"></div>
        <div class="hs-group"><label>عدد المطابخ</label><input type="number" id="apx_kitchenCount" min="0" step="1" value="${saved.kitchenCount}" placeholder="افتراضي 1"></div>
        <div class="hs-group"><label>عدد البلكونات — اختياري</label><input type="number" id="apx_balconyCount" min="0" step="1" value="${saved.balconyCount}" placeholder="لو فاضي: تلقائي"></div>
        <div class="hs-group"><label>عدد الطرقات — اختياري</label><input type="number" id="apx_corridorCount" min="0" step="1" value="${saved.corridorCount}" placeholder="افتراضي 1"></div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;">
        <button class="btn-sm btn-sm-outline" onclick="previewApproxCalc()">📐 احسب التوزيع</button>
        <button class="btn-sm btn-sm-gold" onclick="applyApproxCalcToProject()">✅ اعتماد المسطحات وتشغيل الحصر</button>
        <button class="btn-sm" style="background:linear-gradient(135deg,#2563eb,#1d4ed8);color:#fff;" onclick="autofillItemsFromHasrat()">⚡ Autofill البنود والمقاولين</button>
      </div>
      ${currentSpacesCount ? `<div style="margin-top:12px;font-size:12px;color:var(--text3);">المشروع الحالي فيه ${currentSpacesCount} فراغ. زر الاعتماد سيستبدلها بالتوزيع التقريبي الجديد.</div>` : ''}
    </div>
    <div class="d-card">
      <div class="d-card-title">📌 نسب التوزيع المعتمدة</div>
      <div class="d-table-wrap"><table class="d-table">
        <tr><th>البند</th><th>النسبة</th></tr>
        <tr><td>الريسبشن</td><td>27%</td></tr>
        <tr><td>غرف النوم</td><td>35%</td></tr>
        <tr><td>المطبخ</td><td>8%</td></tr>
        <tr><td>الحمامات</td><td>8%</td></tr>
        <tr><td>الطرقات</td><td>12%</td></tr>
        <tr><td>البلكونات</td><td>5%</td></tr>
        <tr><td>هالك/حوائط/فروق توزيع داخلية</td><td>5%</td></tr>
      </table></div>
    </div>
    <div id="approxPreview"></div>
  `;
  if(saved.totalArea) previewApproxCalc(false);
}

function readApproxForm(){
  return {
    totalArea: _approxNum('apx_totalArea', 0),
    roomCount: document.getElementById('apx_roomCount')?.value === '' ? '' : _approxInt('apx_roomCount', 0),
    bathCount: document.getElementById('apx_bathCount')?.value === '' ? '' : _approxInt('apx_bathCount', 0),
    kitchenCount: document.getElementById('apx_kitchenCount')?.value === '' ? '' : _approxInt('apx_kitchenCount', 0),
    balconyCount: document.getElementById('apx_balconyCount')?.value === '' ? '' : _approxInt('apx_balconyCount', 0),
    corridorCount: document.getElementById('apx_corridorCount')?.value === '' ? '' : _approxInt('apx_corridorCount', 0),
    receptionCount: 1
  };
}

window.previewApproxCalc = function(showToast=true){
  const specs = readApproxForm();
  if(!currentProjectData.approxSpecs) currentProjectData.approxSpecs = {};
  currentProjectData.approxSpecs = specs;
  saveCurrentProject();
  const result = buildApproxDistribution(specs);
  const box = document.getElementById('approxPreview');
  if(!box) return;
  if(!specs.totalArea){
    box.innerHTML = `<div class="hasrat-empty"><div class="hasrat-empty-icon">📐</div>أدخل إجمالي مساحة الشقة لعرض التوزيع التقريبي</div>`;
    return;
  }
  const rowsHtml = result.rows.map(r => `
    <tr>
      <td>${r.label}</td>
      <td>${r.ratio ? r.ratio + '%' : '—'}</td>
      <td>${r.count || '—'}</td>
      <td>${fmtN_h(r.totalArea)} م²</td>
      <td>${r.perArea ? fmtN_h(r.perArea) + ' م²' : '—'}</td>
    </tr>`).join('');
  const spacesHtml = result.spaces.map(sp => {
    const area = ((sp.length/100) * (sp.width/100));
    const typeLabels = {room:'غرفة', reception:'ريسبشن/طرقة', bathroom:'حمام', kitchen:'مطبخ', balcony:'بلكونة'};
    return `<tr><td>${sp.name}</td><td>${typeLabels[sp.type]||sp.type}</td><td>${sp.length} × ${sp.width} سم</td><td>${fmtN_h(area)} م²</td></tr>`;
  }).join('');
  box.innerHTML = `
    <div class="d-card" style="border-color:rgba(201,168,76,0.25);">
      <div class="d-card-title">✅ نتيجة التوزيع التقريبي</div>
      <div class="stat-g">
        <div class="s-card"><div class="s-val">${fmtN_h(result.totals.total)}</div><div class="s-lbl">إجمالي مساحة الشقة</div></div>
        <div class="s-card"><div class="s-val">${result.totals.roomCount}</div><div class="s-lbl">غرف نوم</div></div>
        <div class="s-card"><div class="s-val">${result.totals.bathCount}</div><div class="s-lbl">حمامات</div></div>
        <div class="s-card"><div class="s-val">${fmtN_h(result.totals.wasteArea)}</div><div class="s-lbl">هالك/حوائط وفروق</div></div>
      </div>
      <div class="d-table-wrap"><table class="d-table">
        <tr><th>البند</th><th>النسبة</th><th>العدد</th><th>إجمالي المساحة</th><th>متوسط الفراغ</th></tr>
        ${rowsHtml}
      </table></div>
    </div>
    <div class="d-card">
      <div class="d-card-title">📐 المسطحات التي سيتم اعتمادها للحصر</div>
      <div class="d-table-wrap"><table class="d-table">
        <tr><th>الفراغ</th><th>النوع</th><th>الأبعاد التقريبية</th><th>المساحة</th></tr>
        ${spacesHtml || '<tr><td colspan="4">لا توجد مسطحات</td></tr>'}
      </table></div>
      <div style="text-align:center;margin-top:16px;">
        <button class="btn-sm btn-sm-gold" onclick="applyApproxCalcToProject()">✅ اعتماد المسطحات وتشغيل الحصر والتسعير</button>
      </div>
    </div>`;
  if(showToast) toast('تم حساب التوزيع التقريبي', 'success');
};

window.applyApproxCalcToProject = async function(){
  const specs = readApproxForm();
  if(!specs.totalArea){ toast('أدخل إجمالي مساحة الشقة أولاً','error'); return; }
  const result = buildApproxDistribution(specs);
  if(!result.spaces.length){ toast('لا توجد مسطحات لاعتمادها','error'); return; }
  currentProjectData.approxSpecs = specs;
  currentProjectData.spaces = result.spaces;
  if(currentProjectData.height === undefined || currentProjectData.height === null) currentProjectData.height = 280;
  await saveCurrentProject();
  toast('تم اعتماد المسطحات التقريبية وتشغيل الحصر','success');
  switchTab('hasrat');
};

// ══════════════════════════════════════
// HASRAT TAB — حصر الخامات والكميات الكاملة
// ══════════════════════════════════════
let hasratSpecs = null; // stores saved specs locally in session

const HASRAT_SPEC_DEFAULTS = {
    // Paint specs
    defaultWallHeightCm: 280,
    INTERNAL_WASTE_PERCENT: 10,
    rateSealer: 0.14, packSealer: 9,
    thermalSealerAreaPerGallon: 70, gypboardCeilingAreaM2: 0,
    rateDayton: 1.35, packDayton: 15,
    rateAcrylicPutty: 0.45, packAcrylicPutty: 15,
    rate3030: 0.20, pack3030: 9,
    rate7070: 0.45, pack7070: 9,
    rateJotunPlastic: 0.45, packJotunPlastic: 9, jotunBucketCoverageM2: 110,
    stoneArea: 150,
    rateSandpaper: 0.07,
    oxideCoversBags: 5,
    premiumPuttyAreaPerBag: 120,
    rateCementPlaster: 7,
    rateSandPlaster: 0.022,
    // Ceramic specs — all work is Laser by default; do not show Laser as a separate option
    clipSpacingCm: 20,
    cetoxRate: 3.3, cetoxBagWeight: 50,
    jointWidthMm: 1.5, jointDepthMm: 7,
    groutDensity: 1.6, groutBagWeight: 5, groutType: 'cetofill',
    clipType: 'zak', clipWedgePrice: 0.5,
    priceCeramic60x60: 260, laborCeramic60x60: 90,
    priceCeramic60x120: 350, laborCeramic60x120: 110,
    pricePorcelainEg60x60: 380, laborPorcelain60x60: 110,
    // بورسلين مقاسات كبيرة — خامة مصري/مستورد + مصنعية 220
    pricePorcelain50x150EgM2: 500, pricePorcelain50x150ImpM2: 900,
    pricePorcelain60x180EgM2: 600, pricePorcelain60x180ImpM2: 1100,
    laborPorcelainLargeM2: 220,
    pricePorcelainEg60x120: 400, laborPorcelain60x120: 160,
    pricePorcelainImported60x120: 750,
    priceParquetCeramic20x120: 278, laborParquetCeramic: 150,
    laborWallCeramic70x30: 90, laborWallCeramic120x60: 150,
    priceWallCeramic70x30: 230,
    priceWallCeramic120x60: 370,
    pricePorcelainWallEg60x120: 400, pricePorcelainWallImported60x120: 750,
    // Electrical specs
    elecReceptionLamps: 4, elecReceptionHolders: 4,
    elecSpaceLamps: 2, elecSpaceHolders: 2,
    elecSwitchesPerSpace: 2, elecSocketsPerSpace: 2,
    elecFramesPerSpace: 2, elecACSwitchPerAC: 1,
    elecDataReception: 2, elecDataRoom: 1,
    elecJunctionBoxPerSpace: 1, elecCeilingBoxPerLamp: 1,
    elecLightWirePerLamp: 15, elecSocketWirePerSocket: 20,
    elecACWirePerPoint: 20, elecConduitPerPoint: 8,
    speakerWirePerSpeaker: 15,
    // Doors & Windows
    priceArmoredDoor: 0,
    priceInnerDoor: 8000,
    priceWindowPerM: 5500,
    // Labor
    laborPaintPerM2: 65, laborPlasterPerM2: 90, laborPlasterCeilingPerM2: 115,
    // كهرباء: مصنعية متدرجة بمساحة الشقة
    elecLaborTier120: 15000, elecLaborTier150: 20000, elecLaborTier200: 25000,
    // جبس بورد (توريد وتركيب)
    priceGypsumFlatWhiteM2: 360, priceGypsumFlatRedGreenM2: 410, priceGypsumLightHouseM: 260,
    // نقل المخلفات وأعمال النظافة
    cleaningTimes: 10, priceCleaningPerTime: 500,
    // عزل الحمامات: مجموعة سيكا 107 + مصنعية عزل للمتر
    priceSika107Set: 1200, laborInsulationPerM2: 250,
    // تركيب الاسبوت
    laborSpotInstall: 40,
    laborCeramicPerM2: 150, laborElectricalPerApartment: 10000,
    laborPlumberPerWetSpace: 4000, laborACDrainPerUnit: 500,
    // Prices
    priceTileFloorM2: 260, priceTileWallM2: 230,
    priceCetoxBag: 380, priceGroutBag: 290,
    adhesiveType: 'cetox',
    riserBaseM: 50, riserStepM: 15, priceRiserConduitM: 12, tashweenBaseEGP: 200, tashweenPerFloorEGP: 50,
    laborScreedM2: 120, screedThicknessCm: 5, screedCementKgM3: 350,
    screedSandM3PerM3: 0.45, screedAggM3PerM3: 0.45, screedAdibondLPerM2: 0.25,
    priceAggregateM3: 650, priceAdibondL: 185, priceFibreBag: 100,
    priceAdhesive_cetox: 420, priceAdhesive_cetox25: 161, priceAdhesive_p9: 535, priceAdhesive_p7: 425, priceAdhesive_sika250: 434,
    rateAdhesive_cetox: 3, rateAdhesive_cetox25: 3, rateAdhesive_p9: 4, rateAdhesive_p7: 3, rateAdhesive_sika250: 3.5,
    priceClipPack: 100, clipPackQty: 100,
    // Legacy aggregate estimates kept for backward compatibility only — detailed item pricing is used instead
    priceElectricalMaterials: 0, pricePlumbingMaterialsWetSpace: 0,
    priceACDrainMaterialsUnit: 0,
    rateScratchCement: 3.5, rateScratchSand: 0.006, priceCetofillCMB25: 290, priceCapaColor5: 456, priceTileGrout4: 196, priceClipZak100: 70, priceClipApt100: 75, priceClipRubi100: 504,
    priceSealer: 390, priceDayton: 315, priceAcrylicPutty: 420,
    price3030: 380, price7070: 1050, priceJotunPlastic: 3300,
    priceGrindingStone: 150, priceSandpaperMeter: 95,
    priceOxide: 15, pricePremiumPutty: 140,
    priceCementTon: 4200, priceSandM3: 250,
    transSealer:0,transDayton:0,transAcrylicPutty:0,trans3030:0,trans7070:0,
    transJotunPlastic:0,transGrindingStone:0,transSandpaper:0,transOxide:0,
    transPremiumPutty:0,transCement:0,transSand:0,
};

// ── نسخة أسعار الحصر ──
// زوّد HASRAT_PRICES_VERSION مع أي تغيير في الأسعار الافتراضية، وأضف مفاتيح الأسعار اللي اتغيرت
// في HASRAT_PRICE_MIGRATIONS تحت نفس الرقم، عشان الأرقام الجديدة تتحفظ لوحدها على الأجهزة اللي
// عندها أسعار قديمة محفوظة من غير ما المستخدم يدوس أي حاجة.
const HASRAT_PRICES_VERSION = 6;
const HASRAT_PRICE_MIGRATIONS = {
  2: ['pricePorcelainEg60x120','pricePorcelainImported60x120','pricePorcelainWallEg60x120','pricePorcelainWallImported60x120','priceBacksplashMarbleEgM2','priceBacksplashMarbleImportedM2'],
  3: ['priceCeramic60x60','priceCeramic60x120','pricePorcelainEg60x60','pricePorcelainLargeM2'],
  // v4: رجّع أسعار الخامات زي ما كانت، والأرقام اللي المستخدم أداها هي مصنعيات
  4: ['priceCeramic60x60','priceCeramic60x120','pricePorcelainEg60x60','pricePorcelain50x150EgM2','pricePorcelain50x150ImpM2','pricePorcelain60x180EgM2','pricePorcelain60x180ImpM2','laborCeramic60x60','laborCeramic60x120','laborPorcelain60x60','laborPorcelain60x120','laborPorcelainLargeM2','laborPlasterPerM2'],
  // v5: مصنعيات الباركيه وحوائط السيراميك — مفتاحين منفصلين للحوائط (70×30 و120×60) بدل مفتاح مشترك
  5: ['laborParquetCeramic','laborWallCeramic70x30','laborWallCeramic120x60'],
  // v6: صنفرة 0.07، رمل 250/م³، تغطية بستلة الجوتن، والتشوين
  6: ['rateSandpaper','priceSandM3','jotunBucketCoverageM2','tashweenBaseEGP','tashweenPerFloorEGP']
};

// ترقية لمرة واحدة: بتستبدل قيم الأسعار المحددة في HASRAT_PRICE_MIGRATIONS بالافتراضي الحالي،
// وبتحط علامة pricesVersion عشان ما تتكررش، وباقي البيانات والأسعار اللي المستخدم عدلها بتفضل زي ما هي.
function migrateHasratPrices(sp){
  const current = Number(sp.pricesVersion) || 0;
  if(current >= HASRAT_PRICES_VERSION) return false;
  const defaults = Object.assign({}, HASRAT_SPEC_DEFAULTS, HASRAT_DETAIL_PRICE_DEFAULTS);
  for(let v = current + 1; v <= HASRAT_PRICES_VERSION; v++){
    const entry = HASRAT_PRICE_MIGRATIONS[v];
    const keys = (entry === '*') ? Object.keys(defaults).filter(k => /^price/i.test(k)) : (entry || []);
    keys.forEach(k => { if(defaults[k] !== undefined) sp[k] = defaults[k]; });
  }
  sp.pricesVersion = HASRAT_PRICES_VERSION;
  return true;
}

function getHasratSpecs() {
  const stored = localStorage.getItem('hasrat_specs_v1');
  let sp = stored ? JSON.parse(stored) : Object.assign({}, HASRAT_SPEC_DEFAULTS);
  if(migrateHasratPrices(sp)){
    try { localStorage.setItem('hasrat_specs_v1', JSON.stringify(sp)); } catch(e) {}
  }
  // ترقية الإعدادات القديمة: نستخدم الآن تسعير تفصيلي لكل صنف بدل إجمالي ثابت للفراغ/الشقة
  ensureHasratDetailedPrices(sp);
  if(!sp.groutType) sp.groutType = 'cetofill';
  if(!sp.clipType) sp.clipType = 'zak';
  return sp;
}

function saveHasratSpecs(sp) {
  localStorage.setItem('hasrat_specs_v1', JSON.stringify(sp));
  // نسخة السحابة: نفس الإعدادات لكل الأجهزة (best-effort، مايوقفش الشغل لو النت وقع)
  pushHasratSpecsToCloud(sp);
}

// ══════════════════════════════════════
// إعدادات الحصر المشتركة (Firestore)
// المسار: settings/hasrat — مكتبي، مش لكل مشروع
// { prices: {كل مفاتيح الأسعار}, pricesVersion, updatedAt (ISO), updatedBy, schemaVersion }
// ══════════════════════════════════════
const HASRAT_SETTINGS_COLLECTION = 'settings';
const HASRAT_SETTINGS_DOC_ID = 'hasrat';
const LS_SPECS_META = 'hasrat_specs_cloud_meta';

function hasratSettingsRef(){
  if(!fb || !fb.db || !fb.doc) return null;
  return fb.doc(fb.db, HASRAT_SETTINGS_COLLECTION, HASRAT_SETTINGS_DOC_ID);
}
function hasratCloudMeta(){
  try { return JSON.parse(localStorage.getItem(LS_SPECS_META) || '{}') || {}; } catch(e) { return {}; }
}
function setHasratCloudMeta(meta){
  try { localStorage.setItem(LS_SPECS_META, JSON.stringify(meta || {})); } catch(e) {}
}
function hasratCanUseCloud(){
  return !!(fb && fb.auth && fb.auth.currentUser && hasratSettingsRef());
}
// آخر نسخة عرفناها من الإعدادات — بنقارن بيها عشان نرفع المفاتيح اللي اتغيرت بس
const LS_SPECS_SNAPSHOT = 'hasrat_specs_cloud_snapshot';
let hasratSessionPushed = {};      // المفاتيح اللي دفعناها في الجلسة دي: key -> value
let hasratConflictNotified = false;
function hasratSnapshot(){
  try { return JSON.parse(localStorage.getItem(LS_SPECS_SNAPSHOT) || 'null'); } catch(e) { return null; }
}
function setHasratSnapshot(sp){
  try { localStorage.setItem(LS_SPECS_SNAPSHOT, JSON.stringify(sp || {})); } catch(e) {}
}
function hasratDiff(sp, base){
  const out = {};
  const src = sp || {};
  Object.keys(src).forEach(k => {
    if(k === 'pricesVersion') return;
    if(!base || JSON.stringify(base[k]) !== JSON.stringify(src[k])) out[k] = src[k];
  });
  return out;
}
async function pushHasratSpecsToCloud(sp, opts){
  if(!hasratCanUseCloud()) return false;
  const full = !!(opts && opts.full);
  try {
    const base = full ? null : hasratSnapshot();
    const changed = hasratDiff(sp, base);
    if(!full && base && !Object.keys(changed).length) return true;   // مفيش جديد — مش بنكتب
    const stamp = new Date().toISOString();
    const payload = {
      pricesVersion: Number((sp && sp.pricesVersion) || HASRAT_PRICES_VERSION),
      updatedAt: stamp,
      updatedBy: (fb.auth.currentUser && (fb.auth.currentUser.email || fb.auth.currentUser.uid)) || 'unknown',
      schemaVersion: 1
    };
    // merge على مستوى المستند + دمج المفاتيح جوه prices: جهاز تاني عدّل مفتاح مختلف مايضيعش
    payload.prices = (full || !base) ? (sp || {}) : changed;
    await fb.setDoc(hasratSettingsRef(), payload, { merge: true });
    Object.assign(hasratSessionPushed, payload.prices);
    setHasratCloudMeta({updatedAt: stamp, updatedBy: (fb.auth.currentUser && fb.auth.currentUser.email) || ''});
    setHasratSnapshot(sp);
    return true;
  } catch(e) {
    console.warn('hasrat cloud save failed', e);
    return false;
  }
}
async function pullHasratSpecsFromCloud(){
  if(!hasratCanUseCloud()) return null;
  try {
    const snap = await fb.getDoc(hasratSettingsRef());
    const local = getHasratSpecs();
    if(!snap.exists()){
      // أول جهاز: ارفع القيم المحلية مرة واحدة بدل ما تضيع
      await pushHasratSpecsToCloud(local, {full: true});
      return local;
    }
    const data = snap.data() || {};
    const remotePrices = data.prices || {};
    const remoteAt = Date.parse(data.updatedAt || '') || 0;
    const localAt = Date.parse(hasratCloudMeta().updatedAt || '') || 0;
    if(localAt > remoteAt){
      // عندي تعديل محلي أحدث من السحابة: ارفعه بدل ما يتمسح
      await pushHasratSpecsToCloud(local);
      return local;
    }
    // دمج مفتاح بمفتاح: السحابة تكسب المفاتيح اللي اتعدلت، والمحلي يحتفظ بالباقي
    const merged = Object.assign({}, local, remotePrices);
    // تعارض حقيقي: مفتاح دفعناه في الجلسة دي والسحابة فيها قيمة تانية
    const clashes = Object.keys(remotePrices).filter(k =>
      hasratSessionPushed[k] !== undefined && JSON.stringify(hasratSessionPushed[k]) !== JSON.stringify(remotePrices[k]));
    if(clashes.length && !hasratConflictNotified){
      hasratConflictNotified = true;
      try { toast('⚠️ «' + clashes[0] + '» اتعدّل من جهاز تاني — القيمة المحفوظة دلوقتي: ' + remotePrices[clashes[0]]); } catch(e) {}
    }
    if(migrateHasratPrices(merged)){
      await pushHasratSpecsToCloud(merged);
    }
    try { localStorage.setItem('hasrat_specs_v1', JSON.stringify(merged)); } catch(e) {}
    setHasratSnapshot(merged);
    setHasratCloudMeta({updatedAt: data.updatedAt || '', updatedBy: data.updatedBy || ''});
    return merged;
  } catch(e) {
    console.warn('hasrat cloud read failed — بنكمل بالقيم المحفوظة', e);
    return null;
  }
}
window.syncHasratSpecsFromCloud = async function(){
  const merged = await pullHasratSpecsFromCloud();
  if(!merged) return false;
  const body = document.getElementById('dashBody');
  if(body && typeof renderHasratTab === 'function'){
    try { renderHasratTab(body); } catch(e) {}
  }
  return true;
};

function cmToM_h(x){ return (parseFloat(x) || 0) / 100; }
function fmtH(n){ return Math.round(n||0).toLocaleString('ar-EG-u-nu-latn'); }
function fmtN_h(n){ return parseFloat((n||0).toFixed(2)).toLocaleString('ar-EG-u-nu-latn'); }
function itemCost_h(qty, price, trans){ return qty * price + (trans||0); }
const HASRAT_DETAIL_PRICE_DEFAULTS = {
  priceElecBox: 18, priceElecAcBox: 35, priceElecBellBox: 18, priceElecBellSwitchBox: 18,
  priceElecWire15Roll: 1550, priceElecWire3Roll: 2900, priceElecWire4M: 39, priceElecWire6M: 58,
  priceElecConduitRoll: 165, priceElecLedProfileM: 220, priceElecDataPanelVenus: 2600,
  priceElecBoard24: 7000, priceElecBoard16: 2350,
  priceElecBreaker16: 220, priceElecBreaker20: 220, priceElecBreaker40: 220, priceElecBreaker63: 370,
  priceElecDoubleBreaker63: 1030, priceElecEarthLeakage63: 3200,
  priceElecChassis3: 25, priceElecFaceplate: 35, priceElecNormalSwitch: 75, priceElecDeviatirSwitch: 95,
  priceElecDigitorySwitch: 120, priceElecSocket: 110, priceElecSchuko: 200, priceElecTriple: 180,
  priceElecUSB: 250, priceElecTV: 90, priceElecNet: 100, priceElecEmergency: 250,
  priceElecHeaterSwitch: 150, priceElecAcSwitch: 180, priceElecAcBushFrame: 70, priceElecBellModule: 100,
  priceElecWaterproofFace: 80, priceElecCap: 10, priceElecHalfCap: 5,
  // إضاءات
  priceLightSpot: 75,
  priceLightSpotCup: 60,
  priceLightPlafon18W: 360,
  priceLightApartmentDoor: 500,
  priceLightBalconyWaterproof: 700,
  priceLightRoomChandelierAppliqueSet: 7000,
  priceLightReceptionSmallSet: 10000,
  priceLightReceptionLargeSet: 15000,
  // خامات سباكة — أسعار تفصيلية محدثة
  pricePlPipeBR34M: 46, pricePlInsulatedBlackPipe25M: 75, pricePlBuriedValve34: 550,
  pricePlThreadElbow: 151, pricePlThreadTee: 125, pricePlThreadTeeMale: 125,
  pricePlWeldElbow45: 23, pricePlWeldElbow: 16, pricePlWeldTee: 15, pricePlFemaleAdaptor: 122,
  pricePlMaleAdaptor: 154, pricePlMaleThreadElbow: 151, pricePlWeldCoupling: 13,
  pricePlWeldCap: 17, pricePlCrankWeld: 33, pricePlCrankShort: 37, pricePlLakorMaleThread: 188,
  pricePlFlexHose: 80, pricePlNickelNipple: 25, pricePlTeflonRoll: 20,
  pricePlHalfPlug: 17, pricePlBallValveTap: 120, pricePlMainValveMotor: 450, priceDrainSmart3: 250, priceDrainSmart2: 180,
  priceDrainT15: 45, priceDrainY15: 55, priceHotGlueQuarterKg: 260,
  // تشطيب سباكة — حمامات ومطابخ
  priceFinishBathSinkMixerGawad: 3000,
  priceFinishBathShowerMixerGawad: 4500,
  priceFinishBathShattafGawad: 1500,
  priceFinishBathShowerSet: 3500,
  priceFinishBathShowerHeadGawad: 1500,
  priceFinishBathAccessoriesGawad: 8000,
  priceFinishHose35: 95,
  priceFinishHose45: 120,
  priceFinishAngleValve: 140,
  priceFinishBathInstallSupplies: 750,
  priceFinishBathSmallDrainSupplies: 1000,
  priceFinishToiletFloor: 12500,
  priceFinishToiletConcealed: 15000,
  priceFinishKitchenWashingTap: 200,
  priceFinishKitchenHansSink: 8000,
  // رخام
  priceMarbleImportedM: 4000,
  priceMarbleEgyptianM: 1500,
  priceMarbleQuartzIndianM: 7000,
  priceMarbleEntrance: 1500,
  priceBacksplashMarbleEgM2: 1200, priceBacksplashMarbleImportedM2: 2600,
  // توريد مطبخ
  priceKitchenGoodWoodM3: 8000,
  priceKitchenSharqawyM3: 7500,
  priceKitchenMohsenM3: 5000,
  priceKitchenPolyLacM3: 10000,
  priceKitchenHoodFlat90: 6000,
  priceKitchenHoodPyramid90: 8000,
  priceKitchenHoodDecor90: 12000,
  priceAcDrainPipe1M: 25, priceAcDrainReducer: 20, priceAcDrainElbow45: 10, priceAcDrainElbow90: 10,
  priceAcDrainClamp: 5, priceAcDrainYBranch: 30,
};

function ensureHasratDetailedPrices(sp){
  Object.entries(HASRAT_DETAIL_PRICE_DEFAULTS).forEach(([key, val]) => {
    if(sp[key] === undefined || sp[key] === null || sp[key] === '') sp[key] = val;
  });
  // ترقية أسعار الكهرباء القديمة المخزنة محلياً إلى تسعير هاجر/القواطع الجديد، مع عدم لمس أي سعر عدله المستخدم يدوياً
  const legacyUpdates = {
    priceElecBoard24: {old:1500, val:7000},
    priceElecBreaker16: {old:350, val:220},
    priceElecBreaker20: {old:380, val:220},
    priceElecBreaker40: {old:650, val:220},
    priceElecBreaker63: {old:850, val:370}
  };
  Object.entries(legacyUpdates).forEach(([key, cfg]) => {
    if(Number(sp[key]) === cfg.old) sp[key] = cfg.val;
  });
  const plumbingDefaultUpdates = {
    priceGroutBag: {old:100, val:290},
    pricePlPipeBR34M: {old:50, val:49},
    pricePlBuriedValve34: {old:220, val:550},
    pricePlThreadElbow: {old:35, val:151},
    pricePlThreadTee: {old:45, val:125},
    pricePlWeldElbow45: {old:15, val:23},
    pricePlWeldElbow: {old:12, val:16},
    pricePlFemaleAdaptor: {old:30, val:122},
    pricePlWeldCoupling: {old:10, val:13},
    pricePlHalfPlug: {old:5, val:17}
  };
  Object.entries(plumbingDefaultUpdates).forEach(([key, cfg]) => {
    if(Number(sp[key]) === cfg.old) sp[key] = cfg.val;
  });
  if(sp.priceCapaColor5 === undefined || sp.priceCapaColor5 === null || sp.priceCapaColor5 === '') sp.priceCapaColor5 = 428;
  if(sp.priceTileGrout4 === undefined || sp.priceTileGrout4 === null || sp.priceTileGrout4 === '') sp.priceTileGrout4 = 196;
  if(sp.priceClipZak100 === undefined || sp.priceClipZak100 === null || sp.priceClipZak100 === '') sp.priceClipZak100 = 100;
  if(sp.priceClipApt100 === undefined || sp.priceClipApt100 === null || sp.priceClipApt100 === '') sp.priceClipApt100 = 75;
  if(sp.priceClipRubi100 === undefined || sp.priceClipRubi100 === null || sp.priceClipRubi100 === '') sp.priceClipRubi100 = 504;
  if(Number(sp.priceHotGlueQuarterKg) === 0) sp.priceHotGlueQuarterKg = 260;
  sp.clipWedgePrice = Number(sp.clipWedgePrice ?? 0.5) || 0.5;
  return sp;
}

function hasratPriceInput(sp, key, label, step=1){
  const val = sp[key] ?? HASRAT_DETAIL_PRICE_DEFAULTS[key] ?? 0;
  return `<div class="hs-group"><label>${label}</label><input type="number" id="hs_${key}" value="${val}" step="${step}"></div>`;
}

function hasratDetailedPriceInputsHtml(sp){
  ensureHasratDetailedPrices(sp);
  const eInputs = [
    ['priceElecBox','علبة تأسيس كهرباء'], ['priceElecAcBox','علبة تكييف'], ['priceElecBellBox','علبة جرس'], ['priceElecBellSwitchBox','علبة مفتاح جرس'],
    ['priceElecWire15Roll','لفة سلك 1.5 مم شعر'], ['priceElecWire3Roll','لفة سلك 3 مم شعر'], ['priceElecWire4M','سلك تكييف 4 مم / متر'], ['priceElecWire6M','سلك تكييف 6 مم / متر'],
    ['priceElecConduitRoll','لفة خرطوم كهرباء'], ['priceElecLedProfileM','ليد بروفايل / متر'], ['priceElecDataPanelVenus','لوحة داتا فينوس'],
    ['priceElecBoard24','لوحة هاجر 24 خط'], ['priceElecBoard16','لوحة هاجر 16 خط'],
    ['priceElecBreaker16','قاطع 16 أمبير 4.5 كيلو'], ['priceElecBreaker20','قاطع 20 أمبير 4.5 كيلو'], ['priceElecBreaker40','قاطع 40 أمبير 4.5 كيلو'], ['priceElecBreaker63','قاطع 63 أمبير 4.5 كيلو'],
    ['priceElecDoubleBreaker63','قاطع ثنائي 63 أمبير'], ['priceElecEarthLeakage63','مفتاح إيرث ليكدج 63 أمبير'],
    ['priceElecChassis3','شاسيه 3 أماكن'], ['priceElecFaceplate','وش عادي'], ['priceElecNormalSwitch','مفتاح إنارة عادي'], ['priceElecDeviatirSwitch','مفتاح ديفيتير'], ['priceElecDigitorySwitch','مفتاح ديجاتوري'],
    ['priceElecSocket','بريزة عادية'], ['priceElecSchuko','بريزة شوكو'], ['priceElecTriple','بريزة ثلاثي'], ['priceElecUSB','USB'], ['priceElecTV','لقمة دش'], ['priceElecNet','لقمة نت'],
    ['priceElecEmergency','كشاف طوارئ'], ['priceElecHeaterSwitch','مفتاح سخان'], ['priceElecAcSwitch','مفتاح تكييف'], ['priceElecAcBushFrame','شاسيه بوش للتكييف'], ['priceElecBellModule','لقمة الجرس'],
    ['priceElecWaterproofFace','وش ووتر بروف'], ['priceElecCap','سدادة'], ['priceElecHalfCap','نصف سدادة']
  ].map(([k,l])=>hasratPriceInput(sp,k,l)).join('');
  const lightingInputs = [
    ['priceLightSpot','اسبوت'],
    ['priceLightSpotCup','كاسة اسبوت'],
    ['priceLightPlafon18W','بلوفونيرة 18 وات'],
    ['priceLightApartmentDoor','كشاف باب شقة'],
    ['priceLightBalconyWaterproof','كشاف ووتر بروف بلكونة'],
    ['priceLightRoomChandelierAppliqueSet','غرفة: نجفة + أبليك'],
    ['priceLightReceptionSmallSet','ريسبشن حتى 30 م²: نجفة + 2 أبليك'],
    ['priceLightReceptionLargeSet','ريسبشن أكبر من 30 م²: 2 نجفة + 2 أبليك']
  ].map(([k,l])=>hasratPriceInput(sp,k,l)).join('');
  const pInputs = [
    ['pricePlPipeBR34M','متر ماسورة PN20 25 مم'], ['pricePlInsulatedBlackPipe25M','متر ماسورة سوداء معزولة 25 مم'],
    ['pricePlBuriedValve34','محبس دفن BR كامل شامل تي 3/4'], ['pricePlThreadElbow','كوع سن ذكر'], ['pricePlThreadTee','تي / مشترك بسن داخلي'], ['pricePlThreadTeeMale','تي / مشترك بسن ذكر'],
    ['pricePlWeldElbow','كوع لحام 90°'], ['pricePlWeldElbow45','كوع لحام 45°'], ['pricePlWeldCoupling','جلبة لحام'], ['pricePlWeldCap','طبة لحام'],
    ['pricePlFemaleAdaptor','جلبة بسن داخلي'], ['pricePlMaleAdaptor','جلبة بسن ذكر'], ['pricePlMaleThreadElbow','كوع سن ذكر'],
    ['pricePlCrankWeld','كرنك لحام'], ['pricePlCrankShort','كرنك قصير'], ['pricePlLakorMaleThread','لاكور بسن خارجي'], ['pricePlMainValveMotor','محبس عمومي على الموتور'],
    ['pricePlWeldTee','ته لحام 3/4'], ['pricePlFlexHose','لي تغذية'], ['pricePlNickelNipple','نبل نيكل نصف بوصة'], ['pricePlTeflonRoll','بكرة تفلون'], ['pricePlHalfPlug','طبة لحام'], ['pricePlBallValveTap','حنفية بليه'],
    ['priceDrainSmart3','بلاعة 3 بوصة'], ['priceDrainSmart2','بلاعة 2 بوصة'], ['priceDrainT15','مشترك تي 1.5'], ['priceDrainY15','مشترك واي 1.5'], ['priceHotGlueQuarterKg','غراء حار 714 / ربع كيلو']
  ].map(([k,l])=>hasratPriceInput(sp,k,l)).join('');
  const plumbingFinishInputs = [
    ['priceFinishBathSinkMixerGawad','خلاط حوض جواد'], ['priceFinishBathShowerMixerGawad','خلاط بانيو/دش جواد'], ['priceFinishBathShattafGawad','شطافة جواد نحاس + خرطوم'],
    ['priceFinishBathShowerSet','طقم دش'], ['priceFinishBathShowerHeadGawad','سماعة شاور جواد'], ['priceFinishBathAccessoriesGawad','طقم إكسسوارات حمام جواد'],
    ['priceFinishHose35','لي 35 سم'], ['priceFinishHose45','لي 45 سم'], ['priceFinishAngleValve','محبس زاوية'],
    ['priceFinishBathInstallSupplies','مستلزمات تركيب للحمام'], ['priceFinishBathSmallDrainSupplies','صرف حوض / سيفون / كلبسات / مستلزمات صغيرة'],
    ['priceFinishToiletFloor','قاعدة أرضي'], ['priceFinishToiletConcealed','قاعدة دفن'], ['priceFinishKitchenWashingTap','حنفية غسالة'], ['priceFinishKitchenHansSink','حوض هانز كوري']
  ].map(([k,l])=>hasratPriceInput(sp,k,l)).join('');
  const marbleInputs = [
    ['priceMarbleImportedM','رخام مطبخ مستورد / متر'], ['priceMarbleEgyptianM','رخام مطبخ مصري / متر'], ['priceMarbleQuartzIndianM','كوارتز هندي / متر'], ['priceMarbleEntrance','رخامة مدخل / مشروع'],
    ['priceBacksplashMarbleEgM2','باك سبلاش رخام مصري / م²'], ['priceBacksplashMarbleImportedM2','باك سبلاش رخام مستورد / م²']
  ].map(([k,l])=>hasratPriceInput(sp,k,l)).join('');
  const kitchenSupplyInputs = [
    ['priceKitchenGoodWoodM3','توريد مطبخ جود وود / م³'],
    ['priceKitchenSharqawyM3','توريد مطبخ شرقاوي / م³'],
    ['priceKitchenMohsenM3','توريد مطبخ محسن / م³'],
    ['priceKitchenPolyLacM3','توريد مطبخ بولي لاك / م³'],
    ['priceKitchenHoodFlat90','شفاط هود 90 سم مسطح'],
    ['priceKitchenHoodPyramid90','شفاط هود 90 سم هرمي'],
    ['priceKitchenHoodDecor90','شفاط هود 90 سم ديكور']
  ].map(([k,l])=>hasratPriceInput(sp,k,l)).join('');
  const acInputs = [
    ['priceAcDrainPipe1M','ماسورة صرف تكييف 1 بوصة / متر'], ['priceAcDrainReducer','نقاص 1 × 1.5'], ['priceAcDrainElbow45','كوع 45 صرف تكييف'],
    ['priceAcDrainElbow90','كوع 90 صرف تكييف'], ['priceAcDrainClamp','أفيز 1 بوصة'], ['priceAcDrainYBranch','مشترك واي 1 بوصة صرف تكييف']
  ].map(([k,l])=>hasratPriceInput(sp,k,l)).join('');
  return `
    <div style="grid-column:1/-1;font-size:12px;font-weight:900;color:var(--gold);padding-top:10px;border-top:1px solid var(--cream3);">تسعير تفصيلي — كهرباء</div>
    ${eInputs}
    <div style="grid-column:1/-1;font-size:12px;font-weight:900;color:var(--gold);padding-top:10px;border-top:1px solid var(--cream3);">تسعير تفصيلي — إضاءات</div>
    ${lightingInputs}
    <div style="grid-column:1/-1;font-size:12px;font-weight:900;color:var(--gold);padding-top:10px;border-top:1px solid var(--cream3);">تسعير تفصيلي — سباكة وصرف</div>
    ${pInputs}
    <div style="grid-column:1/-1;font-size:12px;font-weight:900;color:var(--gold);padding-top:10px;border-top:1px solid var(--cream3);">تسعير تفصيلي — تشطيب سباكة</div>
    ${plumbingFinishInputs}
    <div style="grid-column:1/-1;font-size:12px;font-weight:900;color:var(--gold);padding-top:10px;border-top:1px solid var(--cream3);">تسعير تفصيلي — رخام</div>
    ${marbleInputs}
    <div style="grid-column:1/-1;font-size:12px;font-weight:900;color:var(--gold);padding-top:10px;border-top:1px solid var(--cream3);">تسعير تفصيلي — توريد مطبخ</div>
    ${kitchenSupplyInputs}
    <div style="grid-column:1/-1;font-size:12px;font-weight:900;color:var(--gold);padding-top:10px;border-top:1px solid var(--cream3);">تسعير تفصيلي — صرف التكييف</div>
    ${acInputs}
  `;
}

function hasratCostRowsHtml(items, sp){
  const grouped = [];
  const groupedMap = new Map();
  (items || []).forEach(item => {
    const qty = Number(item.qty) || 0;
    if(qty <= 0) return;
    const price = Number(sp[item.key] ?? HASRAT_DETAIL_PRICE_DEFAULTS[item.key] ?? 0) || 0;
    const mergeKey = item.groupKey ? `${item.groupKey}|${item.unit}|${price}` : null;
    if(mergeKey){
      const found = groupedMap.get(mergeKey);
      if(found){
        found.qty += qty;
      } else {
        const clone = {...item, qty};
        groupedMap.set(mergeKey, clone);
        grouped.push(clone);
      }
    } else {
      grouped.push({...item, qty});
    }
  });
  return grouped.map(item => {
    const qty = Number(item.qty) || 0;
    const price = Number(sp[item.key] ?? HASRAT_DETAIL_PRICE_DEFAULTS[item.key] ?? 0) || 0;
    const total = qty * price;
    const qtyText = Number.isInteger(qty) ? fmtH(qty) : fmtN_h(qty);
    return `<div class="hasrat-result-row"><span class="hasrat-result-label">${item.label} <small style="color:var(--text3);font-weight:700;">(${qtyText} ${item.unit} × ${fmtH(price)} ج)</small></span><span class="hasrat-result-val">${fmtH(total)} ج.م</span></div>`;
  }).join('');
}

function hasratCostRowsTotal(items, sp){
  return items.reduce((sum, item) => sum + ((Number(item.qty)||0) * (Number(sp[item.key] ?? HASRAT_DETAIL_PRICE_DEFAULTS[item.key] ?? 0) || 0)), 0);
}
function recommendAC_h(btu){
  if(btu <= 12000) return "1.5 حصان";
  if(btu <= 18000) return "2.25 حصان";
  if(btu <= 24000) return "3 حصان";
  if(btu <= 36000) return "4 حصان";
  if(btu <= 48000) return "5 حصان";
  return Math.ceil(btu / 24000) + " × 3 حصان";
}

// مصنعية الكهرباء: 120 م² = 15000، 150 م² = 20000، 200 م² = 25000
// أقل من 120 = 15000 (أرضية)، وبين النقطتين تدرّج خطي، وفوق 200 بنفس ميل الشريحة الأخيرة
function getElecLaborByArea(areaM2, sp){
  const a = Number(areaM2) || 0;
  const t120 = Number(sp.elecLaborTier120 ?? 15000);
  const t150 = Number(sp.elecLaborTier150 ?? 20000);
  const t200 = Number(sp.elecLaborTier200 ?? 25000);
  if(a <= 120) return t120;
  if(a <= 150) return Math.round(t120 + (a - 120) * (t150 - t120) / 30);
  if(a <= 200) return Math.round(t150 + (a - 150) * (t200 - t150) / 50);
  return Math.round(t200 + (a - 200) * (t200 - t150) / 50);
}

function getGypsumSpec(){
  const g = (typeof currentProjectData !== 'undefined' && currentProjectData) ? currentProjectData.gypsum : null;
  return {
    whiteM2: Number(g?.whiteM2) || 0,
    colorM2: Number(g?.colorM2) || 0,
    lightM: Number(g?.lightM) || 0
  };
}

// ══ جبس بورد لكل فراغ (اختيار مع تسجيل الفراغ) ══
function getSpaceGypsumChoice(s){
  const c = s && s.gypsum;
  return (c === 'flat' || c === 'light' || c === 'none') ? c : 'none';
}
function gypsumColorForSpace(s){
  if(!s) return 'white';
  if(s.type === 'bathroom') return 'green';
  if(s.type === 'kitchen') return 'red';
  return 'white';
}
function gypsumColorLabel(color){
  return color === 'green' ? 'أخضر' : (color === 'red' ? 'أحمر' : 'أبيض');
}
function getGypsumFromSpaces(sp){
  const spaces = (typeof currentProjectData !== 'undefined' && currentProjectData && Array.isArray(currentProjectData.spaces)) ? currentProjectData.spaces : [];
  const whiteRate = Number(sp.priceGypsumFlatWhiteM2 ?? 360);
  const colorRate = Number(sp.priceGypsumFlatRedGreenM2 ?? 410);
  const lightRate = Number(sp.priceGypsumLightHouseM ?? 260);
  const rows = [];
  let whiteM2 = 0, colorM2 = 0, lightM = 0, total = 0;
  spaces.forEach(s => {
    const choice = getSpaceGypsumChoice(s);
    if(choice === 'none') return;
    const L = (parseFloat(s.length) || 0) / 100;
    const W = (parseFloat(s.width) || 0) / 100;
    const area = L * W;
    const perim = 2 * (L + W);
    const color = gypsumColorForSpace(s);
    if(choice === 'flat'){
      const rate = color === 'white' ? whiteRate : colorRate;
      const cost = area * rate;
      if(color === 'white') whiteM2 += area; else colorM2 += area;
      total += cost;
      rows.push({name: s.name || 'فراغ', choice: 'فلات', color: gypsumColorLabel(color), qty: area, unit: 'م²', rate, cost});
    } else {
      const cost = perim * lightRate;
      lightM += perim;
      total += cost;
      rows.push({name: s.name || 'فراغ', choice: 'بيت نور', color: gypsumColorLabel(color), qty: perim, unit: 'م طولي', rate: lightRate, cost});
    }
  });
  return {rows, whiteM2, colorM2, lightM, total};
}

// ══ صواعد الكهرباء: الطول بيتحدد من دور الشقة ══
function getRiserSpec(sp){
  const p = (typeof currentProjectData !== 'undefined') ? currentProjectData : null;
  const floor = Math.max(1, parseInt(p && p.floorNumber) || 1);
  const base = Number(sp.riserBaseM ?? 50);
  const step = Number(sp.riserStepM ?? 15);
  return {floor, base, step, length: base + step * (floor - 1)};
}
window.updFloorNumber = function(value){
  const p = (typeof currentProjectData !== 'undefined') ? currentProjectData : null;
  if(!p) return;
  const n = parseInt(value);
  p.floorNumber = Number.isFinite(n) && n > 0 ? n : 1;
  if(typeof saveCurrentProject === 'function') saveCurrentProject();
  const body = document.getElementById('dashBody');
  if(body) renderHasratTab(body);
};

// ══ مواد تركيب البورسلين/السيراميك — اختيار واحد لكل مشروع ══
const ADHESIVE_PRODUCTS = {
  cetox:   {label:'سيتوكس يو CMB — 50 كجم أبيض', bagWeight:50, rate:3, bagPrice:420, note:'الشيكارة اللي بتشتغل بيها: 50 كجم أبيض. الاستهلاك 2.5–3.5 كجم/م² للأسطح المستوية (نشرة CMB)'},
  cetox25: {label:'سيتوكس يو CMB — 25 كجم رمادي', bagWeight:25, rate:3, bagPrice:161, note:'الشيكارة الصغيرة الرمادي، للأسطح المستوية 2.5–3.5 كجم/م² (نشرة CMB)'},
  p9:      {label:'مابي أديسيليكس P9 — 25 كجم', bagWeight:25, rate:4, bagPrice:535, note:'الاستهلاك 3–5 كجم/م² حسب الفردة'},
  p7:      {label:'مابي أديسيليكس P7 — 25 كجم', bagWeight:25, rate:3, bagPrice:425, note:'الاستهلاك 2.5–3 كجم/م² للمقاسات العادية و4–5 للمقاسات الكبيرة (نشرة MAPEI)'},
  sika250: {label:'سيكا سيرام 250 — 25 كجم', bagWeight:25, rate:3.5, bagPrice:434, note:'الاستهلاك 3–4 كجم/م² حسب الفردة'}
};
function getAdhesiveSpec(sp){
  const key = ADHESIVE_PRODUCTS[sp && sp.adhesiveType] ? sp.adhesiveType : 'cetox';
  const base = ADHESIVE_PRODUCTS[key];
  const price = Number(sp && sp['priceAdhesive_' + key]) > 0 ? Number(sp['priceAdhesive_' + key]) : base.bagPrice;
  const rate = Number(sp && sp['rateAdhesive_' + key]) > 0 ? Number(sp['rateAdhesive_' + key]) : base.rate;
  return {key, label: base.label, note: base.note, bagPrice: price, bagWeight: base.bagWeight, rate};
}
window.updAdhesive = function(field, value){
  const sp = getHasratSpecs();
  const key = getAdhesiveSpec(sp).key;
  const n = parseFloat(value);
  if(field === 'price') sp['priceAdhesive_' + key] = Number.isFinite(n) && n > 0 ? n : 0;
  if(field === 'rate') sp['rateAdhesive_' + key] = Number.isFinite(n) && n > 0 ? n : 0;
  saveHasratSpecs(sp);
  const body = document.getElementById('dashBody');
  if(body) renderHasratTab(body);
};

function getCustomTileSpec(){
  const c = (typeof currentProjectData !== 'undefined' && currentProjectData) ? currentProjectData.customTile : null;
  return {
    priceM2: Number(c?.priceM2) || 0,
    laborM2: Number(c?.laborM2) || 0
  };
}

function getCeramicCatalog(sp){
  const customTileSpec = getCustomTileSpec();
  return {
    ceramic60x60: {label:'سيراميك أرضيات 60×60', price:Number(sp.priceCeramic60x60 ?? 260), labor:Number(sp.laborCeramic60x60 ?? 90), tileL:0.60, tileW:0.60, scope:'floor'},
    ceramic60x120: {label:'سيراميك أرضيات 60×120', price:Number(sp.priceCeramic60x120 ?? 350), labor:Number(sp.laborCeramic60x120 ?? 110), tileL:0.60, tileW:1.20, scope:'floor'},
    porcelainEg60x60: {label:'بورسلين مصري 60×60', price:Number(sp.pricePorcelainEg60x60 ?? 380), labor:Number(sp.laborPorcelain60x60 ?? 110), tileL:0.60, tileW:0.60, scope:'floor'},
    porcelainEg60x120: {label:'بورسلين مصري 60×120', price:Number(sp.pricePorcelainEg60x120 ?? 400), labor:Number(sp.laborPorcelain60x120 ?? 160), tileL:0.60, tileW:1.20, scope:'floor'},
    porcelainImported60x120: {label:'بورسلين مستورد 60×120', price:Number(sp.pricePorcelainImported60x120 ?? 750), labor:Number(sp.laborPorcelain60x120 ?? 160), tileL:0.60, tileW:1.20, scope:'floor'},
    porcelain50x150Eg: {label:'بورسلين 50×150 مصري', price:Number(sp.pricePorcelain50x150EgM2 ?? 500), labor:Number(sp.laborPorcelainLargeM2 ?? 220), tileL:0.50, tileW:1.50, scope:'floor'},
    porcelain50x150Imp: {label:'بورسلين 50×150 مستورد', price:Number(sp.pricePorcelain50x150ImpM2 ?? 900), labor:Number(sp.laborPorcelainLargeM2 ?? 220), tileL:0.50, tileW:1.50, scope:'floor'},
    porcelain60x180Eg: {label:'بورسلين 60×180 مصري', price:Number(sp.pricePorcelain60x180EgM2 ?? 600), labor:Number(sp.laborPorcelainLargeM2 ?? 220), tileL:0.60, tileW:1.80, scope:'floor'},
    porcelain60x180Imp: {label:'بورسلين 60×180 مستورد', price:Number(sp.pricePorcelain60x180ImpM2 ?? 1100), labor:Number(sp.laborPorcelainLargeM2 ?? 220), tileL:0.60, tileW:1.80, scope:'floor'},
    parquetCeramic20x120: {label:'سيراميك باركيه 20×120', price:Number(sp.priceParquetCeramic20x120 ?? 278), labor:Number(sp.laborParquetCeramic ?? 150), tileL:0.20, tileW:1.20, scope:'floor'},
    wall70x30: {label:'سيراميك حوائط 70×30', price:Number(sp.priceWallCeramic70x30 ?? 230), labor:Number(sp.laborWallCeramic70x30 ?? 90), tileL:0.70, tileW:0.30, scope:'wall'},
    wall120x60: {label:'سيراميك حوائط 120×60', price:Number(sp.priceWallCeramic120x60 ?? 370), labor:Number(sp.laborWallCeramic120x60 ?? 150), tileL:1.20, tileW:0.60, scope:'wall'},
    wallPorcelainEg60x120: {label:'بورسلين حوائط 60×120 مصري', price:Number(sp.pricePorcelainWallEg60x120 ?? 400), labor:Number(sp.laborPorcelain60x120 ?? 160), tileL:0.60, tileW:1.20, scope:'wall'},
    wallPorcelainImported60x120: {label:'بورسلين حوائط 60×120 مستورد', price:Number(sp.pricePorcelainWallImported60x120 ?? 750), labor:Number(sp.laborPorcelain60x120 ?? 160), tileL:0.60, tileW:1.20, scope:'wall'},
    // مقاس مخصص: السعر والمصنعية بيتكتبوا في المشروع نفسه (currentProjectData.customTile)
    customSize: {label:'مقاس مخصص (أكبر من 60×180)', price:Number(customTileSpec.priceM2) || 0, labor:Number(customTileSpec.laborM2) || 0, tileL:1.20, tileW:2.40, scope:'both'}
  };
}
function getFloorTileKey(space){ return space.floorTile || 'ceramic60x60'; }
function getWallTileKey(space){
  if(space.wallTile) return space.wallTile;
  return space.type === 'kitchen' ? 'wall70x30' : 'wall120x60';
}
function getBathroomToiletType(space){
  return space.toiletType === 'concealed' ? 'concealed' : 'floor';
}
function bathroomToiletLabel(type){
  return type === 'concealed' ? 'قاعدة دفن' : 'قاعدة أرضي';
}
function bathroomToiletSelectOptions(selected){
  const val = selected === 'concealed' ? 'concealed' : 'floor';
  return `<option value="floor" ${val==='floor'?'selected':''}>قاعدة أرضي</option><option value="concealed" ${val==='concealed'?'selected':''}>قاعدة دفن</option>`;
}
function getSpaceBacksplashType(space){
  const v = space.backsplashType;
  if(v === 'none') return 'none';
  if(v === 'imported' || v === 'egyptian') return v;
  return getBacksplashMarbleType(); // الافتراضي: زي اختيار العميل الحالي (رخام)
}
function spaceBacksplashSelectOptions(cur){
  const v = cur === 'none' ? 'none' : (cur === 'imported' ? 'imported' : 'egyptian');
  return `<option value="egyptian" ${v==='egyptian'?'selected':''}>باك سبلاش رخام مصري</option>`
       + `<option value="imported" ${v==='imported'?'selected':''}>باك سبلاش رخام مستورد</option>`
       + `<option value="none" ${v==='none'?'selected':''}>مفيش باك سبلاش</option>`;
}
function getKitchenMarbleType(space){
  const t = space.marbleType || 'imported';
  return ['imported','egyptian','quartzIndian'].includes(t) ? t : 'imported';
}
function kitchenMarbleLabel(type){
  if(type === 'egyptian') return 'رخام مصري';
  if(type === 'quartzIndian') return 'كوارتز هندي';
  return 'رخام مستورد';
}
function kitchenMarbleSelectOptions(selected){
  const val = getKitchenMarbleType({marbleType:selected});
  return `<option value="imported" ${val==='imported'?'selected':''}>رخام مستورد</option><option value="egyptian" ${val==='egyptian'?'selected':''}>رخام مصري</option><option value="quartzIndian" ${val==='quartzIndian'?'selected':''}>كوارتز هندي</option>`;
}
// باك سبلاش المطبخ — مطبخ فقط: النوع من ورقة اختيارات العميل (kbk: eg / imp)
function getBacksplashMarbleType(){
  const v = currentProjectData?.setup?.a?.kbk;
  return v === 'imp' ? 'imported' : 'egyptian';
}
function backsplashMarbleLabel(type){
  return type === 'imported' ? 'رخام مستورد' : 'رخام مصري';
}
function backsplashMarblePriceKey(type){
  return type === 'imported' ? 'priceBacksplashMarbleImportedM2' : 'priceBacksplashMarbleEgM2';
}
function getKitchenMarbleLength(space){
  const v = parseFloat(space.marbleLengthM);
  return v > 0 ? v : 5;
}
function marblePriceKey(type){
  if(type === 'egyptian') return 'priceMarbleEgyptianM';
  if(type === 'quartzIndian') return 'priceMarbleQuartzIndianM';
  return 'priceMarbleImportedM';
}
function getKitchenSupplyMaterial(space){
  const t = space.kitchenSupplyMaterial || 'goodwood';
  return ['goodwood','sharqawy','mohsen','polylac'].includes(t) ? t : 'goodwood';
}
function kitchenSupplyMaterialLabel(type){
  if(type === 'sharqawy') return 'شرقاوي';
  if(type === 'mohsen') return 'محسن';
  if(type === 'polylac') return 'بولي لاك';
  return 'جود وود';
}
function kitchenSupplyMaterialSelectOptions(selected){
  const val = getKitchenSupplyMaterial({kitchenSupplyMaterial:selected});
  return `<option value="goodwood" ${val==='goodwood'?'selected':''}>جود وود</option><option value="sharqawy" ${val==='sharqawy'?'selected':''}>شرقاوي</option><option value="mohsen" ${val==='mohsen'?'selected':''}>محسن</option><option value="polylac" ${val==='polylac'?'selected':''}>بولي لاك</option>`;
}
function kitchenSupplyPriceKey(type){
  if(type === 'sharqawy') return 'priceKitchenSharqawyM3';
  if(type === 'mohsen') return 'priceKitchenMohsenM3';
  if(type === 'polylac') return 'priceKitchenPolyLacM3';
  return 'priceKitchenGoodWoodM3';
}
function getKitchenHoodType(space){
  const t = space.kitchenHoodType || 'flat';
  return ['flat','pyramid','decor'].includes(t) ? t : 'flat';
}
function kitchenHoodLabel(type){
  if(type === 'pyramid') return 'هرمي';
  if(type === 'decor') return 'ديكور';
  return 'مسطح';
}
function kitchenHoodSelectOptions(selected){
  const val = getKitchenHoodType({kitchenHoodType:selected});
  return `<option value="flat" ${val==='flat'?'selected':''}>مسطح</option><option value="pyramid" ${val==='pyramid'?'selected':''}>هرمي</option><option value="decor" ${val==='decor'?'selected':''}>ديكور</option>`;
}
function kitchenHoodPriceKey(type){
  if(type === 'pyramid') return 'priceKitchenHoodPyramid90';
  if(type === 'decor') return 'priceKitchenHoodDecor90';
  return 'priceKitchenHoodFlat90';
}
function ceramicSelectOptions(scope, selected){
  const cat = getCeramicCatalog(getHasratSpecs());
  return Object.entries(cat).filter(([k,v]) => v.scope === scope || v.scope === 'both').map(([k,v]) => `<option value="${k}" ${selected===k?'selected':''}>${v.label}</option>`).join('');
}
function hasratSavedPrice(key, def){
  try{
    const stored = localStorage.getItem('hasrat_specs_v1');
    const saved = stored ? JSON.parse(stored) : {};
    const n = Number(saved[key]);
    return Number.isFinite(n) && n > 0 ? n : def;
  }catch(e){ return def; }
}
function getHasratGroutTypes(){
  return {
    cetofill:{label:'سيتوفيل CMB', bagWeight:25, price:hasratSavedPrice('priceCetofillCMB25',290)},
    capaColor:{label:'كابا كلر', bagWeight:5, price:hasratSavedPrice('priceCapaColor5',428)},
    sikaTileGrout:{label:'تايل جراوت', bagWeight:4, price:hasratSavedPrice('priceTileGrout4',196)}
  };
}
function getHasratClipTypes(){
  return {
    zak:{label:'ZAK كليبسات', packQty:100, packPrice:hasratSavedPrice('priceClipZak100',100)},
    apt:{label:'APT كليبسات', packQty:100, packPrice:hasratSavedPrice('priceClipApt100',75)},
    rubi:{label:'RUBI Delta كليبسات', packQty:100, packPrice:hasratSavedPrice('priceClipRubi100',504)}
  };
}
function hasratGroutLabel(key){
  const g = getHasratGroutTypes()[key] || getHasratGroutTypes().cetofill;
  return g.label;
}
function hasratClipLabel(key){
  const c = getHasratClipTypes()[key] || getHasratClipTypes().zak;
  return c.label;
}
function hasratGroutSelectHtml(id, selected, onChange=''){
  return `<select id="${id}" ${onChange ? `onchange="${onChange}"` : ''} style="padding:9px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;">${Object.entries(getHasratGroutTypes()).map(([k,v]) => `<option value="${k}" ${selected===k?'selected':''}>${v.label}</option>`).join('')}</select>`;
}
function hasratClipSelectHtml(id, selected, onChange=''){
  return `<select id="${id}" ${onChange ? `onchange="${onChange}"` : ''} style="padding:9px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;">${Object.entries(getHasratClipTypes()).map(([k,v]) => `<option value="${k}" ${selected===k?'selected':''}>${v.label}</option>`).join('')}</select>`;
}
// جبس بورد: المساحات والأمتار بتتحفظ في المشروع
window.updGypsum = function(field, value){
  const p = currentProjectData; if(!p) return;
  if(!p.gypsum) p.gypsum = {};
  const n = Number(value);
  p.gypsum[field] = Number.isFinite(n) && n > 0 ? n : 0;
  saveCurrentProject();
  if(typeof runHasrat === 'function') runHasrat();
};

// «سقفه مش هيتمحر» لكل فراغ
window.updCeilingPlaster = function(spaceId, checked){
  const p = currentProjectData; if(!p) return;
  const s = (p.spaces || []).find(x => x.id === spaceId);
  if(!s) return;
  s.noCeilingPlaster = !!checked;
  saveCurrentProject();
  if(typeof runHasrat === 'function') runHasrat();
};

// المقاس المخصص: سعر الخامة والمصنعية بيتحفظوا في المشروع نفسه
window.updCustomTile = function(field, value){
  const p = currentProjectData; if(!p) return;
  if(!p.customTile) p.customTile = {};
  const n = Number(value);
  p.customTile[field] = Number.isFinite(n) && n > 0 ? n : 0;
  saveCurrentProject();
  if(typeof runHasrat === 'function') runHasrat();
  toast('✓ تم حفظ بيانات المقاس المخصص','success');
};

window.updateHasratMaterialChoice = function(key, value){
  const sp = getHasratSpecs();
  if(key === 'groutType') sp.groutType = value;
  if(key === 'clipType') sp.clipType = value;
  if(key === 'adhesiveType') sp.adhesiveType = value;
  sp.clipWedgePrice = 0.5; // المشبك يضاف دائماً 0.5 ج على سعر الكليبسة
  saveHasratSpecs(sp);
  const body = document.getElementById('dashBody');
  if(body) renderHasratTab(body);
  toast('✓ تم تحديث اختيار السقية والكليبسات','success');
};
function addCeramicBreakdown(map, key, label, area, supplyArea, materialCost, laborCost){
  if(!map[key]) map[key] = {label, area:0, supplyArea:0, materialCost:0, laborCost:0};
  map[key].area += area || 0;
  map[key].supplyArea += supplyArea || 0;
  map[key].materialCost += materialCost || 0;
  map[key].laborCost += laborCost || 0;
}

// فتح modal إعدادات الحصر من زر تعديل الإعدادات
window.openHasratSettingsModal = function() {
  const sp = getHasratSpecs();
  const modal = document.createElement('div');
  modal.id = 'hasratSettingsModal';
  modal.className = 'modal-overlay open';
  modal.style.zIndex = '1100';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:660px;max-height:85vh;overflow-y:auto;">
      <button class="modal-close" onclick="document.getElementById('hasratSettingsModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:900;color:var(--gold);margin-bottom:4px;direction:ltr;text-align:right;">Update Prices</div>
      <div style="font-size:12px;color:var(--text3);margin-bottom:18px;">جميع التغييرات تُحفظ تلقائياً محلياً</div>

      <div class="hasrat-specs-form" id="hasratSpecsForm">
        <div class="hs-group"><label>ارتفاع الحائط الافتراضي (سم)</label><input type="number" id="hs_wallH" value="${sp.defaultWallHeightCm}"></div>
        <div class="hs-group"><label>هالك داخلي %</label><input type="number" id="hs_waste" value="${sp.INTERNAL_WASTE_PERCENT}"></div>
          <div style="grid-column:1/-1;font-size:11px;font-weight:900;color:var(--gold);padding-top:6px;">هالك لكل خامة %</div>
          <div class="hs-group"><label>هالك بلاط عادي</label><input type="number" step="0.5" id="hs_wasteTilePercent" value="${sp.wasteTilePercent ?? 10}"></div>
          <div class="hs-group"><label>هالك بورسلين 60×120 وأكبر</label><input type="number" step="0.5" id="hs_wasteLargeTilePercent" value="${sp.wasteLargeTilePercent ?? 15}"></div>
          <div class="hs-group"><label>هالك سيراميك حوائط</label><input type="number" step="0.5" id="hs_wasteWallTilePercent" value="${sp.wasteWallTilePercent ?? 10}"></div>
          <div class="hs-group"><label>هالك أسمنت ورمل</label><input type="number" step="0.5" id="hs_wasteCementPercent" value="${sp.wasteCementPercent ?? 7.5}"></div>
          <div class="hs-group"><label>هالك سن زيرو</label><input type="number" step="0.5" id="hs_wasteAggPercent" value="${sp.wasteAggPercent ?? 7.5}"></div>
          <div class="hs-group"><label>هالك أديبوند</label><input type="number" step="0.5" id="hs_wasteAdibondPercent" value="${sp.wasteAdibondPercent ?? 5}"></div>
          <div class="hs-group"><label>هالك فايبر</label><input type="number" step="0.5" id="hs_wasteFibrePercent" value="${sp.wasteFibrePercent ?? 10}"></div>
          <div class="hs-group"><label>هالك لاصق</label><input type="number" step="0.5" id="hs_wasteAdhesivePercent" value="${sp.wasteAdhesivePercent ?? 10}"></div>
          <div class="hs-group"><label>هالك سقية</label><input type="number" step="0.5" id="hs_wasteGroutPercent" value="${sp.wasteGroutPercent ?? 10}"></div>
          <div class="hs-group"><label>هالك كلبسات</label><input type="number" step="0.5" id="hs_wasteClipsPercent" value="${sp.wasteClipsPercent ?? 10}"></div>
          <div class="hs-group"><label>هالك دهانات</label><input type="number" step="0.5" id="hs_wastePaintPercent" value="${sp.wastePaintPercent ?? 10}"></div>
          <div class="hs-group"><label>هالك سلك ومواسير</label><input type="number" step="0.5" id="hs_wasteWirePercent" value="${sp.wasteWirePercent ?? 12}"></div>
          <div class="hs-group"><label>هالك جبس بورد</label><input type="number" step="0.5" id="hs_wasteGypsumPercent" value="${sp.wasteGypsumPercent ?? 10}"></div>
          <div class="hs-group"><label>هالك رخام</label><input type="number" step="0.5" id="hs_wasteMarblePercent" value="${sp.wasteMarblePercent ?? 15}"></div>
          <div class="hs-group"><label>هالك توريد مطبخ</label><input type="number" step="0.5" id="hs_wasteKitchenPercent" value="${sp.wasteKitchenPercent ?? 3}"></div>
          <div class="hs-group"><label>هالك عزل</label><input type="number" step="0.5" id="hs_wasteInsulationPercent" value="${sp.wasteInsulationPercent ?? 5}"></div>
          <div class="hs-group"><label>هالك تجهيزات كهرباء/سباكة</label><input type="number" step="0.5" id="hs_wasteFittingsPercent" value="${sp.wasteFittingsPercent ?? 5}"></div>
        <div class="hs-group"><label>سيلر مائي: لتر/م²</label><input type="number" id="hs_rateSealer" value="${sp.rateSealer}" step="0.01"></div>
        <div class="hs-group"><label>سيلر مائي: حجم الجالون (لتر)</label><input type="number" id="hs_packSealer" value="${sp.packSealer}"></div>
        <div class="hs-group"><label>سيلر حراري: م² / جالون</label><input type="number" id="hs_thermalSealerAreaPerGallon" value="${sp.thermalSealerAreaPerGallon||70}"></div>
        <div class="hs-group"><label>مساحة سقف جيبسيوم بورد (م²)</label><input type="number" id="hs_gypboardCeilingAreaM2" value="${sp.gypboardCeilingAreaM2||0}"></div>
        <div class="hs-group"><label>دايتون: كجم/م²</label><input type="number" id="hs_rateDayton" value="${sp.rateDayton}" step="0.01"></div>
        <div class="hs-group"><label>دايتون: وزن الشيكارة (كجم)</label><input type="number" id="hs_packDayton" value="${sp.packDayton}"></div>
        <div class="hs-group"><label>أكريلك: كجم/م²</label><input type="number" id="hs_rateAcrylicPutty" value="${sp.rateAcrylicPutty}" step="0.01"></div>
        <div class="hs-group"><label>3030 بطانة: كجم/م²</label><input type="number" id="hs_rate3030" value="${sp.rate3030}" step="0.01"></div>
        <div class="hs-group"><label>7070 أسقف: كجم/م²</label><input type="number" id="hs_rate7070" value="${sp.rate7070}" step="0.01"></div>
        <div class="hs-group"><label>جوتن نهائي: كجم/م²</label><input type="number" id="hs_rateJotunPlastic" value="${sp.rateJotunPlastic}" step="0.01"></div>
        <div class="hs-group"><label>بستلة جوتن تغطي كام م² حوائط</label><input type="number" id="hs_jotunBucketCoverageM2" value="${sp.jotunBucketCoverageM2 ?? 110}" step="1"></div>
        <div class="hs-group"><label>حجر جلخ: م² / حجر</label><input type="number" id="hs_stoneArea" value="${sp.stoneArea}"></div>
        <div class="hs-group"><label>صنفرة: متر/م² حوائط (70سم/10م = 0.07)</label><input type="number" id="hs_rateSandpaper" value="${sp.rateSandpaper}" step="0.01"></div>
        <div class="hs-group"><label>أكسيد: يكفي كام شيكارة</label><input type="number" id="hs_oxideCoversBags" value="${sp.oxideCoversBags}"></div>
        <div class="hs-group"><label>أسمنت محارة: كجم/م²</label><input type="number" id="hs_rateCementPlaster" value="${sp.rateCementPlaster}" step="0.1"></div>
        <div class="hs-group"><label>رمل محارة: م³/م²</label><input type="number" id="hs_rateSandPlaster" value="${sp.rateSandPlaster}" step="0.001"></div>
        <div class="hs-group"><label>كلبسات: مسافة (سم)</label><input type="number" id="hs_clipSpacingCm" value="${sp.clipSpacingCm}"></div>
        <div class="hs-group"><label>سيتوكس: كجم/م²</label><input type="number" id="hs_cetoxRate" value="${sp.cetoxRate}" step="0.1"></div>
        <div class="hs-group"><label>سيتوكس: وزن الشيكارة</label><input type="number" id="hs_cetoxBagWeight" value="${sp.cetoxBagWeight}"></div>
        <div class="hs-group"><label>سيتوفيل: عرض الفاصل (مم)</label><input type="number" id="hs_jointWidthMm" value="${sp.jointWidthMm}" step="0.1"></div>
        <div class="hs-group"><label>سيتوفيل: عمق الفاصل (مم)</label><input type="number" id="hs_jointDepthMm" value="${sp.jointDepthMm}" step="0.1"></div>
        <div class="hs-group"><label>سيتوفيل: كثافة (كجم/لتر)</label><input type="number" id="hs_groutDensity" value="${sp.groutDensity}" step="0.1"></div>
        <div class="hs-group"><label>سيتوفيل: وزن العبوة (كجم)</label><input type="number" id="hs_groutBagWeight" value="${sp.groutBagWeight}"></div>
        <div class="hs-group"><label>طرطشة: أسمنت كجم/م²</label><input type="number" id="hs_rateScratchCement" value="${sp.rateScratchCement ?? 3.5}" step="0.1"></div>
        <div class="hs-group"><label>طرطشة: رمل حرش م³/م²</label><input type="number" id="hs_rateScratchSand" value="${sp.rateScratchSand ?? 0.006}" step="0.001"></div>
      </div>

      <div style="border-top:1px solid var(--cream3);padding-top:14px;margin-top:12px;">
        <div style="font-size:12px;font-weight:700;color:var(--gold);margin-bottom:10px;">💰 الأسعار والمصنعيات</div>
        <div class="hasrat-specs-form">
          <div class="hs-group"><label>مصنعية النقاشة / م²</label><input type="number" id="hs_laborPaintPerM2" value="${sp.laborPaintPerM2}"></div>
          <div class="hs-group"><label>مصنعية المحارة / م² (حوائط)</label><input type="number" id="hs_laborPlasterPerM2" value="${sp.laborPlasterPerM2}"></div>
          <div class="hs-group"><label>مصنعية محارة السقف / م²</label><input type="number" id="hs_laborPlasterCeilingPerM2" value="${sp.laborPlasterCeilingPerM2 ?? 115}"></div>
          <div class="hs-group"><label>مصنعية كهرباء — شقة 120 م²</label><input type="number" id="hs_elecLaborTier120" value="${sp.elecLaborTier120 ?? 15000}"></div>
          <div class="hs-group"><label>مصنعية كهرباء — شقة 150 م²</label><input type="number" id="hs_elecLaborTier150" value="${sp.elecLaborTier150 ?? 20000}"></div>
          <div class="hs-group"><label>مصنعية كهرباء — شقة 200 م²</label><input type="number" id="hs_elecLaborTier200" value="${sp.elecLaborTier200 ?? 25000}"></div>
          <div class="hs-group"><label>جبس بورد فلات أبيض / م²</label><input type="number" id="hs_priceGypsumFlatWhiteM2" value="${sp.priceGypsumFlatWhiteM2 ?? 360}"></div>
          <div class="hs-group"><label>جبس بورد فلات أحمر وأخضر / م²</label><input type="number" id="hs_priceGypsumFlatRedGreenM2" value="${sp.priceGypsumFlatRedGreenM2 ?? 410}"></div>
          <div class="hs-group"><label>جبس بيت النور / متر طولي</label><input type="number" id="hs_priceGypsumLightHouseM" value="${sp.priceGypsumLightHouseM ?? 260}"></div>
          <div class="hs-group"><label>عدد مرات النظافة</label><input type="number" id="hs_cleaningTimes" value="${sp.cleaningTimes ?? 10}"></div>
          <div class="hs-group"><label>سعر المرة / ج.م</label><input type="number" id="hs_priceCleaningPerTime" value="${sp.priceCleaningPerTime ?? 500}"></div>
          <div class="hs-group"><label>مجموعة سيكا 107 / حمام</label><input type="number" id="hs_priceSika107Set" value="${sp.priceSika107Set ?? 1200}"></div>
          <div class="hs-group"><label>مصنعية عزل / م²</label><input type="number" id="hs_laborInsulationPerM2" value="${sp.laborInsulationPerM2 ?? 250}"></div>
          <div class="hs-group"><label>تركيب اسبوت / قطعة</label><input type="number" id="hs_laborSpotInstall" value="${sp.laborSpotInstall ?? 40}"></div>
          <div class="hs-group"><label>مصنعية السيراميك / م²</label><input type="number" id="hs_laborCeramicPerM2" value="${sp.laborCeramicPerM2}"></div>
          <div class="hs-group"><label>مصنعية الكهرباء / شقة</label><input type="number" id="hs_laborElectricalPerApartment" value="${sp.laborElectricalPerApartment}"></div>
          <div class="hs-group"><label>مصنعية السباك / فراغ</label><input type="number" id="hs_laborPlumberPerWetSpace" value="${sp.laborPlumberPerWetSpace}"></div>
          <div class="hs-group"><label>مصنعية صرف تكييف / وحدة</label><input type="number" id="hs_laborACDrainPerUnit" value="${sp.laborACDrainPerUnit}"></div>
          <div class="hs-group"><label>سيراميك أرضيات / م²</label><input type="number" id="hs_priceTileFloorM2" value="${sp.priceTileFloorM2}"></div>
          <div class="hs-group"><label>سيراميك حوائط / م²</label><input type="number" id="hs_priceTileWallM2" value="${sp.priceTileWallM2}"></div>
          <div style="grid-column:1/-1;font-size:11px;font-weight:900;color:var(--gold);padding-top:6px;">أسعار السيراميك والبورسلين — Admin only</div>
          <div class="hs-group"><label>سيراميك أرضيات 60×60</label><input type="number" id="hs_priceCeramic60x60" value="${sp.priceCeramic60x60 ?? 260}"></div>
          <div class="hs-group"><label>مصنعية سيراميك 60×60</label><input type="number" id="hs_laborCeramic60x60" value="${sp.laborCeramic60x60 ?? 90}"></div>
          <div class="hs-group"><label>سيراميك أرضيات 60×120</label><input type="number" id="hs_priceCeramic60x120" value="${sp.priceCeramic60x120 ?? 350}"></div>
          <div class="hs-group"><label>مصنعية سيراميك 60×120</label><input type="number" id="hs_laborCeramic60x120" value="${sp.laborCeramic60x120 ?? 110}"></div>
          <div class="hs-group"><label>بورسلين مصري 60×60</label><input type="number" id="hs_pricePorcelainEg60x60" value="${sp.pricePorcelainEg60x60 ?? 380}"></div>
          <div class="hs-group"><label>بورسلين 50×150 مصري</label><input type="number" id="hs_pricePorcelain50x150EgM2" value="${sp.pricePorcelain50x150EgM2 ?? 500}"></div>
          <div class="hs-group"><label>بورسلين 50×150 مستورد</label><input type="number" id="hs_pricePorcelain50x150ImpM2" value="${sp.pricePorcelain50x150ImpM2 ?? 900}"></div>
          <div class="hs-group"><label>بورسلين 60×180 مصري</label><input type="number" id="hs_pricePorcelain60x180EgM2" value="${sp.pricePorcelain60x180EgM2 ?? 600}"></div>
          <div class="hs-group"><label>بورسلين 60×180 مستورد</label><input type="number" id="hs_pricePorcelain60x180ImpM2" value="${sp.pricePorcelain60x180ImpM2 ?? 1100}"></div>
          <div class="hs-group"><label>مصنعية بورسلين 50×150 و60×180 / م²</label><input type="number" id="hs_laborPorcelainLargeM2" value="${sp.laborPorcelainLargeM2 ?? 220}"></div>
          <div class="hs-group"><label>مصنعية بورسلين 60×60</label><input type="number" id="hs_laborPorcelain60x60" value="${sp.laborPorcelain60x60 ?? 110}"></div>
          <div class="hs-group"><label>بورسلين مصري 60×120</label><input type="number" id="hs_pricePorcelainEg60x120" value="${sp.pricePorcelainEg60x120 ?? 400}"></div>
          <div class="hs-group"><label>بورسلين مستورد 60×120</label><input type="number" id="hs_pricePorcelainImported60x120" value="${sp.pricePorcelainImported60x120 ?? 750}"></div>
          <div class="hs-group"><label>مصنعية بورسلين 60×120</label><input type="number" id="hs_laborPorcelain60x120" value="${sp.laborPorcelain60x120 ?? 160}"></div>
          <div class="hs-group"><label>سيراميك باركيه 20×120</label><input type="number" id="hs_priceParquetCeramic20x120" value="${sp.priceParquetCeramic20x120 ?? 278}"></div>
          <div class="hs-group"><label>مصنعية سيراميك باركيه</label><input type="number" id="hs_laborParquetCeramic" value="${sp.laborParquetCeramic ?? 150}"></div>
          <div class="hs-group"><label>مصنعية حوائط 70×30</label><input type="number" id="hs_laborWallCeramic70x30" value="${sp.laborWallCeramic70x30 ?? 90}"></div>
          <div class="hs-group"><label>مصنعية حوائط 120×60</label><input type="number" id="hs_laborWallCeramic120x60" value="${sp.laborWallCeramic120x60 ?? 150}"></div>
          <div class="hs-group"><label>سيراميك حوائط 70×30</label><input type="number" id="hs_priceWallCeramic70x30" value="${sp.priceWallCeramic70x30 ?? 350}"></div>
          <div class="hs-group"><label>سيراميك حوائط 120×60</label><input type="number" id="hs_priceWallCeramic120x60" value="${sp.priceWallCeramic120x60 ?? 370}"></div>
          <div class="hs-group"><label>بورسلين حوائط 60×120 مصري</label><input type="number" id="hs_pricePorcelainWallEg60x120" value="${sp.pricePorcelainWallEg60x120 ?? 400}"></div>
          <div class="hs-group"><label>بورسلين حوائط 60×120 مستورد</label><input type="number" id="hs_pricePorcelainWallImported60x120" value="${sp.pricePorcelainWallImported60x120 ?? 750}"></div>
          <div class="hs-group"><label>سعر شيكارة سيتوكس</label><input type="number" id="hs_priceCetoxBag" value="${sp.priceCetoxBag ?? 380}"></div>
          <div style="grid-column:1/-1;font-size:11px;font-weight:900;color:var(--gold);padding-top:6px;">أسعار السقية والكليبسات</div>
          <div class="hs-group"><label>سيتوفيل CMB — 25 كجم</label><input type="number" id="hs_priceCetofillCMB25" value="${sp.priceCetofillCMB25 ?? 290}"></div>
          <div class="hs-group"><label>كابا كلر — 5 كجم</label><input type="number" id="hs_priceCapaColor5" value="${sp.priceCapaColor5 ?? 428}"></div>
          <div class="hs-group"><label>تايل جراوت — 4 كجم</label><input type="number" id="hs_priceTileGrout4" value="${sp.priceTileGrout4 ?? 196}"></div>
          <div class="hs-group"><label>ZAK كليبسات — 100 كليبسة</label><input type="number" id="hs_priceClipZak100" value="${sp.priceClipZak100 ?? 100}"></div>
          <div class="hs-group"><label>APT كليبسات — 100 كليبسة</label><input type="number" id="hs_priceClipApt100" value="${sp.priceClipApt100 ?? 75}"></div>
          <div class="hs-group"><label>RUBI Delta كليبسات — 100 كليبسة</label><input type="number" id="hs_priceClipRubi100" value="${sp.priceClipRubi100 ?? 504}"></div>
          <div class="hs-group"><label>زيادة المشبك على كل كليبسة</label><input type="number" id="hs_clipWedgePrice" value="${sp.clipWedgePrice ?? 0.5}" step="0.1"></div>
          <div class="hs-group"><label>سيلر مائي / جالون</label><input type="number" id="hs_priceSealer" value="${sp.priceSealer}"></div>
          <div class="hs-group"><label>دايتون / شيكارة</label><input type="number" id="hs_priceDayton" value="${sp.priceDayton}"></div>
          <div class="hs-group"><label>أكريلك / شيكارة</label><input type="number" id="hs_priceAcrylicPutty" value="${sp.priceAcrylicPutty}"></div>
          <div class="hs-group"><label>3030 / بستلة</label><input type="number" id="hs_price3030" value="${sp.price3030}"></div>
          <div class="hs-group"><label>7070 / بستلة</label><input type="number" id="hs_price7070" value="${sp.price7070}"></div>
          <div class="hs-group"><label>جوتن / بستلة</label><input type="number" id="hs_priceJotunPlastic" value="${sp.priceJotunPlastic}"></div>
          <div class="hs-group"><label>حجر جلخ / حجر</label><input type="number" id="hs_priceGrindingStone" value="${sp.priceGrindingStone}"></div>
          <div class="hs-group"><label>صنفرة / متر</label><input type="number" id="hs_priceSandpaperMeter" value="${sp.priceSandpaperMeter}"></div>
          <div class="hs-group"><label>أكسيد / زجاجة</label><input type="number" id="hs_priceOxide" value="${sp.priceOxide}"></div>
          <div class="hs-group"><label>سعر طن الأسمنت</label><input type="number" id="hs_priceCementTon" value="${sp.priceCementTon}"></div>
          <div class="hs-group"><label>سعر م³ الرمل</label><input type="number" id="hs_priceSandM3" value="${sp.priceSandM3}"></div>
          <div style="grid-column:1/-1;font-size:11px;font-weight:900;color:var(--gold);padding-top:8px;">🚪 أبواب وشبابيك</div>
          <div class="hs-group"><label>باب مصفح / للمشروع</label><input type="number" id="hs_priceArmoredDoor" value="${sp.priceArmoredDoor ?? 0}" placeholder="0"></div>
          <div class="hs-group"><label>باب داخلي / باب (ج)</label><input type="number" id="hs_priceInnerDoor" value="${sp.priceInnerDoor ?? 8000}"></div>
          <div class="hs-group"><label>شباك كومبين تركي / م (ج)</label><input type="number" id="hs_priceWindowPerM" value="${sp.priceWindowPerM ?? 5500}"></div>
          ${hasratDetailedPriceInputsHtml(sp)}
          <div style="grid-column:1/-1;font-size:11px;font-weight:900;color:var(--gold);padding-top:10px;border-top:1px solid var(--cream3);">أسعار شفاط بيلت ان — سيبها فاضية لحد ما تتحدد، والتاب هيسعّر نفسه أول ما تتكتب</div>
          <div class="hs-group"><label>الشفاط / وحدة</label><input type="number" id="hs_fanPriceUnit" value="${sp.fanPriceUnit ?? 0}"></div>
          <div class="hs-group"><label>صاج البلاور / متر</label><input type="number" id="hs_fanPriceDuctM" value="${sp.fanPriceDuctM ?? 0}"></div>
          <div class="hs-group"><label>مشترك واي / وحدة</label><input type="number" id="hs_fanPriceY" value="${sp.fanPriceY ?? 0}"></div>
          <div class="hs-group"><label>كوع مفتوح / وحدة</label><input type="number" id="hs_fanPriceElbowOpen" value="${sp.fanPriceElbowOpen ?? 0}"></div>
          <div class="hs-group"><label>كوع 90 / وحدة</label><input type="number" id="hs_fanPriceElbow90" value="${sp.fanPriceElbow90 ?? 0}"></div>
          <div class="hs-group"><label>فلكسبل / متر</label><input type="number" id="hs_fanPriceFlexM" value="${sp.fanPriceFlexM ?? 0}"></div>
          <div class="hs-group"><label>لاصق شفاف / بكرة</label><input type="number" id="hs_fanPriceTapeClear" value="${sp.fanPriceTapeClear ?? 0}"></div>
          <div class="hs-group"><label>لاصق ألومنيوم / بكرة</label><input type="number" id="hs_fanPriceTapeAlu" value="${sp.fanPriceTapeAlu ?? 0}"></div>
          <div class="hs-group"><label>فوم سبراي / انبوبة</label><input type="number" id="hs_fanPriceFoam" value="${sp.fanPriceFoam ?? 0}"></div>
          <div class="hs-group"><label>افيز / وحدة</label><input type="number" id="hs_fanPriceClamp" value="${sp.fanPriceClamp ?? 0}"></div>
        </div>
      </div>

      <div class="modal-actions" style="margin-top:20px;">
        <button class="btn-cancel" onclick="document.getElementById('hasratSettingsModal').remove()">إلغاء</button>
        <button class="btn-sm btn-sm-outline" onclick="hasratResetSpecs()" style="font-size:12px;">🔄 إعادة تعيين</button>
        <button class="btn-confirm" onclick="saveHasratFromModal()">حفظ وتنفيذ الحصر ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
};

window.saveHasratFromModal = function() {
  const sp = getHasratSpecs();
  document.querySelectorAll('#hasratSettingsModal input[id^="hs_"]').forEach(inp => {
    const key = inp.id.replace('hs_','');
    sp[key] = Number(inp.value) || 0;
  });
  sp.priceTileFloorM2 = sp.priceTileFloorM2 || sp.priceCeramic60x60 || 260;
  sp.priceTileWallM2 = sp.priceTileWallM2 || sp.priceWallCeramic120x60 || 370;
  sp.priceCetoxBag = sp.priceCetoxBag || 430;
  sp.groutType = document.getElementById('hs_groutType')?.value || sp.groutType || 'cetofill';
  sp.clipType = document.getElementById('hs_clipType')?.value || sp.clipType || 'zak';
  saveHasratSpecs(sp);
  document.getElementById('hasratSettingsModal')?.remove();
  runHasrat();
  toast('✓ تم حفظ الإعدادات وتحديث الحصر','success');
};

// ══════════════════════════════════════
// شفاط بيلت ان — جدول القدرات والأقطار (من كتالوجات المصنّعين، معتمد من العميل)
// القدرة المطلوبة = الطول × العرض × الارتفاع × 10 للحمام / × 15 للمطبخ
// ══════════════════════════════════════
const FAN_TABLE = [
  {"b": "BVN", "s": "BDTX", "mm": 100, "in": "4", "f": 240, "m": "BDTX 100", "u": "https://bvnair.com/wp-content/uploads/2025/03/KANAL-FANLARI.pdf"},
  {"b": "BVN", "s": "BDTX", "mm": 125, "in": "5", "f": 315, "m": "BDTX 125", "u": "https://bvnair.com/wp-content/uploads/2025/03/KANAL-FANLARI.pdf"},
  {"b": "BVN", "s": "BDTX", "mm": 150, "in": "6", "f": 420, "m": "BDTX 150", "u": "https://bvnair.com/wp-content/uploads/2025/03/KANAL-FANLARI.pdf"},
  {"b": "BVN", "s": "BDTX", "mm": 160, "in": "6.3", "f": 440, "m": "BDTX 160", "u": "https://bvnair.com/wp-content/uploads/2025/03/KANAL-FANLARI.pdf"},
  {"b": "BVN", "s": "BDTX", "mm": 200, "in": "8", "f": 735, "m": "BDTX 200-A", "u": "https://bvnair.com/wp-content/uploads/2025/03/KANAL-FANLARI.pdf"},
  {"b": "BVN", "s": "BDTX", "mm": 250, "in": "10", "f": 1010, "m": "BDTX 250-A", "u": "https://bvnair.com/wp-content/uploads/2025/03/KANAL-FANLARI.pdf"},
  {"b": "BVN", "s": "BDTX", "mm": 315, "in": "12", "f": 1450, "m": "BDTX 315-A", "u": "https://bvnair.com/wp-content/uploads/2025/03/KANAL-FANLARI.pdf"},
  {"b": "BVN", "s": "BDTX", "mm": 355, "in": "14", "f": 2620, "m": "BDTX 355-B", "u": "https://bvnair.com/wp-content/uploads/2025/03/KANAL-FANLARI.pdf"},
  {"b": "فينت (Vents)", "s": "VK / VKM", "mm": 100, "in": "4", "f": 250, "m": "VK 100", "u": "https://ventilation-system.com/series/vk/"},
  {"b": "فينت (Vents)", "s": "VK / VKM", "mm": 125, "in": "5", "f": 340, "m": "VK 125", "u": "https://ventilation-system.com/series/vk/"},
  {"b": "فينت (Vents)", "s": "VK / VKM", "mm": 150, "in": "6", "f": 460, "m": "VK 150", "u": "https://ventilation-system.com/series/vk/"},
  {"b": "فينت (Vents)", "s": "VK / VKM", "mm": 160, "in": "6.3", "f": 567, "m": "VKM 160", "u": "https://ventilation-system.com/series/vkm/"},
  {"b": "فينت (Vents)", "s": "VK / VKM", "mm": 200, "in": "8", "f": 780, "m": "VK 200", "u": "https://ventilation-system.com/series/vk/"},
  {"b": "فينت (Vents)", "s": "VK / VKM", "mm": 250, "in": "10", "f": 1100, "m": "VK 250", "u": "https://ventilation-system.com/series/vk/"},
  {"b": "فينت (Vents)", "s": "VK / VKM", "mm": 315, "in": "12", "f": 1240, "m": "VK 315", "u": "https://ventilation-system.com/series/vk/"},
  {"b": "فينت (Vents)", "s": "VK / VKM", "mm": 355, "in": "14", "f": 2250, "m": "VKM 355 Q", "u": "https://ventilation-system.com/series/vkm/"},
  {"b": "أوستبيرج (Östberg)", "s": "CK", "mm": 100, "in": "4", "f": 223, "m": "CK 100 A1", "u": "http://5.imimg.com/data5/SELLER/Doc/2025/7/527350048/VO/BH/HV/88960251/ostburg-duct-fan-ostburg-inline-fans-circuler-inline-fans-ostberg.pdf"},
  {"b": "أوستبيرج (Östberg)", "s": "CK", "mm": 125, "in": "5", "f": 317, "m": "CK 125 A1", "u": "https://fsp.ostberg.com/products/370/ck-125-a/?lang=en"},
  {"b": "أوستبيرج (Östberg)", "s": "CK", "mm": 150, "in": "6", "f": 464, "m": "CK 150 B1", "u": "https://fsp.ostberg.com/products/344/ck-150-b/"},
  {"b": "أوستبيرج (Östberg)", "s": "CK", "mm": 160, "in": "6.3", "f": 767, "m": "CK 160 C1", "u": "https://fsp.ostberg.com/products/23/ck-160-c1/?lang=en"},
  {"b": "أوستبيرج (Östberg)", "s": "CK", "mm": 200, "in": "8", "f": 961, "m": "CK 200 A1", "u": "http://5.imimg.com/data5/SELLER/Doc/2025/7/527350048/VO/BH/HV/88960251/ostburg-duct-fan-ostburg-inline-fans-circuler-inline-fans-ostberg.pdf"},
  {"b": "أوستبيرج (Östberg)", "s": "CK", "mm": 250, "in": "10", "f": 954, "m": "CK 250 A1", "u": "https://fsp.ostberg.com/products/4125/ck-250-a1/?lang=en"},
  {"b": "أوستبيرج (Östberg)", "s": "CK", "mm": 315, "in": "12", "f": 1555, "m": "CK 315 C", "u": "https://fsp.ostberg.com/products/69/ck-315-c/?lang=en"},
  {"b": "بلوبيرج (Blauberg)", "s": "Tubo / Tubo-M / Iso", "mm": 100, "in": "4", "f": 102, "m": "Tubo 100", "u": "https://blauberg.ar/en/series/tubo/"},
  {"b": "بلوبيرج (Blauberg)", "s": "Tubo / Tubo-M / Iso", "mm": 125, "in": "5", "f": 195, "m": "Tubo 125", "u": "https://blauberg.ar/en/series/tubo/"},
  {"b": "بلوبيرج (Blauberg)", "s": "Tubo / Tubo-M / Iso", "mm": 150, "in": "6", "f": 295, "m": "Tubo 150", "u": "https://blauberg.ar/en/series/tubo/"},
  {"b": "بلوبيرج (Blauberg)", "s": "Tubo / Tubo-M / Iso", "mm": 160, "in": "6.3", "f": 750, "m": "Iso 160-2E", "u": "https://blaubergventilatoren.de/en/series/iso/"},
  {"b": "بلوبيرج (Blauberg)", "s": "Tubo / Tubo-M / Iso", "mm": 200, "in": "8", "f": 390, "m": "Tubo-M 200", "u": "https://blaubergventilatoren.net/download/tubo-mz-datasheet-7975.pdf"},
  {"b": "بلوبيرج (Blauberg)", "s": "Tubo / Tubo-M / Iso", "mm": 250, "in": "10", "f": 1070, "m": "Tubo-M 250", "u": "https://blaubergventilatoren.net/download/tubo-mz-datasheet-7975.pdf"},
  {"b": "بلوبيرج (Blauberg)", "s": "Tubo / Tubo-M / Iso", "mm": 315, "in": "12", "f": 1700, "m": "Tubo-M 315", "u": "https://blaubergventilatoren.net/download/tubo-mz-datasheet-7975.pdf"}
];

function fanBrands(){ return [...new Set(FAN_TABLE.map(r=>r.b))]; }
function fanBrandOptions(cur){
  return fanBrands().map(b=>`<option value="${b}" ${cur===b?'selected':''}>${b}</option>`).join('');
}
function fanPick(brand, required){
  const rows = FAN_TABLE.filter(r=>r.b===brand).sort((a,b)=>a.mm-b.mm);
  for(const r of rows){ if(r.f >= required) return r; }
  return null;
}
function fanSpaceCalc(sp, projHeightM){
  const L=(Number(sp.length)||0)/100, W=(Number(sp.width)||0)/100, H=projHeightM;
  const vol = L*W*H;
  const factor = sp.type==='bathroom' ? 10 : 15;
  const required = vol*factor;
  const brand = sp.fanBrand || 'أوستبيرج (Östberg)';
  const pick = fanPick(brand, required);
  const duct = Math.round(Math.max(L,W)/2);
  const perimeter = 2*(L+W);
  return {space:sp, vol, factor, required, brand, pick, duct, perimeter};
}
function fanHasratHtml(spaces, projHeightM){
  const fans = (spaces||[]).filter(s=>(s.type==='bathroom'||s.type==='kitchen') && s.fanBuiltIn);
  if(!fans.length) return '';
  const sp = getHasratSpecs();
  const P = {
    unit: Number(sp.fanPriceUnit)||0, duct: Number(sp.fanPriceDuctM)||0,
    y: Number(sp.fanPriceY)||0, eo: Number(sp.fanPriceElbowOpen)||0, e90: Number(sp.fanPriceElbow90)||0,
    flex: Number(sp.fanPriceFlexM)||0, tc: Number(sp.fanPriceTapeClear)||0, ta: Number(sp.fanPriceTapeAlu)||0,
    foam: Number(sp.fanPriceFoam)||0, clamp: Number(sp.fanPriceClamp)||0
  };
  const anyPrice = Object.values(P).some(v=>v>0);
  const calcs = fans.map(s=>fanSpaceCalc(s, projHeightM));
  const picked = calcs.filter(c=>c.pick);
  const ductTotal = calcs.reduce((a,c)=>a+c.duct,0);
  const flexTotal = picked.length*2;
  const clampTotal = ductTotal*2;
  const rows = calcs.map(c=>{
    const t = c.space.type==='bathroom' ? 'حمام' : 'مطبخ';
    const pick = c.pick
      ? `<b style="color:var(--gold)">Ø${c.pick.mm} مم (${c.pick.in} بوصة) — ${c.pick.s}</b> · ${fmtN_h(c.pick.f)} م³/س`
      : `<b style="color:#c0392b">⚠️ ${c.brand} مالوش مقاس يكفي — محتاج ${fmtN_h(c.required)} م³/س</b>`;
    return `<div class="hasrat-result-row"><span class="hasrat-result-label">${c.space.name||t} (${t}) — ${fmtN_h(c.vol)} م³ × ${c.factor}</span><span class="hasrat-result-val">${fmtN_h(c.required)} م³/س → ${pick}</span></div>`;
  }).join('');
  const rowsAccess = calcs.map(c=>`<div class="hasrat-result-row"><span class="hasrat-result-label">${c.space.name||''} — صاج ${c.duct} م${c.pick?` · كوع 90 + كوع مفتوح + مشترك واي Ø${c.pick.mm} مم (${c.pick.in} بوصة)`:' · (القطر غير محدد)'}</span><span class="hasrat-result-val">${c.duct} م</span></div>`).join('');
  const elecRows = calcs.map(c=>`<div class="hasrat-result-row"><span class="hasrat-result-label">${c.space.name||''} — مفتاح شفاط + سلك</span><span class="hasrat-result-val">1 مفتاح · ${fmtN_h(c.perimeter/2)} م سلك</span></div>`).join('');

  // التسعير — بيظهر لما الأسعار تتكتب في الإعدادات
  const cost = anyPrice ? {
    unit: picked.length*P.unit,
    duct: ductTotal*P.duct,
    y: calcs.length*P.y,
    eo: calcs.length*P.eo,
    e90: calcs.length*P.e90,
    flex: flexTotal*P.flex,
    tc: picked.length*P.tc,
    ta: picked.length*P.ta,
    foam: picked.length*P.foam,
    clamp: clampTotal*P.clamp
  } : null;
  const total = cost ? Object.values(cost).reduce((a,b)=>a+b,0) : 0;
  const priceRows = cost ? `
      ${hr()}
      <div style="font-size:11px;color:var(--text3);padding:8px 12px 6px;font-weight:700;">التسعير</div>
      ${cost.unit ? `<div class="hasrat-result-row"><span class="hasrat-result-label">الشفاط — ${picked.length} × ${fmtH(P.unit)} ج</span><span class="hasrat-result-val">${fmtH(cost.unit)} ج.م</span></div>` : ''}
      ${cost.duct ? `<div class="hasrat-result-row"><span class="hasrat-result-label">صاج البلاور — ${ductTotal} م × ${fmtH(P.duct)} ج</span><span class="hasrat-result-val">${fmtH(cost.duct)} ج.م</span></div>` : ''}
      ${cost.y ? `<div class="hasrat-result-row"><span class="hasrat-result-label">مشترك واي — ${calcs.length} × ${fmtH(P.y)} ج</span><span class="hasrat-result-val">${fmtH(cost.y)} ج.م</span></div>` : ''}
      ${cost.eo ? `<div class="hasrat-result-row"><span class="hasrat-result-label">كوع مفتوح — ${calcs.length} × ${fmtH(P.eo)} ج</span><span class="hasrat-result-val">${fmtH(cost.eo)} ج.م</span></div>` : ''}
      ${cost.e90 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">كوع 90 — ${calcs.length} × ${fmtH(P.e90)} ج</span><span class="hasrat-result-val">${fmtH(cost.e90)} ج.م</span></div>` : ''}
      ${cost.flex ? `<div class="hasrat-result-row"><span class="hasrat-result-label">فلكسبل — ${flexTotal} م × ${fmtH(P.flex)} ج</span><span class="hasrat-result-val">${fmtH(cost.flex)} ج.م</span></div>` : ''}
      ${cost.tc ? `<div class="hasrat-result-row"><span class="hasrat-result-label">لاصق شفاف — ${picked.length} × ${fmtH(P.tc)} ج</span><span class="hasrat-result-val">${fmtH(cost.tc)} ج.م</span></div>` : ''}
      ${cost.ta ? `<div class="hasrat-result-row"><span class="hasrat-result-label">لاصق ألومنيوم — ${picked.length} × ${fmtH(P.ta)} ج</span><span class="hasrat-result-val">${fmtH(cost.ta)} ج.م</span></div>` : ''}
      ${cost.foam ? `<div class="hasrat-result-row"><span class="hasrat-result-label">فوم سبراي — ${picked.length} × ${fmtH(P.foam)} ج</span><span class="hasrat-result-val">${fmtH(cost.foam)} ج.م</span></div>` : ''}
      ${cost.clamp ? `<div class="hasrat-result-row"><span class="hasrat-result-label">افيز — ${clampTotal} × ${fmtH(P.clamp)} ج</span><span class="hasrat-result-val">${fmtH(cost.clamp)} ج.م</span></div>` : ''}
      <div class="hasrat-total-row" style="margin-top:10px;"><span>إجمالي الشفاط</span><span style="color:var(--gold)">${fmtH(total)} ج.م</span></div>`
    : `<div class="hasrat-result-row" style="background:rgba(201,168,76,0.08);border-radius:8px;padding:8px;"><span class="hasrat-result-label" style="color:var(--gold-dk);font-weight:700;">الأسعار لسه متحددتش — الكميات فوق بس. اكتب أسعار الشفاط والصاج واللواصق والافيز في Update Prices وهو هيسعّر نفسه.</span></div>`;

  return `
    <!-- ثاني عشر: شفاط بيلت ان -->
    <div class="d-card">
      <div class="hasrat-section-title">ثاني عشر: شفاط بيلت ان (${calcs.length})</div>
      ${rows}
      ${hr()}
      <div style="font-size:11px;color:var(--text3);padding:8px 12px 6px;font-weight:700;">صاج البلاور ومستلزماته</div>
      ${rowsAccess}
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي صاج البلاور</span><span class="hasrat-result-val">${ductTotal} م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مشترك واي / كوع مفتوح / كوع 90</span><span class="hasrat-result-val">${calcs.length} / ${calcs.length} / ${calcs.length}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">فلكسبل 2 م لكل شفاط</span><span class="hasrat-result-val">${flexTotal} م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">لاصق شفاف / لاصق ألومنيوم / فوم سبراي</span><span class="hasrat-result-val">${picked.length} / ${picked.length} / ${picked.length}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">افيز (2 لكل متر)</span><span class="hasrat-result-val">${clampTotal}</span></div>
      ${hr()}
      <div style="font-size:11px;color:var(--text3);padding:8px 12px 6px;font-weight:700;">الكهرباء</div>
      ${elecRows}
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي مفاتيح الشفاط</span><span class="hasrat-result-val">${calcs.length}</span></div>
      ${priceRows}
    </div>`;
}

function renderHasratTab(body) {
  const sp = getHasratSpecs();
  const p = currentProjectData;
  const spaces = spacesInOrder(p.spaces || []);
  const projHeight = p.height !== undefined ? p.height / 100 : sp.defaultWallHeightCm / 100;
  const groutLabels = Object.fromEntries(Object.keys(getHasratGroutTypes()).map(k => [k, hasratGroutLabel(k)]));
  const clipLabels = Object.fromEntries(Object.keys(getHasratClipTypes()).map(k => [k, hasratClipLabel(k)]));

  // ── Build only results area, no inline specs form ──
  const specsHtml = `
  <div class="d-card" style="background:linear-gradient(135deg,rgba(201,168,76,0.06),rgba(201,168,76,0.01));border-color:rgba(201,168,76,0.3);">
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
      <div>
        <div class="d-card-title" style="margin-bottom:4px;">🧮 حصر الخامات والكميات</div>
        <div style="font-size:12px;color:var(--text3);">النتائج محسوبة بناءً على مسطحات المشروع</div>
      </div>
      ${currentRole==='admin' ? `<button class="btn-sm btn-sm-gold" onclick="openHasratSettingsModal()" style="font-size:12px;">Update Prices</button>` : ''}
    </div>
  </div>

  <div class="d-card" style="border-color:rgba(201,168,76,0.22);">
    <div class="d-card-title">🧱 اختيار السقية والكليبسات بعد المسطحات</div>
    <div class="hasrat-specs-form">
      <div class="hs-group"><label>نوع السقية</label>${hasratGroutSelectHtml('hs_quickGroutType', sp.groutType, "updateHasratMaterialChoice('groutType', this.value)")}</div>
      <div class="hs-group"><label>نوع الكليبسات</label>${hasratClipSelectHtml('hs_quickClipType', sp.clipType, "updateHasratMaterialChoice('clipType', this.value)")}</div>
    </div>
  </div>

  ${(() => {
    const g = p.gypsum || {};
    return `<div class="d-card">
      <div class="d-card-title">🧱 جبس بورد — مساحات إضافية (اختياري)</div>
      <div class="hasrat-specs-form">
        <div class="hs-group"><label>فلات أبيض (م²)</label><input type="number" id="gypsumWhiteM2" value="${g.whiteM2 ?? ''}" placeholder="مثال: 40" onchange="updGypsum('whiteM2', this.value)"></div>
        <div class="hs-group"><label>فلات أحمر / أخضر (م²)</label><input type="number" id="gypsumColorM2" value="${g.colorM2 ?? ''}" placeholder="مثال: 20" onchange="updGypsum('colorM2', this.value)"></div>
        <div class="hs-group"><label>بيت النور (متر طولي)</label><input type="number" id="gypsumLightM" value="${g.lightM ?? ''}" placeholder="مثال: 12" onchange="updGypsum('lightM', this.value)"></div>
      </div>
      <div style="font-size:11px;color:var(--text3);">الأساس بقى اختيار لكل فراغ في تاب «المسطحات»: فلات (مساحة الفراغ × سعر لونه) أو بيت نور (محيط الفراغ × 260) أو مفيش. الحمام أخضر والمطبخ أحمر وباقي الفراغات أبيض. الخانات فوق للأشكال غير المنتظمة بس وبتتضاف على حساب الفراغات. الأسعار توريد وتركيب: أبيض 360 ج/م²، أحمر وأخضر 410 ج/م²، بيت نور 260 ج/م طولي.</div>
    </div>`;
  })()}

  ${(() => {
    const ad = getAdhesiveSpec(getHasratSpecs());
    return `<div class="d-card">
      <div class="d-card-title">🧴 مادة تركيب البورسلين/السيراميك</div>
      <div class="hasrat-specs-form">
        <div class="hs-group"><label>النوع</label><select onchange="updateHasratMaterialChoice('adhesiveType', this.value)" style="padding:8px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);color:var(--text);">
          ${Object.entries(ADHESIVE_PRODUCTS).map(([k,v]) => `<option value="${k}" ${ad.key===k?'selected':''}>${v.label}</option>`).join('')}
        </select></div>
        <div class="hs-group"><label>سعر الشيكارة (ج)</label><input type="number" value="${ad.bagPrice}" onchange="updAdhesive('price', this.value)"></div>
        <div class="hs-group"><label>الاستهلاك (كجم/م²)</label><input type="number" step="0.1" value="${ad.rate}" onchange="updAdhesive('rate', this.value)"></div>
      </div>
      <div style="font-size:11px;color:var(--text3);">${ad.note}. الشيكارة 25 كجم. السعر والاستهلاك بيتحفظوا لكل منتج على حدة، والأسعار من قوائم مصرية بتاريخ 8 ديسمبر 2026.</div>
    </div>`;
  })()}

  <div class="d-card">
    <div class="d-card-title">🏢 دور الشقة (لبند الصواعد)</div>
    <div class="hasrat-specs-form">
      <div class="hs-group"><label>الدور</label><input type="number" min="1" step="1" value="${p.floorNumber ?? 1}" onchange="updFloorNumber(this.value)"></div>
      <div class="hs-group"><label>طول الصاعدة (متر)</label><input type="number" value="${(function(){ const spx = getHasratSpecs(); const r = getRiserSpec(spx); return r.length; })()}" readonly></div>
    </div>
    <div style="font-size:11px;color:var(--text3);">الدور الأول 50 متر، وكل دور فوقه +15 متر (50، 65، 80، 95، 110...). الصاعدة بتغذي بند الكهرباء بسلك 6 مم (3 موصلات) وخرطوم، بهالك السلك 12%.</div>
  </div>

  ${(() => {
    const spaces = spacesInOrder(p.spaces || []);
    if(!spaces.length) return '';
    return `<div class="d-card">
      <div class="d-card-title">🚫 سقف مش هيتمحر</div>
      <div class="hasrat-specs-form">
        ${spaces.map(s => `<div class="hs-group" style="display:flex;align-items:center;gap:8px;">
          <input type="checkbox" id="noCeil_${s.id}" ${s.noCeilingPlaster ? 'checked' : ''} onchange="updCeilingPlaster('${s.id}', this.checked)" style="width:18px;height:18px;">
          <label for="noCeil_${s.id}" style="margin:0;">${s.name || s.type || 'فراغ'}</label>
        </div>`).join('')}
      </div>
      <div style="font-size:11px;color:var(--text3);">علّم الفراغ اللي سقفه مش هيتحر، بيتشال من خامات ومصنعية محارة السقف.</div>
    </div>`;
  })()}

  ${(() => {
    const ct = p.customTile || {};
    const usesCustom = (p.spaces || []).some(s => s.floorTile === 'customSize' || s.wallTile === 'customSize');
    if(!usesCustom) return '';
    const missing = !(Number(ct.priceM2) > 0) || !(Number(ct.laborM2) > 0);
    return `<div class="d-card" style="border-color:rgba(192,57,43,0.35);">
      <div class="d-card-title">📏 المقاس المخصص — اكتب الرقمين بنفسك</div>
      <div class="hasrat-specs-form">
        <div class="hs-group"><label>سعر الخامة / م² (ج.م)</label><input type="number" id="customTilePriceM2" value="${ct.priceM2 ?? ''}" placeholder="مثال: 350" onchange="updCustomTile('priceM2', this.value)"></div>
        <div class="hs-group"><label>المصنعية / م² (ج.م)</label><input type="number" id="customTileLaborM2" value="${ct.laborM2 ?? ''}" placeholder="مثال: 200" onchange="updCustomTile('laborM2', this.value)"></div>
      </div>
      <div style="font-size:11px;color:${missing ? '#c0392b' : 'var(--text3)'};font-weight:${missing ? '700' : '400'};">
        ${missing ? '⚠️ لازم تدخل الرقمين — لو واحد منهم فاضي البند مش هيتحسب.' : 'الرقمين محفوظين في المشروع وبيتحسبوا في الحصر زي أي بند تاني.'}
      </div>
    </div>`;
  })()}

  <div id="hasratResults"></div>
  `;

  body.innerHTML = specsHtml;

  // Auto-run hasrat
  if(spaces.length) runHasrat();
  else {
    document.getElementById('hasratResults').innerHTML = `<div class="hasrat-empty"><div class="hasrat-empty-icon">📐</div>أضف غرف في تاب <b>مسطحات</b> أولاً</div>`;
  }
}

// dummy function block to keep original hasrat specs form inputs working — replaced by modal approach
function _hasrat_specs_placeholder() {
  // ── Build specs form (kept for backward compat, not rendered inline) ──
  const sp_unused = `
  <div class="d-card">
    <div class="d-card-title">⚙️ إعدادات الحصر
      <button class="btn-sm btn-sm-outline" onclick="hasratResetSpecs()" style="font-size:11px;">إعادة تعيين</button>
    </div>

    <div class="hasrat-specs-form" id="hasratSpecsForm">

      <div class="hs-group">
        <label>ارتفاع الحائط الافتراضي (سم)</label>
        <input type="number" id="hs_wallH" value="">
      </div>
      <div class="hs-group">
        <label>هالك داخلي %</label>
        <input type="number" id="hs_waste" value="">
      </div>
      <div class="hs-group">
        <label>سيلر مائي: لتر/م²</label>
        <input type="number" id="hs_rateSealer" value="${sp.rateSealer}" step="0.01">
      </div>
      <div class="hs-group">
        <label>سيلر مائي: حجم الجالون (لتر)</label>
        <input type="number" id="hs_packSealer" value="${sp.packSealer}">
      </div>
      <div class="hs-group">
        <label>سيلر حراري: م² / جالون</label>
        <input type="number" id="hs_thermalSealerAreaPerGallon" value="${sp.thermalSealerAreaPerGallon||70}">
      </div>
      <div class="hs-group">
        <label>مساحة سقف جيبسيوم بورد (م²)</label>
        <input type="number" id="hs_gypboardCeilingAreaM2" value="${sp.gypboardCeilingAreaM2||0}">
      </div>
      <div class="hs-group">
        <label>دايتون: كجم/م²</label>
        <input type="number" id="hs_rateDayton" value="${sp.rateDayton}" step="0.01">
      </div>
      <div class="hs-group">
        <label>دايتون: وزن الشيكارة (كجم)</label>
        <input type="number" id="hs_packDayton" value="${sp.packDayton}">
      </div>
      <div class="hs-group">
        <label>أكريلك: كجم/م²</label>
        <input type="number" id="hs_rateAcrylicPutty" value="${sp.rateAcrylicPutty}" step="0.01">
      </div>
      <div class="hs-group">
        <label>3030 بطانة: كجم/م²</label>
        <input type="number" id="hs_rate3030" value="${sp.rate3030}" step="0.01">
      </div>
      <div class="hs-group">
        <label>7070 أسقف: كجم/م²</label>
        <input type="number" id="hs_rate7070" value="${sp.rate7070}" step="0.01">
      </div>
      <div class="hs-group">
        <label>جوتن نهائي: كجم/م²</label>
        <input type="number" id="hs_rateJotunPlastic" value="${sp.rateJotunPlastic}" step="0.01">
      </div>
      <div class="hs-group">
        <label>حجر جلخ: م² / حجر</label>
        <input type="number" id="hs_stoneArea" value="${sp.stoneArea}">
      </div>
      <div class="hs-group">
        <label>صنفرة: متر/م²</label>
        <input type="number" id="hs_rateSandpaper" value="${sp.rateSandpaper}" step="0.01">
      </div>
      <div class="hs-group">
        <label>أكسيد: يكفي كام شيكارة</label>
        <input type="number" id="hs_oxideCoversBags" value="${sp.oxideCoversBags}">
      </div>
      <div class="hs-group">
        <label>أسمنت محارة: كجم/م²</label>
        <input type="number" id="hs_rateCementPlaster" value="${sp.rateCementPlaster}" step="0.1">
      </div>
    </div>
  </div>
  `;
  // end of placeholder — not rendered
}

function _hsNum(id, def) {
  const el = document.getElementById(id);
  if(!el) return def||0;
  return parseFloat(el.value) || def || 0;
}

// ── حراسة مقاسات الفتحات ──
// الفتحات بتتخزن بالمتر. القياسات الجاهزة في المحرر من 0.80×2.10 لباب لحد 2.00×1.40 لشباك،
// وأوسع فتحة سكنية معقولة أقل من ١٠ متر بمسافة كبيرة، وأصغر قيمة بالسنتيمتر (٣٠ سم) أكبر من ١٠ بكتير.
// فالحد الصارم ١٠ متر بيفصل بين الغلط الواضح (سنتيمتر متسجّل كمتر) والمقاسات الكبيرة الحقيقية،
// وأي حاجة بين ٦ و١٠ متر (أو أقل من ٤٠ سم عرض / ٨٠ سم ارتفاع) بتتحسب عادي وبتظهر كتنبيه بس.
const OPENING_LIMITS = { hardMaxM: 10, warnWidthM: 6, warnHeightM: 3.5, warnMinWidthM: 0.4, warnMinHeightM: 0.8 };
function openingSizeIssues(spaces){
  const blocks = [], warns = [];
  (spaces || []).forEach(space => {
    (space.openings || []).forEach((op, i) => {
      const isWin = op.type === 'window';
      const row = {
        space: space.name || space.type || 'فراغ',
        opening: op.label || (isWin ? 'شباك' : 'باب'),
        index: i + 1,
        width: op.width, height: op.height,
        fields: []
      };
      const check = (raw, field, warnHigh, warnLow) => {
        const v = parseFloat(raw);
        // نص مش رقم نظيف (زي "1,5" أو "2.5م") مايتحولش صامت لرقم غلط
        const textNotClean = typeof raw === 'string' && raw.trim() !== '' && !/^-?\d+(\.\d+)?$/.test(raw.trim());
        if(raw === '' || raw === null || raw === undefined || !isFinite(v) || textNotClean){ row.fields.push(field + ': مش رقم'); return 'block'; }
        if(v <= 0){ row.fields.push(field + ': صفر أو أقل'); return 'block'; }
        if(v >= OPENING_LIMITS.hardMaxM){ row.fields.push(field + ': ' + fmtN_h(v) + ' م — غالباً بالسنتيمتر'); return 'block'; }
        if(v > warnHigh || v < warnLow){ row.fields.push(field + ': ' + fmtN_h(v) + ' م — مقاس غير معتاد'); return 'warn'; }
        return null;
      };
      const wRes = check(op.width, 'العرض', OPENING_LIMITS.warnWidthM, OPENING_LIMITS.warnMinWidthM);
      const hRes = check(op.height, 'الارتفاع', OPENING_LIMITS.warnHeightM, OPENING_LIMITS.warnMinHeightM);
      if(wRes === 'block' || hRes === 'block') blocks.push(row);
      else if(wRes === 'warn' || hRes === 'warn') warns.push(row);
    });
  });
  return { blocks, warns };
}

window.hasratResetSpecs = function() {
  if(!confirm('إعادة تعيين كل إعدادات الحصر للقيم الافتراضية؟')) return;
  localStorage.removeItem('hasrat_specs_v1');
  document.getElementById('hasratSettingsModal')?.remove();
  if(document.getElementById('dashBody')) renderHasratTab(document.getElementById('dashBody'));
  toast('تم إعادة التعيين');
};

window.runHasrat = function() {
  // الإعدادات المحفوظة هي الأساس: الفورم لو مفتوح بيغلب، ولو مقفول مفيش أي كتابة
  const __savedSpecs = getHasratSpecs();
  const __formOpen = !!document.getElementById('hs_wallH');
  // ── Collect specs from form ──
  const sp = {
    defaultWallHeightCm: _hsNum('hs_wallH',280),
    INTERNAL_WASTE_PERCENT: _hsNum('hs_waste',10),
    rateSealer: _hsNum('hs_rateSealer',0.14), packSealer: _hsNum('hs_packSealer',9),
    thermalSealerAreaPerGallon: _hsNum('hs_thermalSealerAreaPerGallon',70)||70,
    gypboardCeilingAreaM2: _hsNum('hs_gypboardCeilingAreaM2',0),
    rateDayton: _hsNum('hs_rateDayton',1.35), packDayton: _hsNum('hs_packDayton',15),
    rateAcrylicPutty: _hsNum('hs_rateAcrylicPutty',0.45), packAcrylicPutty: 15,
    rate3030: _hsNum('hs_rate3030',0.20), pack3030: _hsNum('hs_pack3030',9)||9,
    rate7070: _hsNum('hs_rate7070',0.45), pack7070: _hsNum('hs_pack7070',9)||9,
    rateJotunPlastic: _hsNum('hs_rateJotunPlastic',0.45), packJotunPlastic: _hsNum('hs_packJotunPlastic',9)||9,
    stoneArea: _hsNum('hs_stoneArea',150),
    rateSandpaper: _hsNum('hs_rateSandpaper',0.07) || 0.07,
    oxideCoversBags: _hsNum('hs_oxideCoversBags',5),
    premiumPuttyAreaPerBag: 120,
    rateCementPlaster: _hsNum('hs_rateCementPlaster',7),
    rateSandPlaster: _hsNum('hs_rateSandPlaster',0.022),
    clipSpacingCm: _hsNum('hs_clipSpacingCm',20),
    cetoxRate: _hsNum('hs_cetoxRate',3.3), cetoxBagWeight: _hsNum('hs_cetoxBagWeight',25),
    jointWidthMm: _hsNum('hs_jointWidthMm',1.5), jointDepthMm: _hsNum('hs_jointDepthMm',7),
    groutDensity: _hsNum('hs_groutDensity',1.6), groutBagWeight: _hsNum('hs_groutBagWeight',5),
    groutType: document.getElementById('hs_groutType')?.value || getHasratSpecs().groutType || 'cetofill',
    clipType: document.getElementById('hs_clipType')?.value || getHasratSpecs().clipType || 'zak',
    clipWedgePrice: _hsNum('hs_clipWedgePrice',0.5),
    elecReceptionLamps:4, elecReceptionHolders:4, elecSpaceLamps:2, elecSpaceHolders:2,
    elecSwitchesPerSpace:2, elecSocketsPerSpace:2, elecFramesPerSpace:2, elecACSwitchPerAC:1,
    elecDataReception:2, elecDataRoom:1, elecJunctionBoxPerSpace:1, elecCeilingBoxPerLamp:1,
    elecLightWirePerLamp:15, elecSocketWirePerSocket:20, elecACWirePerPoint:20, elecConduitPerPoint:8,
    speakerWirePerSpeaker: 15,
    laborPaintPerM2: _hsNum('hs_laborPaintPerM2',95),
    laborPlasterPerM2: _hsNum('hs_laborPlasterPerM2',65),
    laborCeramicPerM2: _hsNum('hs_laborCeramicPerM2',150),
    laborElectricalPerApartment: _hsNum('hs_laborElectricalPerApartment',8000),
    laborPlumberPerWetSpace: _hsNum('hs_laborPlumberPerWetSpace',4000),
    laborACDrainPerUnit: _hsNum('hs_laborACDrainPerUnit',500),
    priceTileFloorM2: _hsNum('hs_priceTileFloorM2',0),
    priceTileWallM2: _hsNum('hs_priceTileWallM2',0),
    // شفاط بيلت ان — فاضية لحد ما العميل يحدد الأسعار
    fanPriceUnit: _hsNum('hs_fanPriceUnit',0),
    fanPriceDuctM: _hsNum('hs_fanPriceDuctM',0),
    fanPriceY: _hsNum('hs_fanPriceY',0),
    fanPriceElbowOpen: _hsNum('hs_fanPriceElbowOpen',0),
    fanPriceElbow90: _hsNum('hs_fanPriceElbow90',0),
    fanPriceFlexM: _hsNum('hs_fanPriceFlexM',0),
    fanPriceTapeClear: _hsNum('hs_fanPriceTapeClear',0),
    fanPriceTapeAlu: _hsNum('hs_fanPriceTapeAlu',0),
    fanPriceFoam: _hsNum('hs_fanPriceFoam',0),
    fanPriceClamp: _hsNum('hs_fanPriceClamp',0),
    priceCetoxBag: _hsNum('hs_priceCetoxBag',380) || 380,
    priceGroutBag: _hsNum('hs_priceCetofillCMB25',290),
    priceClipPack: _hsNum('hs_priceClipZak100',100),
    clipPackQty: 100,
    priceSealer: _hsNum('hs_priceSealer',390), priceDayton: _hsNum('hs_priceDayton',315),
    priceAcrylicPutty: _hsNum('hs_priceAcrylicPutty',420),
    price3030: _hsNum('hs_price3030',550), price7070: _hsNum('hs_price7070',1050),
    priceJotunPlastic: _hsNum('hs_priceJotunPlastic',3300),
    priceGrindingStone: _hsNum('hs_priceGrindingStone',150),
    priceSandpaperMeter: _hsNum('hs_priceSandpaperMeter',95),
    priceOxide: _hsNum('hs_priceOxide',15),
    pricePremiumPutty: 140,
    priceCementTon: _hsNum('hs_priceCementTon',4200),
    priceSandM3: _hsNum('hs_priceSandM3',250) || 250,
    priceArmoredDoor: _hsNum('hs_priceArmoredDoor',0),
    priceInnerDoor: _hsNum('hs_priceInnerDoor',8000),
    priceWindowPerM: _hsNum('hs_priceWindowPerM',5500),
    priceElectricalMaterials: _hsNum('hs_priceElectricalMaterials',28000),
    pricePlumbingMaterialsWetSpace: _hsNum('hs_pricePlumbingMaterialsWetSpace',6500),
    priceACDrainMaterialsUnit: _hsNum('hs_priceACDrainMaterialsUnit',900),
    rateScratchCement: _hsNum('hs_rateScratchCement',3.5),
    rateScratchSand: _hsNum('hs_rateScratchSand',0.006),
    priceCetofillCMB25: _hsNum('hs_priceCetofillCMB25',290),
    priceCapaColor5: _hsNum('hs_priceCapaColor5',428),
    priceTileGrout4: _hsNum('hs_priceTileGrout4',196),
    priceClipZak100: _hsNum('hs_priceClipZak100',100),
    priceClipApt100: _hsNum('hs_priceClipApt100',75),
    priceClipRubi100: _hsNum('hs_priceClipRubi100',504),
    transSealer:0, transDayton:0, transAcrylicPutty:0, trans3030:0, trans7070:0,
    transJotunPlastic:0, transGrindingStone:0, transSandpaper:0, transOxide:0,
    transPremiumPutty:0, transCement:0, transSand:0,
  };
  const savedDetailPrices = ensureHasratDetailedPrices(getHasratSpecs());
  Object.keys(HASRAT_DETAIL_PRICE_DEFAULTS).forEach(key => {
    sp[key] = _hsNum('hs_' + key, savedDetailPrices[key] ?? HASRAT_DETAIL_PRICE_DEFAULTS[key]);
  });
  ensureHasratDetailedPrices(sp);
  if(__formOpen){
    // الفورم مفتوح: احفظ اللي اتعدل، ومن غير ما تضيّع أي مفتاح مش موجود في الفورم
    saveHasratSpecs(Object.assign({}, __savedSpecs, sp));
  } else {
    // الفورم مقفول: احسب بالقيم المحفوظة زي ما هي، وما تكتبش إعدادات
    Object.keys(__savedSpecs).forEach(k => { if(__savedSpecs[k] !== undefined) sp[k] = __savedSpecs[k]; });
  }

  const p = currentProjectData;
  const rawSpaces = p.spaces || [];
  // حراسة: فتحات بمقاسات مش منطقية توقف التسعير والاعتماد لحد ما تتصلح
  const openingCheck = openingSizeIssues(rawSpaces);
  const openingIssues = openingCheck.blocks;
  const openingWarnings = openingCheck.warns;
  const quoteBlocked = openingIssues.length > 0;
  const heightCm = p.height !== undefined ? p.height : sp.defaultWallHeightCm;
  const projHeight = heightCm / 100; // convert cm to meters

  if(!rawSpaces.length) {
    document.getElementById('hasratResults').innerHTML = `<div class="hasrat-empty"><div class="hasrat-empty-icon">📐</div>أضف غرف في تاب <b>مسطحات</b> أولاً</div>`;
    return;
  }

  // ── Convert spaces from index.html format (length/width in meters) ──
  // index.html spaces have: length, width (in meters), type, openings (door/window with own dimensions)
  const waste = 1 + sp.INTERNAL_WASTE_PERCENT / 100; // النسبة العامة (مرجع للعرض بس)
  // هالك لكل خامة على حدة
  const wTile = 1 + Number(sp.wasteTilePercent ?? 10)/100;
  const wLargeTile = 1 + Number(sp.wasteLargeTilePercent ?? 15)/100;
  const wWallTile = 1 + Number(sp.wasteWallTilePercent ?? 10)/100;
  const wCement = 1 + Number(sp.wasteCementPercent ?? 7.5)/100;
  const wAgg = 1 + Number(sp.wasteAggPercent ?? 7.5)/100;
  const wAdibond = 1 + Number(sp.wasteAdibondPercent ?? 5)/100;
  const wFibre = 1 + Number(sp.wasteFibrePercent ?? 10)/100;
  const wAdhesive = 1 + Number(sp.wasteAdhesivePercent ?? 10)/100;
  const wGrout = 1 + Number(sp.wasteGroutPercent ?? 10)/100;
  const wClips = 1 + Number(sp.wasteClipsPercent ?? 10)/100;
  const wPaint = 1 + Number(sp.wastePaintPercent ?? 10)/100;
  const wWire = 1 + Number(sp.wasteWirePercent ?? 12)/100;
  const wGypsum = 1 + Number(sp.wasteGypsumPercent ?? 10)/100;
  const wMarble = 1 + Number(sp.wasteMarblePercent ?? 15)/100;
  const wKitchen = 1 + Number(sp.wasteKitchenPercent ?? 3)/100;
  const wInsulation = 1 + Number(sp.wasteInsulationPercent ?? 5)/100;
  const wFittings = 1 + Number(sp.wasteFittingsPercent ?? 5)/100;
  const LARGE_FORMAT_KEYS = ['porcelainEg60x120','porcelainImported60x120','porcelain50x150Eg','porcelain50x150Imp','porcelain60x180Eg','porcelain60x180Imp','customSize'];
  const clipSpacingM = sp.clipSpacingCm / 100;

  let totalFloorArea = 0, totalCeilingArea = 0;
  let totalWallGross = 0, totalOpenCalc = 0, totalWallNet = 0;
  let totalFloorTilesTheory = 0, totalFloorJoints = 0;
  let totalFloorSupplyArea = 0, totalWallSupplyArea = 0;
  let totalWallCeramicArea = 0, totalWallCeramicTiles = 0, totalWallCeramicJoints = 0;
  // باك سبلاش رخام المطبخ: المطبخ مابيدخلش سيراميك حوائط، ومساحته تروح للدهانات ناقص الباك سبلاش
  let totalKitchenBacksplashDeduct = 0;
  let receptionCount = 0, roomCount = 0, bathCount = 0, kitchenCount = 0;
  let acSpaceCount = 0, totalBTU = 0;
  // أبواب وشبابيك
  let totalDoorCount = 0, totalWindowWidthM = 0, windowDetails = [];

  const typeLabels = {room:'غرفة', reception:'ريسبشن', bathroom:'حمام', kitchen:'مطبخ', balcony:'بلكونة'};

  const isAdminHasrat = currentRole === 'admin';
  const ceramicCatalog = getCeramicCatalog(sp);
  // مقاس مخصص: لو السعر أو المصنعية فاضيين ماينفعش يتحسبوا صفر من غير تنبيه
  const customTileSpec = getCustomTileSpec();
  const usesCustomTile = rawSpaces.some(s => getFloorTileKey(s) === 'customSize' || ((s.type === 'bathroom' || s.type === 'kitchen') && getWallTileKey(s) === 'customSize'));
  const customTileIncomplete = usesCustomTile && (customTileSpec.priceM2 <= 0 || customTileSpec.laborM2 <= 0);
  const floorBreakdown = {}, wallBreakdown = {};
  let floorMaterialCost = 0, wallMaterialCost = 0, ceramicLaborCost = 0;
  let ceramicBeddingCementKg = 0, ceramicBeddingSandM3 = 0;
  let roomRows = '';
  let ceramicRows = '';
  let acRows = '';
  let lightingRows = '';
  let lightSpotCount = 0, lightSpotCupCount = 0, lightPlafon18WCount = 0;
  let lightApartmentDoorCount = 1;
  let lightBalconyWaterproofCount = 0;
  let lightRoomChandelierSetCount = 0;
  let lightReceptionSmallSetCount = 0;
  let lightReceptionLargeSetCount = 0;

  rawSpaces.forEach(space => {
    const Lm = (parseFloat(space.length)||0) / 100; // stored in cm
    const Wm = (parseFloat(space.width)||0) / 100;
    const Hm = projHeight; // from project height
    const floorArea = Lm * Wm;
    const perimeter = 2 * (Lm + Wm);
    const wallGross = perimeter * Hm;

    // openings — use actual dimensions if entered, fallback to standard
    const openings = space.openings || [];
    let openingsCalc = 0;
    let doorWidthM = 0;
    openings.forEach(op => {
      const opW = parseFloat(op.width) || (op.type === 'door' ? 0.9 : 1.0);
      const opH = parseFloat(op.height) || (op.type === 'door' ? 2.1 : 1.2);
      openingsCalc += opW * opH;
      if(op.type === 'door') {
        doorWidthM += opW;
        totalDoorCount++;
      } else if(op.type === 'window') {
        // أقل من متر يتحسب متر
        const billableW = Math.max(opW, 1.0);
        totalWindowWidthM += billableW;
        windowDetails.push({space: space.name||space.type||'غرفة', w: opW, billable: billableW});
      }
    });

    const wallNet = Math.max(wallGross - openingsCalc, 0);

    totalFloorArea += floorArea;
    totalCeilingArea += floorArea;
    totalWallGross += wallGross;
    totalOpenCalc += openingsCalc;
    totalWallNet += wallNet;

    // Floor tiles by selected material/size; default is ceramic 60×60
    const floorKey = getFloorTileKey(space);
    const floorSpec = ceramicCatalog[floorKey] || ceramicCatalog.ceramic60x60;
    const tileL = floorSpec.tileL, tileW = floorSpec.tileW;
    const tilesAlongL = Math.ceil(Lm / tileL);
    const tilesAlongW = Math.ceil(Wm / tileW);
    const tilesLayout = tilesAlongL * tilesAlongW;
    const tilesTheory = floorArea / (tileL * tileW);
    const floorJoints = ((tilesAlongL - 1) * Wm) + ((tilesAlongW - 1) * Lm);
    const floorSupplyArea = floorArea * (LARGE_FORMAT_KEYS.includes(floorKey) ? wLargeTile : wTile);
    const floorMatCost = floorSupplyArea * floorSpec.price;
    const floorLabCost = floorArea * floorSpec.labor;

    totalFloorSupplyArea += floorSupplyArea;
    totalFloorTilesTheory += tilesTheory;
    totalFloorJoints += floorJoints;
    floorMaterialCost += floorMatCost;
    ceramicLaborCost += floorLabCost;
    addCeramicBreakdown(floorBreakdown, floorKey, floorSpec.label, floorArea, floorSupplyArea, floorMatCost, floorLabCost);
    // Ceramic parquet and bathroom/kitchen floors consume cement + sand bedding
    if(floorKey === 'parquetCeramic20x120' || space.type === 'bathroom' || space.type === 'kitchen'){
      ceramicBeddingCementKg += floorArea * 9 * wCement;
      ceramicBeddingSandM3 += floorArea * 0.035 * wCement;
    }

    // مطبخ بباك سبلاش رخام: مفيش سيراميك حوائط، والمساحة تروح للدهانات ناقص الباك سبلاش
    const kitchenBs = space.type === 'kitchen' ? getSpaceBacksplashType(space) : null;
    if(space.type === 'kitchen' && kitchenBs !== 'none') {
      const kitchenWallNet = Math.max(perimeter * Hm - openingsCalc, 0);
      const backsplashArea = Math.max(perimeter - doorWidthM, 0) * 0.60;
      totalKitchenBacksplashDeduct += Math.min(backsplashArea, kitchenWallNet);
    }

    // سيراميك الحوائط للحمام دايماً، وللمطبخ بس لما مفيش باك سبلاش
    if(space.type === 'bathroom' || (space.type === 'kitchen' && kitchenBs === 'none')) {
      const wallCeramicGross = perimeter * Hm;
      const wallCeramicArea = Math.max(wallCeramicGross - openingsCalc, 0);
      const wallKey = getWallTileKey(space);
      const wallSpec = ceramicCatalog[wallKey] || (space.type === 'kitchen' ? ceramicCatalog.wall70x30 : ceramicCatalog.wall120x60);
      const wallTileL = wallSpec.tileL, wallTileW = wallSpec.tileW;
      const wallTilesTheory = wallCeramicArea / (wallTileL * wallTileW);
      const wallJoints = wallCeramicArea * ((1/wallTileL) + (1/wallTileW));
      const wallSupplyArea = wallCeramicArea * wWallTile;
      const wallMatCost = wallSupplyArea * wallSpec.price;
      const wallLabCost = wallCeramicArea * wallSpec.labor;

      totalWallCeramicArea += wallCeramicArea;
      totalWallSupplyArea += wallSupplyArea;
      totalWallCeramicTiles += wallTilesTheory;
      totalWallCeramicJoints += wallJoints;
      wallMaterialCost += wallMatCost;
      ceramicLaborCost += wallLabCost;
      addCeramicBreakdown(wallBreakdown, wallKey, wallSpec.label, wallCeramicArea, wallSupplyArea, wallMatCost, wallLabCost);

      ceramicRows += `<div class="hasrat-result-row">
        <span class="hasrat-result-label">🚿 ${space.name||space.type}: ${wallSpec.label}</span>
        <span class="hasrat-result-val">${fmtN_h(wallCeramicArea)} م²</span>
      </div>`;
    }

    // ── Lighting takeoff (بند الإضاءات) ──
    let spaceSpots = 0, spaceCups = 0, spacePlafons = 0, lightingRule = '';
    let spaceDoorOrDecorText = '';
    const lightNameType = String((space.name || '') + ' ' + (space.type || '')).toLowerCase();
    const isBalconyLight = space.type === 'balcony' || lightNameType.includes('بلكونة') || lightNameType.includes('بلكونه') || lightNameType.includes('تراس') || lightNameType.includes('balcony') || lightNameType.includes('terrace');

    if(isBalconyLight) {
      lightBalconyWaterproofCount += 1;
      lightingRule = 'بلكونة: كشاف ووتر بروف';
      spaceDoorOrDecorText = '1 كشاف ووتر بروف بلكونة';
    } else if(space.type === 'bathroom') {
      spaceSpots = 5;
      spaceCups = 5;
      lightingRule = 'حمام: 5 اسبوت + 5 كاسة';
    } else if(space.type === 'kitchen') {
      if(floorArea > 9) {
        spaceSpots = 6;
        spaceCups = 6;
        spacePlafons = 4;
        lightingRule = 'مطبخ أكبر من 9 م²';
      } else {
        spaceSpots = 4;
        spaceCups = 4;
        spacePlafons = 2;
        lightingRule = 'مطبخ حتى 9 م²';
      }
    } else if(space.type === 'room') {
      const qty = Math.max(0, Math.ceil(floorArea - 2));
      spaceSpots = qty;
      spaceCups = qty;
      lightRoomChandelierSetCount += 1;
      lightingRule = 'غرفة: المساحة - 2 + نجفة + أبليك';
      spaceDoorOrDecorText = ' + 1 نجفة + 1 أبليك';
    } else {
      const qty = Math.max(0, Math.ceil(floorArea - 4));
      spaceSpots = qty;
      spaceCups = qty;
      if(floorArea > 30) {
        lightReceptionLargeSetCount += 1;
        lightingRule = 'ريسبشن أكبر من 30 م²: المساحة - 4 + ليد بروفايل + 2 نجفة + 2 أبليك';
        spaceDoorOrDecorText = ' + 2 نجفة + 2 أبليك';
      } else {
        lightReceptionSmallSetCount += 1;
        lightingRule = 'ريسبشن حتى 30 م²: المساحة - 4 + ليد بروفايل + نجفة + 2 أبليك';
        spaceDoorOrDecorText = ' + 1 نجفة + 2 أبليك';
      }
    }
    lightSpotCount += spaceSpots;
    lightSpotCupCount += spaceCups;
    lightPlafon18WCount += spacePlafons;
    lightingRows += `<div class="hasrat-result-row">
      <span class="hasrat-result-label"><b>${space.name||space.type}</b> — ${lightingRule} <small style="color:var(--text3);font-weight:700;">(${fmtN_h(floorArea)} م²)</small></span>
      <span class="hasrat-result-val">${spaceSpots ? `${spaceSpots} اسبوت + ${spaceCups} كاسة` : ''}${spacePlafons ? ` + ${spacePlafons} بلوفونيرة 18 وات` : ''}${spaceDoorOrDecorText}</span>
    </div>`;

    if(space.type === 'room') roomCount++;
    else if(space.type === 'bathroom') bathCount++;
    else if(space.type === 'kitchen') kitchenCount++;
    else if(isBalconyLight) { /* بلكونة: لا تُحسب ريسبشن */ }
    else receptionCount++; // treat anything else as reception-style

    // AC load
    const baseRate = (space.type === 'room' || space.type === 'reception') ? 450 : 600;
    const btu = floorArea * baseRate;
    if(space.type !== 'bathroom' && space.type !== 'kitchen') {
      totalBTU += btu;
      acSpaceCount++;
      acRows += `<div class="hasrat-result-row">
        <span class="hasrat-result-label">${space.name||space.type}: ${fmtN_h(floorArea)} م²</span>
        <span class="hasrat-result-val">${Math.ceil(btu).toLocaleString('ar-EG-u-nu-latn')} BTU — ${recommendAC_h(btu)}</span>
      </div>`;
    }

    roomRows += `<div class="hasrat-result-row">
      <span class="hasrat-result-label"><b>${space.name||space.type}</b> (${fmtN_h(Lm)}×${fmtN_h(Wm)} م)</span>
      <span class="hasrat-result-val">أرضية: ${fmtN_h(floorArea)} — حوائط صافي: ${fmtN_h(wallNet)} م²</span>
    </div>`;
  });

  const wetSpaces = bathCount + kitchenCount;
  const spacesCount = rawSpaces.length;

  // ── Ceramic ──
  const allCeramicArea = totalFloorArea + totalWallCeramicArea;
  const allJoints = totalFloorJoints + totalWallCeramicJoints;
  const groutTypes = getHasratGroutTypes();
  const selectedGrout = groutTypes[sp.groutType] || groutTypes.cetofill;
  const clipTypes = getHasratClipTypes();
  const selectedClip = clipTypes[sp.clipType] || clipTypes.zak;
  sp.groutBagWeight = selectedGrout.bagWeight;
  sp.priceGroutBag = selectedGrout.price;
  sp.clipPackQty = selectedClip.packQty;
  sp.priceClipPack = selectedClip.packPrice;
  const clips = Math.ceil((allJoints / clipSpacingM) * wClips);
  const adhesive = getAdhesiveSpec(sp);
  const cetoxKg = allCeramicArea * adhesive.rate * wAdhesive;
  const cetoxBags = Math.ceil(cetoxKg / adhesive.bagWeight);
  const groutLiters = allJoints * sp.jointWidthMm * sp.jointDepthMm / 1000;
  const groutKg = groutLiters * sp.groutDensity * wGrout;
  const groutBags = Math.ceil(groutKg / sp.groutBagWeight);
  const clipBoxes = Math.ceil(clips / Math.max(sp.clipPackQty,1));

  // ── سكريد أرضيات: بيظهر بس على الأرضيات اللي متحددلها بورسلين 60×120 أو أكبر ──
  const SCREED_TILE_KEYS = ['porcelainEg60x120','porcelainImported60x120','porcelain50x150Eg','porcelain50x150Imp','porcelain60x180Eg','porcelain60x180Imp','customSize'];
  const screedSpaces = rawSpaces.filter(s => SCREED_TILE_KEYS.includes(getFloorTileKey(s)));
  const screedArea = screedSpaces.reduce((sum, s) => sum + ((parseFloat(s.length)||0)/100) * ((parseFloat(s.width)||0)/100), 0);
  const screedThicknessM = Number(sp.screedThicknessCm ?? 5) / 100;
  const screedVolume = screedArea * screedThicknessM;
  const screedCementKg = screedVolume * Number(sp.screedCementKgM3 ?? 350) * wCement;
  const screedSandM3 = screedVolume * Number(sp.screedSandM3PerM3 ?? 0.45) * wCement;
  const screedAggM3 = screedVolume * Number(sp.screedAggM3PerM3 ?? 0.45) * wAgg;
  const screedAdibondL = screedArea * Number(sp.screedAdibondLPerM2 ?? 0.25) * wAdibond;
  const screedFibreBags = Math.ceil((screedVolume * wFibre) / 0.5);
  const screedCementCost = (screedCementKg / 1000) * Number(sp.priceCementTon ?? 4400);
  const screedSandCost = screedSandM3 * Number(sp.priceSandM3 ?? 250);
  const screedAggCost = screedAggM3 * Number(sp.priceAggregateM3 ?? 650);
  const screedAdibondCost = screedAdibondL * Number(sp.priceAdibondL ?? 185);
  const screedFibreCost = screedFibreBags * Number(sp.priceFibreBag ?? 100);
  const screedMaterialCost = screedCementCost + screedSandCost + screedAggCost + screedAdibondCost + screedFibreCost;
  const laborScreed = screedArea * Number(sp.laborScreedM2 ?? 120);
  // ── التشوين: 200 ج للدور الأول + 50 ج لكل دور أعلى ──
  const tashweenFloor = getRiserSpec(sp).floor;
  const tashweenCost = Number(sp.tashweenBaseEGP ?? 200) + Number(sp.tashweenPerFloorEGP ?? 50) * (tashweenFloor - 1);

  // ── Paint ──
  const paintArea = Math.max(totalWallNet - totalWallCeramicArea - totalKitchenBacksplashDeduct, 0);
  const ceilingPaintArea = totalCeilingArea;
  const plasterArea = totalWallNet;
  // سقف المحارة: مساحة سقف كل فراغ = مساحته، إلا الفراغات المعلّم عليها «سقفه مش هيتمحر»
  const ceilingPlasterArea = rawSpaces.filter(s => !s.noCeilingPlaster).reduce((sum, s) => sum + ((parseFloat(s.length)||0)/100) * ((parseFloat(s.width)||0)/100), 0);

  const sealerQty = Math.ceil((paintArea * sp.rateSealer * wPaint) / sp.packSealer);
  const thermalSealerQty = sp.gypboardCeilingAreaM2 > 0 ? Math.ceil(sp.gypboardCeilingAreaM2 / sp.thermalSealerAreaPerGallon) : 0;
  const daytonQty = Math.ceil((paintArea * sp.rateDayton * wPaint) / sp.packDayton);
  const acrylicQty = Math.ceil((paintArea * sp.rateAcrylicPutty * wPaint) / (sp.packAcrylicPutty||15));
  const p3030Qty = Math.ceil((paintArea * sp.rate3030 * wPaint) / (sp.pack3030||9));
  const p7070Qty = Math.ceil((ceilingPaintArea * sp.rate7070 * wPaint) / (sp.pack7070||9));
  const jotunQty = Math.ceil(paintArea / (Number(sp.jotunBucketCoverageM2) || 110));
  const stoneQty = Math.ceil(paintArea / sp.stoneArea);
  const sandpaperQty = Math.ceil(paintArea * sp.rateSandpaper);
  const oxideQty = Math.ceil((daytonQty + acrylicQty) / sp.oxideCoversBags);
  const premiumQty = Math.ceil(paintArea / sp.premiumPuttyAreaPerBag);

  // ── Plaster ──
  const cementKg = plasterArea * sp.rateCementPlaster * wCement;
  const sandM3 = plasterArea * sp.rateSandPlaster * wCement;
  const ceilingCementKg = ceilingPlasterArea * sp.rateCementPlaster * wCement;
  const ceilingSandM3 = ceilingPlasterArea * sp.rateSandPlaster * wCement;
  const scratchCementKg = plasterArea * (sp.rateScratchCement || 3.5) * wCement;
  const scratchSandM3 = plasterArea * (sp.rateScratchSand || 0.006) * wCement;
  const totalPlasterCementKg = cementKg + ceilingCementKg + scratchCementKg;
  const totalPlasterSandM3 = sandM3 + ceilingSandM3 + scratchSandM3;
  const cementTon = totalPlasterCementKg / 1000;

  // ── Electrical ──
  const lamps = receptionCount * sp.elecReceptionLamps + (spacesCount - receptionCount) * sp.elecSpaceLamps;
  const holders = receptionCount * sp.elecReceptionHolders + (spacesCount - receptionCount) * sp.elecSpaceHolders;
  const switches_e = spacesCount * sp.elecSwitchesPerSpace;
  const sockets = spacesCount * sp.elecSocketsPerSpace;
  const baseFrames = spacesCount * sp.elecFramesPerSpace;
  const acSwitches = acSpaceCount * sp.elecACSwitchPerAC;
  const dataPoints = receptionCount * sp.elecDataReception + roomCount * sp.elecDataRoom;
  const ceilingBoxes = lamps * sp.elecCeilingBoxPerLamp;
  const junctionBoxes = Math.ceil(spacesCount * sp.elecJunctionBoxPerSpace);
  const allFrames = baseFrames + acSwitches + dataPoints;
  const magicBoxes = switches_e + sockets + acSwitches + dataPoints;
  const lightWire = Math.ceil(lamps * sp.elecLightWirePerLamp * wWire);
  const socketWire = Math.ceil(sockets * sp.elecSocketWirePerSocket * wWire);
  const acWire = Math.ceil(acSpaceCount * sp.elecACWirePerPoint * wWire);
  const conduit = Math.ceil((lamps + switches_e + sockets + acSwitches + dataPoints) * sp.elecConduitPerPoint * wWire);
  const speakers = receptionCount * 2 + roomCount;
  const speakerWire = Math.ceil(speakers * sp.speakerWirePerSpeaker * wWire);

  // ── Electrical Finishing Detailed Takeoff (تشطيب كهرباء) ──
  const eCeil = (n) => Math.ceil(Number(n) || 0);
  const eAdd = (obj, key, qty) => { obj[key] = eCeil((obj[key] || 0) + (Number(qty) || 0)); };
  const eTxt = (v) => String(v || '').toLowerCase();
  const eKind = (space) => {
    const n = eTxt((space.name || '') + ' ' + (space.type || ''));
    if(space.type === 'bathroom' || n.includes('حمام') || n.includes('bath')) return 'bathroom';
    if(space.type === 'kitchen' || n.includes('مطبخ') || n.includes('kitchen')) return 'kitchen';
    if(space.type === 'balcony' || n.includes('بلكونة') || n.includes('بلكونه') || n.includes('تراس') || n.includes('balcony') || n.includes('terrace')) return 'balcony';
    if(n.includes('ماستر') || n.includes('master')) return 'master';
    if(n.includes('طرقة') || n.includes('طرقه') || n.includes('ممر') || n.includes('corridor')) return 'corridor';
    if(n.includes('ريسبشن') || n.includes('reception') || n.includes('living')) return 'reception';
    return 'room';
  };
  const eIsAcSpace = (space, kind) => {
    if(kind === 'bathroom' || kind === 'kitchen' || kind === 'balcony') return false;
    if(space.acEnabled === false) return false;
    if(space.acEnabled === true) return true;
    return kind === 'reception' || kind === 'room' || kind === 'master';
  };
  const eNeedsAcBreaker = (space, kind) => {
    if(kind === 'bathroom' || kind === 'kitchen' || kind === 'balcony') return false;
    if(space.acEnabled === false) return false;
    return true;
  };

  let eReceptionCount = 0, eRoomLikeCount = 0, eAcCount = 0;
  let eReceptionLedProfileM = 0, eReceptionLedProfileCost = 0;
  const eFoundation = { boxes:0, acBoxes:0, bellBox:1, bellSwitchBox:1, dataPanelVenus:1, conduitMeters:conduit, conduitRolls:Math.ceil(conduit/40), wire15Rolls:0, wire3Rolls:0, acWire4M:0, acWire6M:0 };
  const eFinish = {
    normalSwitch:0, deviatirSwitch:0, digitorySwitch:0, doubleSwitch:0, socket:0, schuko:0, triple:0, usb:0, tv:0, net:0, emergency:0,
    heaterSwitch:0, acSwitch:0, acBushFrame:0, bellModule:1, waterproofFace:0, halfCaps:10, soundControl:0
  };
  // لوحة هاجر حسب عدد الفراغات: أكثر من 4 فراغات = 24 خط، وما دون ذلك = 16 خط كقاعدة تشغيلية افتراضية
  const ePanelBoard24 = spacesCount > 4 ? 1 : 0;
  const ePanelBoard16 = spacesCount > 4 ? 0 : 1;
  const ePanel = {
    board24: ePanelBoard24,
    board16: ePanelBoard16,
    breaker16Lighting: 0,
    breaker20Sockets: 0,
    breaker40Kitchen: 0,
    breaker40AC: 0,
    breaker63Heater: 0,
    breaker63AC: 0,
    doubleBreaker63: 1,
    earthLeakage63: 1
  };

  rawSpaces.forEach(space => {
    const kind = eKind(space);
    const Lm = (parseFloat(space.length)||0) / 100;
    const Wm = (parseFloat(space.width)||0) / 100;
    const area = Lm * Wm;
    const finishMultiplier = (kind === 'reception' && area > 25) || ((kind === 'room' || kind === 'master') && area > 20) || (kind === 'kitchen' && area > 12) ? 1.5 : 1;

    if(kind === 'reception') {
      eReceptionCount++;
      ePanel.breaker16Lighting += area > 60 ? 3 : 1;
      ePanel.breaker20Sockets += area > 60 ? 3 : 1;
      eFoundation.boxes += eCeil(area);
      eReceptionLedProfileM += Lm * 2;
      eAdd(eFinish,'normalSwitch',6 * finishMultiplier);
      eAdd(eFinish,'socket',10 * finishMultiplier);
      eAdd(eFinish,'emergency',1 * finishMultiplier);
      eAdd(eFinish,'tv',1 * finishMultiplier);
      eAdd(eFinish,'triple',2 * finishMultiplier);
      eAdd(eFinish,'schuko',2 * finishMultiplier);
    } else if(kind === 'room') {
      eRoomLikeCount++;
      ePanel.breaker16Lighting += 1;
      ePanel.breaker20Sockets += 1;
      eFoundation.boxes += 11;
      eAdd(eFinish,'deviatirSwitch',2 * finishMultiplier);
      eAdd(eFinish,'normalSwitch',3 * finishMultiplier);
      eAdd(eFinish,'socket',8 * finishMultiplier);
      eAdd(eFinish,'triple',2 * finishMultiplier);
      eAdd(eFinish,'schuko',2 * finishMultiplier);
      eAdd(eFinish,'emergency',1 * finishMultiplier);
      eAdd(eFinish,'usb',1 * finishMultiplier);
      eAdd(eFinish,'tv',1 * finishMultiplier);
    } else if(kind === 'master') {
      eRoomLikeCount++;
      ePanel.breaker16Lighting += 1;
      ePanel.breaker20Sockets += 1;
      eFoundation.boxes += 11;
      eAdd(eFinish,'digitorySwitch',3 * finishMultiplier);
      eAdd(eFinish,'normalSwitch',5 * finishMultiplier);
      eAdd(eFinish,'socket',8 * finishMultiplier);
      eAdd(eFinish,'triple',2 * finishMultiplier);
      eAdd(eFinish,'schuko',2 * finishMultiplier);
      eAdd(eFinish,'emergency',1 * finishMultiplier);
      eAdd(eFinish,'usb',1 * finishMultiplier);
      eAdd(eFinish,'tv',1 * finishMultiplier);
    } else if(kind === 'kitchen') {
      ePanel.breaker16Lighting += 1;
      ePanel.breaker40Kitchen += 3;
      eFoundation.boxes += 15;
      eAdd(eFinish,'socket',10 * finishMultiplier);
      eAdd(eFinish,'schuko',5 * finishMultiplier);
      eAdd(eFinish,'triple',3 * finishMultiplier);
      eAdd(eFinish,'normalSwitch',4 * finishMultiplier);
    } else if(kind === 'bathroom') {
      ePanel.breaker16Lighting += 1;
      ePanel.breaker20Sockets += 1;
      ePanel.breaker63Heater += 1;
      eFoundation.boxes += 5;
      eAdd(eFinish,'normalSwitch',4);
      eAdd(eFinish,'socket',3);
      eAdd(eFinish,'waterproofFace',1);
      eAdd(eFinish,'heaterSwitch',1);
    } else if(kind === 'corridor') {
      eFoundation.boxes += 6;
      eAdd(eFinish,'digitorySwitch',4);
      eAdd(eFinish,'emergency',1);
      eAdd(eFinish,'socket',5);
    }

    if(eIsAcSpace(space, kind)) {
      eAcCount++;
      eFoundation.acBoxes += 1;
      eAdd(eFinish,'acBushFrame',1);
      eAdd(eFinish,'acSwitch',1);
      const hp = parseFloat(space.acHp || space.acHP || 3) || 3;
      if(hp > 3) eFoundation.acWire6M += 20; else eFoundation.acWire4M += 20;
    }
    if(eNeedsAcBreaker(space, kind)) {
      const hp = parseFloat(space.acHp || space.acHP || 3) || 3;
      if(hp > 3) ePanel.breaker63AC += 1; else ePanel.breaker40AC += 1;
    }
  });

  eFoundation.boxes = eCeil(eFoundation.boxes);
  eFoundation.wire15Rolls = eCeil((eReceptionCount * 1) + (Math.ceil(eRoomLikeCount / 2) * 1.5));
  eFoundation.wire3Rolls = eCeil((eReceptionCount * 1) + (Math.ceil(eRoomLikeCount / 2) * 1));
  eReceptionLedProfileM = eCeil(eReceptionLedProfileM);
  eReceptionLedProfileCost = eReceptionLedProfileM * 220;

  const eOnePlace = eFinish.normalSwitch + eFinish.deviatirSwitch + eFinish.digitorySwitch + eFinish.doubleSwitch + eFinish.net + eFinish.tv + eFinish.socket + eFinish.usb + eFinish.heaterSwitch;
  const eTwoPlace = eFinish.schuko + eFinish.triple + eFinish.emergency + eFinish.bellModule + eFinish.soundControl;
  const eUsedPlaces = eOnePlace + (eTwoPlace * 2);
  const eChassis = Math.ceil(eUsedPlaces / 3);
  const eRawCaps = (eChassis * 3) - eUsedPlaces;
  // حد أدنى للسدادات في المشروع: لو الحساب أقل من أو يساوي 10، تظهر 10 سدادات.
  const eCaps = Math.max(10, eRawCaps);
  const eFaceplates = eChassis + eFinish.acBushFrame + eFinish.waterproofFace;
  const eBreaker40Total = ePanel.breaker40Kitchen + ePanel.breaker40AC;
  const eBreaker63Total = ePanel.breaker63Heater + ePanel.breaker63AC;
  const eBreakersTotal = ePanel.breaker16Lighting + ePanel.breaker20Sockets + eBreaker40Total + eBreaker63Total + ePanel.doubleBreaker63 + ePanel.earthLeakage63;
  const eFmt = (n) => (Math.ceil(Number(n) || 0)).toLocaleString('ar-EG-u-nu-latn');
  const electricalFinishingHtml = `
    <div class="d-card">
      <div class="hasrat-section-title">خامساً: تشطيب كهرباء</div>
      <div class="h-sub-card">
        <div class="h-sub-card-title">أ) التأسيس</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">علب تأسيس الفراغات</span><span class="hasrat-result-val">${eFmt(eFoundation.boxes)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">علب تكييف للفراغات المكيفة فقط</span><span class="hasrat-result-val">${eFmt(eFoundation.acBoxes)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">علبة الجرس</span><span class="hasrat-result-val">1</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">علبة مفتاح الجرس</span><span class="hasrat-result-val">1</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">لفة سلك 1.5 مم شعر للإنارة</span><span class="hasrat-result-val">${eFmt(eFoundation.wire15Rolls)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">لفة سلك 3 مم شعر للبرايز</span><span class="hasrat-result-val">${eFmt(eFoundation.wire3Rolls)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">سلك تكييف 4 مم شعر</span><span class="hasrat-result-val">${eFmt(eFoundation.acWire4M)} متر</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">سلك تكييف 6 مم شعر</span><span class="hasrat-result-val">${eFmt(eFoundation.acWire6M)} متر</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">خرطوم كهرباء</span><span class="hasrat-result-val">${eFmt(eFoundation.conduitMeters)} متر = ${eFmt(eFoundation.conduitRolls)} لفة</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">ليد بروفايل ريسبشن</span><span class="hasrat-result-val">${eFmt(eReceptionLedProfileM)} متر — ${eFmt(eReceptionLedProfileCost)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">لوحة داتا فينوس</span><span class="hasrat-result-val">${eFmt(eFoundation.dataPanelVenus)} <small style="color:var(--text3);">(1 لكل مشروع)</small></span></div>
      </div>
      <div class="h-sub-card" style="margin-top:12px;">
        <div class="h-sub-card-title">ب) لوحة الكهرباء والقواطع</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">لوحة هاجر 24 خط</span><span class="hasrat-result-val">${eFmt(ePanel.board24)} <small style="color:var(--text3);">(أكثر من 4 فراغات)</small></span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">لوحة هاجر 16 خط</span><span class="hasrat-result-val">${eFmt(ePanel.board16)} <small style="color:var(--text3);">(حتى 4 فراغات)</small></span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">قاطع 16 أمبير 4.5 كيلو</span><span class="hasrat-result-val">${eFmt(ePanel.breaker16Lighting)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">قاطع 20 أمبير 4.5 كيلو</span><span class="hasrat-result-val">${eFmt(ePanel.breaker20Sockets)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">قاطع 40 أمبير 4.5 كيلو</span><span class="hasrat-result-val">${eFmt(eBreaker40Total)} <small style="color:var(--text3);">(مطبخ: ${eFmt(ePanel.breaker40Kitchen)} — تكييف حتى 3 حصان: ${eFmt(ePanel.breaker40AC)})</small></span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">قاطع 63 أمبير 4.5 كيلو</span><span class="hasrat-result-val">${eFmt(eBreaker63Total)} <small style="color:var(--text3);">(سخان: ${eFmt(ePanel.breaker63Heater)} — تكييف أكبر من 3 حصان: ${eFmt(ePanel.breaker63AC)})</small></span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">قاطع ثنائي 63 أمبير</span><span class="hasrat-result-val">${eFmt(ePanel.doubleBreaker63)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مفتاح إيرث ليكدج 63 أمبير</span><span class="hasrat-result-val">${eFmt(ePanel.earthLeakage63)} <small style="color:var(--text3);">(1 لكل مشروع)</small></span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label"><b>إجمالي القواطع والحمايات</b></span><span class="hasrat-result-val">${eFmt(eBreakersTotal)}</span></div>
      </div>
      <div class="h-sub-card" style="margin-top:12px;">
        <div class="h-sub-card-title">ج) التشطيب</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">الشاسيهات 3 أماكن</span><span class="hasrat-result-val">${eFmt(eChassis)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">الوشوش الإجمالية</span><span class="hasrat-result-val">${eFmt(eFaceplates)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مفاتيح إنارة عادية</span><span class="hasrat-result-val">${eFmt(eFinish.normalSwitch)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مفاتيح ديفيتير</span><span class="hasrat-result-val">${eFmt(eFinish.deviatirSwitch)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مفاتيح ديجاتوري</span><span class="hasrat-result-val">${eFmt(eFinish.digitorySwitch)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">برايز عادية</span><span class="hasrat-result-val">${eFmt(eFinish.socket)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">برايز شوكو</span><span class="hasrat-result-val">${eFmt(eFinish.schuko)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">برايز ثلاثي</span><span class="hasrat-result-val">${eFmt(eFinish.triple)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">USB</span><span class="hasrat-result-val">${eFmt(eFinish.usb)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">لقمة دش</span><span class="hasrat-result-val">${eFmt(eFinish.tv)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">لقمة نت</span><span class="hasrat-result-val">${eFmt(eFinish.net)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">كشاف طوارئ</span><span class="hasrat-result-val">${eFmt(eFinish.emergency)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مفتاح سخان</span><span class="hasrat-result-val">${eFmt(eFinish.heaterSwitch)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مفتاح تكييف</span><span class="hasrat-result-val">${eFmt(eFinish.acSwitch)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">شاسيه بوش للتكييف</span><span class="hasrat-result-val">${eFmt(eFinish.acBushFrame)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">لقمة الجرس</span><span class="hasrat-result-val">${eFmt(eFinish.bellModule)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">وش ووتر بروف</span><span class="hasrat-result-val">${eFmt(eFinish.waterproofFace)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">السدادات</span><span class="hasrat-result-val">${eFmt(eCaps)}</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">نصف سدادة ثابتة للشقة</span><span class="hasrat-result-val">${eFmt(eFinish.halfCaps)}</span></div>
      </div>

    </div>
  `;

  // ── Plumbing ──

  const plPipeBR34 = Math.ceil(wetSpaces * 10);
  const plBuriedValve34 = Math.ceil(wetSpaces * (4/3));
  const plThreadElbow = Math.ceil(wetSpaces * (70/3));
  const plThreadTee = Math.ceil(wetSpaces * (25/3));
  const plWeldElbow45 = Math.ceil(wetSpaces * (25/3));
  const plWeldElbow = Math.ceil(wetSpaces * (160/3));
  const plWeldTee = Math.ceil(wetSpaces * 40);
  const plFemaleAdaptor = Math.ceil(wetSpaces * (10/3));
  const plWeldCoupling = Math.ceil(wetSpaces * (25/3));
  const plFlexHose = Math.ceil(wetSpaces * (4/3));
  const plNickelNipple = Math.ceil(wetSpaces * (8/3));
  const plTeflonRoll = Math.ceil(wetSpaces * (4/3));
  const plHalfPlug = Math.ceil(wetSpaces * (70/3));
  const plBallValveTap = Math.ceil(wetSpaces * (2/3));
  // بلاعات الصرف: لكل حمام 1 بلاعة 3 بوصة، ولكل مطبخ 1 بلاعة 2 بوصة
  const drainSmart3 = bathCount;
  const drainSmart2 = kitchenCount;
  const drainT15 = bathCount * 2;
  const drainY15 = bathCount * 2;
  // غراء حار: لكل فراغ سباكة 1/4 كيلو
  const plHotGlueQuarterKg = wetSpaces > 0 ? wetSpaces : 0;

  // AC Drain
  const acDrainPipe1 = acSpaceCount * 10;
  const acDrainReducer = acSpaceCount;
  const acDrainElbow45 = acSpaceCount * 3;
  const acDrainElbow90 = acSpaceCount * 2;
  const acDrainClamps = acSpaceCount * 10;
  const acDrainYBranch = acSpaceCount > 0 ? 3 : 0;
  // غراء حار لصرف التكييف: من 1 إلى 3 تكييف = 1/4 كيلو، أكثر من 3 = 2 × ربع كيلو
  const acHotGlueQuarterKg = acSpaceCount <= 0 ? 0 : (acSpaceCount <= 3 ? 1 : 2);

  // ── Plumbing Finishing & Marble ──
  const bathSpacesList = rawSpaces.filter(s => s.type === 'bathroom');
  const kitchenSpacesList = rawSpaces.filter(s => s.type === 'kitchen');
  const toiletFloorCount = bathSpacesList.filter(s => getBathroomToiletType(s) === 'floor').length;
  const toiletConcealedCount = bathSpacesList.filter(s => getBathroomToiletType(s) === 'concealed').length;
  const bathroomToiletRows = bathSpacesList.map(s => `<div class="hasrat-result-row"><span class="hasrat-result-label">${s.name || 'حمام'} — نوع القاعدة</span><span class="hasrat-result-val">${bathroomToiletLabel(getBathroomToiletType(s))}</span></div>`).join('');
  const kitchenMarbleBreakdown = kitchenSpacesList.map(s => ({
    name: s.name || 'مطبخ',
    type: getKitchenMarbleType(s),
    length: getKitchenMarbleLength(s)
  }));
  const kitchenMarbleRows = kitchenMarbleBreakdown.map(m => `<div class="hasrat-result-row"><span class="hasrat-result-label">${m.name} — ${kitchenMarbleLabel(m.type)}</span><span class="hasrat-result-val">${fmtN_h(m.length)} متر</span></div>`).join('');
  // باك سبلاش المطبخ — (محيط المطبخ − عرض الباب) × 0.60 م — مطبخ فقط
  const KITCHEN_BACKSPLASH_HEIGHT_M = 0.60;
  const kitchenBacksplashType = getBacksplashMarbleType();
  const kitchenBacksplashBreakdown = kitchenSpacesList.map(s => {
    const Lm = (parseFloat(s.length)||0) / 100, Wm = (parseFloat(s.width)||0) / 100;
    const perimeter = 2 * (Lm + Wm);
    const doorWidth = (s.openings||[]).filter(o => o.type !== 'window').reduce((sum,o) => sum + (parseFloat(o.width) || 0.85), 0);
    const netLength = Math.max(perimeter - doorWidth, 0);
    return {name: s.name || 'مطبخ', perimeter, doorWidth, netLength, area: netLength * KITCHEN_BACKSPLASH_HEIGHT_M};
  });
  const kitchenBacksplashArea = kitchenBacksplashBreakdown.reduce((sum,b) => sum + b.area, 0);
  const kitchenBacksplashRows = kitchenBacksplashBreakdown.map(b => `<div class="hasrat-result-row"><span class="hasrat-result-label">${b.name} — باك سبلاش ${backsplashMarbleLabel(kitchenBacksplashType)} (${fmtN_h(b.netLength)} م صافي × 60 سم)</span><span class="hasrat-result-val">${fmtN_h(b.area)} م²</span></div>`).join('');
  const kitchenSupplyBreakdown = kitchenSpacesList.map(s => {
    const Lm = (parseFloat(s.length)||0) / 100;
    const Wm = (parseFloat(s.width)||0) / 100;
    const perimeter = 2 * (Lm + Wm);
    const supplyLength = Math.max(perimeter - 3, 0);
    const lowerM3 = supplyLength * 0.90 * 0.60;
    const upperM3 = supplyLength * 0.90 * 0.38;
    const totalM3 = lowerM3 + upperM3;
    return {
      name: s.name || 'مطبخ',
      perimeter,
      supplyLength,
      lowerM3,
      upperM3,
      totalM3,
      material: getKitchenSupplyMaterial(s),
      hood: getKitchenHoodType(s)
    };
  });
  const kitchenSupplyRows = kitchenSupplyBreakdown.map(k => `<div class="hasrat-result-row"><span class="hasrat-result-label">${k.name} — ${kitchenSupplyMaterialLabel(k.material)} + هود ${kitchenHoodLabel(k.hood)}</span><span class="hasrat-result-val">${fmtN_h(k.totalM3)} م³ <small style="color:var(--text3);font-weight:700;">(سفلي ${fmtN_h(k.lowerM3)} + علوي ${fmtN_h(k.upperM3)} — طول ${fmtN_h(k.supplyLength)} م)</small></span></div>`).join('');

  // ── Pricing ──
  const cSealer = itemCost_h(sealerQty, sp.priceSealer, sp.transSealer);
  const cDayton = itemCost_h(daytonQty, sp.priceDayton, sp.transDayton);
  const cAcrylic = itemCost_h(acrylicQty, sp.priceAcrylicPutty, sp.transAcrylicPutty);
  const c3030 = itemCost_h(p3030Qty, sp.price3030, sp.trans3030);
  const c7070 = itemCost_h(p7070Qty, sp.price7070, sp.trans7070);
  const cJotun = itemCost_h(jotunQty, sp.priceJotunPlastic, sp.transJotunPlastic);
  const cStone = itemCost_h(stoneQty, sp.priceGrindingStone, sp.transGrindingStone);
  const cSandpaper = itemCost_h(sandpaperQty, sp.priceSandpaperMeter, sp.transSandpaper);
  const cOxide = itemCost_h(oxideQty, sp.priceOxide, sp.transOxide);
  const cPremium = itemCost_h(premiumQty, sp.pricePremiumPutty, sp.transPremiumPutty);
  const paintTotal = cSealer+cDayton+cAcrylic+c3030+c7070+cJotun+cStone+cSandpaper+cOxide+cPremium;

  const cCement = itemCost_h(cementTon, sp.priceCementTon, sp.transCement);
  const cSand = itemCost_h(totalPlasterSandM3, sp.priceSandM3, sp.transSand);
  const plasterTotal = cCement + cSand;
  const ceramicBeddingCementTon = ceramicBeddingCementKg / 1000;
  const ceramicBeddingCementCost = ceramicBeddingCementTon * sp.priceCementTon;
  const ceramicBeddingSandCost = ceramicBeddingSandM3 * sp.priceSandM3;
  const ceramicBeddingTotal = ceramicBeddingCementCost + ceramicBeddingSandCost;

  const tileFloorCost = floorMaterialCost;
  const tileWallCost = wallMaterialCost;
  const cetoxCost = cetoxBags * adhesive.bagPrice;
  const groutCost = groutBags * sp.priceGroutBag;
  const clipUnitCost = (sp.priceClipPack / Math.max(sp.clipPackQty,1)) + (Number(sp.clipWedgePrice)||0);
  const clipsCost = clips * clipUnitCost;

  // في التسعير: القواطع المتشابهة في الأمبير وقدرة القطع تتجمع في بند واحد حتى لو مصدرها إنارة/برايز/تكييف.
  const electricalCostItems = [
    {label:'علب تأسيس الفراغات', qty:eFoundation.boxes, unit:'علبة', key:'priceElecBox'},
    {label:'علب تكييف للفراغات المكيفة فقط', qty:eFoundation.acBoxes, unit:'علبة', key:'priceElecAcBox'},
    {label:'علبة الجرس', qty:eFoundation.bellBox, unit:'علبة', key:'priceElecBellBox'},
    {label:'علبة مفتاح الجرس', qty:eFoundation.bellSwitchBox, unit:'علبة', key:'priceElecBellSwitchBox'},
    {label:'لفة سلك 1.5 مم شعر للإنارة', qty:eFoundation.wire15Rolls, unit:'لفة', key:'priceElecWire15Roll'},
    {label:'لفة سلك 3 مم شعر للبرايز', qty:eFoundation.wire3Rolls, unit:'لفة', key:'priceElecWire3Roll'},
    {label:'سلك تكييف 4 مم شعر', qty:eFoundation.acWire4M, unit:'متر', key:'priceElecWire4M'},
    {label:'سلك تكييف 6 مم شعر', qty:eFoundation.acWire6M, unit:'متر', key:'priceElecWire6M'},
    {label:'خرطوم كهرباء', qty:eFoundation.conduitRolls, unit:'لفة', key:'priceElecConduitRoll'},
    {label:'ليد بروفايل ريسبشن', qty:eReceptionLedProfileM, unit:'متر', key:'priceElecLedProfileM'},
    {label:'لوحة داتا فينوس', qty:eFoundation.dataPanelVenus, unit:'لوحة', key:'priceElecDataPanelVenus'},
    {label:'لوحة هاجر 24 خط', qty:ePanel.board24, unit:'لوحة', key:'priceElecBoard24'},
    {label:'لوحة هاجر 16 خط', qty:ePanel.board16, unit:'لوحة', key:'priceElecBoard16'},
    {label:'قاطع 16 أمبير 4.5 كيلو', qty:ePanel.breaker16Lighting, unit:'قاطع', key:'priceElecBreaker16', groupKey:'breaker_16a_4_5ka'},
    {label:'قاطع 20 أمبير 4.5 كيلو', qty:ePanel.breaker20Sockets, unit:'قاطع', key:'priceElecBreaker20', groupKey:'breaker_20a_4_5ka'},
    {label:'قاطع 40 أمبير 4.5 كيلو', qty:eBreaker40Total, unit:'قاطع', key:'priceElecBreaker40', groupKey:'breaker_40a_4_5ka'},
    {label:'قاطع 63 أمبير 4.5 كيلو', qty:eBreaker63Total, unit:'قاطع', key:'priceElecBreaker63', groupKey:'breaker_63a_4_5ka'},
    {label:'قاطع ثنائي 63 أمبير', qty:ePanel.doubleBreaker63, unit:'قاطع', key:'priceElecDoubleBreaker63', groupKey:'double_breaker_63a'},
    {label:'مفتاح إيرث ليكدج 63 أمبير', qty:ePanel.earthLeakage63, unit:'مفتاح', key:'priceElecEarthLeakage63', groupKey:'earth_leakage_63a'},
    {label:'شاسيهات 3 أماكن', qty:eChassis, unit:'شاسيه', key:'priceElecChassis3'},
    {label:'وشوش عادية للشاسيهات', qty:eChassis, unit:'وش', key:'priceElecFaceplate'},
    {label:'مفاتيح إنارة عادية', qty:eFinish.normalSwitch, unit:'قطعة', key:'priceElecNormalSwitch'},
    {label:'مفاتيح ديفيتير', qty:eFinish.deviatirSwitch, unit:'قطعة', key:'priceElecDeviatirSwitch'},
    {label:'مفاتيح ديجاتوري', qty:eFinish.digitorySwitch, unit:'قطعة', key:'priceElecDigitorySwitch'},
    {label:'برايز عادية', qty:eFinish.socket, unit:'قطعة', key:'priceElecSocket'},
    {label:'برايز شوكو', qty:eFinish.schuko, unit:'قطعة', key:'priceElecSchuko'},
    {label:'برايز ثلاثي', qty:eFinish.triple, unit:'قطعة', key:'priceElecTriple'},
    {label:'USB', qty:eFinish.usb, unit:'قطعة', key:'priceElecUSB'},
    {label:'لقمة دش', qty:eFinish.tv, unit:'لقمة', key:'priceElecTV'},
    {label:'لقمة نت', qty:eFinish.net, unit:'لقمة', key:'priceElecNet'},
    {label:'كشاف طوارئ', qty:eFinish.emergency, unit:'قطعة', key:'priceElecEmergency'},
    {label:'مفتاح سخان', qty:eFinish.heaterSwitch, unit:'قطعة', key:'priceElecHeaterSwitch'},
    {label:'مفتاح تكييف', qty:eFinish.acSwitch, unit:'قطعة', key:'priceElecAcSwitch'},
    {label:'شاسيه بوش للتكييف', qty:eFinish.acBushFrame, unit:'قطعة', key:'priceElecAcBushFrame'},
    {label:'لقمة الجرس', qty:eFinish.bellModule, unit:'لقمة', key:'priceElecBellModule'},
    {label:'وش ووتر بروف', qty:eFinish.waterproofFace, unit:'وش', key:'priceElecWaterproofFace'},
    {label:'سدادات', qty:eCaps, unit:'سدادة', key:'priceElecCap'},
    {label:'نصف سدادة ثابتة للشقة', qty:eFinish.halfCaps, unit:'نصف سدادة', key:'priceElecHalfCap'},
  ];

  const lightingCostItems = [
    {label:'اسبوت', qty:lightSpotCount, unit:'قطعة', key:'priceLightSpot'},
    {label:'كاسة اسبوت', qty:lightSpotCupCount, unit:'قطعة', key:'priceLightSpotCup'},
    {label:'بلوفونيرة 18 وات', qty:lightPlafon18WCount, unit:'قطعة', key:'priceLightPlafon18W'},
    {label:'كشاف باب شقة', qty:lightApartmentDoorCount, unit:'قطعة', key:'priceLightApartmentDoor'},
    {label:'كشاف ووتر بروف بلكونة', qty:lightBalconyWaterproofCount, unit:'قطعة', key:'priceLightBalconyWaterproof'},
    {label:'غرفة: نجفة + أبليك', qty:lightRoomChandelierSetCount, unit:'طقم', key:'priceLightRoomChandelierAppliqueSet'},
    {label:'ريسبشن حتى 30 م²: نجفة + 2 أبليك', qty:lightReceptionSmallSetCount, unit:'طقم', key:'priceLightReceptionSmallSet'},
    {label:'ريسبشن أكبر من 30 م²: 2 نجفة + 2 أبليك', qty:lightReceptionLargeSetCount, unit:'طقم', key:'priceLightReceptionLargeSet'},
  ];

  const plumbingCostItems = [
    {label:'متر ماسورة PN20 25 مم', qty:plPipeBR34, unit:'متر', key:'pricePlPipeBR34M'},
    {label:'محبس دفن BR كامل شامل تي 3/4', qty:plBuriedValve34, unit:'قطعة', key:'pricePlBuriedValve34'},
    {label:'محبس عمومي على الموتور', qty:wetSpaces > 0 ? 1 : 0, unit:'قطعة', key:'pricePlMainValveMotor'},
    {label:'كوع سن ذكر', qty:plThreadElbow, unit:'قطعة', key:'pricePlThreadElbow'},
    {label:'تي / مشترك بسن داخلي', qty:plThreadTee, unit:'قطعة', key:'pricePlThreadTee'},
    {label:'كوع لحام 45°', qty:plWeldElbow45, unit:'قطعة', key:'pricePlWeldElbow45'},
    {label:'كوع لحام 90°', qty:plWeldElbow, unit:'قطعة', key:'pricePlWeldElbow'},
    {label:'ته لحام 3/4', qty:plWeldTee, unit:'قطعة', key:'pricePlWeldTee'},
    {label:'جلبة بسن داخلي', qty:plFemaleAdaptor, unit:'قطعة', key:'pricePlFemaleAdaptor'},
    {label:'جلبة لحام', qty:plWeldCoupling, unit:'قطعة', key:'pricePlWeldCoupling'},
    {label:'لي تغذية', qty:plFlexHose, unit:'قطعة', key:'pricePlFlexHose'},
    {label:'نبل نيكل نصف بوصة', qty:plNickelNipple, unit:'قطعة', key:'pricePlNickelNipple'},
    {label:'بكرة تفلون', qty:plTeflonRoll, unit:'بكرة', key:'pricePlTeflonRoll'},
    {label:'طبة لحام', qty:plHalfPlug, unit:'قطعة', key:'pricePlHalfPlug'},
    {label:'حنفية بليه', qty:plBallValveTap, unit:'قطعة', key:'pricePlBallValveTap'},
    {label:'بلاعة 3 بوصة (1 لكل حمام)', qty:drainSmart3, unit:'قطعة', key:'priceDrainSmart3'},
    {label:'بلاعة 2 بوصة (1 لكل مطبخ)', qty:drainSmart2, unit:'قطعة', key:'priceDrainSmart2'},
    {label:'مشترك تي 1.5', qty:drainT15, unit:'قطعة', key:'priceDrainT15'},
    {label:'مشترك واي 1.5', qty:drainY15, unit:'قطعة', key:'priceDrainY15'},
    {label:'غراء حار للسباكة', qty:plHotGlueQuarterKg, unit:'ربع كيلو', key:'priceHotGlueQuarterKg'},
  ];

  const plumbingFinishCostItems = [
    {label:'خلاط حوض جواد', qty:bathCount, unit:'قطعة', key:'priceFinishBathSinkMixerGawad'},
    {label:'خلاط بانيو/دش جواد', qty:bathCount, unit:'قطعة', key:'priceFinishBathShowerMixerGawad'},
    {label:'شطافة جواد نحاس + خرطوم', qty:bathCount, unit:'قطعة', key:'priceFinishBathShattafGawad'},
    {label:'طقم دش', qty:bathCount, unit:'طقم', key:'priceFinishBathShowerSet'},
    {label:'سماعة شاور جواد', qty:bathCount, unit:'قطعة', key:'priceFinishBathShowerHeadGawad'},
    {label:'طقم إكسسوارات حمام جواد', qty:bathCount, unit:'طقم', key:'priceFinishBathAccessoriesGawad'},
    {label:'لي 35 سم للحمام', qty:bathCount * 2, unit:'قطعة', key:'priceFinishHose35'},
    {label:'لي 45 سم للحمام', qty:bathCount * 2, unit:'قطعة', key:'priceFinishHose45'},
    {label:'محبس زاوية للحمام', qty:bathCount * 6, unit:'محبس', key:'priceFinishAngleValve'},
    {label:'مستلزمات تركيب للحمام', qty:bathCount, unit:'طقم', key:'priceFinishBathInstallSupplies'},
    {label:'صرف حوض / سيفون / كلبسات / مستلزمات صغيرة', qty:bathCount, unit:'طقم', key:'priceFinishBathSmallDrainSupplies'},
    {label:'قاعدة أرضي', qty:toiletFloorCount, unit:'قاعدة', key:'priceFinishToiletFloor'},
    {label:'قاعدة دفن', qty:toiletConcealedCount, unit:'قاعدة', key:'priceFinishToiletConcealed'},
    {label:'محبس زاوية للمطبخ', qty:kitchenCount * 4, unit:'محبس', key:'priceFinishAngleValve'},
    {label:'لي 45 سم للمطبخ', qty:kitchenCount * 4, unit:'قطعة', key:'priceFinishHose45'},
    {label:'حنفية غسالة', qty:kitchenCount * 4, unit:'حنفية', key:'priceFinishKitchenWashingTap'},
    {label:'حوض هانز كوري', qty:kitchenCount, unit:'حوض', key:'priceFinishKitchenHansSink'},
  ];

  const marbleCostItems = [];
  kitchenMarbleBreakdown.forEach(m => {
    marbleCostItems.push({label:`${m.name} — ${kitchenMarbleLabel(m.type)}`, qty:m.length, unit:'متر', key:marblePriceKey(m.type)});
  });
  marbleCostItems.push({label:'رخامة مدخل للمشروع', qty:1, unit:'قطعة', key:'priceMarbleEntrance'});
  kitchenBacksplashBreakdown.forEach(b => {
    if(b.area > 0) marbleCostItems.push({label:`${b.name} — باك سبلاش ${backsplashMarbleLabel(kitchenBacksplashType)}`, qty:b.area, unit:'م²', key:backsplashMarblePriceKey(kitchenBacksplashType)});
  });

  const kitchenSupplyCostItems = [];
  kitchenSupplyBreakdown.forEach(k => {
    kitchenSupplyCostItems.push({label:`${k.name} — علب سفلي وعلوي ${kitchenSupplyMaterialLabel(k.material)}`, qty:k.totalM3, unit:'م³', key:kitchenSupplyPriceKey(k.material)});
    kitchenSupplyCostItems.push({label:`${k.name} — شفاط هود 90 سم ${kitchenHoodLabel(k.hood)}`, qty:1, unit:'قطعة', key:kitchenHoodPriceKey(k.hood)});
  });

  const acDrainCostItems = [
    {label:'ماسورة صرف تكييف 1 بوصة', qty:acDrainPipe1, unit:'متر', key:'priceAcDrainPipe1M'},
    {label:'نقاص 1 × 1.5', qty:acDrainReducer, unit:'قطعة', key:'priceAcDrainReducer'},
    {label:'كوع 45 صرف تكييف', qty:acDrainElbow45, unit:'قطعة', key:'priceAcDrainElbow45'},
    {label:'كوع 90 صرف تكييف', qty:acDrainElbow90, unit:'قطعة', key:'priceAcDrainElbow90'},
    {label:'أفيز 1 بوصة', qty:acDrainClamps, unit:'قطعة', key:'priceAcDrainClamp'},
    {label:'مشترك واي 1 بوصة للشقة', qty:acDrainYBranch, unit:'قطعة', key:'priceAcDrainYBranch'},
    {label:'غراء حار صرف تكييف', qty:acHotGlueQuarterKg, unit:'ربع كيلو', key:'priceHotGlueQuarterKg'},
  ];

  const riser = getRiserSpec(sp);
  electricalCostItems.push({label:`صواعد — دور ${riser.floor}: ${riser.base} + ${riser.step} × ${riser.floor - 1}`, qty: riser.length, unit:'متر', key:'priceRiserConduitM'});
  electricalCostItems.push({label:'سلك صاعدة 6 مم (3 موصلات)', qty: Math.ceil(riser.length * 3 * wWire), unit:'متر', key:'priceElecWire6M'});
  const electricalMaterialsCost = hasratCostRowsTotal(electricalCostItems, sp);
  const lightingMaterialsCost = hasratCostRowsTotal(lightingCostItems, sp);
  const plumbingMaterialsCost = hasratCostRowsTotal(plumbingCostItems, sp);
  const plumbingFinishingCost = hasratCostRowsTotal(plumbingFinishCostItems, sp);
  const marbleCostRaw = hasratCostRowsTotal(marbleCostItems, sp);
  const marbleCost = marbleCostRaw * wMarble;
  const kitchenSupplyCost = hasratCostRowsTotal(kitchenSupplyCostItems, sp) * wKitchen;
  const lightingMaterialsCostW = lightingMaterialsCost * wFittings;
  const plumbingMaterialsCostW = plumbingMaterialsCost * wFittings;
  const plumbingFinishingCostW = plumbingFinishingCost * wFittings;
  const acDrainMaterialsCost = hasratCostRowsTotal(acDrainCostItems, sp);
  const acDrainMaterialsCostW = acDrainMaterialsCost * wFittings;
  const electricalCostRows = hasratCostRowsHtml(electricalCostItems, sp);
  const lightingCostRows = hasratCostRowsHtml(lightingCostItems, sp);
  const plumbingCostRows = hasratCostRowsHtml(plumbingCostItems, sp);
  const plumbingFinishingCostRows = hasratCostRowsHtml(plumbingFinishCostItems, sp);
  const marbleCostRows = hasratCostRowsHtml(marbleCostItems, sp);
  const kitchenSupplyCostRows = hasratCostRowsHtml(kitchenSupplyCostItems, sp);
  const acDrainCostRows = hasratCostRowsHtml(acDrainCostItems, sp);

  // جبس بورد (توريد وتركيب) — مساحات وأمتار بتتكتب في المشروع
  const gypsumSpec = getGypsumSpec(); // مساحات إضافية يدوية (أشكال غير منتظمة)
  const gypsumSpaces = getGypsumFromSpaces(sp); // من اختيار كل فراغ في تاب المسطحات
  const gypsumManualWhiteCost = gypsumSpec.whiteM2 * Number(sp.priceGypsumFlatWhiteM2 ?? 360);
  const gypsumManualColorCost = gypsumSpec.colorM2 * Number(sp.priceGypsumFlatRedGreenM2 ?? 410);
  const gypsumManualLightCost = gypsumSpec.lightM * Number(sp.priceGypsumLightHouseM ?? 260);
  const gypsumWhiteCost = gypsumSpaces.whiteM2 * Number(sp.priceGypsumFlatWhiteM2 ?? 360);
  const gypsumColorCost = gypsumSpaces.colorM2 * Number(sp.priceGypsumFlatRedGreenM2 ?? 410);
  const gypsumLightCost = gypsumSpaces.lightM * Number(sp.priceGypsumLightHouseM ?? 260);
  const gypsumManualTotal = gypsumManualWhiteCost + gypsumManualColorCost + gypsumManualLightCost;
  const gypsumTotal = (gypsumSpaces.total + gypsumManualTotal) * wGypsum;
  // نقل المخلفات وأعمال النظافة
  const cleaningCost = Number(sp.cleaningTimes ?? 10) * Number(sp.priceCleaningPerTime ?? 500);
  // عزل الحمامات: مجموعة سيكا 107 لكل حمام
  const insulationMaterialCost = bathCount * Number(sp.priceSika107Set ?? 1200) * wInsulation;

  const materialsTotal = paintTotal + plasterTotal + tileFloorCost + tileWallCost + cetoxCost + groutCost + clipsCost + ceramicBeddingTotal + electricalMaterialsCost + marbleCost + kitchenSupplyCost + acDrainMaterialsCostW + gypsumTotal + cleaningCost + insulationMaterialCost + screedMaterialCost + tashweenCost + lightingMaterialsCostW + plumbingMaterialsCostW + plumbingFinishingCostW;

  const laborPaintLaborArea = paintArea + ceilingPaintArea;
  const laborPaint = laborPaintLaborArea * sp.laborPaintPerM2;
  const laborPlasterWalls = plasterArea * sp.laborPlasterPerM2;
  const laborPlasterCeiling = ceilingPlasterArea * (sp.laborPlasterCeilingPerM2 ?? 115);
  const laborPlaster = laborPlasterWalls + laborPlasterCeiling;
  const laborCeramic = ceramicLaborCost || (allCeramicArea * sp.laborCeramicPerM2);
  const laborElectrical = getElecLaborByArea(totalFloorArea, sp);
  const laborPlumber = wetSpaces * sp.laborPlumberPerWetSpace;
  const laborACDrain = acSpaceCount * sp.laborACDrainPerUnit;
  // عزل الحمامات والمطابخ: مصنعية × مساحة أرضية الحمامات
  const bathFloorArea = bathSpacesList.reduce((sum, s) => sum + ((parseFloat(s.length)||0)/100) * ((parseFloat(s.width)||0)/100), 0);
  const laborInsulation = bathFloorArea * Number(sp.laborInsulationPerM2 ?? 250);
  // تركيب الاسبوت
  const laborSpotInstall = lightSpotCount * Number(sp.laborSpotInstall ?? 40);
  const laborTotal = laborPaint + laborPlaster + laborCeramic + laborElectrical + laborPlumber + laborACDrain + laborInsulation + laborSpotInstall + laborScreed;

  // ── أبواب وشبابيك ──
  // 1 باب مصفح لكل مشروع
  const armoredDoorCost = 1 * (sp.priceArmoredDoor || 0);
  // كل باب في الفتحات بـ 8000 (باب داخلي)
  const innerDoorCost = totalDoorCount * (sp.priceInnerDoor || 8000);
  // شبابيك: متر × 5500 (أقل من متر = متر)
  const windowCost = totalWindowWidthM * (sp.priceWindowPerM || 5500);
  const doorsWindowsTotal = armoredDoorCost + innerDoorCost + windowCost;

  const windowDetailsRows = windowDetails.map(w =>
    `<div class="hasrat-result-row"><span class="hasrat-result-label">↳ ${w.space} — عرض ${fmtN_h(w.w)} م${w.w < 1 ? ' <span style="color:var(--gold);font-size:11px;">(أقل من م → يُحسب م)</span>' : ''}</span><span class="hasrat-result-val">${fmtN_h(w.billable)} م × ${fmtH(sp.priceWindowPerM||5500)} = ${fmtH(w.billable*(sp.priceWindowPerM||5500))} ج.م</span></div>`
  ).join('');

  const grand = materialsTotal + laborTotal + doorsWindowsTotal;

  // ── تحديث cache للاستخدام في autofillItemsFromHasrat ──
  if(typeof paintTotal_cache !== 'undefined') {
    paintTotal_cache   = paintTotal;
    plasterTotal_cache = plasterTotal;
    ceramicMat_cache   = tileFloorCost + tileWallCost + ceramicBeddingTotal;
    elecMat_cache      = electricalMaterialsCost + lightingMaterialsCost;
    plumbMat_cache     = plumbingMaterialsCost + plumbingFinishingCost;
  }


  const bdWarn = (label) => (customTileIncomplete && String(label).includes('مقاس مخصص')) ? ' <span style="color:#c0392b;font-weight:700;">⚠️ ناقص: السعر والمصنعية</span>' : '';
  const floorBreakdownRows = Object.values(floorBreakdown).map(x => `<div class="hasrat-result-row"><span class="hasrat-result-label">${x.label}${bdWarn(x.label)}</span><span class="hasrat-result-val">${fmtN_h(x.area)} م²${isAdminHasrat ? ` — توريد ${fmtN_h(x.supplyArea)} م² — خامة ${fmtH(x.materialCost)} ج.م — مصنعية ${fmtH(x.laborCost)} ج.م` : ''}</span></div>`).join('');
  const wallBreakdownRows = Object.values(wallBreakdown).map(x => `<div class="hasrat-result-row"><span class="hasrat-result-label">${x.label}${bdWarn(x.label)}</span><span class="hasrat-result-val">${fmtN_h(x.area)} م²${isAdminHasrat ? ` — توريد ${fmtN_h(x.supplyArea)} م² — خامة ${fmtH(x.materialCost)} ج.م — مصنعية ${fmtH(x.laborCost)} ج.م` : ''}</span></div>`).join('');

  // ── Render Results ──
  const hr = () => `<div style="border-top:1px solid var(--cream3);margin:6px 0;"></div>`;

  const openingIssuesHtml = quoteBlocked ? `
    <div style="border:1.5px solid #c0392b;background:rgba(192,57,43,0.05);border-radius:10px;padding:14px 16px;margin-bottom:12px;">
      <div style="font-size:13px;font-weight:900;color:#c0392b;margin-bottom:8px;">⚠️ الحصر موقوف — ${openingIssues.length} فتحة بمقاس مش منطقي</div>
      <div style="font-size:12px;color:var(--text2);line-height:1.8;margin-bottom:10px;">المقاسات دي مش بالمتر (غالباً اتسجلت بالسنتيمتر). مفيش إجمالي ولا اعتماد هيتحسب بيها، والتعديل يدوي من تاب المسطحات:</div>
      <div style="font-size:12px;color:var(--text);line-height:1.9;margin-bottom:12px;">
        ${openingIssues.map(x => `• <b>${x.space}</b> — ${x.opening} ${x.index}: ${x.fields.join(' · ')}`).join('<br>')}
      </div>
      <button onclick="switchTab('spaces')" style="padding:9px 16px;border-radius:8px;border:1px solid #c0392b;background:#fff;color:#c0392b;font-family:Cairo;font-weight:700;font-size:12px;cursor:pointer;">افتح تاب المسطحات وصحّح المقاسات</button>
    </div>` : '';

  const openingWarningsHtml = (!quoteBlocked && openingWarnings.length) ? `
    <div style="border:1px solid rgba(201,168,76,0.55);background:rgba(201,168,76,0.07);border-radius:10px;padding:12px 14px;margin-bottom:12px;">
      <div style="font-size:12px;font-weight:900;color:var(--gold);margin-bottom:6px;">🔎 ${openingWarnings.length} فتحة بمقاس غير معتاد — بتتحسب زي ما هي، راجعها لو مش مقصودة</div>
      <div style="font-size:11.5px;color:var(--text2);line-height:1.8;">
        ${openingWarnings.map(x => `• <b>${x.space}</b> — ${x.opening} ${x.index}: ${x.fields.join(' · ')}`).join('<br>')}
      </div>
    </div>` : '';
  // أي رقم معتمد على خصم الفتحات بيتوقف عن الظهور كرقم قابل للاستخدام طول ما التسعير موقوف
  const hqAffected = (val, label, suffix) => quoteBlocked
    ? `<div class="hq-card" style="border:1px dashed #c0392b;background:rgba(192,57,43,0.04);"><div class="hq-val" style="color:#c0392b;">—</div><div class="hq-lbl">${label} — موقوف</div></div>`
    : `<div class="hq-card"><div class="hq-val">${val}${suffix || ''}</div><div class="hq-lbl">${label}</div></div>`;

  document.getElementById('hasratResults').innerHTML = `
    ${openingIssuesHtml}${openingWarningsHtml}

    <!-- Quick Summary Cards -->
    <div class="hasrat-quick-grid">
      <div class="hq-card"><div class="hq-val">${fmtN_h(totalFloorArea)}</div><div class="hq-lbl">م² أرضيات</div></div>
      ${hqAffected(fmtN_h(totalWallNet), 'م² حوائط صافي')}
      ${hqAffected(fmtN_h(totalWallCeramicArea), 'م² سيراميك حوائط')}
      ${hqAffected(fmtN_h(allCeramicArea), 'م² سيراميك إجمالي')}
      <div class="hq-card"><div class="hq-val">${totalDoorCount}</div><div class="hq-lbl">أبواب داخلية</div></div>
      ${hqAffected(fmtN_h(totalWindowWidthM), 'شبابيك (قابل للفاتورة)', ' م')}
      ${isAdminHasrat ? (quoteBlocked
        ? `<div class="hq-card" style="border:1.5px solid #c0392b;background:rgba(192,57,43,0.05);"><div class="hq-val" style="color:#c0392b;">—</div><div class="hq-lbl">الإجمالي موقوف</div></div>`
        : `<div class="hq-card"><div class="hq-val">${fmtH(grand)}</div><div class="hq-lbl">إجمالي التسعير ج.م</div></div>`) : ''}
      <div class="hq-card"><div class="hq-val">${wetSpaces}</div><div class="hq-lbl">فراغات سباكة</div></div>
      <div class="hq-card"><div class="hq-val">${acSpaceCount}</div><div class="hq-lbl">تكييفات</div></div>
      <div class="hq-card"><div class="hq-val">${lightSpotCount}</div><div class="hq-lbl">اسبوتات</div></div>
      ${isAdminHasrat ? `<div class="hq-card"><div class="hq-val">${sp.INTERNAL_WASTE_PERCENT}%</div><div class="hq-lbl">نسبة زيادة داخلية</div></div>` : ''}
    </div>

    <div class="hasrat-collapse-toolbar">
      <button type="button" onclick="setHasratSectionsCollapsed(false)">فتح كل قوائم الحصر</button>
      <button type="button" onclick="setHasratSectionsCollapsed(true)">قفل كل قوائم الحصر</button>
    </div>

    <!-- أولاً: المساحات -->
    <div class="d-card">
      <div class="hasrat-section-title">أولاً: حصر المساحات العامة</div>
      ${roomRows}
      ${hr()}
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي الأرضيات</span><span class="hasrat-result-val">${fmtN_h(totalFloorArea)} م²</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي الأسقف</span><span class="hasrat-result-val">${fmtN_h(totalCeilingArea)} م²</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي الحوائط (إجمالي قبل الخصم)</span><span class="hasrat-result-val">${fmtN_h(totalWallGross)} م²</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">خصم الفتحات المحسوب</span><span class="hasrat-result-val">${fmtN_h(totalOpenCalc)} م²</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label"><b>صافي الحوائط بعد الخصم</b></span><span class="hasrat-result-val" style="color:var(--gold)">${fmtN_h(totalWallNet)} م²</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">صافي حوائط النقاشة (خصم سيراميك)</span><span class="hasrat-result-val">${fmtN_h(paintArea)} م²</span></div>
    </div>

    <!-- ثانياً: السيراميك -->
    <div class="d-card">
      <div class="hasrat-section-title">ثانياً: حصر السيراميك ومستلزماته</div>
      ${customTileIncomplete ? `<div class="hasrat-result-row" style="background:rgba(192,57,43,0.08);border-radius:8px;padding:8px;"><span class="hasrat-result-label" style="color:#c0392b;font-weight:700;">⚠️ المقاس المخصص ناقص — اكتب سعر الخامة / م² والمصنعية / م² في كارت «المقاس المخصص» فوق</span><span class="hasrat-result-val" style="color:#c0392b;">البند محسوب بـ 0 لحد ما تدخلهم</span></div>` : ''}
      <div class="hasrat-result-row"><span class="hasrat-result-label">سيراميك أرضيات (صافي)</span><span class="hasrat-result-val">${fmtN_h(totalFloorArea)} م²</span></div>
      ${isAdminHasrat ? `<div class="hasrat-result-row"><span class="hasrat-result-label">سيراميك أرضيات للتوريد</span><span class="hasrat-result-val">${fmtN_h(totalFloorSupplyArea)} م²</span></div>` : ''}
      <div class="hasrat-result-row"><span class="hasrat-result-label">سيراميك حوائط (صافي)</span><span class="hasrat-result-val">${fmtN_h(totalWallCeramicArea)} م²</span></div>
      ${isAdminHasrat ? `<div class="hasrat-result-row"><span class="hasrat-result-label">سيراميك حوائط للتوريد</span><span class="hasrat-result-val">${fmtN_h(totalWallSupplyArea)} م²</span></div>` : ''}
      ${floorBreakdownRows ? `${hr()}<div class="h-sub-card"><div class="h-sub-card-title">تفصيل الأرضيات حسب النوع والمقاس${isAdminHasrat ? ' — Admin only تشمل الأسعار' : ''}</div>${floorBreakdownRows}</div>` : ''}
      ${wallBreakdownRows ? `<div class="h-sub-card"><div class="h-sub-card-title">تفصيل الحوائط: حمام ومطبخ فقط${isAdminHasrat ? ' — Admin only تشمل الأسعار' : ''}</div>${wallBreakdownRows}</div>` : ''}
      ${ceramicRows}
      ${hr()}
      <div class="hasrat-result-row"><span class="hasrat-result-label"><b>إجمالي السيراميك</b></span><span class="hasrat-result-val">${fmtN_h(allCeramicArea)} م²</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">بلاطات أرضيات نظرياً (60×60)</span><span class="hasrat-result-val">${fmtN_h(totalFloorTilesTheory)} بلاطة</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي اللحامات</span><span class="hasrat-result-val">${fmtN_h(allJoints)} متر طولي</span></div>
      ${hr()}
      <div class="hasrat-result-row"><span class="hasrat-result-label">${adhesive.label} — ${fmtN_h(adhesive.rate)} كجم/م²</span><span class="hasrat-result-val">${fmtN_h(cetoxKg)} كجم = <b>${cetoxBags}</b> شيكارة</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">سقية — ${selectedGrout.label}</span><span class="hasrat-result-val">${fmtN_h(groutKg)} كجم = <b>${groutBags}</b> عبوة</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">كلبسات — ${selectedClip.label}</span><span class="hasrat-result-val"><b>${clips}</b> كليبسة × ${fmtN_h(clipUnitCost)} ج = ${fmtH(clipsCost)} ج.م</span></div>
      ${ceramicBeddingCementKg > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">أسمنت فرد السيراميك/الباركيه</span><span class="hasrat-result-val">${fmtN_h(ceramicBeddingCementKg)} كجم</span></div>` : ''}
      ${ceramicBeddingSandM3 > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">رمل فرد السيراميك/الباركيه</span><span class="hasrat-result-val">${fmtN_h(ceramicBeddingSandM3)} م³</span></div>` : ''}
    </div>

    ${screedArea > 0 ? `<div class="d-card">
      <div class="hasrat-section-title">سكريد أرضيات</div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">الفراغات المحسوبة (بورسلين 60×120 أو أكبر): ${screedSpaces.map(s => s.name || s.type || 'فراغ').join('، ')} — ${fmtN_h(screedArea)} م² × ${fmtN_h(Number(sp.screedThicknessCm ?? 5))} سم</span><span class="hasrat-result-val">${fmtN_h(screedVolume)} م³</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">أسمنت — ${fmtN_h(screedCementKg)} كجم × ${fmtH(sp.priceCementTon ?? 4400)} ج/طن</span><span class="hasrat-result-val">${fmtH(screedCementCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">رمل — ${fmtN_h(screedSandM3)} م³ × ${fmtH(sp.priceSandM3 ?? 250)} ج</span><span class="hasrat-result-val">${fmtH(screedSandCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">سن زيرو — ${fmtN_h(screedAggM3)} م³ × ${fmtH(sp.priceAggregateM3 ?? 650)} ج</span><span class="hasrat-result-val">${fmtH(screedAggCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">أديبوند — ${fmtN_h(screedAdibondL)} لتر × ${fmtH(sp.priceAdibondL ?? 185)} ج</span><span class="hasrat-result-val">${fmtH(screedAdibondCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">فايبر — ${screedFibreBags} كيس × ${fmtH(sp.priceFibreBag ?? 100)} ج</span><span class="hasrat-result-val">${fmtH(screedFibreCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label"><b>خامات السكريد</b></span><span class="hasrat-result-val">${fmtH(screedMaterialCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية سكريد — ${fmtN_h(screedArea)} م² × ${fmtH(sp.laborScreedM2 ?? 120)} ج</span><span class="hasrat-result-val">${fmtH(laborScreed)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label"><b>إجمالي السكريد</b></span><span class="hasrat-result-val">${fmtH(screedMaterialCost + laborScreed)} ج.م</span></div>
    </div>` : ''}

    <!-- جبس بورد + نظافة + عزل + مصنعيات -->
    <div class="d-card">
      <div class="hasrat-section-title">جبس بورد / نظافة / عزل / مصنعيات</div>
      ${gypsumSpaces.rows.length ? gypsumSpaces.rows.map(r => `<div class="hasrat-result-row"><span class="hasrat-result-label">جبس ${r.choice} ${r.color} — ${r.name} — ${fmtN_h(r.qty)} ${r.unit} × ${fmtH(r.rate)} ج</span><span class="hasrat-result-val">${fmtH(r.cost)} ج.م</span></div>`).join('') : '<div class="hasrat-result-row"><span class="hasrat-result-label">جبس بورد — مفيش فراغ متحدد</span><span class="hasrat-result-val">0 ج.م</span></div>'}
      ${gypsumSpec.whiteM2 > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">مساحات إضافية فلات أبيض — ${fmtN_h(gypsumSpec.whiteM2)} م² × ${fmtH(sp.priceGypsumFlatWhiteM2 ?? 360)} ج</span><span class="hasrat-result-val">${fmtH(gypsumManualWhiteCost)} ج.م</span></div>` : ''}
      ${gypsumSpec.colorM2 > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">مساحات إضافية فلات أحمر/أخضر — ${fmtN_h(gypsumSpec.colorM2)} م² × ${fmtH(sp.priceGypsumFlatRedGreenM2 ?? 410)} ج</span><span class="hasrat-result-val">${fmtH(gypsumManualColorCost)} ج.م</span></div>` : ''}
      ${gypsumSpec.lightM > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">مساحات إضافية بيت نور — ${fmtN_h(gypsumSpec.lightM)} م طولي × ${fmtH(sp.priceGypsumLightHouseM ?? 260)} ج</span><span class="hasrat-result-val">${fmtH(gypsumManualLightCost)} ج.م</span></div>` : ''}
      <div class="hasrat-result-row"><span class="hasrat-result-label"><b>إجمالي جبس بورد</b> — فلات أبيض ${fmtN_h(gypsumSpaces.whiteM2)} م²، فلات لون ${fmtN_h(gypsumSpaces.colorM2)} م²، بيت نور ${fmtN_h(gypsumSpaces.lightM)} م</span><span class="hasrat-result-val">${fmtH(gypsumTotal)} ج.م</span></div>
      ${hr()}
      <div class="hasrat-result-row"><span class="hasrat-result-label">نقل مخلفات وأعمال نظافة — ${sp.cleaningTimes ?? 10} مرة × ${fmtH(sp.priceCleaningPerTime ?? 500)} ج</span><span class="hasrat-result-val">${fmtH(cleaningCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">عزل حمامات — سيكا 107 — ${bathCount} حمام × ${fmtH(sp.priceSika107Set ?? 1200)} ج</span><span class="hasrat-result-val">${fmtH(insulationMaterialCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">التشوين — دور ${tashweenFloor}: ${fmtH(sp.tashweenBaseEGP ?? 200)} ج + ${fmtH(sp.tashweenPerFloorEGP ?? 50)} ج × ${tashweenFloor - 1}</span><span class="hasrat-result-val">${fmtH(tashweenCost)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية عزل — ${fmtN_h(bathFloorArea)} م² × ${fmtH(sp.laborInsulationPerM2 ?? 250)} ج</span><span class="hasrat-result-val">${fmtH(laborInsulation)} ج.م</span></div>
      ${hr()}
      ${quoteBlocked
        ? `<div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية محارة حوائط — موقوف</span><span class="hasrat-result-val" style="color:#c0392b;">مش بتتحسب — المساحة معتمدة على خصم الفتحات</span></div>`
        : `<div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية محارة حوائط — ${fmtN_h(plasterArea)} م² × ${fmtH(sp.laborPlasterPerM2)} ج</span><span class="hasrat-result-val">${fmtH(laborPlasterWalls)} ج.م</span></div>`}
      <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية محارة سقف — ${fmtN_h(ceilingPlasterArea)} م² × ${fmtH(sp.laborPlasterCeilingPerM2 ?? 115)} ج</span><span class="hasrat-result-val">${fmtH(laborPlasterCeiling)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية كهرباء (${fmtN_h(totalFloorArea)} م² — تدرّج)</span><span class="hasrat-result-val">${fmtH(laborElectrical)} ج.م</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">تركيب اسبوت — ${lightSpotCount} × ${fmtH(sp.laborSpotInstall ?? 40)} ج</span><span class="hasrat-result-val">${fmtH(laborSpotInstall)} ج.م</span></div>
    </div>

    <!-- ثالثاً: خامات النقاشة -->
    <div class="d-card">
      <div class="hasrat-section-title">ثالثاً: خامات النقاشة</div>
      <div class="h-sub-card">
        <div class="h-sub-card-title">مساحة النقاشة: حوائط ${fmtN_h(paintArea)} م² — أسقف ${fmtN_h(ceilingPaintArea)} م²</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">سيلر مائي GLC</span><span class="hasrat-result-val">${sealerQty} جالون</span></div>
        ${thermalSealerQty > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">سيلر حراري (جيبسيوم بورد ${fmtN_h(sp.gypboardCeilingAreaM2)} م²)</span><span class="hasrat-result-val">${thermalSealerQty} جالون</span></div>` : ''}
        <div class="hasrat-result-row"><span class="hasrat-result-label">معجون دايتون</span><span class="hasrat-result-val">${daytonQty} شيكارة</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">معجون أكريلك</span><span class="hasrat-result-val">${acrylicQty} شيكارة</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">3030 بطانة</span><span class="hasrat-result-val">${p3030Qty} بستلة</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">7070 تشطيب أسقف</span><span class="hasrat-result-val">${p7070Qty} بستلة</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">بلاستيك جوتن تشطيب حوائط</span><span class="hasrat-result-val">${jotunQty} بستلة</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">حجر جلخ</span><span class="hasrat-result-val">${stoneQty} حجر</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">صنفرة</span><span class="hasrat-result-val">${sandpaperQty} متر</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">أكسيد</span><span class="hasrat-result-val">${oxideQty} زجاجة</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">معجون ممتاز</span><span class="hasrat-result-val">${premiumQty} شيكارة</span></div>
      </div>
    </div>

    <!-- رابعاً: خامات المحارة -->
    <div class="d-card">
      <div class="hasrat-section-title">رابعاً: خامات المحارة</div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مساحة المحارة</span><span class="hasrat-result-val">${fmtN_h(plasterArea)} م²</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">أسمنت محارة</span><span class="hasrat-result-val">${fmtN_h(cementKg)} كجم</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">رمل محارة</span><span class="hasrat-result-val">${fmtN_h(sandM3)} م³</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مساحة محارة السقف</span><span class="hasrat-result-val">${fmtN_h(ceilingPlasterArea)} م²</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">أسمنت محارة السقف</span><span class="hasrat-result-val">${fmtN_h(ceilingCementKg)} كجم</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">رمل محارة السقف</span><span class="hasrat-result-val">${fmtN_h(ceilingSandM3)} م³</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">طرطشة — أسمنت</span><span class="hasrat-result-val">${fmtN_h(scratchCementKg)} كجم</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">طرطشة — رمل حرش</span><span class="hasrat-result-val">${fmtN_h(scratchSandM3)} م³</span></div>
      <div class="hasrat-total-row"><span>إجمالي خامات المحارة والطرطشة</span><span>${fmtN_h(totalPlasterCementKg)} كجم أسمنت + ${fmtN_h(totalPlasterSandM3)} م³ رمل</span></div>
    </div>

    <!-- خامساً: تشطيب كهرباء -->
    ${electricalFinishingHtml}

    <!-- سادساً: الإضاءات -->
    <div class="d-card">
      <div class="hasrat-section-title">سادساً: حصر الإضاءات</div>
      <div class="h-sub-card">
        <div class="h-sub-card-title">تفصيل الإضاءات حسب كل فراغ</div>
        ${lightingRows}
      </div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي الاسبوتات</span><span class="hasrat-result-val">${lightSpotCount} قطعة</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي كاسات الاسبوت</span><span class="hasrat-result-val">${lightSpotCupCount} قطعة</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي بلوفونيرة 18 وات</span><span class="hasrat-result-val">${lightPlafon18WCount} قطعة</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">كشاف باب شقة</span><span class="hasrat-result-val">${lightApartmentDoorCount} قطعة</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">كشاف ووتر بروف بلكونة</span><span class="hasrat-result-val">${lightBalconyWaterproofCount} قطعة</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">غرف: نجفة + أبليك</span><span class="hasrat-result-val">${lightRoomChandelierSetCount} طقم</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">ريسبشن حتى 30 م²: نجفة + 2 أبليك</span><span class="hasrat-result-val">${lightReceptionSmallSetCount} طقم</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">ريسبشن أكبر من 30 م²: 2 نجفة + 2 أبليك</span><span class="hasrat-result-val">${lightReceptionLargeSetCount} طقم</span></div>
      <div class="hasrat-total-row"><span>إجمالي بند الإضاءات</span><span>${fmtH(lightingMaterialsCost)} ج.م</span></div>
    </div>

    <!-- سابعاً: السباكة -->
    ${wetSpaces > 0 ? `
    <div class="d-card">
      <div class="hasrat-section-title">سابعاً: خامات السباكة وصرف التكييف</div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">فراغات سباكة (حمامات: ${bathCount} — مطابخ: ${kitchenCount})</span><span class="hasrat-result-val">${wetSpaces} فراغ</span></div>
      <div style="font-size:11px;color:var(--text3);padding:6px 12px;font-weight:700;">مياه (BR 3/4)</div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">ماسورة BR 3/4</span><span class="hasrat-result-val">${plPipeBR34} متر</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">محبس دفن 3/4</span><span class="hasrat-result-val">${plBuriedValve34}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">كوع سن 3/4 × نصف</span><span class="hasrat-result-val">${plThreadElbow}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">ته سن 3/4 × نصف</span><span class="hasrat-result-val">${plThreadTee}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">كوع 45 لحام 3/4</span><span class="hasrat-result-val">${plWeldElbow45}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">كوع لحام 3/4</span><span class="hasrat-result-val">${plWeldElbow}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">ته لحام 3/4</span><span class="hasrat-result-val">${plWeldTee}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">جلبة بسن داخلي 3/4 × نصف</span><span class="hasrat-result-val">${plFemaleAdaptor}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">جلبة لحام</span><span class="hasrat-result-val">${plWeldCoupling}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">لي 40 سم</span><span class="hasrat-result-val">${plFlexHose}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">نبل نيكل نصف بوصة</span><span class="hasrat-result-val">${plNickelNipple}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">بكرة تفلون</span><span class="hasrat-result-val">${plTeflonRoll}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">طبة نصف بوصة</span><span class="hasrat-result-val">${plHalfPlug}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">حنفية بليه</span><span class="hasrat-result-val">${plBallValveTap}</span></div>
      <div style="font-size:11px;color:var(--text3);padding:6px 12px;font-weight:700;">صرف</div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">بلاعة 3 بوصة (1 لكل حمام)</span><span class="hasrat-result-val">${drainSmart3}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">بلاعة 2 بوصة (1 لكل مطبخ)</span><span class="hasrat-result-val">${drainSmart2}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مشترك تي 1.5</span><span class="hasrat-result-val">${drainT15}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مشترك واي 1.5</span><span class="hasrat-result-val">${drainY15}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">غراء حار للسباكة</span><span class="hasrat-result-val">${plHotGlueQuarterKg} ربع كيلو</span></div>
      ${acSpaceCount > 0 ? `
      <div style="font-size:11px;color:var(--text3);padding:6px 12px;font-weight:700;">صرف التكييف (${acSpaceCount} وحدة)</div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">ماسورة صرف تكييف 1 بوصة</span><span class="hasrat-result-val">${acDrainPipe1} متر</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">نقاص 1 × 1.5</span><span class="hasrat-result-val">${acDrainReducer}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">كوع 45 صرف تكييف</span><span class="hasrat-result-val">${acDrainElbow45}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">كوع 90 صرف تكييف</span><span class="hasrat-result-val">${acDrainElbow90}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">أفيز 1 بوصة</span><span class="hasrat-result-val">${acDrainClamps}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مشترك واي 1 بوصة للشقة</span><span class="hasrat-result-val">${acDrainYBranch}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">غراء حار صرف تكييف</span><span class="hasrat-result-val">${acHotGlueQuarterKg} ربع كيلو</span></div>
      ` : ''}
    </div>
    ` : ''}

    <!-- سابعاً: تشطيب السباكة والرخام -->
    ${wetSpaces > 0 ? `
    <div class="d-card">
      <div class="hasrat-section-title">سابعاً: تشطيب السباكة والرخام</div>
      ${bathCount > 0 ? `
      <div style="font-size:11px;color:var(--text3);padding:6px 12px;font-weight:700;">تشطيب الحمامات (${bathCount} حمام)</div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">خلاط حوض جواد</span><span class="hasrat-result-val">${bathCount}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">خلاط بانيو/دش جواد</span><span class="hasrat-result-val">${bathCount}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">شطافة جواد نحاس + خرطوم</span><span class="hasrat-result-val">${bathCount}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">طقم دش</span><span class="hasrat-result-val">${bathCount}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">سماعة شاور جواد</span><span class="hasrat-result-val">${bathCount}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">طقم إكسسوارات حمام جواد</span><span class="hasrat-result-val">${bathCount}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">لي 35 سم</span><span class="hasrat-result-val">${bathCount * 2}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">لي 45 سم</span><span class="hasrat-result-val">${bathCount * 2}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">محبس زاوية للحمام</span><span class="hasrat-result-val">${bathCount * 6}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">مستلزمات تركيب للحمام</span><span class="hasrat-result-val">${bathCount} طقم</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">صرف حوض / سيفون / كلبسات / مستلزمات صغيرة</span><span class="hasrat-result-val">${bathCount} طقم</span></div>
      ${bathroomToiletRows}
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي قواعد أرضي</span><span class="hasrat-result-val">${toiletFloorCount}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي قواعد دفن</span><span class="hasrat-result-val">${toiletConcealedCount}</span></div>
      ` : ''}
      ${kitchenCount > 0 ? `
      <div style="font-size:11px;color:var(--text3);padding:8px 12px 6px;font-weight:700;">تشطيب المطابخ (${kitchenCount} مطبخ)</div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">محبس زاوية للمطبخ</span><span class="hasrat-result-val">${kitchenCount * 4}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">لي 45 سم للمطبخ</span><span class="hasrat-result-val">${kitchenCount * 4}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">حنفية غسالة</span><span class="hasrat-result-val">${kitchenCount * 4}</span></div>
      <div class="hasrat-result-row"><span class="hasrat-result-label">حوض هانز كوري</span><span class="hasrat-result-val">${kitchenCount}</span></div>
      <div style="font-size:11px;color:var(--text3);padding:8px 12px 6px;font-weight:700;">رخام المطبخ</div>
      ${kitchenMarbleRows || ''}
      <div style="font-size:11px;color:var(--text3);padding:8px 12px 6px;font-weight:700;">باك سبلاش المطبخ (${backsplashMarbleLabel(kitchenBacksplashType)})</div>
      ${kitchenBacksplashRows || ''}
      <div class="hasrat-result-row"><span class="hasrat-result-label">إجمالي باك سبلاش المطبخ</span><span class="hasrat-result-val">${fmtN_h(kitchenBacksplashArea)} م²</span></div>
      <div style="font-size:11px;color:var(--text3);padding:8px 12px 6px;font-weight:700;">توريد مطبخ</div>
      ${kitchenSupplyRows || ''}
      ` : ''}
      <div class="hasrat-result-row"><span class="hasrat-result-label">رخامة مدخل للمشروع</span><span class="hasrat-result-val">1</span></div>
    </div>
    ` : ''}

    <!-- ثامناً: التكييف -->
    ${acSpaceCount > 0 ? `
    <div class="d-card">
      <div class="hasrat-section-title">ثامناً: التكييف — حمل التبريد</div>
      ${acRows}
      <div class="hasrat-total-row" style="margin-top:12px;">
        <span>إجمالي حمل التبريد</span>
        <span style="color:var(--gold)">${Math.ceil(totalBTU).toLocaleString('ar-EG-u-nu-latn')} BTU</span>
      </div>
    </div>
    ` : ''}

    ${fanHasratHtml(rawSpaces, projHeight)}

    <!-- تاسعاً: التسعير -->
    ${isAdminHasrat ? `
    <div class="d-card">
      <div class="hasrat-section-title">حادي عشر: تسعير الحصر</div>

      <!-- ════════════════════════════════
           🖌️ بند النقاشة
      ════════════════════════════════ -->
      <div class="h-sub-card" style="border-right:3px solid var(--gold);margin-bottom:12px;">
        <div class="h-sub-card-title" style="font-size:13px;color:var(--gold-dk);font-weight:900;margin-bottom:8px;">🖌️ بند النقاشة</div>

        <!-- تفصيل الخامات -->
        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:2px 0 6px;letter-spacing:.5px;">الخامات</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">سيلر مائي GLC — ${sealerQty} جالون × ${fmtH(sp.priceSealer)} ج</span><span class="hasrat-result-val">${fmtH(cSealer)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">معجون دايتون — ${daytonQty} شيكارة × ${fmtH(sp.priceDayton)} ج</span><span class="hasrat-result-val">${fmtH(cDayton)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">معجون أكريلك — ${acrylicQty} شيكارة × ${fmtH(sp.priceAcrylicPutty)} ج</span><span class="hasrat-result-val">${fmtH(cAcrylic)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">3030 بطانة — ${p3030Qty} بستلة × ${fmtH(sp.price3030)} ج</span><span class="hasrat-result-val">${fmtH(c3030)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">7070 أسقف — ${p7070Qty} بستلة × ${fmtH(sp.price7070)} ج</span><span class="hasrat-result-val">${fmtH(c7070)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">بلاستيك جوتن — ${jotunQty} بستلة × ${fmtH(sp.priceJotunPlastic)} ج</span><span class="hasrat-result-val">${fmtH(cJotun)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">حجر جلخ — ${stoneQty} حجر × ${fmtH(sp.priceGrindingStone)} ج</span><span class="hasrat-result-val">${fmtH(cStone)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">صنفرة — ${sandpaperQty} متر × ${fmtH(sp.priceSandpaperMeter)} ج</span><span class="hasrat-result-val">${fmtH(cSandpaper)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">أكسيد — ${oxideQty} زجاجة × ${fmtH(sp.priceOxide)} ج</span><span class="hasrat-result-val">${fmtH(cOxide)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">معجون ممتاز — ${premiumQty} شيكارة × ${fmtH(sp.pricePremiumPutty)} ج</span><span class="hasrat-result-val">${fmtH(cPremium)} ج.م</span></div>
        <!-- إجمالي الخامات -->
        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.08);border-color:rgba(201,168,76,0.25);">
          <span>📦 إجمالي خامات النقاشة</span><span>${fmtH(paintTotal)} ج.م</span>
        </div>
        <!-- المصنعية -->
        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:6px 0 4px;letter-spacing:.5px;">المصنعية</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية النقاشة — ${fmtN_h(laborPaintLaborArea)} م² (حوائط + أسقف) × ${sp.laborPaintPerM2} ج</span><span class="hasrat-result-val">${fmtH(laborPaint)} ج.م</span></div>
        <!-- إجمالي البند -->
        <div class="hasrat-total-row" style="margin-top:6px;font-weight:900;">
          <span>✅ إجمالي بند النقاشة</span><span>${fmtH(paintTotal + laborPaint)} ج.م</span>
        </div>
      </div>

      <!-- ════════════════════════════════
           🧱 بند المحارة والجبس
      ════════════════════════════════ -->
      <div class="h-sub-card" style="border-right:3px solid var(--gold);margin-bottom:12px;">
        <div class="h-sub-card-title" style="font-size:13px;color:var(--gold-dk);font-weight:900;margin-bottom:8px;">🧱 بند المحارة والجبس</div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:2px 0 6px;letter-spacing:.5px;">الخامات</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">أسمنت محارة — ${fmtN_h(cementKg)} كجم ← ${fmtN_h(cementTon)} طن × ${fmtH(sp.priceCementTon)} ج</span><span class="hasrat-result-val">${fmtH(cCement)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">رمل محارة — ${fmtN_h(totalPlasterSandM3)} م³ × ${fmtH(sp.priceSandM3)} ج</span><span class="hasrat-result-val">${fmtH(cSand)} ج.م</span></div>

        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.08);border-color:rgba(201,168,76,0.25);">
          <span>📦 إجمالي خامات المحارة</span><span>${fmtH(plasterTotal)} ج.م</span>
        </div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:6px 0 4px;letter-spacing:.5px;">المصنعية</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية المحارة — ${fmtN_h(plasterArea)} م² × ${sp.laborPlasterPerM2} ج</span><span class="hasrat-result-val">${fmtH(laborPlaster)} ج.م</span></div>

        <div class="hasrat-total-row" style="margin-top:6px;font-weight:900;">
          <span>✅ إجمالي بند المحارة</span><span>${fmtH(plasterTotal + laborPlaster)} ج.م</span>
        </div>
      </div>

      <!-- ════════════════════════════════
           🔲 بند السيراميك
      ════════════════════════════════ -->
      <div class="h-sub-card" style="border-right:3px solid var(--gold);margin-bottom:12px;">
        <div class="h-sub-card-title" style="font-size:13px;color:var(--gold-dk);font-weight:900;margin-bottom:8px;">🔲 بند السيراميك والفرد</div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:2px 0 6px;letter-spacing:.5px;">الخامات — تفصيل حسب النوع</div>
        ${floorBreakdownRows}
        ${wallBreakdownRows}
        <div class="hasrat-result-row"><span class="hasrat-result-label">${adhesive.label} — ${cetoxBags} شيكارة × ${fmtH(adhesive.bagPrice)} ج</span><span class="hasrat-result-val">${fmtH(cetoxCost)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">سقية ${selectedGrout.label} — ${groutBags} عبوة × ${fmtH(selectedGrout.price||0)} ج</span><span class="hasrat-result-val">${fmtH(groutCost)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">كلبسات ${selectedClip.label} — ${clips} كليبسة × ${fmtN_h(clipUnitCost)} ج</span><span class="hasrat-result-val">${fmtH(clipsCost)} ج.م</span></div>
        ${ceramicBeddingTotal > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">أسمنت ورمل الفرد (سيراميك/باركيه)</span><span class="hasrat-result-val">${fmtH(ceramicBeddingTotal)} ج.م</span></div>` : ''}

        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.08);border-color:rgba(201,168,76,0.25);">
          <span>📦 إجمالي خامات السيراميك</span><span>${fmtH(tileFloorCost + tileWallCost + cetoxCost + groutCost + clipsCost + ceramicBeddingTotal)} ج.م</span>
        </div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:6px 0 4px;letter-spacing:.5px;">المصنعية</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية السيراميك — ${fmtN_h(allCeramicArea)} م² (حسب سعر كل نوع)</span><span class="hasrat-result-val">${fmtH(laborCeramic)} ج.م</span></div>

        <div class="hasrat-total-row" style="margin-top:6px;font-weight:900;">
          <span>✅ إجمالي بند السيراميك</span><span>${fmtH(tileFloorCost + tileWallCost + cetoxCost + groutCost + clipsCost + ceramicBeddingTotal + laborCeramic)} ج.م</span>
        </div>
      </div>

      <!-- ════════════════════════════════
           ⚡ بند الكهرباء والإضاءات
      ════════════════════════════════ -->
      <div class="h-sub-card" style="border-right:3px solid var(--gold);margin-bottom:12px;">
        <div class="h-sub-card-title" style="font-size:13px;color:var(--gold-dk);font-weight:900;margin-bottom:8px;">⚡ بند الكهرباء والإضاءات</div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:2px 0 6px;letter-spacing:.5px;">خامات الكهرباء — تفصيلي</div>
        ${electricalCostRows}
        <div class="hasrat-result-row" style="font-weight:700;"><span class="hasrat-result-label">↳ مجموع خامات الكهرباء</span><span class="hasrat-result-val">${fmtH(electricalMaterialsCost)} ج.م</span></div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:8px 0 4px;letter-spacing:.5px;">خامات الإضاءات — تفصيلي</div>
        ${lightingCostRows}
        <div class="hasrat-result-row" style="font-weight:700;"><span class="hasrat-result-label">↳ مجموع خامات الإضاءات</span><span class="hasrat-result-val">${fmtH(lightingMaterialsCost)} ج.م</span></div>

        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.08);border-color:rgba(201,168,76,0.25);">
          <span>📦 إجمالي خامات الكهرباء والإضاءات</span><span>${fmtH(electricalMaterialsCost + lightingMaterialsCost)} ج.م</span>
        </div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:6px 0 4px;letter-spacing:.5px;">المصنعية</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية الكهرباء — لمبسوم للشقة</span><span class="hasrat-result-val">${fmtH(laborElectrical)} ج.م</span></div>

        <div class="hasrat-total-row" style="margin-top:6px;font-weight:900;">
          <span>✅ إجمالي بند الكهرباء والإضاءات</span><span>${fmtH(electricalMaterialsCost + lightingMaterialsCost + laborElectrical)} ج.م</span>
        </div>
      </div>

      <!-- ════════════════════════════════
           🔧 بند السباكة وصرف التكييف
      ════════════════════════════════ -->
      ${wetSpaces > 0 ? `
      <div class="h-sub-card" style="border-right:3px solid var(--gold);margin-bottom:12px;">
        <div class="h-sub-card-title" style="font-size:13px;color:var(--gold-dk);font-weight:900;margin-bottom:8px;">🔧 بند السباكة وصرف التكييف</div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:2px 0 6px;letter-spacing:.5px;">خامات السباكة — تفصيلي</div>
        ${plumbingCostRows}
        <div class="hasrat-result-row" style="font-weight:700;"><span class="hasrat-result-label">↳ مجموع خامات السباكة والصرف</span><span class="hasrat-result-val">${fmtH(plumbingMaterialsCost)} ج.م</span></div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:8px 0 4px;letter-spacing:.5px;">تشطيب السباكة — تفصيلي</div>
        ${plumbingFinishingCostRows || `<div class="hasrat-result-row"><span class="hasrat-result-label">لا توجد حمامات أو مطابخ محسوبة</span><span class="hasrat-result-val">0 ج.م</span></div>`}
        <div class="hasrat-result-row" style="font-weight:700;"><span class="hasrat-result-label">↳ مجموع تشطيب السباكة</span><span class="hasrat-result-val">${fmtH(plumbingFinishingCost)} ج.م</span></div>

        ${acSpaceCount > 0 ? `
        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:8px 0 4px;letter-spacing:.5px;">خامات صرف التكييف — تفصيلي</div>
        ${acDrainCostRows}
        <div class="hasrat-result-row" style="font-weight:700;"><span class="hasrat-result-label">↳ مجموع خامات صرف التكييف</span><span class="hasrat-result-val">${fmtH(acDrainMaterialsCost)} ج.م</span></div>
        ` : ''}

        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.08);border-color:rgba(201,168,76,0.25);">
          <span>📦 إجمالي خامات السباكة وصرف التكييف</span><span>${fmtH(plumbingMaterialsCost + plumbingFinishingCost + acDrainMaterialsCost)} ج.م</span>
        </div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:6px 0 4px;letter-spacing:.5px;">المصنعيات</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية السباك — ${wetSpaces} فراغ × ${fmtH(sp.laborPlumberPerWetSpace)} ج</span><span class="hasrat-result-val">${fmtH(laborPlumber)} ج.م</span></div>
        ${acSpaceCount > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية صرف التكييف — ${acSpaceCount} وحدة × ${fmtH(sp.laborACDrainPerUnit)} ج</span><span class="hasrat-result-val">${fmtH(laborACDrain)} ج.م</span></div>` : ''}

        <div class="hasrat-total-row" style="margin-top:6px;font-weight:900;">
          <span>✅ إجمالي بند السباكة وصرف التكييف</span><span>${fmtH(plumbingMaterialsCost + plumbingFinishingCost + acDrainMaterialsCost + laborPlumber + laborACDrain)} ج.م</span>
        </div>
      </div>` : ''}

      <!-- ════════════════════════════════
           🏠 بند الرخام وتوريد المطبخ
      ════════════════════════════════ -->
      ${(marbleCost > 0 || kitchenSupplyCost > 0) ? `
      <div class="h-sub-card" style="border-right:3px solid var(--gold);margin-bottom:12px;">
        <div class="h-sub-card-title" style="font-size:13px;color:var(--gold-dk);font-weight:900;margin-bottom:8px;">🏠 بند الرخام وتوريد المطبخ</div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:2px 0 6px;letter-spacing:.5px;">رخام — تفصيلي</div>
        ${marbleCostRows}
        <div class="hasrat-result-row" style="font-weight:700;"><span class="hasrat-result-label">↳ مجموع الرخام</span><span class="hasrat-result-val">${fmtH(marbleCost)} ج.م</span></div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:8px 0 4px;letter-spacing:.5px;">توريد مطبخ — تفصيلي</div>
        ${kitchenSupplyCostRows || `<div class="hasrat-result-row"><span class="hasrat-result-label">لا توجد مطابخ محسوبة</span><span class="hasrat-result-val">0 ج.م</span></div>`}
        <div class="hasrat-result-row" style="font-weight:700;"><span class="hasrat-result-label">↳ مجموع توريد المطبخ</span><span class="hasrat-result-val">${fmtH(kitchenSupplyCost)} ج.م</span></div>

        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.08);border-color:rgba(201,168,76,0.25);">
          <span>📦 إجمالي خامات الرخام والمطبخ</span><span>${fmtH(marbleCost + kitchenSupplyCost)} ج.م</span>
        </div>

        <div class="hasrat-total-row" style="margin-top:6px;font-weight:900;">
          <span>✅ إجمالي بند الرخام والمطبخ</span><span>${fmtH(marbleCost + kitchenSupplyCost)} ج.م</span>
        </div>
      </div>` : ''}

      <!-- ════════════════════════════════
           🚪 بند الأبواب والشبابيك
      ════════════════════════════════ -->
      <div class="h-sub-card" style="border-right:3px solid var(--gold);margin-bottom:12px;">
        <div class="h-sub-card-title" style="font-size:13px;color:var(--gold-dk);font-weight:900;margin-bottom:8px;">🚪 بند الأبواب والشبابيك</div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:2px 0 6px;letter-spacing:.5px;">الخامات والتوريد</div>
        ${sp.priceArmoredDoor > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">باب مصفح — 1 باب × ${fmtH(sp.priceArmoredDoor)} ج</span><span class="hasrat-result-val">${fmtH(armoredDoorCost)} ج.م</span></div>` : ''}
        <div class="hasrat-result-row"><span class="hasrat-result-label">أبواب داخلية — ${totalDoorCount} باب × ${fmtH(sp.priceInnerDoor||8000)} ج</span><span class="hasrat-result-val">${fmtH(innerDoorCost)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">شبابيك كومبين تركي — ${fmtN_h(totalWindowWidthM)} م × ${fmtH(sp.priceWindowPerM||5500)} ج/م</span><span class="hasrat-result-val">${fmtH(windowCost)} ج.م</span></div>
        ${windowDetailsRows}

        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.08);border-color:rgba(201,168,76,0.25);">
          <span>📦 إجمالي بند الأبواب والشبابيك</span><span>${fmtH(doorsWindowsTotal)} ج.م</span>
        </div>
        <div class="hasrat-total-row" style="margin-top:4px;font-weight:900;">
          <span>✅ إجمالي بند الأبواب والشبابيك</span><span>${fmtH(doorsWindowsTotal)} ج.م</span>
        </div>
      </div>

      <!-- ════════════════════════════════
           📊 الملخص النهائي
      ════════════════════════════════ -->
      <div class="h-sub-card" style="background:var(--cream2);border:1px solid var(--cream3);margin-top:16px;border-radius:12px;padding:16px;">
        <div style="font-size:13px;font-weight:900;color:var(--text);margin-bottom:12px;border-bottom:2px solid var(--gold);padding-bottom:8px;">📊 ملخص إجمالي التسعير</div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:0 0 6px;letter-spacing:.5px;">إجمالي الخامات بالبنود</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">خامات النقاشة</span><span class="hasrat-result-val">${fmtH(paintTotal)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">خامات المحارة</span><span class="hasrat-result-val">${fmtH(plasterTotal)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">خامات السيراميك والفرد</span><span class="hasrat-result-val">${fmtH(tileFloorCost + tileWallCost + cetoxCost + groutCost + clipsCost + ceramicBeddingTotal)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">خامات الكهرباء والإضاءات</span><span class="hasrat-result-val">${fmtH(electricalMaterialsCost + lightingMaterialsCost)} ج.م</span></div>
        ${wetSpaces > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">خامات السباكة وصرف التكييف</span><span class="hasrat-result-val">${fmtH(plumbingMaterialsCost + plumbingFinishingCost + acDrainMaterialsCost)} ج.م</span></div>` : ''}
        ${(marbleCost + kitchenSupplyCost) > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">خامات الرخام والمطبخ</span><span class="hasrat-result-val">${fmtH(marbleCost + kitchenSupplyCost)} ج.م</span></div>` : ''}
        <div class="hasrat-result-row"><span class="hasrat-result-label">أبواب وشبابيك</span><span class="hasrat-result-val">${fmtH(doorsWindowsTotal)} ج.م</span></div>
        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.12);border-color:var(--gold);">
          <span style="font-size:14px;">📦 إجمالي الخامات</span><span style="font-size:15px;">${fmtH(materialsTotal + doorsWindowsTotal)} ج.م</span>
        </div>

        <div style="font-size:11px;color:var(--text3);font-weight:700;padding:10px 0 6px;letter-spacing:.5px;">إجمالي المصنعيات بالبنود</div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية النقاشة</span><span class="hasrat-result-val">${fmtH(laborPaint)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية المحارة</span><span class="hasrat-result-val">${fmtH(laborPlaster)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية السيراميك</span><span class="hasrat-result-val">${fmtH(laborCeramic)} ج.م</span></div>
        <div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية الكهرباء</span><span class="hasrat-result-val">${fmtH(laborElectrical)} ج.م</span></div>
        ${wetSpaces > 0 ? `<div class="hasrat-result-row"><span class="hasrat-result-label">مصنعية السباكة وصرف التكييف</span><span class="hasrat-result-val">${fmtH(laborPlumber + laborACDrain)} ج.م</span></div>` : ''}
        <div class="hasrat-total-row" style="margin:6px 0;background:rgba(201,168,76,0.12);border-color:var(--gold);">
          <span style="font-size:14px;">🔨 إجمالي المصنعيات</span><span style="font-size:15px;">${fmtH(laborTotal)} ج.م</span>
        </div>
      </div>

      <!-- الإجمالي الكبير -->
      <div class="hasrat-total-row" style="font-size:18px;margin-top:12px;background:linear-gradient(135deg,var(--gold),var(--gold-dk));color:#fff;border:none;padding:16px 20px;border-radius:12px;">
        <span>🏆 الإجمالي النهائي</span>
        <span>${fmtH(grand)} ج.م</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:8px 4px;font-size:12px;color:var(--text3);font-weight:700;">
        <span>خامات: ${fmtH(materialsTotal + doorsWindowsTotal)} ج.م</span>
        <span>+</span>
        <span>مصنعيات: ${fmtH(laborTotal)} ج.م</span>
      </div>

      ${isAdminHasrat ? `
      <div style="background:linear-gradient(135deg,rgba(201,168,76,0.1),rgba(201,168,76,0.04));border:1.5px solid rgba(201,168,76,0.35);border-radius:12px;padding:16px 18px;margin-bottom:12px;">
        <div style="font-size:13px;font-weight:900;color:var(--gold);margin-bottom:8px;">⚡ اعتماد نتائج الحصر على المشروع</div>
        <div style="font-size:11px;color:var(--text3);margin-bottom:12px;line-height:1.7;">
          <span style="display:inline-block;background:rgba(5,150,105,0.1);color:#059669;border-radius:4px;padding:2px 8px;font-weight:700;margin-bottom:4px;">📦 خامات كل بند → تاب التشطيبات</span>
          <br>
          <span style="display:inline-block;background:rgba(201,168,76,0.1);color:var(--gold);border-radius:4px;padding:2px 8px;font-weight:700;">🔨 مصنعية كل مقاول → تاب الطاقم</span>
          <br><br>
          الإجمالي في التشطيبات = الخامات + المصنعية تلقائياً — بدون ازدواج.
        </div>
        ${quoteBlocked ? '<div style="font-size:12px;color:#c0392b;font-weight:700;line-height:1.8;">الاعتماد متوقف لحد ما مقاسات الفتحات تتصلح — الأرقام فوق محسوبة على مقاسات مش سليمة.</div>' : `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;color:var(--text2);margin-bottom:14px;background:var(--cream2);border-radius:8px;padding:10px 12px;">
          <div>📦 نقاشة — خامات: <strong>${fmtH(paintTotal)}</strong></div>
          <div>🔨 مصنعية نقاشة: <strong>${fmtH(laborPaint)}</strong></div>
          <div>📦 محارة — خامات: <strong>${fmtH(plasterTotal)}</strong></div>
          <div>🔨 مصنعية محارة: <strong>${fmtH(laborPlaster)}</strong></div>
          <div>📦 سيراميك — خامات: <strong>${fmtH(tileFloorCost+tileWallCost)}</strong></div>
          <div>🔨 مصنعية سيراميك: <strong>${fmtH(laborCeramic)}</strong></div>
          <div>📦 كهرباء — خامات: <strong>${fmtH(electricalMaterialsCost+lightingMaterialsCost)}</strong></div>
          <div>🔨 مصنعية كهرباء: <strong>${fmtH(laborElectrical)}</strong></div>
          <div>📦 سباكة — خامات: <strong>${fmtH(plumbingMaterialsCost+plumbingFinishingCost)}</strong></div>
          <div>🔨 مصنعية سباكة: <strong>${fmtH(laborPlumber+laborACDrain)}</strong></div>
        </div>
        <button onclick="applyHasratToProject(${paintTotal},${plasterTotal},${tileFloorCost+tileWallCost+ceramicBeddingTotal},${electricalMaterialsCost+lightingMaterialsCost},${plumbingMaterialsCost+plumbingFinishingCost},${laborPaint},${laborPlaster},${laborCeramic},${laborElectrical},${laborPlumber+laborACDrain})"
          style="width:100%;padding:13px;background:linear-gradient(135deg,var(--gold),var(--gold-dk));color:#fff;border:none;border-radius:8px;font-family:Cairo;font-size:14px;font-weight:900;cursor:pointer;box-shadow:0 4px 16px rgba(201,168,76,0.3);">
          ✅ اعتماد الحصر وتوزيعه على البنود والطاقم
        </button>`}
      </div>` : ''}
      ${quoteBlocked ? '<div style="font-size:12px;color:var(--text3);padding:10px 0;">🖨️ الطباعة متوقفة لحد ما مقاسات الفتحات تتصلح.</div>' : '<button class="hasrat-print-btn" onclick="printHasrat()">🖨️ طباعة / PDF</button>'}
    </div>` : ''}
  `;
  enhanceHasratCollapsibles();
};

window.setHasratSectionsCollapsed = function(collapsed){
  document.querySelectorAll('#hasratResults .hasrat-collapsible-card').forEach(card => {
    card.classList.toggle('hasrat-card-collapsed', !!collapsed);
  });
};

function enhanceHasratCollapsibles(){
  const cards = document.querySelectorAll('#hasratResults .d-card');
  cards.forEach(card => {
    const title = card.querySelector(':scope > .hasrat-section-title');
    if(!title) return;
    card.classList.add('hasrat-collapsible-card');
    title.setAttribute('role','button');
    title.setAttribute('tabindex','0');
    if(title.dataset.collapseReady === '1') return;
    title.dataset.collapseReady = '1';
    const toggle = () => card.classList.toggle('hasrat-card-collapsed');
    title.addEventListener('click', toggle);
    title.addEventListener('keydown', (e) => {
      if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); toggle(); }
    });
  });
}

window.printHasrat = function() {

  const p = currentProjectData;
  const content = document.getElementById('hasratResults').innerHTML;
  const logoSrc = document.querySelector('#navbar img')?.src || '';
  const watermarkHtml = logoSrc ? `<div class="rpt-watermark"><img src="${logoSrc}" alt="Mostafa Afifi Innovations"></div>` : '';
  const win = window.open('','_blank','width=900,height=700');
  win.document.write(`<!DOCTYPE html><html dir="rtl" lang="ar"><head>
    <meta charset="UTF-8"><title>حصر — ${p.meta?.name||''}</title>
    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;700;900&display=swap" rel="stylesheet">
    <style>
      *{box-sizing:border-box;margin:0;padding:0;}
      body{font-family:Cairo,sans-serif;background:#fff;color:#1a1710;padding:20px;direction:rtl;}
      .hasrat-section-title{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:900;color:#c9a84c;padding:10px 14px;background:#faf8f3;border-radius:8px;margin-bottom:10px;border:1px solid #e8e0cc;}
      .hasrat-section-title::before{content:'';width:5px;height:18px;border-radius:99px;background:#c9a84c;display:inline-block;flex-shrink:0;}
      .hasrat-result-row{display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #f2ede1;font-size:12px;}
      .hasrat-result-label{color:#5a5040;}
      .hasrat-result-val{font-weight:700;color:#c9a84c;}
      .hasrat-total-row{display:flex;justify-content:space-between;padding:10px 14px;border-radius:8px;background:#faf8f3;border:1px solid #e8cc7a;font-weight:900;font-size:14px;margin-top:6px;}
      .d-card{background:#fff;border:1px solid #e8e0cc;border-radius:12px;padding:16px;margin-bottom:14px;}
      .h-sub-card{background:#faf8f3;border-radius:8px;padding:10px 12px;margin-bottom:8px;}
      .h-sub-card-title{font-size:10px;font-weight:700;color:#9a8e78;margin-bottom:6px;letter-spacing:1px;}
      .hasrat-quick-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px;}
      .hq-card{background:#faf8f3;border:1px solid #e8e0cc;border-radius:10px;padding:10px;text-align:center;}
      .hq-val{font-size:16px;font-weight:900;color:#c9a84c;}
      .hq-lbl{font-size:9px;color:#9a8e78;font-weight:700;}
      .header-print{text-align:center;padding:16px;margin-bottom:20px;border-bottom:2px solid #c9a84c;position:relative;z-index:1;}
      .header-print h1{font-size:20px;color:#c9a84c;margin-bottom:4px;}
      .header-print p{font-size:12px;color:#5a5040;}
      .rpt-watermark{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%) rotate(-30deg);opacity:0.055;pointer-events:none;z-index:0;}
      .rpt-watermark img{width:520px;max-width:70vw;height:auto;filter:grayscale(1);}
      body > *:not(.rpt-watermark){position:relative;z-index:1;}
      @media print{.rpt-watermark{position:fixed!important;top:50%!important;left:50%!important;opacity:0.055!important;}}
      button{display:none!important;}
    </style>
  </head><body>
    ${watermarkHtml}
    <div class="header-print">
      <h1>حصر التشطيبات الكامل</h1>
      <p>${p.meta?.name||''} — ${p.meta?.clientName||''} — ${new Date().toLocaleDateString('ar-EG-u-nu-latn')}</p>
    </div>
    ${content}
    <script>window.onload=()=>window.print();<\/script>
  </body></html>`);
  win.document.close();
};

// ترتيب الفراغات الثابت: ريسبشن، ليفينج، حمام، الغرف، ماستر، حمام ضيوف، حمام، مطبخ، طرقة، بلكونة
const SPACE_ORDER_RULES = [
  [/ريسبشن|استقبال|reception/i, 10],
  [/ليفينج|معيشة|living/i, 20],
  [/ماستر|master/i, 40],
  [/غرفة|اوضة|أوضة|room/i, 30],
  [/ضيوف|guest/i, 50],
  [/حمام|bath/i, 60],
  [/مطبخ|kitchen/i, 70],
  [/طرق|كوريدور|corridor/i, 80],
  [/بلكون|balcon/i, 90]
];
function spaceOrderRank(sp){
  const name = String(sp?.name || '');
  for(const [re, rank] of SPACE_ORDER_RULES) if(re.test(name)) return rank;
  const byType = {reception:10, room:30, bathroom:60, kitchen:70, balcony:90};
  return byType[sp?.type] || 95;
}
function spacesInOrder(arr){
  return (Array.isArray(arr) ? arr.slice() : [])
    .map((sp,i)=>({sp,i,rank:spaceOrderRank(sp)}))
    .sort((a,b)=> a.rank - b.rank || a.i - b.i)
    .map(x=>x.sp);
}
function renderSpacesTab(body) {
  const p = currentProjectData;
  const isAdmin = currentRole === 'admin';
  const isEngineer = currentRole === 'engineer';
  const canEdit = isAdmin || (isEngineer && (currentEngineer?.permissions?.canEditSpaces !== false));
  const spaces = spacesInOrder(p.spaces || []);
  const pendingSpaces = p.pendingSpaces || null; // engineer pending changes
  const height = p.height !== undefined ? p.height : 280;

  // Area calculation: dimensions stored in cm → m²
  let totalArea = 0;
  spaces.forEach(s => { totalArea += ((s.length||0)/100) * ((s.width||0)/100); });

  const typeLabels = {room:'غرفة', reception:'ريسبشن', bathroom:'حمام', kitchen:'مطبخ'};

  let tableHtml;
  if(isAdmin) {
    const rows = spaces.map(s => {
      const area = (((s.length||0)/100) * ((s.width||0)/100)).toFixed(2);
      return `<tr>
        <td><input value="${s.name||''}" oninput="updSpace('${s.id}','name',this.value)" placeholder="اسم الغرفة" style="width:100%;"></td>
        <td>
          <select onchange="updSpace('${s.id}','type',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);color:var(--text);">
            <option value="room" ${s.type==='room'||!s.type?'selected':''}>غرفة</option><option value="reception" ${s.type==='reception'?'selected':''}>ريسبشن</option>
            <option value="bathroom" ${s.type==='bathroom'?'selected':''}>حمام</option>
            <option value="kitchen" ${s.type==='kitchen'?'selected':''}>مطبخ</option>
            <option value="balcony" ${s.type==='balcony'?'selected':''}>بلكونة</option>
          </select>
        </td>
        <td><input type="number" step="1" min="0" value="${s.length||''}" oninput="updSpace('${s.id}','length',this.value)" placeholder="0" style="width:80px;text-align:center;"></td>
        <td><input type="number" step="1" min="0" value="${s.width||''}" oninput="updSpace('${s.id}','width',this.value)" placeholder="0" style="width:80px;text-align:center;"></td>
        <td id="area_${s.id}" style="font-weight:700;color:var(--gold);white-space:nowrap;">${area} م²</td>
        <td><select onchange="updSpace('${s.id}','floorTile',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:11px;background:var(--cream);color:var(--text);">${ceramicSelectOptions('floor', getFloorTileKey(s))}</select></td>
        <td>${(s.type==='bathroom'||s.type==='kitchen') ? `<select onchange="updSpace('${s.id}','wallTile',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:11px;background:var(--cream);color:var(--text);">${ceramicSelectOptions('wall', getWallTileKey(s))}</select>` : '<span style="font-size:11px;color:var(--text3);">أرضيات فقط</span>'}</td>
        <td><select onchange="updSpace('${s.id}','gypsum',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:11px;background:var(--cream);color:var(--text);">
          <option value="none" ${getSpaceGypsumChoice(s)==='none'?'selected':''}>مفيش جبس</option>
          <option value="flat" ${getSpaceGypsumChoice(s)==='flat'?'selected':''}>فلات (${gypsumColorLabel(gypsumColorForSpace(s))})</option>
          <option value="light" ${getSpaceGypsumChoice(s)==='light'?'selected':''}>بيت نور</option>
        </select></td>
        <td>${s.type==='bathroom' ? `<select onchange="updSpace('${s.id}','toiletType',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:11px;background:var(--cream);color:var(--text);">${bathroomToiletSelectOptions(getBathroomToiletType(s))}</select>` : '<span style="font-size:11px;color:var(--text3);">—</span>'}</td>
        <td>${s.type==='kitchen' ? `<div style="display:flex;gap:5px;align-items:center;min-width:190px;flex-wrap:wrap;"><input type="number" step="0.1" min="0" value="${getKitchenMarbleLength(s)}" oninput="updSpace('${s.id}','marbleLengthM',this.value)" style="width:62px;text-align:center;padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:11px;background:var(--cream);color:var(--text);"><span style="font-size:10px;color:var(--text3);">م</span><select onchange="updSpace('${s.id}','marbleType',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:11px;background:var(--cream);color:var(--text);">${kitchenMarbleSelectOptions(getKitchenMarbleType(s))}</select><select onchange="updSpace('${s.id}','backsplashType',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:10.5px;background:var(--cream);color:var(--text);">${spaceBacksplashSelectOptions(getSpaceBacksplashType(s))}</select></div>` : '<span style="font-size:11px;color:var(--text3);">—</span>'}</td>
        <td>${s.type==='kitchen' ? `<div style="display:flex;gap:6px;align-items:center;min-width:210px;"><select onchange="updSpace('${s.id}','kitchenSupplyMaterial',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:11px;background:var(--cream);color:var(--text);">${kitchenSupplyMaterialSelectOptions(getKitchenSupplyMaterial(s))}</select><select onchange="updSpace('${s.id}','kitchenHoodType',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:11px;background:var(--cream);color:var(--text);">${kitchenHoodSelectOptions(getKitchenHoodType(s))}</select></div>` : '<span style="font-size:11px;color:var(--text3);">—</span>'}</td>
        <td>${(s.type==='bathroom'||s.type==='kitchen') ? `<div style="display:flex;gap:6px;align-items:center;min-width:170px;flex-wrap:wrap;"><label style="display:flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:var(--text2);cursor:pointer;"><input type="checkbox" ${s.fanBuiltIn?'checked':''} onchange="updSpace('${s.id}','fanBuiltIn',this.checked)" style="width:16px;height:16px;accent-color:var(--gold);cursor:pointer;">شفاط</label>${s.fanBuiltIn?`<select onchange="updSpace('${s.id}','fanBrand',this.value)" style="padding:5px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:10px;background:var(--cream);color:var(--text);">${fanBrandOptions(s.fanBrand||'أوستبيرج (Östberg)')}</select>`:''}</div>` : '<span style="font-size:11px;color:var(--text3);">—</span>'}</td>
        <td><button class="del-row" title="حذف" onclick="delSpace('${s.id}')">🗑</button></td>
      </tr>`;
    }).join('');

    tableHtml = `
      <div class="d-table-wrap"><table class="d-table">
        <tr><th>اسم الغرفة / الفراغ</th><th>النوع</th><th>الطول (سم)</th><th>العرض (سم)</th><th>المساحة</th><th>الأرضيات</th><th>الحوائط</th><th>جبس بورد</th><th>قاعدة الحمام</th><th>رخام المطبخ</th><th>توريد المطبخ</th><th>شفاط بيلت ان</th><th></th></tr>
        ${rows || '<tr><td colspan="13" style="color:var(--text3);padding:24px;text-align:center;">لا توجد غرف — اضغط "إضافة غرفة"</td></tr>'}
        ${spaces.length ? `<tr style="background:var(--cream2);font-weight:900;">
          <td colspan="4" style="text-align:right;padding-right:16px;font-size:13px;">📐 المساحة الكلية</td>
          <td id="totalAreaCell" style="color:var(--gold);font-size:16px;white-space:nowrap;">${totalArea.toFixed(2)} م²</td>
          <td colspan="7"></td>
        </tr>` : ''}
      </table></div>`;
  } else if(isEngineer && canEdit) {
    // Engineer: edit goes to pending
    const pending = pendingSpaces || spaces; // show pending if exists, else current
    const isPendingMode = !!p.pendingSpaces;
    let engTotalArea = 0;
    pending.forEach(s => { engTotalArea += ((s.length||0)/100) * ((s.width||0)/100); });
    const rows = pending.map(s => {
      const area = (((s.length||0)/100) * ((s.width||0)/100)).toFixed(2);
      return `<tr>
        <td><input value="${s.name||''}" oninput="engUpdSpace('${s.id}','name',this.value)" placeholder="اسم الغرفة" style="width:100%;"></td>
        <td>
          <select onchange="engUpdSpace('${s.id}','type',this.value)" style="padding:6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
            <option value="room" ${s.type==='room'||!s.type?'selected':''}>غرفة</option><option value="reception" ${s.type==='reception'?'selected':''}>ريسبشن</option>
            <option value="bathroom" ${s.type==='bathroom'?'selected':''}>حمام</option>
            <option value="kitchen" ${s.type==='kitchen'?'selected':''}>مطبخ</option>
            <option value="balcony" ${s.type==='balcony'?'selected':''}>بلكونة</option>
          </select>
        </td>
        <td><input type="number" step="1" min="0" value="${s.length||''}" oninput="engUpdSpace('${s.id}','length',this.value)" placeholder="0" style="width:80px;text-align:center;"></td>
        <td><input type="number" step="1" min="0" value="${s.width||''}" oninput="engUpdSpace('${s.id}','width',this.value)" placeholder="0" style="width:80px;text-align:center;"></td>
        <td style="font-weight:700;color:var(--gold);">${area} م²</td>
        <td><button class="del-row" onclick="engDelSpace('${s.id}')">🗑</button></td>
      </tr>`;
    }).join('');
    tableHtml = `
      ${isPendingMode ? `<div style="background:rgba(201,168,76,0.1);border:1px solid rgba(201,168,76,0.3);border-radius:10px;padding:12px 16px;margin-bottom:14px;font-size:13px;color:var(--gold);font-weight:700;">⏳ Your edits are pending Admin approval — they will appear after approval</div>` : ''}
      <div class="d-table-wrap"><table class="d-table">
        <tr><th>اسم الغرفة / الفراغ</th><th>النوع</th><th>الطول (سم)</th><th>العرض (سم)</th><th>المساحة</th><th></th></tr>
        ${rows || '<tr><td colspan="6" style="color:var(--text3);padding:24px;text-align:center;">لا توجد غرف</td></tr>'}
        ${pending.length ? `<tr style="background:var(--cream2);font-weight:900;"><td colspan="4" style="text-align:right;padding-right:16px;">📐 المساحة الكلية</td><td style="color:var(--gold);">${engTotalArea.toFixed(2)} م²</td><td></td></tr>` : ''}
      </table></div>`;
  } else {
    const rows = spaces.map(s => {
      const area = (((s.length||0)/100) * ((s.width||0)/100)).toFixed(2);
      return `<tr>
        <td>${s.name||'—'}</td>
        <td>${typeLabels[s.type]||'غرفة'}</td>
        <td>${s.length||'—'} سم</td>
        <td>${s.width||'—'} سم</td>
        <td style="font-weight:700;color:var(--gold);">${area} م²</td>
      </tr>`;
    }).join('');

    tableHtml = `
      <div class="d-table-wrap"><table class="d-table">
        <tr><th>اسم الغرفة</th><th>النوع</th><th>الطول</th><th>العرض</th><th>المساحة</th></tr>
        ${rows || '<tr><td colspan="5" style="color:var(--text3);padding:24px;text-align:center;">لا توجد مسطحات مسجلة بعد</td></tr>'}
        ${spaces.length ? `<tr style="background:var(--cream2);font-weight:900;">
          <td colspan="4" style="text-align:right;padding-right:16px;">📐 المساحة الكلية</td>
          <td style="color:var(--gold);font-size:15px;">${totalArea.toFixed(2)} م²</td>
        </tr>` : ''}
      </table></div>`;
  }

  body.innerHTML = `
    <div class="d-card">
      <div class="d-card-title">
        <span>📐 غرف وفراغات المشروع</span>
        ${isAdmin ? `<button class="btn-sm btn-sm-outline" onclick="addSpace()">+ إضافة غرفة</button>` : ''}
        ${isEngineer && canEdit ? `<button class="btn-sm btn-sm-outline" onclick="engAddSpace()">+ إضافة غرفة</button>` : ''}
      </div>
      ${isAdmin && p.pendingSpaces ? `
        <div style="background:rgba(220,38,38,0.06);border:1px solid rgba(220,38,38,0.25);border-radius:10px;padding:14px 18px;margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
          <div>
            <div style="font-size:13px;font-weight:700;color:#dc2626;">🔔 تعديلات معلقة من المهندس</div>
            <div style="font-size:11px;color:var(--text3);margin-top:3px;">المهندس أضاف أو عدّل مسطحات — راجعها وقرر الموافقة أو الرفض</div>
          </div>
          <div style="display:flex;gap:8px;">
            <button onclick="approveSpaces()" style="background:#059669;color:#fff;border:none;border-radius:8px;padding:8px 18px;font-family:Cairo;font-weight:700;font-size:13px;cursor:pointer;">✓ موافقة</button>
            <button onclick="rejectSpaces()" style="background:rgba(220,38,38,0.1);color:#dc2626;border:1px solid rgba(220,38,38,0.3);border-radius:8px;padding:8px 14px;font-family:Cairo;font-weight:700;font-size:13px;cursor:pointer;">✕ رفض</button>
          </div>
        </div>` : ''}
      ${tableHtml}

      <!-- Height Section -->
      <div style="margin-top:20px;padding:16px 20px;background:linear-gradient(135deg,rgba(201,168,76,0.07),rgba(201,168,76,0.02));border:1px solid rgba(201,168,76,0.2);border-radius:12px;">
        <div style="font-size:12px;font-weight:700;color:var(--gold);margin-bottom:12px;letter-spacing:1px;">📏 ارتفاع الطابق</div>
        <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
          <label style="font-size:13px;color:var(--text2);white-space:nowrap;">الارتفاع الصافي (سم):</label>
          ${isAdmin
            ? `<input type="number" step="1" min="100" max="600" value="${height}" id="heightInput" oninput="saveHeight(this.value)" style="width:90px;padding:8px 12px;border:1.5px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:15px;text-align:center;font-weight:700;">`
            : `<span style="font-size:18px;font-weight:700;color:var(--gold);">${height} سم</span>`}
          <span style="font-size:11px;color:var(--text3);">← يُستخدم في حساب سيراميك الحوايط وتقرير المسطحات</span>
        </div>
      </div>
    </div>

    ${spaces.length ? `
    <div class="d-card">
      <div class="d-card-title">🚪 جدول الفتحات (أبواب وشبابيك)</div>
      <div id="openingsTableWrap">${renderOpeningsTable(spaces, isAdmin)}</div>
    </div>` : ''}

    ${isAdmin && spaces.length ? `
    <div class="d-card" style="background:linear-gradient(135deg,rgba(201,168,76,0.06),rgba(201,168,76,0.01));border-color:rgba(201,168,76,0.25);">
      <div class="d-card-title" style="color:var(--gold);">📊 تقرير المسطحات والخامات</div>
      <div style="font-size:13px;color:var(--text2);margin-bottom:18px;line-height:1.8;">
        يحسب التقرير: نقاشة · سيراميك أرضي · سيراميك حوايط الحمامات والمطبخ · خامات النقاشة والمحاره · تقدير السباكة
      </div>
      <div style="text-align:center;">
        <button onclick="openSpacesReport()" style="background:linear-gradient(135deg,var(--gold),var(--gold-dk));color:#fff;border:none;border-radius:10px;padding:13px 32px;font-family:Cairo;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 4px 18px rgba(201,168,76,0.35);letter-spacing:0.5px;">
          📋 استخراج تقرير المسطحات والخامات
        </button>
      </div>
    </div>` : ''}
  `;
}

window.addSpace = async () => {
  if(!currentProjectData.spaces) currentProjectData.spaces = [];
  const newId = 'sp' + Date.now();
  const defaultType = 'room';
  const defaultOpenings = getDefaultOpenings(defaultType);
  currentProjectData.spaces.push({
    id:newId,
    name:'غرفة جديدة',
    type:defaultType,
    length:0,
    width:0,
    floorTile:'ceramic60x60',
    openings: defaultOpenings
  });
  await saveCurrentProject();
  renderSpacesTab(document.getElementById('dashBody'));
};

window.delSpace = async (id) => {
  currentProjectData.spaces = (currentProjectData.spaces||[]).filter(s => s.id !== id);
  await saveCurrentProject();
  renderSpacesTab(document.getElementById('dashBody'));
  toast('تم الحذف');
};

window.updSpace = async (id, key, val) => {
  const sp = (currentProjectData.spaces||[]).find(s => s.id === id);
  if(!sp) return;
  const prevType = sp.type;
  sp[key] = ['length','width'].includes(key) ? (parseInt(val)||0) : val;

  // لو بدّل نوع الغرفة وما فيش فتحات → أضف افتراضية للنوع الجديد
  if(key === 'type' && val !== prevType) {
    if(!sp.openings || sp.openings.length === 0) {
      sp.openings = getDefaultOpenings(val);
      toast(`تم إضافة فتحات افتراضية لـ: ${{room:'غرفة',reception:'ريسبشن',bathroom:'حمام',kitchen:'مطبخ',balcony:'بلكونة'}[val]||val}`);
    }
  }

  if(['length','width'].includes(key)) {
    const areaCell = document.getElementById('area_'+id);
    if(areaCell) areaCell.textContent = (((sp.length||0)/100)*((sp.width||0)/100)).toFixed(2) + ' م²';
    let total = 0;
    (currentProjectData.spaces||[]).forEach(s => { total += ((s.length||0)/100)*((s.width||0)/100); });
    const totalCell = document.getElementById('totalAreaCell');
    if(totalCell) totalCell.textContent = total.toFixed(2) + ' م²';
  }
  saveCurrentProject();
  // لو بدّل النوع، أعد رسم جدول الفتحات
  if(key === 'type') {
    const wrap = document.getElementById('openingsTableWrap');
    if(wrap) wrap.innerHTML = renderOpeningsTable(currentProjectData.spaces||[], true);
  }
};

// Engineer pending space functions
window.engAddSpace = () => {
  if(!currentProjectData.pendingSpaces) currentProjectData.pendingSpaces = JSON.parse(JSON.stringify(currentProjectData.spaces||[]));
  const newId = 'sp' + Date.now();
  currentProjectData.pendingSpaces.push({id:newId, name:'غرفة جديدة', type:'room', length:0, width:0});
  saveCurrentProject();
  renderSpacesTab(document.getElementById('dashBody'));
};

window.engDelSpace = (id) => {
  if(!currentProjectData.pendingSpaces) currentProjectData.pendingSpaces = JSON.parse(JSON.stringify(currentProjectData.spaces||[]));
  currentProjectData.pendingSpaces = currentProjectData.pendingSpaces.filter(s => s.id !== id);
  saveCurrentProject();
  renderSpacesTab(document.getElementById('dashBody'));
  toast('Deleted — awaiting Admin approval');
};

window.engUpdSpace = (id, key, val) => {
  if(!currentProjectData.pendingSpaces) currentProjectData.pendingSpaces = JSON.parse(JSON.stringify(currentProjectData.spaces||[]));
  const sp = currentProjectData.pendingSpaces.find(s => s.id === id);
  if(!sp) return;
  sp[key] = ['length','width'].includes(key) ? (parseInt(val)||0) : val;
  saveCurrentProject();
};

window.approveSpaces = async () => {
  if(!currentProjectData.pendingSpaces) return;
  currentProjectData.spaces = currentProjectData.pendingSpaces;
  delete currentProjectData.pendingSpaces;
  await saveCurrentProject();
  toast('✓ تم اعتماد التعديلات', 'success');
  renderSpacesTab(document.getElementById('dashBody'));
};

window.rejectSpaces = async () => {
  delete currentProjectData.pendingSpaces;
  await saveCurrentProject();
  toast('تم رفض التعديلات');
  renderSpacesTab(document.getElementById('dashBody'));
};

window.saveHeight = (val) => {
  currentProjectData.height = parseFloat(val) || 280;
  saveCurrentProject();
};

window.openSpacesReport = () => {
  const p = currentProjectData;
  const spaces = spacesInOrder(p.spaces || []);
  const heightCm = p.height !== undefined ? p.height : 280;
  const height = heightCm / 100; // convert to meters for calculations

  let totalArea = 0;
  spaces.forEach(s => { totalArea += ((s.length||0)/100)*((s.width||0)/100); });

  const bathrooms = spaces.filter(s => s.type === 'bathroom');
  const kitchens  = spaces.filter(s => s.type === 'kitchen');

  // ── حسابات ──
  const paintSurface       = totalArea * 3.2;
  const floorTilesNet      = totalArea;
  const floorTilesSupply   = totalArea * 1.1;
  const doorArea           = 0.9 * 2.1;
  const windowArea         = 0.7 * 0.7;

  let bathWallNet = 0;
  bathrooms.forEach(s => {
    const perim = 2 * ((s.length||0)/100 + (s.width||0)/100);
    bathWallNet += Math.max(0, perim * height - doorArea - windowArea);
  });
  const bathWallSupply = bathWallNet * 1.1;

  let kitchenWallNet = 0;
  kitchens.forEach(s => {
    const perim = 2 * ((s.length||0)/100 + (s.width||0)/100);
    kitchenWallNet += Math.max(0, perim * height - doorArea - windowArea);
  });
  const kitchenWallSupply = kitchenWallNet * 1.1;

  // خامات النقاشة
  const puttyKg     = Math.ceil(paintSurface / 2.5);
  const primerL     = Math.ceil(paintSurface / 10);
  const paintL      = Math.ceil(paintSurface / 8);

  // المحاره
  const plasterBags = Math.ceil(paintSurface / 4);
  const sandM3      = Math.ceil(paintSurface / 10);
  const cementBags  = Math.ceil(paintSurface / 8);

  // السباكة
  const bathCount = bathrooms.length;

  const fmtN = n => parseFloat(n.toFixed(2)).toLocaleString('ar-EG-u-nu-latn');

  const typeLabels = {room:'غرفة', reception:'ريسبشن', bathroom:'حمام', kitchen:'مطبخ'};
  const logoSrc = document.querySelector('#navbar img')?.src || '';
  const logoHtml = logoSrc ? `<img src="${logoSrc}" alt="شعار الشركة" style="height:100px;width:auto;">` : `<div style="font-size:18px;font-weight:900;color:var(--gold);">مصطفى عفيفي</div>`;
  const watermarkHtml = logoSrc ? `<div class="rpt-watermark"><img src="${logoSrc}" alt="شعار الشركة"></div>` : '';

  document.getElementById('reportBody').innerHTML = `
    ${watermarkHtml}
    <div class="rpt-header">
      <div class="rpt-header-logo">${logoHtml}</div>
      <div class="rpt-title">تقرير المسطحات والخامات</div>
      <div class="rpt-sub">${p.meta?.name||''} — ${new Date().toLocaleDateString('ar-EG-u-nu-latn')}</div>
    </div>

    <div style="font-size:13px;font-weight:700;color:var(--gold);margin:16px 0 10px;">📐 جدول الغرف والفراغات</div>
    <table class="rpt-table">
      <tr><th>الغرفة / الفراغ</th><th>النوع</th><th>الطول × العرض (سم)</th><th>المساحة (م²)</th></tr>
      ${spaces.map(s=>`<tr>
        <td>${s.name||'—'}</td>
        <td>${typeLabels[s.type]||'غرفة'}</td>
        <td style="text-align:center;">${s.length||0} × ${s.width||0}</td>
        <td style="color:var(--gold);font-weight:700;">${fmtN(((s.length||0)/100)*((s.width||0)/100))}</td>
      </tr>`).join('')}
      <tr style="background:var(--cream2);font-weight:900;">
        <td colspan="3">📐 المساحة الكلية</td>
        <td style="color:var(--gold);font-size:15px;">${fmtN(totalArea)}</td>
      </tr>
    </table>

    <div style="font-size:13px;font-weight:700;color:var(--gold);margin:20px 0 10px;">📊 الكميات المحسوبة</div>
    <table class="rpt-table">
      <tr><th>البند</th><th>الكمية</th><th>الوحدة</th><th>ملاحظة</th></tr>
      <tr><td>🖌️ سطح النقاشة</td><td style="color:var(--gold);font-weight:700;">${fmtN(paintSurface)}</td><td>م²</td><td style="font-size:11px;color:var(--text3);">إجمالي مساحة × 3.2</td></tr>
      <tr><td>🟫 السيراميك الأرضي (صافي)</td><td style="color:var(--gold);font-weight:700;">${fmtN(floorTilesNet)}</td><td>م²</td><td style="font-size:11px;color:var(--text3);">إجمالي صافي المساحة</td></tr>
      <tr><td>🟫 توريد السيراميك الأرضي</td><td style="color:var(--gold);font-weight:700;">${fmtN(floorTilesSupply)}</td><td>م²</td><td style="font-size:11px;color:var(--text3);">صافي × 1.1</td></tr>
      ${bathWallNet > 0 ? `
      <tr><td>🚿 سيراميك حوايط الحمامات (${bathrooms.length} حمام) — صافي</td><td style="color:var(--gold);font-weight:700;">${fmtN(bathWallNet)}</td><td>م²</td><td style="font-size:11px;color:var(--text3);">محيط × ارتفاع − باب − شباك</td></tr>
      <tr><td>🚿 توريد سيراميك حوايط الحمامات</td><td style="color:var(--gold);font-weight:700;">${fmtN(bathWallSupply)}</td><td>م²</td><td style="font-size:11px;color:var(--text3);">صافي × 1.1</td></tr>
      ` : ''}
      ${kitchenWallNet > 0 ? `
      <tr><td>🍳 سيراميك حوايط المطبخ — صافي</td><td style="color:var(--gold);font-weight:700;">${fmtN(kitchenWallNet)}</td><td>م²</td><td style="font-size:11px;color:var(--text3);">محيط × ارتفاع − باب − شباك</td></tr>
      <tr><td>🍳 توريد سيراميك حوايط المطبخ</td><td style="color:var(--gold);font-weight:700;">${fmtN(kitchenWallSupply)}</td><td>م²</td><td style="font-size:11px;color:var(--text3);">صافي × 1.1</td></tr>
      ` : ''}
    </table>

    <div style="font-size:13px;font-weight:700;color:var(--gold);margin:20px 0 10px;">🖌️ خامات بند النقاشة</div>
    <table class="rpt-table">
      <tr><th>الخامة</th><th>الكمية التقريبية</th><th>الوحدة</th></tr>
      <tr><td>معجون (مادة تسوية)</td><td style="color:var(--gold);font-weight:700;">${puttyKg}</td><td>كيلو</td></tr>
      <tr><td>سيلر أساسي</td><td style="color:var(--gold);font-weight:700;">${primerL}</td><td>لتر</td></tr>
      <tr><td>دهان نهائي (وجهين)</td><td style="color:var(--gold);font-weight:700;">${paintL}</td><td>لتر</td></tr>
    </table>

    <div style="font-size:13px;font-weight:700;color:var(--gold);margin:20px 0 10px;">🏗️ خامات المحاره</div>
    <table class="rpt-table">
      <tr><th>الخامة</th><th>الكمية التقريبية</th><th>الوحدة</th></tr>
      <tr><td>رمل حرش</td><td style="color:var(--gold);font-weight:700;">${sandM3}</td><td>م³</td></tr>
      <tr><td>أسمنت</td><td style="color:var(--gold);font-weight:700;">${cementBags}</td><td>شيكارة 50 كيلو</td></tr>
    </table>

    ${bathCount > 0 ? `
    <div style="font-size:13px;font-weight:700;color:var(--gold);margin:20px 0 10px;">🔧 تقدير أعمال السباكة (${bathCount} حمام)</div>
    <table class="rpt-table">
      <tr><th>البند</th><th>الكمية</th><th>الوحدة</th></tr>
      <tr><td>طقم تأسيس حمام (خلاط + دش + مرحاض)</td><td style="color:var(--gold);font-weight:700;">${bathCount}</td><td>طقم</td></tr>
      <tr><td>أنابيب مياه بارد وساخن (بوليبروبيلين)</td><td style="color:var(--gold);font-weight:700;">${bathCount * 10}</td><td>متر</td></tr>
      <tr><td>أنابيب صرف PVC (4 بوصة)</td><td style="color:var(--gold);font-weight:700;">${bathCount * 6}</td><td>متر</td></tr>
      <tr><td>وصلات ووهات بوليبروبيلين</td><td style="color:var(--gold);font-weight:700;">${bathCount * 8}</td><td>قطعة</td></tr>
      <tr><td>وصلات صرف PVC</td><td style="color:var(--gold);font-weight:700;">${bathCount * 5}</td><td>قطعة</td></tr>
      <tr><td>سيفون أرضي</td><td style="color:var(--gold);font-weight:700;">${bathCount}</td><td>قطعة</td></tr>
      <tr style="background:rgba(201,168,76,0.06);"><td colspan="3" style="font-size:11px;color:var(--text3);padding:8px;">* كميات تقريبية لوحدة حمام قياسية — تتفاوت حسب تصميم الشقة والمواصفات</td></tr>
    </table>` : ''}

    <div style="margin-top:18px;padding:12px 16px;background:rgba(201,168,76,0.07);border:1px solid rgba(201,168,76,0.15);border-radius:8px;font-size:11px;color:var(--text3);line-height:1.8;text-align:center;">
      * جميع الكميات تقريبية وتعتمد على المعايير المعتادة في التشطيبات — يُنصح بمراجعتها مع المورد قبل الطلب
    </div>

    <button class="print-btn" onclick="window.print()">🖨️ طباعة التقرير</button>
  `;
  document.getElementById('reportTitle').textContent = 'تقرير المسطحات';
  _pushNavState({screen:'reportScreen'});
  show('reportScreen');
};

// ══════════════════════════════════════
// OPENINGS — فتحات الأبواب والشبابيك
// ══════════════════════════════════════

// الافتراضات حسب نوع الغرفة
function getDefaultOpenings(spaceType) {
  const base = [];
  switch(spaceType) {
    case 'room':
    case 'reception':
      base.push({type:'door',   width:0.90, height:2.10, subType:'مفصلي',  label:'باب'});
      base.push({type:'window', width:1.20, height:1.20, subType:'مفصلي',  label:'شباك'});
      break;
    case 'bathroom':
      base.push({type:'door',   width:0.85, height:2.10, subType:'مفصلي',  label:'باب حمام'});
      base.push({type:'window', width:0.90, height:0.90, subType:'قلاب',   label:'شباك'});
      break;
    case 'kitchen':
      base.push({type:'door',   width:0.85, height:2.10, subType:'مفصلي',  label:'باب مطبخ'});
      base.push({type:'window', width:0.90, height:0.90, subType:'قلاب',   label:'شباك'});
      break;
    case 'balcony':
      base.push({type:'door',   width:1.20, height:2.10, subType:'مفصلي',  label:'باب بلكونة', isBalcony:true});
      break;
    default:
      base.push({type:'door',   width:0.90, height:2.10, subType:'مفصلي',  label:'باب'});
      base.push({type:'window', width:1.20, height:1.20, subType:'مفصلي',  label:'شباك'});
  }
  return base.map(o => ({...o, id:'op'+Date.now()+Math.random().toString(36).slice(2,6), price:0}));
}

function renderOpeningsTable(spaces, isAdmin) {
  if(!spaces.length) return '<div style="color:var(--text3);padding:20px;text-align:center;font-size:13px;">أضف غرفاً أولاً في الجدول أعلاه</div>';

  // حساب الإجمالي
  let grandTotal = 0;
  spaces.forEach(sp => (sp.openings||[]).forEach(op => { grandTotal += Number(op.price)||0; }));

  // الباب المصفح
  const armoredDoor = currentProjectData.armoredDoor || {price:0, subType:'مفصلي', width:1.0, height:2.10};
  const armoredTotal = Number(armoredDoor.price)||0;

  const colCount = isAdmin ? 8 : 6;

  let html = `<div class="d-table-wrap"><table class="d-table">
    <tr><th>الغرفة / العنصر</th><th>#</th><th>التصنيف</th><th>العرض × الارتفاع</th><th>النوع / فتحة</th><th>السعر (ج.م)</th>${isAdmin ? '<th>💰 تسعير</th><th></th>' : ''}</tr>`;

  // ── باب مصفح (ثابت لكل مشروع) ──
  html += `<tr style="background:rgba(201,168,76,0.09);border-right:3px solid var(--gold);">
    <td style="font-weight:900;color:var(--gold);">🛡️ باب مصفح (المشروع)</td>
    <td style="text-align:center;font-weight:700;color:var(--gold);">1</td>
    <td>🚪 باب مصفح</td>
    <td>${isAdmin
      ? `<div style="display:flex;gap:4px;align-items:center;">
           <input type="number" step="1" min="1" value="${Math.round((Number(armoredDoor.width)||1.0)*100)}" onchange="updArmoredDoor('width',(parseFloat(this.value)||100)/100)" title="العرض بالسنتيمتر" style="width:62px;padding:4px 6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
           <span style="color:var(--text3);font-size:11px;">×</span>
           <input type="number" step="1" min="1" value="${Math.round((Number(armoredDoor.height)||2.10)*100)}" onchange="updArmoredDoor('height',(parseFloat(this.value)||210)/100)" title="الارتفاع بالسنتيمتر" style="width:62px;padding:4px 6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
           <span style="color:var(--text3);font-size:10px;">سم</span>
         </div>
         <div style="font-size:10px;color:var(--gold);font-weight:700;margin-top:3px;">${((Number(armoredDoor.width)||1.0)*(Number(armoredDoor.height)||2.10)).toFixed(2)} م²</div>`
      : `${Math.round((Number(armoredDoor.width)||1.0)*100)} × ${Math.round((Number(armoredDoor.height)||2.10)*100)} سم · ${((Number(armoredDoor.width)||1.0)*(Number(armoredDoor.height)||2.10)).toFixed(2)} م²`}
    </td>
    <td>
      ${isAdmin
        ? `<select onchange="updArmoredDoor('subType',this.value)" style="padding:5px 8px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
            <option value="مفصلي"      ${armoredDoor.subType==='مفصلي'     ?'selected':''}>مفصلي</option>
            <option value="جرار"        ${armoredDoor.subType==='جرار'       ?'selected':''}>جرار</option>
            <option value="جرار مخفي"  ${armoredDoor.subType==='جرار مخفي' ?'selected':''}>جرار مخفي</option>
            <option value="فولدينج"    ${armoredDoor.subType==='فولدينج'    ?'selected':''}>فولدينج</option>
           </select>`
        : (armoredDoor.subType||'مفصلي')}
    </td>
    <td style="font-weight:700;color:${armoredTotal>0?'#059669':'var(--text3)'};">${armoredTotal>0 ? fmt(armoredTotal)+' ج.م' : '—'}</td>
    ${isAdmin ? `<td style="text-align:center;"><button onclick="openPriceModal('armored','','armored')" style="background:linear-gradient(135deg,var(--gold),var(--gold-dk));color:#fff;border:none;border-radius:6px;padding:4px 12px;font-family:Cairo;font-size:11px;font-weight:700;cursor:pointer;">💰 سعّر</button></td><td></td>` : ''}
  </tr>`;

  spaces.forEach(sp => {
    const openings = sp.openings || [];
    if(openings.length === 0 && !isAdmin) return;

    html += `<tr style="background:rgba(201,168,76,0.05);">
      <td style="font-weight:700;color:var(--text);" colspan="${isAdmin ? 6 : 6}">${sp.name||'غرفة'} <span style="font-size:10px;color:var(--text3);font-weight:400;">(${openings.length} فتحة)</span></td>
      ${isAdmin ? `<td></td><td style="text-align:center;"><button class="btn-sm btn-sm-outline" style="font-size:11px;padding:4px 10px;" onclick="addOpening('${sp.id}')">+ فتحة</button></td>` : '<td></td>'}
    </tr>`;

    if(openings.length === 0) {
      html += `<tr><td colspan="${colCount}" style="color:var(--text3);font-size:12px;padding:10px 16px;">— لا توجد فتحات — اضغط "+ فتحة" لإضافة</td></tr>`;
    } else {
      openings.forEach((op, idx) => {
        const isWin = op.type === 'window';
        const defW = isWin ? (sp.type==='bathroom'||sp.type==='kitchen' ? 0.90 : 1.20) : (sp.type==='balcony' ? 1.20 : sp.type==='bathroom'||sp.type==='kitchen' ? 0.85 : 0.90);
        const defH = isWin ? (sp.type==='bathroom'||sp.type==='kitchen' ? 0.90 : 1.20) : 2.10;
        const opPrice = Number(op.price)||0;

        html += `<tr>
          <td style="padding-right:24px;color:var(--text2);font-size:12px;">↳ ${op.label||''}</td>
          <td style="font-weight:700;color:var(--gold);text-align:center;">${idx+1}</td>
          <td>
            ${isAdmin
              ? `<select onchange="updOpening('${sp.id}','${op.id}','type',this.value)" style="padding:5px 8px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
                  <option value="door"   ${!isWin?'selected':''}>🚪 باب</option>
                  <option value="window" ${isWin ?'selected':''}>🪟 شباك</option>
                </select>`
              : (isWin ? '🪟 شباك' : '🚪 باب')}
          </td>
          <td>
            ${isAdmin
              ? `<div style="display:flex;gap:4px;align-items:center;">
                   <input type="number" step="1" min="1" value="${Math.round((Number(op.width)||defW)*100)}" onchange="updOpening('${sp.id}','${op.id}','width',(parseFloat(this.value)||${Math.round(defW*100)})/100)" title="العرض بالسنتيمتر" style="width:62px;padding:4px 6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
                   <span style="color:var(--text3);font-size:11px;">×</span>
                   <input type="number" step="1" min="1" value="${Math.round((Number(op.height)||defH)*100)}" onchange="updOpening('${sp.id}','${op.id}','height',(parseFloat(this.value)||${Math.round(defH*100)})/100)" title="الارتفاع بالسنتيمتر" style="width:62px;padding:4px 6px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
                   <span style="color:var(--text3);font-size:10px;">سم</span>
                 </div>
                 <div style="display:flex;gap:3px;flex-wrap:wrap;margin-top:4px;">
                   ${(isWin ? [[120,120],[90,90],[100,120],[150,120],[200,140]] : [[90,210],[85,210],[80,210],[100,210],[120,210]]).map(([pw,ph])=>`<button type="button" onclick="setOpeningSize('${sp.id}','${op.id}',${pw},${ph})" style="font-size:9.5px;padding:2px 6px;border:1px solid var(--cream3);border-radius:5px;background:var(--cream2);color:var(--text2);font-family:Cairo;cursor:pointer;" title="مقاس جاهز — يملا العرض والارتفاع">${pw}×${ph}</button>`).join('')}
                 </div>
                 <div style="font-size:10px;color:var(--gold);font-weight:700;margin-top:3px;">${((Number(op.width)||defW)*(Number(op.height)||defH)).toFixed(2)} م²</div>`
              : `${Math.round((Number(op.width)||defW)*100)} × ${Math.round((Number(op.height)||defH)*100)} سم · ${((Number(op.width)||defW)*(Number(op.height)||defH)).toFixed(2)} م²`}
          </td>
          <td>
            ${isAdmin
              ? (isWin
                  ? `<select onchange="updOpening('${sp.id}','${op.id}','subType',this.value)" style="padding:5px 8px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
                      <option value="مفصلي" ${op.subType==='مفصلي'?'selected':''}>مفصلي</option>
                      <option value="جرار"  ${op.subType==='جرار' ?'selected':''}>جرار</option>
                      <option value="قلاب"  ${op.subType==='قلاب' ?'selected':''}>قلاب</option>
                      <option value="فولدينج" ${op.subType==='فولدينج'?'selected':''}>فولدينج</option>
                    </select>`
                  : `<select onchange="updOpening('${sp.id}','${op.id}','subType',this.value)" style="padding:5px 8px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;background:var(--cream);">
                      <option value="مفصلي"     ${op.subType==='مفصلي'    ?'selected':''}>مفصلي</option>
                      <option value="جرار"       ${op.subType==='جرار'      ?'selected':''}>جرار</option>
                      <option value="جرار مخفي" ${op.subType==='جرار مخفي'?'selected':''}>جرار مخفي</option>
                      <option value="فولدينج"   ${op.subType==='فولدينج'  ?'selected':''}>فولدينج</option>
                    </select>`)
              : (op.subType||'—')}
          </td>
          <td style="font-weight:700;color:${opPrice>0?'#059669':'var(--text3)'};">${opPrice>0 ? fmt(opPrice)+' ج.م' : '—'}</td>
          ${isAdmin ? `
          <td style="text-align:center;">
            <button onclick="openPriceModal('${sp.id}','${op.id}','${isWin?'window':'door'}')" style="background:${opPrice>0?'rgba(5,150,105,0.12)':'linear-gradient(135deg,var(--gold),var(--gold-dk))'};color:${opPrice>0?'#059669':'#fff'};border:${opPrice>0?'1px solid rgba(5,150,105,0.3)':'none'};border-radius:6px;padding:4px 12px;font-family:Cairo;font-size:11px;font-weight:700;cursor:pointer;">
              ${opPrice>0 ? '✏️ تعديل' : '💰 سعّر'}
            </button>
          </td>
          <td style="text-align:center;"><button class="del-row" onclick="delOpening('${sp.id}','${op.id}')">🗑</button></td>` : ''}
        </tr>`;
      });
    }
  });

  const totalAll = grandTotal + armoredTotal;
  html += `<tr style="background:linear-gradient(135deg,rgba(201,168,76,0.12),rgba(201,168,76,0.04));font-weight:900;">
    <td colspan="${isAdmin?5:4}" style="text-align:right;padding-right:16px;font-size:13px;">💰 إجمالي الأبواب والشبابيك</td>
    <td style="color:var(--gold);font-size:15px;">${totalAll>0 ? fmt(totalAll)+' ج.م' : '—'}</td>
    ${isAdmin ? '<td colspan="2"></td>' : ''}
  </tr>`;

  html += '</table></div>';
  return html;
}

// ── موديل تسعير الفتحة ──
window.openPriceModal = function(spaceId, opId, opCategory) {
  const isArmored = spaceId === 'armored';
  let op = isArmored
    ? (currentProjectData.armoredDoor || {price:0, subType:'مفصلي', width:1.0, height:2.10, label:'باب مصفح'})
    : ((currentProjectData.spaces||[]).find(s=>s.id===spaceId)?.openings||[]).find(o=>o.id===opId);
  if(!op && !isArmored) return;

  const sp = isArmored ? null : (currentProjectData.spaces||[]).find(s=>s.id===spaceId);
  const isWin = opCategory === 'window';
  const isArmoredDoor = opCategory === 'armored';

  const catLabel = isArmoredDoor ? 'باب مصفح' : isWin ? 'شباك' : 'باب داخلي';
  const w = op.width || (isWin ? 1.2 : 1.0);
  const h = op.height || 2.10;
  const area = (w * h).toFixed(2);
  const currentPrice = Number(op.price)||0;

  const modal = document.createElement('div');
  modal.id = 'pricingModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:460px;">
      <button class="modal-close" onclick="document.getElementById('pricingModal').remove()">✕</button>
      <div style="font-size:17px;font-weight:900;color:var(--gold);margin-bottom:6px;">💰 تسعير ${catLabel}</div>
      <div style="font-size:12px;color:var(--text3);margin-bottom:20px;">${isArmored ? 'باب مصفح المشروع' : (sp?.name||'') + ' — ' + (op.label||catLabel)}</div>

      <div style="background:var(--cream2);border-radius:10px;padding:14px 16px;margin-bottom:18px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;text-align:center;">
        <div><div style="font-size:10px;color:var(--text3);">العرض</div><div style="font-weight:900;color:var(--text);font-size:15px;">${w} م</div></div>
        <div><div style="font-size:10px;color:var(--text3);">الارتفاع</div><div style="font-weight:900;color:var(--text);font-size:15px;">${h} م</div></div>
        <div><div style="font-size:10px;color:var(--text3);">المساحة</div><div style="font-weight:900;color:var(--gold);font-size:15px;">${area} م²</div></div>
      </div>

      <div style="font-size:12px;color:var(--text3);margin-bottom:8px;font-weight:700;">طريقة التسعير</div>
      <div style="display:flex;gap:8px;margin-bottom:16px;">
        <button id="priceModeFixed" onclick="setPriceMode('fixed')" style="flex:1;padding:9px;border-radius:8px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;background:var(--gold);color:#fff;border:none;">سعر ثابت إجمالي</button>
        <button id="priceModePerM" onclick="setPriceMode('perm')" style="flex:1;padding:9px;border-radius:8px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;background:var(--cream2);color:var(--text2);border:1px solid var(--cream3);">سعر لكل م²</button>
      </div>

      <div id="priceInputFixed">
        <div class="form-g">
          <label>السعر الإجمالي (ج.م)</label>
          <input id="pm_fixed" type="number" placeholder="مثال: 8500" value="${currentPrice||''}" style="padding:10px 14px;border:1.5px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:16px;width:100%;font-weight:700;">
        </div>
      </div>
      <div id="priceInputPerM" style="display:none;">
        <div class="form-g">
          <label>السعر لكل م² (ج.م)</label>
          <input id="pm_perm" type="number" placeholder="مثال: 5500" oninput="calcPriceFromM('${area}')" style="padding:10px 14px;border:1.5px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:16px;width:100%;font-weight:700;">
        </div>
        <div id="pm_result" style="background:rgba(5,150,105,0.08);border:1px solid rgba(5,150,105,0.2);border-radius:8px;padding:10px 14px;margin-top:8px;font-size:14px;color:#059669;font-weight:700;display:none;"></div>
      </div>

      <div class="form-g" style="margin-top:14px;">
        <label>ملاحظة (اختياري)</label>
        <input id="pm_note" type="text" placeholder="مثال: كومبين تركي فضي ..." value="${op.note||''}" style="padding:8px 12px;border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;width:100%;">
      </div>

      <div class="modal-actions" style="margin-top:20px;">
        <button class="btn-cancel" onclick="document.getElementById('pricingModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="savePriceModal('${spaceId}','${opId}','${area}')">حفظ السعر ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
};

window.setPriceMode = function(mode) {
  document.getElementById('priceInputFixed').style.display = mode==='fixed' ? '' : 'none';
  document.getElementById('priceInputPerM').style.display  = mode==='perm'  ? '' : 'none';
  document.getElementById('priceModeFixed').style.cssText = mode==='fixed'
    ? 'flex:1;padding:9px;border-radius:8px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;background:var(--gold);color:#fff;border:none;'
    : 'flex:1;padding:9px;border-radius:8px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;background:var(--cream2);color:var(--text2);border:1px solid var(--cream3);';
  document.getElementById('priceModePerM').style.cssText = mode==='perm'
    ? 'flex:1;padding:9px;border-radius:8px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;background:var(--gold);color:#fff;border:none;'
    : 'flex:1;padding:9px;border-radius:8px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;background:var(--cream2);color:var(--text2);border:1px solid var(--cream3);';
};

window.calcPriceFromM = function(area) {
  const perM = parseFloat(document.getElementById('pm_perm').value)||0;
  const total = (perM * parseFloat(area)).toFixed(0);
  const res = document.getElementById('pm_result');
  if(perM > 0) {
    res.style.display = '';
    res.innerHTML = `الإجمالي: <strong>${Number(total).toLocaleString('ar-EG')} ج.م</strong> <span style="font-size:11px;color:var(--text3);">(${perM.toLocaleString()} × ${area} م²)</span>`;
  } else {
    res.style.display = 'none';
  }
};

window.savePriceModal = async function(spaceId, opId, area) {
  const isArmored = spaceId === 'armored';
  const fixedInput = document.getElementById('pm_fixed');
  const permInput  = document.getElementById('pm_perm');
  const noteInput  = document.getElementById('pm_note');
  const isFixedMode = document.getElementById('priceInputFixed').style.display !== 'none';

  let price = 0;
  if(isFixedMode) {
    price = parseFloat(fixedInput?.value)||0;
  } else {
    price = Math.round((parseFloat(permInput?.value)||0) * parseFloat(area));
  }
  const note = noteInput?.value?.trim() || '';

  if(isArmored) {
    if(!currentProjectData.armoredDoor) currentProjectData.armoredDoor = {};
    currentProjectData.armoredDoor.price = price;
    currentProjectData.armoredDoor.note  = note;
  } else {
    const sp = (currentProjectData.spaces||[]).find(s=>s.id===spaceId);
    const op = (sp?.openings||[]).find(o=>o.id===opId);
    if(op) { op.price = price; op.note = note; }
  }
  await saveCurrentProject();
  document.getElementById('pricingModal')?.remove();
  toast(`✓ تم حفظ السعر: ${price.toLocaleString()} ج.م`, 'success');
  const wrap = document.getElementById('openingsTableWrap');
  if(wrap) wrap.innerHTML = renderOpeningsTable(currentProjectData.spaces||[], true);
};

window.updArmoredDoor = (key, val) => {
  if(!currentProjectData.armoredDoor) currentProjectData.armoredDoor = {price:0, subType:'مفصلي', width:1.0, height:2.10};
  currentProjectData.armoredDoor[key] = ['width','height'].includes(key) ? (parseFloat(val)||0) : val;
  saveCurrentProject();
  const wrap = document.getElementById('openingsTableWrap');
  if(wrap) wrap.innerHTML = renderOpeningsTable(currentProjectData.spaces||[], true);
};

window.addOpening = async (spaceId) => {
  const sp = (currentProjectData.spaces||[]).find(s => s.id === spaceId);
  if(!sp) return;
  if(!sp.openings) sp.openings = [];
  // افتراضي حسب نوع الغرفة
  const isWet = sp.type==='bathroom'||sp.type==='kitchen';
  sp.openings.push({
    id:'op'+Date.now(),
    type:'door',
    width: isWet ? 0.85 : sp.type==='balcony' ? 1.20 : 0.90,
    height:2.10,
    subType:'مفصلي',
    label:'باب',
    price:0
  });
  await saveCurrentProject();
  const wrap = document.getElementById('openingsTableWrap');
  if(wrap) { wrap.innerHTML = renderOpeningsTable(currentProjectData.spaces||[], true); return; }
  renderSpacesTab(document.getElementById('dashBody'));
};

window.delOpening = async (spaceId, opId) => {
  const sp = (currentProjectData.spaces||[]).find(s => s.id === spaceId);
  if(!sp) return;
  sp.openings = (sp.openings||[]).filter(o => o.id !== opId);
  await saveCurrentProject();
  const wrap = document.getElementById('openingsTableWrap');
  if(wrap) { wrap.innerHTML = renderOpeningsTable(currentProjectData.spaces||[], true); }
  else renderSpacesTab(document.getElementById('dashBody'));
  toast('تم الحذف');
};

window.setOpeningSize = (spaceId, opId, wCm, hCm) => {
  const sp = (currentProjectData.spaces||[]).find(s => s.id === spaceId);
  if(!sp) return;
  const op = (sp.openings||[]).find(o => o.id === opId);
  if(!op) return;
  op.width = wCm/100; op.height = hCm/100;
  saveCurrentProject();
  const wrap = document.getElementById('openingsTableWrap');
  if(wrap) wrap.innerHTML = renderOpeningsTable(currentProjectData.spaces||[], true);
};

window.updOpening = (spaceId, opId, key, val) => {
  const sp = (currentProjectData.spaces||[]).find(s => s.id === spaceId);
  if(!sp) return;
  const op = (sp.openings||[]).find(o => o.id === opId);
  if(!op) return;
  op[key] = ['width','height'].includes(key) ? (parseFloat(val)||0) : val;
  // لو بدّل نوع الفتحة، حدّث الـ label
  if(key === 'type') {
    const isWin = val === 'window';
    if(!op.label || op.label === 'باب' || op.label === 'شباك' || op.label === 'باب حمام' || op.label === 'باب مطبخ' || op.label === 'باب بلكونة') {
      op.label = isWin ? 'شباك' : (sp.type==='balcony'?'باب بلكونة':sp.type==='bathroom'?'باب حمام':sp.type==='kitchen'?'باب مطبخ':'باب');
    }
    if(isWin && !['مفصلي','جرار','قلاب','فولدينج'].includes(op.subType)) op.subType = 'مفصلي';
    if(!isWin && !['مفصلي','جرار','جرار مخفي','فولدينج'].includes(op.subType)) op.subType = 'مفصلي';
  }
  saveCurrentProject();
  const wrap = document.getElementById('openingsTableWrap');
  if(wrap) wrap.innerHTML = renderOpeningsTable(currentProjectData.spaces||[], true);
};

// ── GALLERY TAB ──
function renderGalleryTab(body) {
  const isAdmin = currentRole === 'admin';
  const imgs = currentProjectData.gallery || [];
  body.innerHTML = `
    <div class="d-card">
      <div class="d-card-title">معرض الصور</div>
      <div class="g-grid" id="gGrid">
        ${isAdmin ? `<div class="g-upload" onclick="document.getElementById('galleryFileInput').click()"><div class="g-upload-icon">📷</div><div>رفع صور</div><div style="font-size:11px;color:var(--text3);">JPG / PNG / WebP</div></div>` : ''}
        ${imgs.map((img,i) => `
          <div class="g-item">
            <img src="${img.url||img}" alt="صورة" loading="lazy" onclick="openLightbox('${img.url||img}')">
            ${isAdmin ? `<button class="g-del" onclick="deleteGalleryImg(${i})">🗑 حذف</button>` : ''}
          </div>
        `).join('')}
        ${!imgs.length && !isAdmin ? '<div style="color:var(--text3);padding:30px;text-align:center;font-size:14px;">لا توجد صور حتى الآن</div>' : ''}
      </div>
      ${isAdmin ? `<div class="upload-progress" id="uploadProgressWrap" style="display:none;"><div class="upload-progress-bar" id="uploadProgressBar"></div></div>` : ''}
    </div>
  `;
}

window.handleGalleryUpload = async (e) => {
  const files = Array.from(e.target.files);
  if(!files.length) return;
  const progressWrap = document.getElementById('uploadProgressWrap');
  const progressBar = document.getElementById('uploadProgressBar');
  if(progressWrap) { progressWrap.style.display='block'; }
  let uploaded = 0;

  for(const file of files) {
    try {
      // Upload to Firebase Storage
      const storageRef = fb.ref(fb.storage, `gallery/${currentProjectId}/${Date.now()}_${file.name}`);
      await fb.uploadBytes(storageRef, file);
      const url = await fb.getDownloadURL(storageRef);
      if(!currentProjectData.gallery) currentProjectData.gallery = [];
      currentProjectData.gallery.push({url, name:file.name, uploadedAt: Date.now()});
      uploaded++;
      if(progressBar) progressBar.style.width = `${(uploaded/files.length)*100}%`;
    } catch(err) {
      console.error('Upload error:', err);
      // Fallback: use local data URL if Firebase Storage fails
      const reader = new FileReader();
      reader.onload = async (ev) => {
        if(!currentProjectData.gallery) currentProjectData.gallery = [];
        currentProjectData.gallery.push({url: ev.target.result, name:file.name});
        uploaded++;
        if(progressBar) progressBar.style.width = `${(uploaded/files.length)*100}%`;
        if(uploaded === files.length) finalizeGalleryUpload(progressWrap);
      };
      reader.readAsDataURL(file);
      continue;
    }
    if(uploaded === files.length) finalizeGalleryUpload(progressWrap);
  }
  e.target.value = '';
};

async function finalizeGalleryUpload(progressWrap) {
  await saveCurrentProject();
  if(progressWrap) setTimeout(() => { progressWrap.style.display='none'; }, 500);
  renderGalleryTab(document.getElementById('dashBody'));
  toast('✓ تم رفع الصور','success');
}

window.deleteGalleryImg = async (i) => {
  const img = currentProjectData.gallery[i];
  // Try to delete from Firebase Storage
  try {
    if(img.url && img.url.includes('firebasestorage')) {
      const ref = fb.ref(fb.storage, img.url);
      await fb.deleteObject(ref);
    }
  } catch(e) { /* ignore */ }
  currentProjectData.gallery.splice(i, 1);
  await saveCurrentProject();
  renderGalleryTab(document.getElementById('dashBody'));
  toast('تم حذف الصورة');
};

// ── INFO TAB ──
// ══════════════════════════════════════
// PAYMENTS TAB
// ══════════════════════════════════════
function renderPaymentsTab(body) {
  const p = currentProjectData;
  const payments = p.payments || [];
  const total = payments.reduce((s, x) => s + (x.amount||0), 0);

  const rows = payments.map((x, i) => `
    <tr>
      <td style="text-align:right;padding-right:12px;">${x.date || '—'}</td>
      <td style="color:var(--gold);font-weight:700;">${fmt(x.amount)}</td>
      <td style="color:var(--text2);font-size:12px;">${x.note || '—'}</td>
      <td>
        <button class="del-row" title="حذف الدفعة" onclick="deletePayment(${i})">🗑</button>
      </td>
    </tr>
  `).join('');

  body.innerHTML = `
    <div class="d-card">
      <div class="d-card-title" style="margin-bottom:18px;">
        <span>💰 سجل Client Payments</span>
        <span style="font-size:12px;font-weight:700;color:#059669;">إجمالي: ${fmt(total)}</span>
      </div>

      <!-- Add payment form -->
      <div style="background:linear-gradient(135deg,rgba(201,168,76,0.07),rgba(201,168,76,0.02));border:1px solid rgba(201,168,76,0.25);border-radius:12px;padding:18px;margin-bottom:20px;">
        <div style="font-size:12px;font-weight:700;color:var(--gold);margin-bottom:14px;letter-spacing:1px;">➕ إضافة دفعة جديدة</div>
        <div class="pay-form-grid" style="display:grid;grid-template-columns:1fr 1fr 2fr auto;gap:10px;align-items:end;">
          <div class="i-group">
            <label>المبلغ (جنيه)</label>
            <input type="number" id="pay-amount" placeholder="50000" min="0" style="min-width:0;">
          </div>
          <div class="i-group">
            <label>التاريخ</label>
            <input type="date" id="pay-date" value="${new Date().toISOString().split('T')[0]}" style="min-width:0;">
          </div>
          <div class="i-group">
            <label>ملاحظة</label>
            <input type="text" id="pay-note" placeholder="دفعة أولى / مقدم ..." style="min-width:0;">
          </div>
          <button class="pay-form-btn" onclick="addPayment()" style="background:linear-gradient(135deg,var(--gold),var(--gold-dk));color:#fff;border:none;border-radius:8px;padding:9px 18px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;height:38px;">تسجيل ✓</button>
        </div>
      </div>

      <!-- Payments table -->
      ${payments.length ? `
        <div class="d-table-wrap"><table class="d-table">
          <tr>
            <th>التاريخ</th>
            <th>المبلغ</th>
            <th>ملاحظة</th>
            <th></th>
          </tr>
          ${rows}
          <tr style="background:var(--cream2);">
            <td style="font-weight:700;text-align:right;padding-right:12px;">الإجمالي</td>
            <td style="font-weight:900;color:#059669;">${fmt(total)}</td>
            <td></td><td></td>
          </tr>
        </table></div>
      ` : `
        <div style="text-align:center;padding:40px;color:var(--text3);font-size:14px;">
          <div style="font-size:36px;margin-bottom:12px;">💳</div>
          <div>لا توجد دفعات مسجلة بعد</div>
          <div style="font-size:12px;margin-top:6px;">أضف أول دفعة من الفورم أعلاه</div>
        </div>
      `}
    </div>

    <!-- summary card -->
    <div class="d-card" style="background:linear-gradient(135deg,rgba(5,150,105,0.05),rgba(5,150,105,0.01));border-color:rgba(5,150,105,0.2);">
      <div class="d-card-title" style="color:#059669;">ملخص مالي</div>
      <div class="stat-g">
        <div class="s-card" style="background:rgba(5,150,105,0.08);">
          <div class="s-val" style="color:#059669;">${fmt(total)}</div>
          <div class="s-lbl">إجمالي الدفعات</div>
        </div>
        <div class="s-card">
          <div class="s-val">${p.meta?.progress||0}%</div>
          <div class="s-lbl">نسبة الإنجاز</div>
        </div>
        <div class="s-card">
          <div class="s-val">${payments.length}</div>
          <div class="s-lbl">عدد الدفعات</div>
        </div>
        <div class="s-card">
          <div class="s-val" style="color:var(--gold)">${payments.length ? fmt(total / payments.length) : '—'}</div>
          <div class="s-lbl">متوسط الدفعة</div>
        </div>
      </div>
    </div>
  `;
}

window.addPayment = async () => {
  const amount = Number(document.getElementById('pay-amount').value);
  const date = document.getElementById('pay-date').value;
  const note = document.getElementById('pay-note').value.trim();
  if(!amount || amount <= 0) { toast('أدخل مبلغ صحيح', 'error'); return; }
  if(!date) { toast('أدخل التاريخ', 'error'); return; }
  if(!currentProjectData.payments) currentProjectData.payments = [];
  // Format date to Arabic display
  const dateObj = new Date(date);
  const displayDate = dateObj.toLocaleDateString('ar-EG-u-nu-latn', {year:'numeric', month:'long', day:'numeric'});
  currentProjectData.payments.push({ amount, date: displayDate, rawDate: date, note, addedAt: Date.now() });
  // Sort by rawDate descending
  currentProjectData.payments.sort((a,b) => new Date(b.rawDate||0) - new Date(a.rawDate||0));
  // Auto-update clientPaid = sum of all payments
  const total = currentProjectData.payments.reduce((s,x) => s+(x.amount||0), 0);
  if(!currentProjectData.meta) currentProjectData.meta = {};
  currentProjectData.meta.clientPaid = total;
  await saveCurrentProject();
  toast('✓ تم تسجيل الدفعة', 'success');
  renderPaymentsTab(document.getElementById('dashBody'));
};

window.deletePayment = async (i) => {
  if(!confirm('حذف هذه الدفعة؟')) return;
  currentProjectData.payments.splice(i, 1);
  // Recalculate clientPaid
  const total = (currentProjectData.payments||[]).reduce((s,x) => s+(x.amount||0), 0);
  if(!currentProjectData.meta) currentProjectData.meta = {};
  currentProjectData.meta.clientPaid = total;
  await saveCurrentProject();
  toast('تم حذف الدفعة');
  renderPaymentsTab(document.getElementById('dashBody'));
};

/* ══════════════════════════════════════════════════════════════
   مصنعية المحافظات — الإعدادات كلها هنا، ومرجع المصنعية هو القاهرة.
   السؤال المفتوح (كمباوند خارج القاهرة الكبرى = 100% ولا 96%) بيتحدد
   من سطر واحد بس: LABOR_COMPOUND_OUTSIDE_IS_ADDITIVE
     true  → بتتجمع: 80% + 20% = 100%
     false → بتتضرب: 80% × 1.2 = 96%
   ══════════════════════════════════════════════════════════════ */
const LABOR_REFERENCE_GOV = 'القاهرة';
const GREATER_CAIRO = ['القاهرة','الجيزة','القليوبية'];
const LABOR_OUTSIDE_GREATER_CAIRO = 0.80;   // خارج القاهرة الكبرى = 80% من مرجع القاهرة
const LABOR_COMPOUND_ADD = 0.20;            // الكمباوند بيزوّد 20% من مرجع القاهرة
const LABOR_COMPOUND_OUTSIDE_IS_ADDITIVE = true;

const EGYPT_GOVERNORATES = ['القاهرة','الجيزة','القليوبية','الإسكندرية','الدقهلية','البحر الأحمر','البحيرة','الفيوم','الغربية','الإسماعيلية','المنوفية','المنيا','أسوان','أسيوط','بني سويف','بورسعيد','دمياط','جنوب سيناء','كفر الشيخ','مطروح','الأقصر','قنا','شمال سيناء','سوهاج','السويس','الوادي الجديد','الشرقية'];

/* النسبة المقترحة لمصنعية المشروع حسب مكانه. اقتراح بس — مفيش أي سعر بيتغير لوحده. */
function suggestedLaborFactor(governorate, compound){
  const g = String(governorate || '').trim();
  if (!g) return 1;   // مفيش محافظة مسجلة = مفيش تعديل، المصنعية على مرجع القاهرة
  const inside = GREATER_CAIRO.indexOf(g) >= 0;
  const base = inside ? 1 : LABOR_OUTSIDE_GREATER_CAIRO;
  if (!compound) return base;
  return LABOR_COMPOUND_OUTSIDE_IS_ADDITIVE ? base + LABOR_COMPOUND_ADD : base * (1 + LABOR_COMPOUND_ADD);
}

/* معامل مصنعية المشروع: من محافظة المشروع والكمباوند، إلا لو المكتب كتب رقم بنفسه. */
function projectLaborFactor(){
  const m = (currentProjectData && currentProjectData.meta) || {};
  const f = m.laborFactor;
  if (f === null || f === undefined || f === '' || isNaN(Number(f))) {
    if (!laborFactorKnown()) return null;   /* مفيش مكان متحدد = مفيش معامل */
    const loc = m.location || {};
    return suggestedLaborFactor(loc.governorate, loc.compound);
  }
  return Number(f);
}

/* مصنعية السطر اللي بتتحسب فعلاً = مرجع القاهرة × معامل المشروع،
   إلا لو السطر ده مكتوب بإيد المكتب (laborManual) فبيفضل رقمه زي ما هو. */
const LABOR_LOCATION_PROMPT = 'يرجى تحديد مكان المشروع';

/* المكان متحدد؟ (محافظة مكتوبة أو معامل اتحدد بإيد المكتب) */
function laborFactorKnown(){
  const m = (currentProjectData && currentProjectData.meta) || {};
  const f = m.laborFactor;
  if (f !== null && f !== undefined && f !== '' && !isNaN(Number(f))) return true;
  const loc = m.location || {};
  return !!String(loc.governorate || '').trim();
}

/* رقم المصنعية اللي بيتعرض: null معناها «مفيش مكان متحدد» فبنعرض الطلب بدل الرقم. */
function laborOf(c){
  if (!c) return null;
  const base = Number(c.labor) || 0;
  if (c.laborManual === true) return (c.laborOverride === null || c.laborOverride === undefined) ? base : Number(c.laborOverride) || 0;
  if (!laborFactorKnown()) return null;
  return Math.round(base * projectLaborFactor() * 100) / 100;
}

/* للجمع الداخلي بس: لو المكان مش متحدد بنجمع على مرجع القاهرة زي ما هو مسجل،
   من غير أي معامل — وكل مكان بيعرض مصنعية بيوري الطلب بدل الرقم. */
function laborEff(c){
  const v = laborOf(c);
  return (v === null || v === undefined) ? (Number(c && c.labor) || 0) : v;
}
function laborSubEff(s){
  const v = laborSubPrice(s);
  return (v === null || v === undefined) ? (Number(s && s.price) || 0) : v;
}
function laborPromptHtml(){ return '<span style="font-size:11px;color:#b45309;font-weight:700;">' + LABOR_LOCATION_PROMPT + '</span>'; }
window.laborOf = laborOf;
window.projectLaborFactor = projectLaborFactor;

function saveLocation(field, value){
  if (!currentProjectData.meta) currentProjectData.meta = {};
  const loc = Object.assign({governorate:'', city:'', compound:false}, currentProjectData.meta.location || {});
  loc[field] = value;
  currentProjectData.meta.location = loc;
  /* أول اقتراح بس. أي رقم كتبه المكتب بإيده (laborFactorManual) مبيتغيّرش أبداً لوحده. */
  if (currentProjectData.meta.laborFactorManual !== true) {
    currentProjectData.meta.laborFactor = suggestedLaborFactor(loc.governorate, loc.compound);
  }
  saveCurrentProject();
  if (currentTab === 'info') renderInfoTab(document.getElementById('dashBody'));
}

function useSuggestedLaborFactor(){
  if (!currentProjectData.meta) currentProjectData.meta = {};
  const loc = currentProjectData.meta.location || {};
  currentProjectData.meta.laborFactor = suggestedLaborFactor(loc.governorate, loc.compound);
  currentProjectData.meta.laborFactorManual = false;
  saveCurrentProject();
  if (currentTab === 'info') renderInfoTab(document.getElementById('dashBody'));
}

function setLaborFactor(v){
  if (!currentProjectData.meta) currentProjectData.meta = {};
  const n = parseFloat(v);
  currentProjectData.meta.laborFactor = isNaN(n) ? null : n / 100;
  currentProjectData.meta.laborFactorManual = true;   // رقم مكتوب بإيد المكتب — ميتغيّرش لوحده
  saveCurrentProject();
}
window.saveLocation = saveLocation;
window.useSuggestedLaborFactor = useSuggestedLaborFactor;
window.setLaborFactor = setLaborFactor;

/* ══════════════════════════════════════════════════════════════════════
   أسعار السوق — لوحة مرجعية. مفيش أي حساب ولا سعر بيتغيّر لوحده.
   كل سطر: سعره الحالي · سعر السوق بتاريخه ومصدره · الفرق · وزرار واحد.
   النطاق بيتعرض نطاق، ومفيش زرار «خد الرقم» على النطاق.
   الأسعار بتتقرأ من مجموعة market_prices، ولو فاضية بيستخدم الأرقام اللي تحت.
   ══════════════════════════════════════════════════════════════════════ */
const MARKET_SEED = [
  {key:'priceCementTon', label:'طن الأسمنت', unit:'ج/طن', kind:'range', min:3720, max:4030,
   asOf:'2026-12-12', sourceName:'Borsa Egypt', sourceUrl:'https://borsaegy.com',
   note:'اتقرأ 12 ديسمبر 2026 الساعة 6:30 م · نفس الاتجاه عند Tashteeby (11 ديسمبر) وShalaby (5 ديسمبر)'},
  {key:'priceSandM3', label:'م³ الرمل (توريد)', unit:'ج/م³', kind:'range', min:250, max:255,
   asOf:'2026-12-12', sourceName:'Borsa Egypt', sourceUrl:'https://borsaegy.com',
   note:'المحجر 125 ج/م³، والتوريد للموقع 250–255'},
  {key:'pricePorcelainEg60x120', label:'بورسلين مصري 60×120', unit:'ج/م²', kind:'range', min:403, max:616,
   asOf:'2026-12-12', sourceName:'Elmargi Ceramics', sourceUrl:'',
   note:'الفروق بين الماركات والمقاسات · لينك المصدر مش مرفق'},
  {key:'', label:'الزلط', unit:'ج/م³', kind:'quote', value:275,
   asOf:'2026-12-12', sourceName:'Borsa Egypt', sourceUrl:'https://borsaegy.com', note:'مفيش بند مخصص ليه في دفتر الأسعار'},
  {key:'', label:'السن / الزلط الصغير', unit:'ج/م³', kind:'quote', value:250,
   asOf:'2026-12-12', sourceName:'Borsa Egypt', sourceUrl:'https://borsaegy.com', note:'مفيش بند مخصص ليه في دفتر الأسعار'}
];

function marketRangeText(m){
  if (m.kind === 'range' && m.min != null && m.max != null) return fmt(m.min) + ' – ' + fmt(m.max);
  if (m.value != null) return fmt(m.value);
  return '—';
}
function marketKindLabel(m){
  if (m.kind === 'range') return 'نطاق';
  if (m.kind === 'promo') return 'سعر معلن على موقع';
  if (m.kind === 'supplier') return 'عرض سعر مورد';
  return 'سعر واحد';
}

async function loadMarketRows(){
  let stored = {};
  try{
    if (typeof fb !== 'undefined' && fb.getDocs && hasratSettingsRef()) {
      const snap = await fb.getDocs(fb.collection(fb.db, 'market_prices'));
      snap.forEach(d => { stored[d.id] = d.data() || {}; });
    }
  }catch(e){ /* لو القراءة فشلت بنعرض الأرقام المحفوظة جوه الملف */ }
  return MARKET_SEED.map(m => Object.assign({}, m, stored[m.key] || {}));
}
async function loadPriceBookValues(){
  try{
    const snap = await fb.getDoc(hasratSettingsRef());
    const data = (snap && snap.exists()) ? (snap.data() || {}) : {};
    /* دفتر الأسعار متخزن جوه prices في مستند الإعدادات، مش على السطح. */
    return (data && typeof data.prices === 'object' && data.prices) ? data.prices : data;
  }catch(e){ return {}; }
}

/* أي قراءة من الشبكة بتتحط في ميزانية وقت، ولو اتأخرت بنعرض المحفوظ جوه الملف بدلها. */
function _marketWithTimeout(promise, ms, fallback){
  return Promise.race([promise, new Promise(res => setTimeout(() => res(fallback), ms))]);
}

window.openMarketPricesModal = async function(){
  document.getElementById('marketModal')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'marketModal';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(14,12,9,0.72);display:flex;align-items:flex-start;justify-content:center;padding:18px;overflow:auto;';
  document.body.appendChild(overlay);
  renderMarketModal(overlay, MARKET_SEED, {});
  const [rows, book] = await Promise.all([
    _marketWithTimeout(loadMarketRows(), 2500, MARKET_SEED),
    _marketWithTimeout(loadPriceBookValues(), 2500, {})
  ]);
  if (!document.getElementById('marketModal')) return;
  renderMarketModal(overlay, rows, book);
};

function renderMarketModal(overlay, rows, book){
  const trs = rows.map((m, i) => {
    const his = m.key ? Number(book[m.key]) : NaN;
    const hisTxt = m.key ? (Number.isFinite(his) ? fmt(his) : '—') : '—';
    let diff = '—';
    if (m.key && Number.isFinite(his)) {
      if (m.kind === 'range' && m.min != null && m.max != null) {
        if (his < m.min) diff = 'أقل من السوق بـ ' + fmt(m.min - his);
        else if (his > m.max) diff = 'أعلى من السوق بـ ' + fmt(his - m.max);
        else diff = 'جوه النطاق';
      } else if (m.value != null) {
        const d = m.value - his;
        diff = d === 0 ? 'زي السوق' : (d > 0 ? 'السوق أعلى بـ ' + fmt(d) : 'سعره أعلى بـ ' + fmt(-d));
      }
    }
    const canTake = !!m.key && m.kind !== 'range' && m.value != null;
    return `<div style="border:1px solid var(--cream3);border-radius:12px;padding:10px 12px;margin-bottom:8px;background:#fff;">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline;">
        <div style="font-weight:800;font-size:13px;">${m.label}</div>
        <div style="font-size:10px;color:#b45309;font-weight:800;">${marketKindLabel(m)}</div>
      </div>
      <div style="font-size:10px;color:var(--text3);margin-bottom:6px;">${m.unit || ''}${m.key ? ' · ' + m.key : ''}</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:12px;">
        <div>سعرك: <b>${hisTxt}</b></div>
        <div>السوق: <b style="color:#b45309;">${marketRangeText(m)}</b></div>
      </div>
      <div style="font-size:11px;color:var(--text2);margin-top:4px;">${diff}</div>
      <div style="font-size:10px;color:var(--text3);margin-top:6px;line-height:1.6;">${m.asOf || ''} · ${m.sourceName || ''}${m.sourceUrl ? ' · <a href="' + m.sourceUrl + '" target="_blank" style="color:#2563eb;">المصدر</a>' : ''}${m.note ? '<br>' + m.note : ''}</div>
      <div style="margin-top:8px;">${canTake ? `<button class="btn-sm btn-sm-gold" onclick="window.takeMarketPrice('${m.key}',${m.value})">خد ${fmt(m.value)}</button>` : '<span style="font-size:10px;color:var(--text3);">نطاق — مفيش رقم واحد يتاخد، القرار ليك</span>'}</div>
    </div>`;
  }).join('');

  overlay.innerHTML = `<div style="background:var(--cream);border-radius:16px;max-width:680px;width:100%;padding:16px;font-family:Cairo,sans-serif;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <div style="font-weight:900;font-size:15px;color:var(--gold);">🔎 أسعار السوق</div>
      <button onclick="document.getElementById('marketModal').remove()" style="background:none;border:none;font-size:18px;cursor:pointer;">✕</button>
    </div>
    <div style="font-size:11px;color:var(--text3);line-height:1.7;margin-bottom:10px;">مرجع للمقارنة بس. مفيش سعر بيتغيّر غير لما تدوس «خد». النطاقات بتتعرض نطاق من غير زرار، عشان مفيش رقم واحد يتاخد لوحده.</div>
    <div>${trs}</div>
  </div>`;
}

window.takeMarketPrice = async function(key, value){
  if (!key) return;
  try{
    await fb.setDoc(hasratSettingsRef(), { prices: { [key]: Number(value) }, updatedAt: new Date().toISOString() }, { merge: true });
    toast('✓ اتحدّث ' + key + ' لـ ' + fmt(value), 'success');
  }catch(e){ toast('❌ مش قادر أكتب في دفتر الأسعار', 'error'); return; }
  window.openMarketPricesModal();
};

function renderInfoTab(body) {
  const m = currentProjectData.meta || {};
  const loc = Object.assign({governorate:'', city:'', compound:false}, m.location || {});
  const laborSuggested = suggestedLaborFactor(loc.governorate, loc.compound);
  const laborKnown = laborFactorKnown();
  const laborFactorNow = (m.laborFactor === null || m.laborFactor === undefined) ? laborSuggested : Number(m.laborFactor);
  const finishSupRateDisplay = Math.round((parseFloat(m.finishSupRate??0.20))*100);
  const furnSupRateDisplay   = Math.round((parseFloat(m.furnSupRate??0.10))*100);
  // حساب إجمالي النسبة الحالية
  const p = currentProjectData;
  const fsr = parseFloat(m.finishSupRate??0.20), fnsr = parseFloat(m.furnSupRate??0.10);
  let fAct=0, nAct=0;
  (p.finish||[]).forEach(x=>{const c=Number(x.cost)||0,pd=Number(x.paid)||0;if(pd>=c&&c>0)fAct+=c;else if(pd>0)fAct+=c;});
  (p.furn||[]).forEach(x=>{const c=Number(x.cost)||0,pd=Number(x.paid)||0;if(pd>=c&&c>0)nAct+=c;else if(pd>0)nAct+=c;});
  const totalSupNow = fAct*fsr + nAct*fnsr;
  const supFromPay = supFromPayments(p);
  const supColl = supCollectedOf(p, totalSupNow);
  const supRem = supRemainingOf(p, totalSupNow);
  const supCollAttrs = supFromPay
    ? 'readonly style="background:var(--cream3);color:var(--gold);font-weight:700;"'
    : "oninput=\"saveMeta('supCollected',this.value)\"";
  body.innerHTML = `
    <div class="d-card">
      <div class="d-card-title">بيانات المشروع</div>
      <div class="info-row">
        <div class="i-group"><label>اسم المشروع</label><input id="i-name" value="${m.name||''}" oninput="saveMeta('name',this.value)"></div>
        <div class="i-group"><label>اسم العميل</label><input id="i-client" value="${m.clientName||''}" oninput="saveMeta('clientName',this.value)"></div>
      </div>
      <div class="info-row">
        <div class="i-group"><label>كود دخول العميل</label><input id="i-code" value="${m.clientCode||''}" oninput="saveMeta('clientCode',this.value)"></div>
        <div class="i-group"><label>نسبة الإنجاز %</label><input type="number" min="0" max="100" id="i-prog" value="${m.progress||0}" oninput="saveMeta('progress',this.value)"></div>
      </div>
      <div class="info-row">
        <div class="i-group"><label>📞 موبايل العميل</label><input id="i-cphone" value="${m.clientPhone||''}" placeholder="01xxxxxxxxx" oninput="saveMeta('clientPhone',this.value)"></div>
        <div class="i-group"><label>💬 واتساب العميل</label><input id="i-cwa" value="${m.clientWhatsapp||''}" placeholder="01xxxxxxxxx" oninput="saveMeta('clientWhatsapp',this.value)"></div>
      </div>
      <div class="info-row">
        <div class="i-group"><label>المدفوع من العميل (جنيه)</label><input type="number" id="i-paid" value="${m.clientPaid||0}" readonly style="background:var(--cream3);color:var(--text3);" title="يُحسب تلقائياً من سجل الدفعات"></div>        <div class="i-group"><label>عدد الدفعات</label><input type="number" readonly value="${(currentProjectData.payments||[]).length}" style="background:var(--cream3);color:var(--text3);"></div>
      </div>
      <div class="d-card" style="background:rgba(201,168,76,0.04);border-color:rgba(201,168,76,0.18);margin:10px 0;padding:14px;">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:800;color:var(--gold);margin-bottom:10px;">
          <input type="checkbox" id="i-has-scheduled" ${(m.hasScheduledPayments===true||m.hasScheduledPayments==='true')?'checked':''} onchange="saveMeta('hasScheduledPayments',this.checked);renderInfoTab(document.getElementById('dashBody'))" style="width:16px;height:16px;accent-color:var(--gold);">
          توجد مواعيد دفعات محددة
        </label>
        ${(m.hasScheduledPayments===true||m.hasScheduledPayments==='true') ? `<div id="scheduledPaymentsBox">
          <div class="d-table-wrap"><table class="d-table"><tr><th>التاريخ dd/mm/yyyy</th><th>قيمة الدفعة</th><th></th></tr>
            ${((m.scheduledPayments||[]).length?(m.scheduledPayments||[]):[]).map((spay,idx)=>`<tr><td><input value="${formatDateDMY(spay.date)||''}" placeholder="dd/mm/yyyy" oninput="updateScheduledPayment(${idx},'date',this.value)"></td><td><input type="number" value="${spay.amount||0}" oninput="updateScheduledPayment(${idx},'amount',this.value)"></td><td><button class="del-row" onclick="deleteScheduledPayment(${idx})">🗑</button></td></tr>`).join('') || `<tr><td colspan="3" style="color:var(--text3);padding:12px;">لا توجد دفعات مجدولة</td></tr>`}
          </table></div>
          <button class="btn-sm btn-sm-outline" style="margin-top:10px;" onclick="addScheduledPayment()">+ إضافة دفعة بتاريخ</button>
        </div>` : ''}
      </div>
      <div class="i-group"><label>ملاحظات</label><textarea id="i-notes" oninput="saveMeta('notes',this.value)">${m.notes||''}</textarea></div>
    </div>
    <div class="d-card" style="border-color:rgba(201,168,76,0.3);margin-top:8px;">
      <div class="d-card-title" style="color:var(--gold);">📍 مكان المشروع ومصنعية المحافظة</div>
      <div class="info-row">
        <div class="i-group"><label>المحافظة</label>
          <input id="i-gov" list="govList" value="${loc.governorate||''}" placeholder="القاهرة" onchange="saveLocation('governorate',this.value)">
          <datalist id="govList">${EGYPT_GOVERNORATES.map(g=>`<option value="${g}"></option>`).join('')}</datalist>
        </div>
        <div class="i-group"><label>المدينة / المنطقة</label><input id="i-city" value="${loc.city||''}" placeholder="مدينة نصر" onchange="saveLocation('city',this.value)"></div>
      </div>
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:800;color:var(--gold);margin:6px 0 10px;">
        <input type="checkbox" id="i-compound" ${loc.compound?'checked':''} onchange="saveLocation('compound',this.checked)" style="width:16px;height:16px;accent-color:var(--gold);">
        المشروع داخل كمباوند
      </label>
      <div class="info-row">
        <div class="i-group"><label>مصنعية المشروع (٪ من مرجع القاهرة)</label>
          <input type="number" id="i-laborf" min="0" max="200" value="${laborKnown ? Math.round(laborFactorNow*100) : ''}" placeholder="${laborKnown ? '' : LABOR_LOCATION_PROMPT}" oninput="setLaborFactor(this.value)">
        </div>
        <div class="i-group"><label>المقترح حسب المكان</label>
          <input readonly value="${laborKnown ? Math.round(laborSuggested*100)+'٪' : LABOR_LOCATION_PROMPT}" style="background:var(--cream3);color:${laborKnown?'var(--gold)':'#b45309'};font-weight:700;">
        </div>
      </div>
      <button class="btn-sm btn-sm-outline" onclick="useSuggestedLaborFactor()">استخدم المقترح</button>
      <button class="btn-sm btn-sm-outline" onclick="openMarketPricesModal()" style="margin-inline-start:6px;">🔎 أسعار السوق</button>
      <div style="font-size:11px;color:var(--text3);line-height:1.7;padding:8px 4px 2px;">
        مرجع المصنعية هو ${LABOR_REFERENCE_GOV}. المشروع خارج القاهرة الكبرى (${GREATER_CAIRO.join(' / ')}) بيتحسب ${Math.round(LABOR_OUTSIDE_GREATER_CAIRO*100)}٪ من مرجع القاهرة، والكمباوند بيزوّد ${Math.round(LABOR_COMPOUND_ADD*100)}٪ من المرجع. الرقم مقترح وبيتسجل مع المشروع — مش بيغيّر أي سعر لوحده، وأي رقم تكتبه بإيدك بيفضل زي ما هو.
      </div>
    </div>
    <div class="d-card" style="border-color:rgba(201,168,76,0.3);margin-top:8px;">
      <div class="d-card-title" style="color:var(--gold);">📐 نسب المكتب وحسابات النسبة</div>
      <div class="info-row">
        <div class="i-group"><label>نسبة المكتب للتشطيبات %</label><input type="number" id="i-fsr" value="${finishSupRateDisplay}" min="0" max="100" oninput="saveMeta('finishSupRate',(parseFloat(this.value)||0)/100)"></div>
        <div class="i-group"><label>نسبة المكتب للفرش %</label><input type="number" id="i-nsr" value="${furnSupRateDisplay}" min="0" max="100" oninput="saveMeta('furnSupRate',(parseFloat(this.value)||0)/100)"></div>
      </div>
      <div class="info-row">
        <div class="i-group"><label>طريقة تحصيل النسبة</label>
          <select id="i-supmode" onchange="saveMeta('supMode',this.value);renderInfoTab(document.getElementById('dashBody'))">
            <option value="separate" ${supFromPay?'':'selected'}>منفصلة — أنا أسجل القيمة والتاريخ</option>
            <option value="payments" ${supFromPay?'selected':''}>من الدفعات — النسبة كاملة وتتخصم من رصيد العميل</option>
          </select>
        </div>
        <div class="i-group"><label>إجمالي النسبة الحالية (محسوب)</label><input readonly value="${fmt(totalSupNow)}" style="background:var(--cream3);color:var(--gold);font-weight:700;"></div>
      </div>
      <div class="info-row">
        <div class="i-group"><label>النسبة المحصّلة (جنيه)</label><input type="number" id="i-supcoll" value="${Math.round((Number(supColl)||0)*100)/100}" min="0" ${supCollAttrs} placeholder="0"></div>
        ${supFromPay ? '' : `<div class="i-group"><label>تاريخ التحصيل</label><input value="${m.supCollectedDate||''}" placeholder="dd/mm/yyyy" oninput="saveMeta('supCollectedDate',this.value)"></div>`}
      </div>
      <div class="info-row">
        <div class="i-group"><label>المتبقي من النسبة (محسوب)</label><input readonly value="${fmt(supRem)}" style="background:var(--cream3);color:${supRem>0?'#dc2626':'#059669'};font-weight:700;"></div>
      </div>
      <div style="font-size:11px;color:var(--text3);line-height:1.7;padding:0 4px 6px;">${supFromPay ? 'في وضع «من الدفعات» النسبة كاملة على البنود المنفذة وبتتخصم من رصيد العميل مرة واحدة، فمفيش متبقي عليها.' : 'في وضع «منفصلة» النسبة بتتسجل بالقيمة والتاريخ اللي بتكتبهم، والمتبقي = النسبة الحالية − المحصّل.'}</div>
    </div>
    <div class="d-card" style="border-color:rgba(201,168,76,0.3);margin-top:8px;">
      <div class="d-card-title" style="color:var(--gold);">🏗️ المهندس المسؤول (يظهر للعميل)</div>
      <div class="info-row">
        <div class="i-group"><label>اسم المهندس المسؤول</label><input id="i-engname" value="${m.engineerName||''}" placeholder="م. أحمد محمد" oninput="saveMeta('engineerName',this.value)"></div>
        <div class="i-group"><label>رقم موبايل المهندس</label><input id="i-engphone" value="${m.engineerPhone||''}" placeholder="01xxxxxxxxx" oninput="saveMeta('engineerPhone',this.value)"></div>
      </div>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;">
      <button onclick="sendWhatsappReport()" style="background:linear-gradient(135deg,#25d366,#128c7e);color:#fff;border:none;border-radius:8px;padding:10px 20px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;">📲 إرسال تقرير على واتساب</button>
      <button onclick="duplicateProject()" style="background:rgba(37,99,235,0.1);border:1px solid rgba(37,99,235,0.2);color:#2563eb;padding:10px 20px;border-radius:8px;font-family:Cairo;font-weight:700;cursor:pointer;">📋 نسخ المشروع</button>
      <button class="btn-sm" style="background:rgba(220,38,38,0.1);border:1px solid rgba(220,38,38,0.2);color:#dc2626;padding:10px 20px;border-radius:8px;font-family:Cairo;font-weight:700;" onclick="deleteProject()">🗑️ حذف المشروع</button>
    </div>
  `;
}

window.saveMeta = (key, val) => {
  if(!currentProjectData.meta) currentProjectData.meta = {};
  currentProjectData.meta[key] = ['progress','clientPaid','supCollected','finishSupRate','furnSupRate','engSalaryValue'].includes(key) ? Number(val) : val;
  if(key === 'name') document.getElementById('dashTitle').textContent = val;
  saveCurrentProject();
};


window.addScheduledPayment = async () => {
  if(!currentProjectData.meta) currentProjectData.meta = {};
  if(!Array.isArray(currentProjectData.meta.scheduledPayments)) currentProjectData.meta.scheduledPayments = [];
  currentProjectData.meta.scheduledPayments.push({date: formatDateDMY(new Date()), amount: 0, createdAt: Date.now()});
  await saveCurrentProject();
  renderInfoTab(document.getElementById('dashBody'));
};
window.updateScheduledPayment = async (idx, key, val) => {
  if(!currentProjectData.meta) currentProjectData.meta = {};
  if(!Array.isArray(currentProjectData.meta.scheduledPayments)) currentProjectData.meta.scheduledPayments = [];
  const row = currentProjectData.meta.scheduledPayments[idx];
  if(!row) return;
  row[key] = key === 'amount' ? Number(val)||0 : val;
  await saveCurrentProject();
};
window.deleteScheduledPayment = async (idx) => {
  if(!Array.isArray(currentProjectData.meta?.scheduledPayments)) return;
  currentProjectData.meta.scheduledPayments.splice(idx,1);
  await saveCurrentProject();
  renderInfoTab(document.getElementById('dashBody'));
};

window.saveMetaEngSalary = () => {
  if(!currentProjectData.meta) currentProjectData.meta = {};
  const type = document.getElementById('i-saltype')?.value || '';
  const val  = Number(document.getElementById('i-salval')?.value) || 0;
  const note = document.getElementById('i-salnote')?.value?.trim() || '';
  currentProjectData.meta.engSalaryType  = type;
  currentProjectData.meta.engSalaryValue = val;
  currentProjectData.meta.engSalaryNote  = note;
  saveCurrentProject();
};

window.deleteProject = async () => {
  if(!confirm('هل أنت متأكد من حذف المشروع نهائياً؟')) return;
  try {
    await fb.deleteDoc(fb.doc(fb.db, 'projects', currentProjectId));
    toast('تم حذف المشروع');
    currentProjectId = null; currentProjectData = null;
    showAdminDashboard();
  } catch(e) { toast('خطأ في الحذف','error'); }
};

// زر نسخ سريع من الـ grid (بدون فتح المشروع)
window.quickDuplicateProject = async (projectId) => {
  try {
    const snap = await fb.getDoc(fb.doc(fb.db, 'projects', projectId));
    if(!snap.exists()) { toast('المشروع غير موجود','error'); return; }
    const p = snap.data();
    const originalName = p.meta?.name || 'مشروع';
    const newName = prompt('اسم النسخة الجديدة:', 'نسخة — ' + originalName);
    if(!newName || !newName.trim()) return;

    const clone = JSON.parse(JSON.stringify(p));
    clone.meta = { ...(clone.meta||{}), name: newName.trim(), progress:0, clientPaid:0, createdAt: Date.now(), duplicatedFromId: projectId, duplicatedFromName: originalName };

    const newId = () => 'dup_' + Date.now() + '_' + Math.random().toString(36).slice(2,6);
    const idMap = {};
    ['finish','furn'].forEach(type => {
      (clone[type]||[]).forEach(item => {
        const oid = item.id; item.id = newId();
        if(oid) idMap[oid] = item.id;
        item.paid = 0;
        item.payments = [];
      });
    });
    (clone.crew||[]).forEach(c => {
      if(c.linkedItemId && idMap[c.linkedItemId]) c.linkedItemId = idMap[c.linkedItemId];
      c.payments = []; c.createdAt = Date.now();
    });
    (clone.spaces||[]).forEach(sp => {
      (sp.openings||[]).forEach(op => { op.id = newId(); });
    });
    delete clone.pendingCrewRequests;
    clone.gallery = [];

    await fb.addDoc(fb.collection(fb.db,'projects'), clone);
    toast('✅ تم إنشاء نسخة: "' + newName.trim() + '"', 'success');
    showAdminDashboard();
  } catch(e) {
    console.error(e);
    toast('خطأ: ' + e.message, 'error');
  }
};

// ══════════════════════════════════════
// DUPLICATE PROJECT — نسخ مشروع كامل
// ══════════════════════════════════════
window.duplicateProject = async () => {
  const p = currentProjectData;
  if(!p) return;

  const originalName = p.meta?.name || 'مشروع';
  const newName = prompt('اسم المشروع الجديد (النسخة):', 'نسخة — ' + originalName);
  if(!newName || !newName.trim()) return;

  // deep clone بدون id
  const clone = JSON.parse(JSON.stringify(p));

  // تعديل الميتا
  clone.meta = { ...(clone.meta || {}), name: newName.trim(), progress: 0, clientPaid: 0, createdAt: Date.now(), duplicatedFromId: currentProjectId, duplicatedFromName: originalName };

  // إعادة توليد IDs لكل العناصر عشان ما يحصلش تعارض
  const newId = () => 'dup_' + Date.now() + '_' + Math.random().toString(36).slice(2,6);

  // إعادة ID البنود وتحديث روابط الطاقم
  const idMap = {};  // oldId → newId

  ['finish','furn'].forEach(type => {
    (clone[type] || []).forEach(item => {
      const oldId = item.id;
      item.id = newId();
      if(oldId) idMap[oldId] = item.id;
      item.paid = 0;  // نبدأ بصفر مدفوع
      item.payments = [];
    });
  });

  // تحديث linkedItemId في الطاقم
  (clone.crew || []).forEach(c => {
    if(c.linkedItemId && idMap[c.linkedItemId]) {
      c.linkedItemId = idMap[c.linkedItemId];
    }
    c.payments = [];  // نبدأ بسجل دفعات نظيف
    c.createdAt = Date.now();
  });

  // تنظيف بيانات الدفعات والفواتير
  (clone.spaces || []).forEach(sp => {
    (sp.openings || []).forEach(op => {
      const oldOpId = op.id;
      op.id = newId();
      if(oldOpId) idMap[oldOpId] = op.id;
    });
  });

  // الباب المصفح — نحتفظ بالمواصفات بس نصفّر السعر لو محتاج
  if(clone.armoredDoor) clone.armoredDoor = { ...clone.armoredDoor };

  // حذف بيانات لا تنتقل للنسخة
  delete clone.pendingCrewRequests;
  delete clone.gallery;
  clone.gallery = [];

  try {
    const ref = await fb.addDoc(fb.collection(fb.db, 'projects'), clone);
    toast('✅ تم إنشاء نسخة: "' + newName.trim() + '"', 'success');

    // فتح المشروع الجديد مباشرة
    currentProjectId = ref.id;
    currentProjectData = clone;
    await openAdminProject(ref.id, clone);
  } catch(e) {
    console.error(e);
    toast('خطأ في النسخ: ' + e.message, 'error');
  }
};

// ══════════════════════════════════════
// SAVE PROJECT
// ══════════════════════════════════════
let saveTimer;
async function saveCurrentProject() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await fb.setDoc(fb.doc(fb.db,'projects',currentProjectId), currentProjectData);
    } catch(e) { console.error('save error', e); }
  }, 600);
}


// ══════════════════════════════════════
// PROJECT SETUP CHOICES (اختيارات التأسيس) — embedded form
// ══════════════════════════════════════
let setupIframeWin = null;

function renderSetupChoicesTab(body) {
  const p = currentProjectData;
  if(!p.setup) p.setup = {a:{}, tab:null, editOpen:false, editRequested:false};
  const isAdmin = currentRole === 'admin';
  const editOpen = !!p.setup.editOpen;
  const requested = !!p.setup.editRequested;

  let banner = '';
  if(currentRole === 'client') {
    if(editOpen) {
      banner = `<div class="d-card" style="background:rgba(5,150,105,0.06);border-color:rgba(5,150,105,0.25);display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <span style="font-size:13px;font-weight:700;color:#059669;">✓ التعديل مفتوح لك الآن — يمكنك تغيير اختياراتك</span>
      </div>`;
    } else if(requested) {
      banner = `<div class="d-card" style="background:rgba(201,168,76,0.06);border-color:rgba(201,168,76,0.25);">
        <span style="font-size:13px;font-weight:700;color:var(--gold-dk);">⏳ تم إرسال طلبك، بانتظار موافقة الإدارة على فتح التعديل</span>
      </div>`;
    } else {
      banner = `<div class="d-card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <span style="font-size:13px;color:var(--text3);">الاختيارات مقفولة للعرض فقط حاليًا. لو عايز تعدّل، اطلب فتح التعديل من الإدارة.</span>
        <button class="btn-sm btn-sm-gold" onclick="requestSetupEdit()">🔓 طلب فتح التعديل</button>
      </div>`;
    }
  } else if(isAdmin) {
    if(requested) {
      banner = `<div class="d-card" style="background:rgba(201,168,76,0.08);border-color:rgba(201,168,76,0.3);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <span style="font-size:13px;font-weight:700;color:var(--gold-dk);">⏳ العميل طلب فتح التعديل على اختيارات التأسيس</span>
        <div style="display:flex;gap:8px;">
          <button class="btn-sm btn-sm-gold" onclick="setSetupEditOpen(true)">✓ موافقة وفتح التعديل</button>
          <button class="btn-sm btn-sm-outline" onclick="rejectSetupEdit()">رفض</button>
        </div>
      </div>`;
    } else {
      banner = `<div class="d-card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <span style="font-size:13px;color:var(--text3);">${editOpen ? 'التعديل مفتوح للعميل حاليًا.' : 'التعديل مقفول على العميل حاليًا (عرض فقط).'}</span>
        <button class="btn-sm ${editOpen?'btn-sm-outline':'btn-sm-gold'}" onclick="setSetupEditOpen(${editOpen?'false':'true'})">${editOpen ? '🔒 قفل التعديل' : '🔓 فتح التعديل للعميل'}</button>
      </div>`;
    }
  }

  body.innerHTML = `
    ${banner}
    <div class="d-card" style="padding:0;overflow:hidden;">
      <iframe id="setupFrame" src="project-setup-choices.html" style="width:100%;min-height:80vh;border:0;display:block;"></iframe>
    </div>
  `;

  const frame = document.getElementById('setupFrame');
  setupIframeWin = frame.contentWindow;

  window.addEventListener('message', handleSetupMessage);
}

// صف «حوائط الحمام والمطبخ» القديم (wWet) اتقسم لصفين: wBath للحمام و wKit للمطبخ.
// القيمة المحفوظة في مشروع قديم بتتنسخ للصفين، فمافيش اختيار بيرجع فاضي.
function migrateWetWallChoice(a){
  const src = (a && typeof a === 'object') ? Object.assign({}, a) : {};
  if(!src.wWet) return {a: src, changed: false};
  const old = src.wWet;
  const bathMap = {cer:'cer', por:'por', mic:'cer'};
  const kitMap = {cer:'cer', por:'por', mic:'mic'};
  let changed = false;
  if(!src.wBath){ src.wBath = bathMap[old] || 'cer'; changed = true; }
  if(!src.wKit){ src.wKit = kitMap[old] || 'cer'; changed = true; }
  return {a: src, changed};
}

function handleSetupMessage(e) {
  if(!setupIframeWin || e.source !== setupIframeWin) return;
  const p = currentProjectData; if(!p) return;
  const m = e.data; if(!m || typeof m !== 'object') return;

  if(m.type === 'afifi-ready') {
    const canEdit = currentRole === 'admin' || (currentRole === 'client' && !!p.setup?.editOpen);
    const wetWalls = migrateWetWallChoice(p.setup?.a);
    if(wetWalls.changed){
      if(!p.setup) p.setup = {};
      p.setup.a = wetWalls.a;
      p.setup.updatedAt = Date.now();
      saveCurrentProject();
    }
    setupIframeWin.postMessage({
      type: 'afifi-init',
      meta: {
        name: p.meta?.clientName || '',
        unit: p.meta?.unit || p.meta?.name || '',
        phone: p.meta?.clientPhone || p.meta?.clientWhatsapp || ''
      },
      a: wetWalls.a,
      tab: p.setup?.tab || null,
      readonly: !canEdit
    }, '*');
  } else if(m.type === 'afifi-change') {
    if(!p.setup) p.setup = {};
    p.setup.a = m.a || {};
    p.setup.updatedAt = Date.now();
    saveCurrentProject();
  } else if(m.type === 'afifi-tab') {
    if(!p.setup) p.setup = {};
    p.setup.tab = m.tab;
    saveCurrentProject();
  }
}

async function requestSetupEdit() {
  const p = currentProjectData; if(!p) return;
  if(!p.setup) p.setup = {a:{}};
  p.setup.editRequested = true;
  await saveCurrentProject();
  toast('✓ تم إرسال طلبك للإدارة', 'success');
  switchTab('setup');
}

async function rejectSetupEdit() {
  const p = currentProjectData; if(!p) return;
  p.setup.editRequested = false;
  await saveCurrentProject();
  switchTab('setup');
}

async function setSetupEditOpen(open) {
  const p = currentProjectData; if(!p) return;
  if(!p.setup) p.setup = {a:{}};
  p.setup.editOpen = open;
  p.setup.editRequested = false;
  await saveCurrentProject();
  toast(open ? '✓ التعديل مفتوح للعميل' : '✓ تم قفل التعديل', 'success');
  switchTab('setup');
}

// ══════════════════════════════════════
// REPORT — CLIENT REPORT
// ══════════════════════════════════════

function sendWhatsappReport() {
  const p = currentProjectData;
  if(!p) { toast('لا يوجد مشروع مفتوح','error'); return; }
  const rawPhone = (p.meta?.clientWhatsapp || p.meta?.clientWhatsApp || p.meta?.whatsapp || p.meta?.clientPhone || p.meta?.phone || '').toString().trim();
  if(!rawPhone) {
    toast('أضف رقم واتساب العميل أولاً من بيانات المشروع','error');
    return;
  }
  const cleanPhone = rawPhone.replace(/[^\d+]/g,'').replace(/^00/,'+');
  let finishTotal=0, furnTotal=0, finishPaid=0, furnPaid=0, finishPending=0, furnPending=0;
  (p.finish||[]).forEach(x=>{ const c=Number(x.cost)||0, pd=Number(x.paid)||0; finishTotal+=c; finishPaid+=pd; if(pd<=0) finishPending+=c; });
  (p.furn||[]).forEach(x=>{ const c=Number(x.cost)||0, pd=Number(x.paid)||0; furnTotal+=c; furnPaid+=pd; if(pd<=0) furnPending+=c; });
  const clientPaid = p.meta?.clientPaid || 0;
  const projFinishRate = parseFloat(p.meta?.finishSupRate ?? 0.20);
  const projFurnRate   = parseFloat(p.meta?.furnSupRate   ?? 0.10);
  const finishActive = (p.finish||[]).filter(x=>(Number(x.paid)||0)>0).reduce((s,x)=>s+(Number(x.cost)||0),0);
  const furnActive = (p.furn||[]).filter(x=>(Number(x.paid)||0)>0).reduce((s,x)=>s+(Number(x.cost)||0),0);
  const totalSup = finishActive*projFinishRate + furnActive*projFurnRate;
  const supRem = supRemainingOf(p, totalSup);
  const due = Math.max(finishPending + furnPending + supRem - clientPaid, 0);
  const msg = [
    `Client Report — ${p.meta?.name||'Project'}`,
    `العميل: ${p.meta?.clientName||'—'}`,
    `نسبة الإنجاز: ${p.meta?.progress||0}%`,
    `إجمالي Client Payments: ${fmt(clientPaid)}`,
    `التشطيبات: ${fmt(finishPaid)} / ${fmt(finishTotal)}`,
    `الفرش: ${fmt(furnPaid)} / ${fmt(furnTotal)}`,
    `المطلوب من العميل حتى إتمام المشروع: ${fmt(due)}`,
    ``,
    `Mostafa Afifi Innovations`
  ].join('\n');
  const waPhone = cleanPhone.startsWith('+') ? cleanPhone.substring(1) : cleanPhone;
  window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`,'_blank');
}
window.sendWhatsappReport = sendWhatsappReport;

function openReport(type) {
  if (!laborFactorKnown()) { toast('⚠️ ' + LABOR_LOCATION_PROMPT + ' الأول — التقرير فيه مصنعية، مش هيطلع من غير مكان.', 'error'); return; }
  const isOffice = type === 'office';
  const isEngineerReport = currentRole === 'engineer';
  const isClientReport = currentRole === 'client';
  // التقارير: Client Report للعميل/الأدمن فقط، وGeneral Report Admin only
  if(!isOffice && isEngineerReport) { toast('Client Report غير متاح للمهندس','error'); return; }
  if(isOffice && isEngineerReport) { toast('غير متاح للمهندس','error'); return; }
  // General Report Admin only
  if(isOffice && !isEngineerReport && currentRole !== 'admin') { toast('غير متاح','error'); return; }

  const p = currentProjectData;
  if(!p) { toast('لا يوجد مشروع مفتوح','error'); return; }

  // ── حسابات مشتركة ──
  let finishTotal=0, furnTotal=0, finishPaid=0, furnPaid=0;
  let finishCompletedCost=0, finishPartialCost=0, finishPendingCost=0;
  let furnCompletedCost=0, furnPartialCost=0, furnPendingCost=0;
  (p.finish||[]).forEach((x,i)=>{
    const cost=getItemTotalCost('finish', x, i), lt=getItemLineTotal('finish', x, i), paid=Number(x.paid)||0;
    finishTotal+=lt; finishPaid+=paid;
    if(paid>=cost&&cost>0) finishCompletedCost+=lt;
    else if(paid>0) finishPartialCost+=lt;
    else finishPendingCost+=cost;
  });
  (p.furn||[]).forEach((x,i)=>{
    const cost=getItemTotalCost('furn', x, i), lt=getItemLineTotal('furn', x, i), paid=Number(x.paid)||0;
    furnTotal+=lt; furnPaid+=paid;
    if(paid>=cost&&cost>0) furnCompletedCost+=lt;
    else if(paid>0) furnPartialCost+=lt;
    else furnPendingCost+=cost;
  });
  const totalCost = finishTotal + furnTotal;
  const totalPaid = finishPaid + furnPaid;
  const completedCost = finishCompletedCost + furnCompletedCost;
  const inProgressCost = finishPartialCost + furnPartialCost;
  const pendingCost = finishPendingCost + furnPendingCost;
  const clientPaid = p.meta?.clientPaid||0;

  const projFinishRate = parseFloat(p.meta?.finishSupRate ?? 0.20);
  const projFurnRate   = parseFloat(p.meta?.furnSupRate   ?? 0.10);
  const finishActiveCost = finishCompletedCost + finishPartialCost;
  const furnActiveCost   = furnCompletedCost   + furnPartialCost;
  const totalSupervision = finishActiveCost * projFinishRate + furnActiveCost * projFurnRate;
  const supCollectedRpt = supCollectedOf(p, totalSupervision);
  const supRemainingRpt = supRemainingOf(p, totalSupervision);
  const showSupervisionSummary = window._showSupervisionInReport && !isEngineerReport && !isClientReport;
  const scheduledDueRpt = getScheduledPaymentDue(p);
  const scheduledDueAmountRpt = scheduledDueRpt.amount || 0;

  const logoSrc = document.querySelector('#navbar img')?.src || '';
  const logoHtml = logoSrc
    ? `<img src="${logoSrc}" alt="Mostafa Afifi Innovations" style="height:116px;width:auto;">`
    : `<div style="font-size:18px;font-weight:900;color:var(--gold);">Mostafa Afifi Innovations</div>`;
  const watermarkHtml = logoSrc ? `<div class="rpt-watermark"><img src="${logoSrc}" alt=""></div>` : '';
  const today = new Date().toLocaleDateString('ar-EG-u-nu-latn',{year:'numeric',month:'long',day:'numeric'});

  // ─── CLIENT REPORT ───
  if(!isOffice) {
    const buildClientRows = (arr, itemType) => {
      const filtered = isEngineerReport
        ? arr.filter(x=>(Number(x.paid)||0)>0)
        : arr.filter(x=>{ const c=Number(x.cost)||0,pd=Number(x.paid)||0; return (pd>=c&&c>0)||(pd>0&&pd<c); });
      if(!filtered.length) return '<tr><td colspan="3" style="text-align:center;color:var(--text3);padding:12px;">لا توجد بنود</td></tr>';
      return filtered.map(x=>{
        const dataIdx = arr.indexOf(x);
        const rowOwn = getItemTotalCost(itemType, x, dataIdx), rowSv = getClientSupplyValue(x), rowCost = rowOwn + rowSv;
        const rem=rowOwn-(Number(x.paid)||0);
        const status=rem<=0?'✅ مكتمل':x.paid>0?'🔄 جزئي':'⏳ معلق';
        return `<tr><td>${x.name||'—'}</td><td style="color:var(--gold);font-weight:700;">${fmt(rowCost)}${rowSv?`<div style="font-size:10px;color:#6b7280;">منها توريد عميل ${fmt(rowSv)}</div>`:''}</td><td style="color:${rem<=0?'#059669':x.paid>0?'#d97706':'#dc2626'};font-weight:700;">${status}</td></tr>`;
      }).join('');
    };

    // المطلوب من العميل لإتمام المشروع
    const clientDueForCompletion = pendingCost + supRemainingRpt + scheduledDueAmountRpt;
    const clientBalance = clientPaid - ((finishActiveCost + furnActiveCost) - clientSupplyActiveCost(p))
      + clientReturnsCredit(p) - supBalanceDeduction(p, totalSupervision);
    const clientAvailableBalanceRpt = Math.max(clientBalance, 0);
    const clientDueAfterBalanceRpt = Math.max(clientDueForCompletion - clientAvailableBalanceRpt, 0);
    const clientRemaining = clientDueAfterBalanceRpt;

    const paymentsHtml = isEngineerReport ? `
      <div class="rpt-row"><span>البنود المكتملة</span><span style="color:#059669;font-weight:700;">${fmt(completedCost)}</span></div>
      <div class="rpt-row"><span>البنود قيد التنفيذ</span><span style="color:#d97706;font-weight:700;">${fmt(inProgressCost)}</span></div>
      <div class="rpt-row"><span>إجمالي البنود المنفذة</span><span style="color:var(--gold);font-weight:900;">${fmt(completedCost+inProgressCost)}</span></div>
    ` : `
      <div class="rpt-row"><span>إجمالي دفعاتك</span><span style="color:#059669;font-weight:700;">${fmt(clientPaid)}</span></div>
      <div class="rpt-row"><span>البنود المكتملة</span><span style="color:#059669;">${fmt(completedCost)}</span></div>
      <div class="rpt-row"><span>البنود قيد التنفيذ</span><span style="color:#d97706;">${fmt(inProgressCost)}</span></div>
      <div class="rpt-row" style="border-top:1px solid var(--cream3);padding-top:6px;margin-top:2px;">
        <span style="font-weight:700;">إجمالي تكلفة البنود</span>
        <span style="color:var(--gold);font-weight:900;">${fmt(completedCost + inProgressCost)}</span>
      </div>
      ${showSupervisionSummary ? `
      <div class="rpt-row" style="border-top:1px solid var(--cream3);padding-top:8px;margin-top:4px;"><span style="font-size:12px;">نسبة الإشراف والتنفيذ (إجمالي)</span><span style="color:var(--gold);">${fmt(totalSupervision)}</span></div>
      <div class="rpt-row"><span style="font-size:12px;">النسبة المحصّلة</span><span style="color:#059669;">${fmt(supCollectedRpt)}</span></div>
      <div class="rpt-row"><span style="font-size:12px;">المتبقي من النسبة</span><span style="color:#dc2626;">${fmt(supRemainingRpt)}</span></div>
      ` : ''}
      <div class="rpt-row" style="border-top:1px solid var(--cream3);padding-top:8px;margin-top:4px;">
        <span style="font-weight:700;">رصيد ${clientBalance>=0?'للعميل ✅':'مدين ⚠️'}</span>
        <span style="color:${clientBalance>=0?'#059669':'#dc2626'};font-weight:900;">${fmt(Math.abs(clientBalance))}</span>
      </div>
      <div style="background:rgba(220,38,38,0.06);border:1px solid rgba(220,38,38,0.2);border-radius:10px;padding:12px 14px;margin-top:10px;">
        <div style="font-size:12px;font-weight:700;color:#dc2626;margin-bottom:8px;">💰 المطلوب من العميل حتى إتمام المشروع</div>
        <div class="rpt-row" style="font-size:13px;"><span>البنود المعلقة (التشطيبات)</span><span style="color:#dc2626;">${fmt(finishPendingCost)}</span></div>
        <div class="rpt-row" style="font-size:13px;"><span>البنود المعلقة (الفرش)</span><span style="color:#dc2626;">${fmt(furnPendingCost)}</span></div>
        ${scheduledDueAmountRpt ? `<div class="rpt-row" style="font-size:13px;"><span>دفعة مجدولة مستحقة</span><span style="color:#dc2626;">${fmt(scheduledDueAmountRpt)}</span></div>` : ''}
        <div class="rpt-row" style="font-size:14px;font-weight:900;border-top:1px solid rgba(220,38,38,0.2);padding-top:6px;margin-top:4px;"><span>إجمالي المطلوب قبل خصم الرصيد</span><span style="color:#dc2626;">${fmt(clientDueForCompletion)}</span></div>
        <div class="rpt-row" style="font-size:13px;"><span>الرصيد المتاح بعد الخصم</span><span style="color:#059669;">— ${fmt(clientAvailableBalanceRpt)}</span></div>
        <div class="rpt-row" style="font-size:15px;font-weight:900;color:#dc2626;border-top:2px solid rgba(220,38,38,0.3);padding-top:8px;margin-top:6px;"><span>المتبقي عليك بعد الخصم</span><span>${fmt(clientRemaining)}</span></div>
      </div>
      <div style="margin-top:10px;"><div style="font-size:11px;font-weight:700;color:var(--text3);margin-bottom:6px;letter-spacing:1px;">تفصيل الدفعات</div>
      ${(p.payments||[]).length ? (p.payments||[]).map(x=>`<div class="rpt-row" style="font-size:12px;"><span>${x.date||'—'} ${x.note?'— '+x.note:''}</span><span style="color:#059669;">${fmt(x.amount||0)}</span></div>`).join('') : '<div style="font-size:12px;color:var(--text3);padding:6px 0;">لا توجد دفعات مسجلة</div>'}
      </div>
    `;

    document.getElementById('reportBody').innerHTML = `
      ${watermarkHtml}
      <div class="rpt-header">
        <div class="rpt-header-logo">${logoHtml}</div>
        <div class="rpt-title">ملخص المشروع — Client Report</div>
        <div class="rpt-sub">${p.meta?.name||''} &nbsp;|&nbsp; ${p.meta?.clientName||''} &nbsp;|&nbsp; ${today}</div>
        ${p.meta?.engineerName&&!isEngineerReport ? `<div style="font-size:12px;color:var(--text3);margin-top:4px;">المهندس المسؤول: ${p.meta.engineerName}${p.meta.engineerPhone?' — '+p.meta.engineerPhone:''}</div>` : ''}
        <div style="font-size:12px;color:var(--text3);margin-top:4px;">نسبة الإنجاز: <strong style="color:var(--gold);">${p.meta?.progress||0}%</strong></div>
      </div>
      <div style="font-size:12px;color:var(--text3);margin-bottom:8px;font-weight:700;">🪟 التشطيبات</div>
      <table class="rpt-table"><tr><th>البند</th><th>السعر</th><th>الحالة</th></tr>${buildClientRows(p.finish||[],'finish')}</table>
      <div style="font-size:12px;color:var(--text3);margin:14px 0 8px;font-weight:700;">🛋️ الفرش</div>
      <table class="rpt-table"><tr><th>البند</th><th>السعر</th><th>الحالة</th></tr>${buildClientRows(p.furn||[],'furn')}</table>
      <div class="rpt-summary">${paymentsHtml}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;">
        <button class="print-btn" onclick="window.print()">🖨️ طباعة</button>
        ${!isEngineerReport ? `<button onclick="sendWhatsappReport()" style="background:linear-gradient(135deg,#25d366,#128c7e);color:#fff;border:none;border-radius:8px;padding:10px 22px;font-family:Cairo;font-size:13px;font-weight:700;cursor:pointer;">📲 إرسال على واتساب</button>` : ''}
      </div>
    `;
    document.getElementById('reportTitle').textContent = 'Client Report';
    _pushNavState({screen:'reportScreen'});
    show('reportScreen');
    return;
  }

  // ─── GENERAL REPORT (Office/Admin only) ───
  const buildOfficeRows = (arr, itemType) => {
    if(!arr.length) return '<tr><td colspan="4" style="text-align:center;color:var(--text3);padding:12px;">لا توجد بنود</td></tr>';
    return arr.map((x,i)=>{
      const rowOwn = getItemTotalCost(itemType, x, i), rowSv = getClientSupplyValue(x), rowCost = rowOwn + rowSv;
      const rem=rowOwn-(Number(x.paid)||0);
      const status=rem<=0?'✅ مكتمل':x.paid>0?'🔄 جزئي':'⏳ معلق';
      return `<tr><td>${x.name||'—'}</td><td>${fmt(rowCost)}${rowSv?`<div style="font-size:10px;color:#6b7280;">منها توريد عميل ${fmt(rowSv)}</div>`:''}</td><td style="color:#059669;">${fmt(Number(x.paid)||0)}</td><td style="color:${rem>0?'#dc2626':'#059669'};font-weight:700;">${fmt(rem)} — ${status}</td></tr>`;
    }).join('');
  };

  const crewRows = (p.crew||[]).map(c=>{
    const ctr=crewContract(c, p);
    return `<tr><td>${c.contractorName||'—'}</td><td>${c.item||'—'}</td><td>${fmt(ctr.agreed)}</td><td style="color:#059669;">${fmt(ctr.paid)}</td><td style="color:${ctr.remaining>0?'#dc2626':'#059669'};font-weight:700;">${fmt(ctr.remaining)}</td></tr>`;
  }).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:12px;">لا يوجد طاقم عمل</td></tr>';

  const clientRemOffice = Math.max(pendingCost + supRemainingRpt + scheduledDueAmountRpt - clientPaid, 0);

  document.getElementById('reportBody').innerHTML = `
    ${watermarkHtml}
    <div class="rpt-header">
      <div class="rpt-header-logo">${logoHtml}</div>
      <div class="rpt-title">General Report — تقرير المكتب الداخلي</div>
      <div class="rpt-sub">${p.meta?.name||''} &nbsp;|&nbsp; ${p.meta?.clientName||''} &nbsp;|&nbsp; ${today}</div>
      <div style="font-size:12px;color:var(--text3);margin-top:4px;">نسبة الإنجاز: <strong style="color:var(--gold);">${p.meta?.progress||0}%</strong></div>
    </div>

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:16px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">📊 ملخص عام</div>
    <div class="rpt-summary" style="margin-bottom:12px;">
      <div class="rpt-row"><span>إجمالي المشروع (تشطيبات + فرش)</span><span style="font-weight:900;">${fmt(totalCost)}</span></div>
      <div class="rpt-row"><span>إجمالي المكتمل</span><span style="color:#059669;">${fmt(completedCost)}</span></div>
      <div class="rpt-row"><span>إجمالي قيد التنفيذ</span><span style="color:#d97706;">${fmt(inProgressCost)}</span></div>
      <div class="rpt-row"><span>إجمالي المعلق</span><span style="color:#dc2626;">${fmt(pendingCost)}</span></div>
      <div class="rpt-row" style="border-top:1px solid var(--cream3);padding-top:6px;"><span>إجمالي المدفوع للموردين</span><span style="color:#059669;">${fmt(totalPaid)}</span></div>
      <div class="rpt-row"><span>إجمالي المتبقي للموردين</span><span style="color:#dc2626;">${fmt(['finish','furn'].reduce((a,t)=>a+((currentProjectData[t]||[]).reduce((b,x,i)=>b+getItemTotalCost(t,x,i),0)),0)-totalPaid)}</span></div>
    </div>

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">📐 نسبة الإشراف والتنفيذ</div>
    <div class="rpt-summary" style="margin-bottom:12px;">
      <div class="rpt-row"><span>إجمالي النسبة (على البنود المنفذة)</span><span style="color:var(--gold);font-weight:900;">${fmt(totalSupervision)}</span></div>
      <div class="rpt-row"><span>النسبة المحصّلة</span><span style="color:#059669;font-weight:700;">${fmt(supCollectedRpt)}</span></div>
      <div class="rpt-row"><span>المتبقي من النسبة</span><span style="color:#dc2626;font-weight:700;">${fmt(supRemainingRpt)}</span></div>
      <div style="font-size:11px;color:var(--text3);padding:4px 0;">النسب: تشطيبات ${Math.round(projFinishRate*100)}% | فرش ${Math.round(projFurnRate*100)}%</div>
    </div>

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">👤 موقف العميل</div>
    <div class="rpt-summary" style="margin-bottom:12px;">
      <div class="rpt-row"><span>إجمالي Client Payments</span><span style="color:#059669;font-weight:700;">${fmt(clientPaid)}</span></div>
      <div class="rpt-row"><span>عدد الدفعات</span><span>${(p.payments||[]).length}</span></div>
      ${scheduledDueAmountRpt ? `<div class="rpt-row"><span>دفعة مجدولة مستحقة</span><span style="color:#dc2626;font-weight:900;">${fmt(scheduledDueAmountRpt)}</span></div>` : ''}
      <div class="rpt-row"><span>المطلوب لإتمام المشروع (معلق + متبقي نسبة + الدفعات المستحقة)</span><span style="color:#dc2626;font-weight:900;">${fmt(pendingCost + supRemainingRpt + scheduledDueAmountRpt)}</span></div>
      <div class="rpt-row"><span>Client Remaining Balance</span><span style="color:#dc2626;font-weight:900;">${fmt(clientRemOffice)}</span></div>
    </div>

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">🪟 موقف التشطيبات</div>
    <table class="rpt-table"><tr><th>البند</th><th>التكلفة</th><th>المدفوع</th><th>المتبقي / الحالة</th></tr>${buildOfficeRows(p.finish||[],'finish')}</table>
    <div class="rpt-summary" style="margin:6px 0 12px;">
      <div class="rpt-row"><span>إجمالي التشطيبات</span><span>${fmt(finishTotal)}</span></div>
      <div class="rpt-row"><span>مكتمل</span><span style="color:#059669;">${fmt(finishCompletedCost)}</span></div>
      <div class="rpt-row"><span>قيد التنفيذ</span><span style="color:#d97706;">${fmt(finishPartialCost)}</span></div>
      <div class="rpt-row"><span>معلق</span><span style="color:#dc2626;">${fmt(finishPendingCost)}</span></div>
    </div>

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">🛋️ موقف الفرش</div>
    <table class="rpt-table"><tr><th>البند</th><th>التكلفة</th><th>المدفوع</th><th>المتبقي / الحالة</th></tr>${buildOfficeRows(p.furn||[],'furn')}</table>
    <div class="rpt-summary" style="margin:6px 0 12px;">
      <div class="rpt-row"><span>إجمالي الفرش</span><span>${fmt(furnTotal)}</span></div>
      <div class="rpt-row"><span>مكتمل</span><span style="color:#059669;">${fmt(furnCompletedCost)}</span></div>
      <div class="rpt-row"><span>قيد التنفيذ</span><span style="color:#d97706;">${fmt(furnPartialCost)}</span></div>
      <div class="rpt-row"><span>معلق</span><span style="color:#dc2626;">${fmt(furnPendingCost)}</span></div>
    </div>

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">👷‍♂️ موقف طاقم العمل والمقاولين</div>
    <table class="rpt-table"><tr><th>المقاول</th><th>البند</th><th>المصنعية</th><th>المدفوع</th><th>المتبقي</th></tr>${crewRows}</table>

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">💳 سجل Client Payments</div>
    ${(p.payments||[]).length ? `<table class="rpt-table"><tr><th>التاريخ</th><th>المبلغ</th><th>ملاحظة</th></tr>${(p.payments||[]).map(x=>`<tr><td style="text-align:right;">${x.date||'—'}</td><td style="color:#059669;font-weight:700;">${fmt(x.amount||0)}</td><td style="font-size:12px;">${x.note||'—'}</td></tr>`).join('')}<tr style="background:var(--cream2);font-weight:900;"><td colspan="1" style="text-align:right;">الإجمالي</td><td style="color:#059669;">${fmt(clientPaid)}</td><td></td></tr></table>` : '<div style="color:var(--text3);font-size:13px;padding:8px 0;">لا توجد دفعات مسجلة</div>'}

    ${p.meta?.notes ? `<div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">📝 ملاحظات</div><div style="font-size:13px;color:var(--text2);line-height:1.7;padding:8px;background:var(--cream2);border-radius:8px;">${p.meta.notes}</div>` : ''}

    <button class="print-btn" onclick="window.print()" style="margin-top:16px;">🖨️ طباعة التقرير</button>
  `;
  document.getElementById('reportTitle').textContent = 'General Report';
  _pushNavState({screen:'reportScreen'});
  show('reportScreen');
}

// ══════════════════════════════════════
// WEEKLY GENERAL REPORT
// ══════════════════════════════════════
function openWeeklyReport() {
  if(currentRole !== 'admin') { toast('غير متاح','error'); return; }
  const p = currentProjectData;
  if(!p) { toast('افتح مشروعاً أولاً','error'); return; }

  const today = new Date();
  const weekAgo = new Date(today.getTime() - 7*24*60*60*1000);
  const todayStr = today.toLocaleDateString('ar-EG-u-nu-latn',{year:'numeric',month:'long',day:'numeric'});
  const weekAgoStr = weekAgo.toLocaleDateString('ar-EG-u-nu-latn',{year:'numeric',month:'long',day:'numeric'});

  // دفعات الأسبوع
  const weekPayments = (p.payments||[]).filter(x => {
    if(!x.rawDate) return false;
    return new Date(x.rawDate) >= weekAgo;
  });
  const weekPayTotal = weekPayments.reduce((s,x)=>s+(x.amount||0),0);
  const clientPaid = p.meta?.clientPaid||0;

  // البنود حسب الحالة
  let finishComp=[], finishPart=[], finishPend=[];
  let furnComp=[], furnPart=[], furnPend=[];
  (p.finish||[]).forEach((x,i)=>{
    const c=getItemTotalCost('finish', x, i),pd=Number(x.paid)||0;
    if(pd>=c&&c>0) finishComp.push(x);
    else if(pd>0) finishPart.push(x);
    else finishPend.push(x);
  });
  (p.furn||[]).forEach((x,i)=>{
    const c=getItemTotalCost('furn', x, i),pd=Number(x.paid)||0;
    if(pd>=c&&c>0) furnComp.push(x);
    else if(pd>0) furnPart.push(x);
    else furnPend.push(x);
  });

  let finishTotal=0,furnTotal=0,finishPaid2=0,furnPaid2=0;
  (p.finish||[]).forEach((x,i)=>{finishTotal+=getItemLineTotal('finish',x,i);finishPaid2+=Number(x.paid)||0;});
  (p.furn||[]).forEach((x,i)=>{furnTotal+=getItemLineTotal('furn',x,i);furnPaid2+=Number(x.paid)||0;});
  const totalCost=finishTotal+furnTotal, totalPaid=finishPaid2+furnPaid2;

  const projFinishRate=parseFloat(p.meta?.finishSupRate??0.20);
  const projFurnRate=parseFloat(p.meta?.furnSupRate??0.10);
  const finishAct=(finishComp.reduce((s,x)=>s+getItemLineTotal('finish',x,(p.finish||[]).indexOf(x)),0))+(finishPart.reduce((s,x)=>s+getItemLineTotal('finish',x,(p.finish||[]).indexOf(x)),0));
  const furnAct=(furnComp.reduce((s,x)=>s+getItemLineTotal('furn',x,(p.furn||[]).indexOf(x)),0))+(furnPart.reduce((s,x)=>s+getItemLineTotal('furn',x,(p.furn||[]).indexOf(x)),0));
  const totalSup=finishAct*projFinishRate+furnAct*projFurnRate;
  const supColl=supCollectedOf(p, totalSup);
  const supRem=supRemainingOf(p, totalSup);
  const pendingCost2=(finishPend.reduce((s,x)=>s+getItemTotalCost('finish',x,(p.finish||[]).indexOf(x)),0))+(furnPend.reduce((s,x)=>s+getItemTotalCost('furn',x,(p.furn||[]).indexOf(x)),0));
  const scheduledDueWeek = getScheduledPaymentDue(p);
  const clientDue=Math.max(pendingCost2+supRem+(scheduledDueWeek.amount||0)-clientPaid,0);

  const crewRows=(p.crew||[]).map(c=>{
    const ctr=crewContract(c, p);
    return `<tr><td>${c.contractorName||'—'}</td><td>${c.item||'—'}</td><td>${fmt(ctr.agreed)}</td><td style="color:#059669;">${fmt(ctr.paid)}</td><td style="color:${ctr.remaining>0?'#dc2626':'#059669'};font-weight:700;">${fmt(ctr.remaining)}</td></tr>`;
  }).join('')||'<tr><td colspan="5" style="color:var(--text3);text-align:center;padding:10px;">لا يوجد طاقم</td></tr>';

  const listItems = (arr, color, itemType) => arr.length ? arr.map(x=>{const src=itemType==='furn'?(p.furn||[]):(p.finish||[]);const cost=getItemTotalCost(itemType,x,src.indexOf(x));return `<div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 8px;border-bottom:1px dashed var(--cream3);"><span style="color:var(--text2);">• ${x.name||'—'}</span><span style="font-weight:700;color:${color};">${fmt(cost)}</span></div>`;}).join('') : `<div style="font-size:12px;color:var(--text3);padding:4px 8px;">لا توجد بنود</div>`;

  const logoSrc = document.querySelector('#navbar img')?.src || '';
  const logoHtml = logoSrc
    ? `<img src="${logoSrc}" alt="Mostafa Afifi Innovations" style="height:116px;width:auto;">`
    : `<div style="font-size:18px;font-weight:900;color:var(--gold);">Mostafa Afifi Innovations</div>`;
  const watermarkHtml = logoSrc ? `<div class="rpt-watermark"><img src="${logoSrc}" alt=""></div>` : '';

  document.getElementById('reportBody').innerHTML = `
    ${watermarkHtml}
    <div class="rpt-header">
      <div class="rpt-header-logo">${logoHtml}</div>
      <div class="rpt-title">Weekly General Report — التقرير الأسبوعي</div>
      <div class="rpt-sub">${p.meta?.name||''} &nbsp;|&nbsp; ${p.meta?.clientName||''}</div>
      <div style="font-size:12px;color:var(--text3);margin-top:4px;">الفترة: ${weekAgoStr} — ${todayStr}</div>
      <div style="font-size:12px;color:var(--text3);">نسبة الإنجاز الكلية: <strong style="color:var(--gold);">${p.meta?.progress||0}%</strong></div>
    </div>

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">💰 الموقف المالي المختصر</div>
    <div class="rpt-summary" style="margin-bottom:12px;">
      <div class="rpt-row"><span>إجمالي المشروع</span><span style="font-weight:900;">${fmt(totalCost)}</span></div>
      <div class="rpt-row"><span>إجمالي المدفوع للموردين</span><span style="color:#059669;">${fmt(totalPaid)}</span></div>
      <div class="rpt-row"><span>المتبقي للموردين</span><span style="color:#dc2626;">${fmt(totalCost-totalPaid)}</span></div>
      <div class="rpt-row" style="border-top:1px solid var(--cream3);padding-top:6px;"><span>إجمالي Client Payments</span><span style="color:#059669;font-weight:700;">${fmt(clientPaid)}</span></div>
      <div class="rpt-row"><span style="font-weight:700;">دفعات الأسبوع (${weekPayments.length} دفعة)</span><span style="color:#059669;font-weight:900;">${fmt(weekPayTotal)}</span></div>
      ${(scheduledDueWeek.amount||0) ? `<div class="rpt-row"><span>دفعة مجدولة مستحقة</span><span style="color:#dc2626;font-weight:900;">${fmt(scheduledDueWeek.amount||0)}</span></div>` : ''}
      <div class="rpt-row"><span>Client Remaining Balance</span><span style="color:#dc2626;font-weight:900;">${fmt(clientDue)}</span></div>
    </div>
    ${weekPayments.length ? `
    <div style="font-size:12px;font-weight:700;color:var(--text2);margin-bottom:6px;">تفصيل دفعات الأسبوع:</div>
    ${weekPayments.map(x=>`<div class="rpt-row" style="font-size:12px;"><span>${x.date||'—'} ${x.note?'— '+x.note:''}</span><span style="color:#059669;">${fmt(x.amount||0)}</span></div>`).join('')}
    ` : ''}

    <div style="font-size:13px;font-weight:900;color:#059669;margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">✅ الأعمال المنفذة بالكامل خلال الأسبوع / المكتملة</div>
    <div style="font-size:12px;font-weight:700;color:var(--text3);margin-bottom:4px;">تشطيبات مكتملة (${finishComp.length}):</div>
    ${listItems(finishComp,'#059669','finish')}
    <div style="font-size:12px;font-weight:700;color:var(--text3);margin:8px 0 4px;">فرش مكتمل (${furnComp.length}):</div>
    ${listItems(furnComp,'#059669','furn')}

    <div style="font-size:13px;font-weight:900;color:#d97706;margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">🔄 الأعمال الجاري تنفيذها</div>
    <div style="font-size:12px;font-weight:700;color:var(--text3);margin-bottom:4px;">تشطيبات قيد التنفيذ (${finishPart.length}):</div>
    ${listItems(finishPart,'#d97706','finish')}
    <div style="font-size:12px;font-weight:700;color:var(--text3);margin:8px 0 4px;">فرش قيد التنفيذ (${furnPart.length}):</div>
    ${listItems(furnPart,'#d97706','furn')}

    <div style="font-size:13px;font-weight:900;color:#dc2626;margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">⏳ الأعمال المتأخرة أو المعلقة</div>
    <div style="font-size:12px;font-weight:700;color:var(--text3);margin-bottom:4px;">تشطيبات معلقة (${finishPend.length}):</div>
    ${listItems(finishPend,'#dc2626','finish')}
    <div style="font-size:12px;font-weight:700;color:var(--text3);margin:8px 0 4px;">فرش معلق (${furnPend.length}):</div>
    ${listItems(furnPend,'#dc2626','furn')}

    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">👷‍♂️ موقف المقاولين والموردين</div>
    <table class="rpt-table"><tr><th>المقاول</th><th>البند</th><th>المصنعية</th><th>المدفوع</th><th>المتبقي</th></tr>${crewRows}</table>

    ${p.meta?.engineerName ? `
    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">🏗️ ملاحظات المهندس المشرف</div>
    <div style="background:var(--cream2);border-radius:8px;padding:12px 14px;font-size:13px;color:var(--text2);">
      <div style="font-weight:700;margin-bottom:6px;">م. ${p.meta.engineerName}${p.meta.engineerPhone?' — '+p.meta.engineerPhone:''}</div>
      ${p.meta?.notes ? `<div style="line-height:1.7;">${p.meta.notes}</div>` : '<div style="color:var(--text3);">لا توجد ملاحظات مسجلة</div>'}
    </div>` : p.meta?.notes ? `
    <div style="font-size:13px;font-weight:900;color:var(--gold);margin:14px 0 8px;border-bottom:1px solid var(--cream3);padding-bottom:6px;">📝 ملاحظات</div>
    <div style="background:var(--cream2);border-radius:8px;padding:12px 14px;font-size:13px;color:var(--text2);line-height:1.7;">${p.meta.notes}</div>` : ''}

    <button class="print-btn" onclick="window.print()" style="margin-top:16px;">🖨️ طباعة التقرير الأسبوعي</button>
  `;
  document.getElementById('reportTitle').textContent = 'Weekly Report';
  _pushNavState({screen:'reportScreen'});
  show('reportScreen');
}
window.openWeeklyReport = openWeeklyReport;

// ══════════════════════════════════════
// CONTACT FORM
// ══════════════════════════════════════
async function sendContactMsg() {
  const name = document.getElementById('cf-name').value.trim();
  const phone = document.getElementById('cf-phone').value.trim();
  const type = document.getElementById('cf-type').value.trim();
  const msg = document.getElementById('cf-msg').value.trim();
  if(!name || !phone) { toast('أدخل الاسم ورقم الهاتف','error'); return; }
  const btn = document.querySelector('.cf-submit');
  if(btn) btn.disabled = true;
  try {
    if(!fb) throw new Error('firebase not ready');
    await fb.addDoc(fb.collection(fb.db,'contacts'), {name,phone,type,msg,createdAt:Date.now()});
    toast('✓ تم إرسال رسالتك، سنتواصل معك قريباً','success');
    ['cf-name','cf-phone','cf-type','cf-msg'].forEach(id => document.getElementById(id).value = '');
  } catch(e) {
    // A message that never reached the database must never look delivered.
    console.error('contact form failed:', e);
    toast('⚠️ لم يتم إرسال الرسالة. جرّب تاني أو ابعتلنا على واتساب','error');
  } finally {
    if(btn) btn.disabled = false;
  }
}

// ══════════════════════════════════════
// LIGHTBOX
// ══════════════════════════════════════
function openLightbox(src) {
  document.getElementById('lbImg').src = src;
  document.getElementById('lightbox').classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeLightbox() {
  document.getElementById('lightbox').classList.remove('open');
  document.body.style.overflow = '';
}

// ══════════════════════════════════════
// UTILS
// ══════════════════════════════════════
// ══ MOBILE NAV ══
function toggleMobileNav() {
  const drawer = document.getElementById('mobileNavDrawer');
  const btn = document.getElementById('hamburgerBtn');
  drawer.classList.toggle('open');
  btn.classList.toggle('open');
}
function closeMobileNav() {
  document.getElementById('mobileNavDrawer').classList.remove('open');
  document.getElementById('hamburgerBtn').classList.remove('open');
}
// Close drawer on outside click
document.addEventListener('click', function(e) {
  const drawer = document.getElementById('mobileNavDrawer');
  const btn = document.getElementById('hamburgerBtn');
  if (drawer && btn && !drawer.contains(e.target) && !btn.contains(e.target)) {
    drawer.classList.remove('open');
    btn.classList.remove('open');
  }
});


const SERVICES_DATA = {
  construction: {
    icon:'🏗️',
    title:'أعمال البناء والتشطيب',
    tagline:'من الأساس لحد التشطيب النهائي، بننفذلك مساحتك بجودة عالية والتزام كامل بالمواصفات.',
    bullets:[
      'تشطيب كامل (سوبر لوكس / لوكس / تسليم مفتاح)',
      'أعمال محارة وسيراميك وأرضيات بورسلين',
      'دهانات وديكورات جبس',
      'متابعة يومية لسير العمل لحد التسليم'
    ]
  },
  design: {
    icon:'🎨',
    title:'التصميم الداخلي',
    tagline:'تصميم يعكس ذوقك ويحول مساحتك لتحفة فعلية، مش مجرد رسمة على الورق.',
    bullets:[
      'تصميم 2D/3D قبل البدء عشان تشوف شكل بيتك الأول',
      'اختيار الألوان والخامات المناسبة لمساحتك وميزانيتك',
      'تصاميم مودرن، كلاسيك، أو مود حسب ذوقك',
      'تعديلات على التصميم لحد ما توافق عليه'
    ]
  },
  furnishing: {
    icon:'🛋️',
    title:'الفرش والديكور',
    tagline:'نأثث ونزين مساحتك بقطع مختارة بعناية تناسب الستايل والميزانية.',
    bullets:[
      'اختيار قطع أثاث تناسب المساحة والستايل',
      'ستائر وسجاد وإكسسوارات ديكور',
      'تنسيق إضاءة تكميلية للديكور',
      'تنفيذ "تسليم مفتاح" جاهز للسكن مباشرة'
    ]
  },
  electrical: {
    icon:'⚡',
    title:'أعمال الكهرباء والسباكة',
    tagline:'تمديدات كهرباء وسباكة بمعايير أمان عالمية، عشان راحة بالك من أول يوم.',
    bullets:[
      'تمديدات كهرباء بمعايير أمان معتمدة (زي Schneider)',
      'تركيب لوحات توزيع وحماية من التسريب',
      'شبكات مياه وصرف صحي متكاملة',
      'ضمان على التمديدات بعد التسليم'
    ]
  },
  doors: {
    icon:'🪟',
    title:'الأبواب والنوافذ',
    tagline:'أبواب ونوافذ بخامات عالية الجودة تحمي مساحتك وتضيف لمسة جمالية.',
    bullets:[
      'أبواب خشب، ألوميتال، أو UPVC حسب احتياجك',
      'نوافذ عازلة للصوت والحرارة',
      'تركيب احترافي بدون أي تسريب هواء أو مياه',
      'خامات متعددة تناسب كل ميزانية'
    ]
  },
  supervision: {
    icon:'📐',
    title:'الإشراف والإدارة',
    tagline:'إشراف هندسي دقيق يضمن جودة التنفيذ والالتزام بالمواعيد من البداية للنهاية.',
    bullets:[
      'متابعة يومية على الأرض من مهندس متخصص',
      'تقارير دورية بمراحل التنفيذ',
      'التزام صارم بالجدول الزمني المتفق عليه',
      'تنسيق بين كل الحرفيين (كهربائي، سباك، نجار...) بدون تعارض'
    ]
  },
  ventilation: {
    icon:'💨',
    title:'أعمال التهوية',
    tagline:'أنظمة تهوية فعّالة تضمن هواء نضيف وراحة في مساحتك على مدار السنة.',
    bullets:[
      'تصميم فتحات تهوية طبيعية وميكانيكية',
      'تركيب شفاطات ومراوح سقف',
      'حلول لتهوية المطابخ والحمامات خاصة',
      'تحسين جودة الهواء الداخلي طول السنة'
    ]
  },
  insulation: {
    icon:'🛡️',
    title:'أعمال العزل',
    tagline:'عزل شامل يحمي مبناك من المياه والحرارة والصوت، ويوفرلك في فاتورة الكهرباء.',
    bullets:[
      'عزل مائي للأسطح ضد مياه الأمطار والرشح',
      'عزل حراري لتقليل استهلاك التكييف',
      'عزل صوتي للغرف اللي محتاجة هدوء',
      'خامات معتمدة وضمان طويل المدى'
    ]
  }
};

let currentServiceKey = null;

function renderServiceDetail(key) {
  const data = SERVICES_DATA[key];
  if(!data) return;
  currentServiceKey = key;
  document.getElementById('sdIcon').textContent = data.icon;
  document.getElementById('sdTitle').textContent = data.title;
  document.getElementById('sdTagline').textContent = data.tagline;
  document.getElementById('sdBullets').innerHTML = data.bullets.map(b => `<li>${b}</li>`).join('');
  const waText = encodeURIComponent(`مرحباً، حابب أستفسر عن خدمة "${data.title}"`);
  document.getElementById('sdWaBtn').href = `https://wa.me/201115611777?text=${waText}`;
}

function openServiceDetail(key) {
  renderServiceDetail(key);
  show('serviceDetailScreen');
  if (typeof _pushNavState === 'function') {
    _pushNavState({screen:'serviceDetailScreen', service:key});
  } else if (history && history.pushState) {
    history.pushState({screen:'serviceDetailScreen', service:key}, '');
  }
}

// Kept for backward compatibility with any older links pointing at the generic contact page.
function openServiceContactPage() {
  openServiceDetail('construction');
}

function backToPublicServices() {
  show('publicScreen');
  setTimeout(()=>scrollToSection('services'), 80);
}

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const element = document.getElementById(id);
  if (element) {
    element.classList.add('active');
  } else {
    console.warn("العنصر المطلوب غير موجود:", id);
  }
  window.scrollTo(0, 0);
}

// Safe back navigation — won't exit the app
function goBack() {
  if(document.getElementById('allProjectsScreen')?.classList.contains('active')) {
    backToPublicFromAllProjects();
    return;
  }
  if(document.getElementById('serviceDetailScreen')?.classList.contains('active')) {
    backToPublicServices();
    return;
  }
  if(document.getElementById('reportScreen')?.classList.contains('active')) {
    // from report → go back to project
    if(currentProjectId && currentProjectData) {
      show('dashScreen');
      _pushNavState({screen:'dashScreen', projectId:currentProjectId});
    } else {
      if(currentRole === 'admin') showAdminDashboard();
      else if(currentRole === 'engineer') showEngineerDashboard(currentEngineer);
      else show('dashScreen');
    }
    return;
  }
  if(currentProjectId && currentProjectData) {
    // inside a project → go to projects list
    currentProjectId = null; currentProjectData = null;
    document.getElementById('dashTabs').style.display = 'none';
    if(currentRole === 'admin') showAdminDashboard();
    else if(currentRole === 'engineer') showEngineerDashboard(currentEngineer);
    else doLogout();
    return;
  }
  // at top level → go public
  if(currentRole) {
    if(currentRole === 'admin') showAdminDashboard();
    else if(currentRole === 'engineer') showEngineerDashboard(currentEngineer);
    else show('dashScreen');
  } else {
    show('publicScreen');
  }
}

function scrollToSection(selector) {
  // 1. تحويل القيمة لـ ID صحيح دائماً
  let target = selector;
  if (typeof selector === "string" && !selector.startsWith("#")) {
    target = "#" + selector;
  }

  // 2. البحث عن العنصر
  if (typeof target === "string") {
    const el = document.querySelector(target);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    } else {
      console.warn("لم يتم العثور على العنصر:", target);
    }
  } 
  // 3. التعامل مع الأرقام (الترتيب)
  else if (typeof selector === "number") {
    const sections = document.querySelectorAll(".screen");
    if (sections[selector]) {
      sections[selector].scrollIntoView({ behavior: 'smooth' });
    }
  }
}

function fmt(n) { return Math.round(n || 0).toLocaleString('ar-EG-u-nu-latn') + ' ج.م'; }

function moneyNum(n){ return Math.round(Number(n) || 0); }
function parseDateDMY(v){
  if(!v) return null;
  if(v instanceof Date) return isNaN(v) ? null : v;
  const s = String(v).trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y,m,d] = s.split('-').map(Number);
    return new Date(y, m-1, d);
  }
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if(m) return new Date(Number(m[3]), Number(m[2])-1, Number(m[1]));
  const dt = new Date(s);
  return isNaN(dt) ? null : dt;
}
function formatDateDMY(v){
  const d = parseDateDMY(v);
  if(!d) return v || '';
  return String(d.getDate()).padStart(2,'0') + '/' + String(d.getMonth()+1).padStart(2,'0') + '/' + d.getFullYear();
}
function toInputDate(v){
  const d = parseDateDMY(v);
  if(!d) return '';
  return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0');
}
// توريد العميل: بيدخل في قيمة المشروع والمنفذ والنسبة، بس مش بيتخصم من رصيد العميل
function clientSupplyActiveCost(p){
  p = p || currentProjectData || {meta:{}, finish:[], furn:[]};
  let sum = 0;
  [['finish', p.finish||[]], ['furn', p.furn||[]]].forEach(pair => {
    pair[1].forEach((x,i) => {
      if(!x) return;
      const c = getItemTotalCost(pair[0], x, i), pd = Number(x.paid)||0;
      if((pd >= c && c > 0) || (pd > 0 && pd < c)) sum += x.clientSupply ? c : getClientSupplyValue(x);
    });
  });
  return sum;
}
/* رصيد العميل — نفس قاعدة شاشة الحسابات بالظبط، عشان فحص الدفعة المجدولة ما يختلفش
   عن الرقم اللي بيشوفه: البنود المنفذة (بتكلفتها + مصنعية المقاول + توريد العميل)،
   ناقص توريد العميل، + رصيد المرتجعات، وناقص النسبة كاملة في وضع «من الدفعات». */
function getClientBalance(p){
  p = p || currentProjectData || {meta:{}, finish:[], furn:[]};
  const clientPaid = Number(p.meta?.clientPaid) || 0;
  let active = 0, finishActive = 0, furnActive = 0;
  [['finish', p.finish||[]], ['furn', p.furn||[]]].forEach(pair => {
    pair[1].forEach((x,i) => {
      if(!x) return;
      const c = getItemTotalCost(pair[0], x, i), pd = Number(x.paid)||0;
      if((pd >= c && c > 0) || (pd > 0 && pd < c)) {
        const lt = getItemLineTotal(pair[0], x, i);
        active += lt;
        if(pair[0] === 'finish') finishActive += lt; else furnActive += lt;
      }
    });
  });
  const supCurrent = finishActive * parseFloat(p.meta?.finishSupRate ?? 0.20)
    + furnActive * parseFloat(p.meta?.furnSupRate ?? 0.10);
  return clientPaid - (active - clientSupplyActiveCost(p))
    + clientReturnsCredit(p) - supBalanceDeduction(p, supCurrent);
}
function getScheduledPaymentDue(p){
  p = p || currentProjectData || {meta:{}};
  const enabled = p.meta?.hasScheduledPayments === true || p.meta?.hasScheduledPayments === 'true';
  if(!enabled) return {amount:0, payment:null};
  const list = Array.isArray(p.meta?.scheduledPayments) ? p.meta.scheduledPayments.slice() : [];
  const today = new Date(); today.setHours(0,0,0,0);
  const due = list.map((x,i)=>({...x,_i:i,_date:parseDateDMY(x.date)}))
    .filter(x => x._date && x._date <= today && (Number(x.amount)||0) > 0)
    .sort((a,b)=>a._date-b._date)[0];
  if(!due) return {amount:0, payment:null};
  const balance = Math.max(getClientBalance(p), 0);
  const amount = Number(due.amount)||0;
  if(balance >= amount * 0.80) return {amount:0, payment:due};
  return {amount, payment:due};
}


function openModal(id) { document.getElementById(id)?.classList.add('open'); }
function closeModal(id) { document.getElementById(id)?.classList.remove('open'); }

document.querySelectorAll('.modal-overlay').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m) m.classList.remove('open'); });
});

let toastTimer;
function toast(msg, type='') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast show' + (type ? ' '+type : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}
  // دالة حذف المشروع الموحدة
window.handleDelete = async (id, btn) => {
  if (!confirm("هل أنت متأكد؟ المشروع سيُحذف نهائياً!")) return;
  try {
    // استخدام window._fb (النسخة الموحدة 10.12.0)
    await window._fb.deleteDoc(window._fb.doc(window._fb.db, "projects", id));
    // مسح الكارت من الصفحة
    btn.closest('.project-card')?.remove();
    toast('تم الحذف بنجاح', 'success');
  } catch (e) {
    console.error(e);
    toast('حدث خطأ أثناء الحذف', 'error');
  }
};


// ══════════════════════════════════════
// ENGINEER LOGIN & MANAGEMENT
// ══════════════════════════════════════
let currentEngineer = null;

async function loginEngineer() {
  const username = document.getElementById('engUser').value.trim();
  const pass = document.getElementById('engPass').value.trim();
  if(!username || !pass) { document.getElementById('loginError').style.display='block'; return; }
  try {
    const snap = await fb.getDocs(fb.collection(fb.db,'engineers'));
    for(const d of snap.docs) {
      const eng = d.data();
      if(eng.username === username && eng.password === pass && eng.active !== false) {
        currentRole = 'engineer';
        currentEngineer = {id: d.id, ...eng};
        // Username only, never the password.
        try {
          if(rememberChecked('engRemember')) localStorage.setItem(LS_ENG_USER_KEY, username);
          else localStorage.removeItem(LS_ENG_USER_KEY);
        } catch (e) {}
        // The engineer session itself lives only for this tab.
        saveSession({ role: 'engineer', engId: d.id, at: Date.now() }, false);
        updateForgetDeviceButton();
        closeModal('loginModal');
        setNavUser('Engineer', eng.name||username);
        await showEngineerDashboard(eng);
        return;
      }
    }
    document.getElementById('loginError').style.display='block';
  } catch(e) {
    document.getElementById('loginError').style.display='block';
    console.error(e);
  }
}

async function showEngineerDashboard(eng) {
  document.getElementById('dashRoleLabel').textContent = '👷 لوحة المهندس';
  document.getElementById('dashTitle').textContent = eng.name || 'مهندس';
  document.getElementById('dashSub').textContent = 'المواقع المتاحة لك';
  document.getElementById('dashTabs').style.display = 'none';
  document.getElementById('dashHeroActions').innerHTML = '';
  show('dashScreen');
  const body = document.getElementById('dashBody');
  body.innerHTML = '<div class="spinner"></div>';

  // جلب المشاريع المتاحة لهذا المهندس
  const allowedProjects = eng.allowedProjects || [];
  if(!allowedProjects.length) {
    body.innerHTML = '<div style="text-align:center;padding:60px 20px;color:var(--text3);font-size:14px;"><div style="font-size:40px;margin-bottom:12px;">🚫</div><div>لا توجد مواقع مخصصة لك حتى الآن</div></div>';
    return;
  }

  const snap = await fb.getDocs(fb.collection(fb.db,'projects'));
  const projects = snap.docs.filter(d => allowedProjects.includes(d.id)).map(d => ({id:d.id,...d.data()}));
  
  body.innerHTML = '<div class="projects-grid" id="projGrid"></div>';
  const grid = document.getElementById('projGrid');
  projects.forEach(p => {
    const pct = p.meta?.progress || 0;
    const card = document.createElement('div');
    card.className = 'proj-card';
    card.innerHTML = `<div class="proj-icon">🏗️</div><div class="proj-name">${p.meta?.name||'مشروع'}</div><div class="proj-meta">${p.meta?.clientName||'—'} · إنجاز ${pct}%</div><div class="pbar"><div class="pbar-fill" style="width:0%"></div></div><div class="proj-pct">${pct}%</div><div class="proj-arrow">←</div>`;
    setTimeout(() => { const fill = card.querySelector('.pbar-fill'); if(fill) fill.style.width = pct+'%'; }, 80);
    card.onclick = () => { currentProjectId = p.id; currentProjectData = p; renderProjectUI('engineer'); };
    grid.appendChild(card);
  });
  if(!projects.length) {
    body.innerHTML = '<div style="text-align:center;padding:60px 20px;color:var(--text3);font-size:14px;"><div style="font-size:40px;margin-bottom:12px;">📋</div><div>لا توجد مشاريع متاحة</div></div>';
  }
}

function getEngineerTabOptions(){
  return [
    {v:'overview',l:'🏠 نظرة عامة'}, {v:'finish',l:'🪟 التشطيبات'}, {v:'furn',l:'🛋️ الفرش'},
    {v:'accounts',l:'📊 حسابات'}, {v:'clientaccounts',l:'💳 حساباتي'}, {v:'spaces',l:'📐 مسطحات'},
    {v:'hasrat',l:'🧮 الحصر'}, {v:'gallery',l:'📷 الصور'}, {v:'payments',l:'💰 Client Payments'},
    {v:'crew',l:'👷‍♂️ طاقم العمل'}, {v:'info',l:'📋 بيانات'}, {v:'engineers',l:'👷 المهندسون'}, {v:'setup',l:'🧾 اختيارات التأسيس'}
  ];
}

// ══════════════════════════════════════
// ENGINEERS MANAGEMENT TAB (Admin only)
// ══════════════════════════════════════
async function renderEngineersTab(body) {
  body.innerHTML = '<div class="spinner"></div>';
  const [engSnap, projSnap] = await Promise.all([
    fb.getDocs(fb.collection(fb.db,'engineers')),
    fb.getDocs(fb.collection(fb.db,'projects'))
  ]);
  const engineers = engSnap.docs.map(d => ({id:d.id,...d.data()}));
  const projects = projSnap.docs.map(d => ({id:d.id, name: d.data().meta?.name||'مشروع'}));

  const engRows = engineers.map(eng => {
    const projNames = (eng.allowedProjects||[]).map(pid => {
      const p = projects.find(x => x.id === pid);
      return p ? `<span style="background:rgba(201,168,76,0.1);border:1px solid rgba(201,168,76,0.3);padding:2px 8px;border-radius:20px;font-size:11px;margin:2px;display:inline-block;">${p.name}</span>` : '';
    }).join('');
    const statusColor = eng.active !== false ? '#059669' : '#dc2626';
    const statusLabel = eng.active !== false ? 'نشط' : 'موقوف';
    const salaryVal = Number(eng.salary?.value)||0;
    const unpaidBonus = (eng.bonuses||[]).filter(b=>!b.paid).reduce((s,b)=>s+(Number(b.amount)||0),0);
    const totalDue = salaryVal + unpaidBonus;
    return `
      <tr>
        <td style="font-weight:700;${eng.active===false?'opacity:0.6;':''}">${eng.name||'—'}</td>
        <td style="color:var(--text3);">${eng.username||'—'}</td>
        <td><span style="color:${statusColor};font-weight:700;font-size:12px;">● ${statusLabel}</span></td>
        <td style="text-align:right;">${projNames || '<span style="color:var(--text3);font-size:12px;">لا توجد مواقع</span>'}</td>
        <td style="color:var(--gold);font-weight:900;">${fmt(totalDue)}</td>
        <td style="font-size:11px;color:var(--text3);">${salaryVal?`راتب ${fmt(salaryVal)}`:'—'}${unpaidBonus?`<br>Bonus ${fmt(unpaidBonus)}`:''}</td>
        <td>
          <button class="btn-sm btn-sm-gold" style="font-size:11px;margin-left:4px;margin-bottom:4px;" onclick="payEngineerSalary('${eng.id}')">Pay Salary</button>
          <button class="btn-sm btn-sm-outline" style="font-size:11px;margin-left:4px;margin-bottom:4px;" onclick="openEngineerBonusModal('${eng.id}')">+ Bonus</button>
          <button class="btn-sm btn-sm-outline" style="font-size:11px;margin-left:4px;margin-bottom:4px;" onclick="openEngineerHistoryModal('${eng.id}')">History</button>
          <button class="btn-sm btn-sm-outline" style="font-size:11px;margin-left:4px;" onclick="editEngineer('${eng.id}')">✏️ تعديل</button>
          ${eng.active !== false 
            ? `<button class="btn-sm" style="font-size:11px;background:rgba(220,38,38,0.1);border:1px solid rgba(220,38,38,0.2);color:#dc2626;" onclick="deleteEngineer('${eng.id}','${eng.name||''}')">⏸ إيقاف</button>`
            : `<button class="btn-sm btn-sm-outline" style="font-size:11px;margin-left:4px;color:#059669;border-color:#059669;" onclick="reactivateEngineer('${eng.id}')">▶ تفعيل</button>
               <button class="btn-sm" style="font-size:11px;background:rgba(220,38,38,0.15);border:1px solid rgba(220,38,38,0.3);color:#dc2626;" onclick="hardDeleteEngineer('${eng.id}','${eng.name||''}')">🗑 حذف</button>`
          }
        </td>
      </tr>`;
  }).join('');

  body.innerHTML = `
    <div class="d-card">
      <div class="d-card-title">
        <span>👷 إدارة المهندسين</span>
        <button class="btn-sm btn-sm-gold" onclick="openAddEngineerModal()">+ إضافة مهندس</button>
      </div>
      ${engineers.length ? `
        <div class="d-table-wrap"><table class="d-table">
          <tr><th>الاسم</th><th>اسم المستخدم</th><th>الحالة</th><th>المواقع المتاحة</th><th>المستحق</th><th>تفصيل المستحق</th><th>إجراءات</th></tr>
          ${engRows}
        </table></div>
      ` : `<div style="text-align:center;padding:40px;color:var(--text3);font-size:14px;"><div style="font-size:36px;margin-bottom:12px;">👷</div><div>No engineers found مضافون</div></div>`}
    </div>
  `;
  window._allProjects = projects;
}

function openAddEngineerModal() {
  const projects = window._allProjects || [];
  const projChecks = projects.map(p => `
    <label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer;font-size:13px;">
      <input type="checkbox" class="eng-proj-check" value="${p.id}" style="width:16px;height:16px;accent-color:var(--gold);">
      ${p.name}
    </label>`).join('');

  const modal = document.createElement('div');
  modal.id = 'engModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:520px;">
      <button class="modal-close" onclick="document.getElementById('engModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">👷 إضافة مهندس جديد</div>
      <div class="form-g"><label>الاسم الكامل</label><input id="eng-name" placeholder="م. أحمد محمد"></div>
      <div class="form-g"><label>Username</label><input id="eng-username" placeholder="ahmed.m"></div>
      <div class="form-g"><label>Password</label><input id="eng-password" type="password" placeholder="••••••••"></div>
      <div class="form-g">
        <label>التابات المتاحة للمهندس</label>
        <div style="background:var(--cream2);border-radius:8px;padding:10px 14px;border:1px solid var(--cream3);display:grid;grid-template-columns:1fr 1fr;gap:4px;">
          ${getEngineerTabOptions().map(t=>`
          <label style="display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer;font-size:13px;">
            <input type="checkbox" class="eng-tab-check" value="${t.v}" checked style="width:15px;height:15px;accent-color:var(--gold);">
            ${t.l}
          </label>`).join('')}
        </div>
      </div>
      <div class="form-g">
        <label>المواقع المتاحة</label>
        <div style="background:var(--cream2);border-radius:8px;padding:10px 14px;max-height:160px;overflow-y:auto;border:1px solid var(--cream3);">
          ${projChecks || '<div style="color:var(--text3);font-size:13px;">لا توجد مشاريع</div>'}
        </div>
      </div>
      <div class="form-g">
        <label>💰 الراتب الشهري (ج.م) — Admin only</label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <select id="eng-sal-type" style="padding:8px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;">
            <option value="">— غير محدد —</option>
            <option value="monthly">شهري</option>
            <option value="project">بالمشروع</option>
          </select>
          <input type="number" id="eng-sal-val" placeholder="0" min="0" style="padding:8px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;">
        </div>
        <div style="font-size:11px;color:var(--text3);margin-top:4px;">لا يظهر للعميل أو المهندس</div>
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('engModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="saveNewEngineer()">حفظ ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function saveNewEngineer() {
  const name = document.getElementById('eng-name').value.trim();
  const username = document.getElementById('eng-username').value.trim();
  const password = document.getElementById('eng-password').value.trim();
  if(!name || !username || !password) { toast('أكمل جميع البيانات','error'); return; }
  const checks = document.querySelectorAll('.eng-proj-check:checked');
  const allowedProjects = Array.from(checks).map(c => c.value);
  const tabChecks = document.querySelectorAll('.eng-tab-check:checked');
  const allowedTabs = Array.from(tabChecks).map(c => c.value);
  const salType = document.getElementById('eng-sal-type')?.value || '';
  const salVal  = Number(document.getElementById('eng-sal-val')?.value) || 0;
  const salaryObj = salType ? {type: salType, value: salVal, updatedAt: Date.now()} : {};
  try {
    await fb.addDoc(fb.collection(fb.db,'engineers'), {name, username, password, allowedProjects, allowedTabs, active:true, createdAt:Date.now(), salary: salaryObj});
    document.getElementById('engModal')?.remove();
    toast('✓ تم إضافة المهندس','success');
    renderEngineersTab(document.getElementById('dashBody'));
  } catch(e) { toast('خطأ في الحفظ','error'); console.error(e); }
}

async function editEngineer(id) {
  const snap = await fb.getDoc(fb.doc(fb.db,'engineers',id));
  if(!snap.exists()) return;
  const eng = snap.data();
  const projects = window._allProjects || [];
  const projChecks = projects.map(p => `
    <label style="display:flex;align-items:center;gap:8px;padding:6px 0;cursor:pointer;font-size:13px;">
      <input type="checkbox" class="eng-proj-check" value="${p.id}" ${(eng.allowedProjects||[]).includes(p.id)?'checked':''} style="width:16px;height:16px;accent-color:var(--gold);">
      ${p.name}
    </label>`).join('');

  const modal = document.createElement('div');
  modal.id = 'engModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:520px;">
      <button class="modal-close" onclick="document.getElementById('engModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">✏️ تعديل بيانات المهندس</div>
      <div class="form-g"><label>الاسم الكامل</label><input id="eng-name" value="${eng.name||''}" placeholder="م. أحمد محمد"></div>
      <div class="form-g"><label>Username</label><input id="eng-username" value="${eng.username||''}" placeholder="ahmed.m"></div>
      <div class="form-g"><label>كلمة المرور الجديدة (اتركها فارغة إن لم تريد تغييرها)</label><input id="eng-password" type="password" placeholder="••••••••"></div>
      <div class="form-g">
        <label style="display:flex;align-items:center;gap:8px;">
          <input type="checkbox" id="eng-active" ${eng.active!==false?'checked':''} style="width:16px;height:16px;accent-color:var(--gold);">
          الحساب نشط
        </label>
      </div>
      <div class="form-g">
        <label>التابات المتاحة للمهندس</label>
        <div style="background:var(--cream2);border-radius:8px;padding:10px 14px;border:1px solid var(--cream3);display:grid;grid-template-columns:1fr 1fr;gap:4px;">
          ${getEngineerTabOptions().map(t=>`
          <label style="display:flex;align-items:center;gap:8px;padding:5px 0;cursor:pointer;font-size:13px;">
            <input type="checkbox" class="eng-tab-check" value="${t.v}" ${!(eng.allowedTabs)|| (eng.allowedTabs||[]).includes(t.v)?'checked':''} style="width:15px;height:15px;accent-color:var(--gold);">
            ${t.l}
          </label>`).join('')}
        </div>
      </div>
      <div class="form-g">
        <label>المواقع المتاحة</label>
        <div style="background:var(--cream2);border-radius:8px;padding:10px 14px;max-height:160px;overflow-y:auto;border:1px solid var(--cream3);">
          ${projChecks || '<div style="color:var(--text3);font-size:13px;">لا توجد مشاريع</div>'}
        </div>
      </div>
      <div class="form-g">
        <label>💰 الراتب — Admin only</label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <select id="eng-sal-type" style="padding:8px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;">
            <option value="" ${!(eng.salary?.type)?'selected':''}>— غير محدد —</option>
            <option value="monthly" ${eng.salary?.type==='monthly'?'selected':''}>شهري</option>
            <option value="project" ${eng.salary?.type==='project'?'selected':''}>بالمشروع</option>
          </select>
          <input type="number" id="eng-sal-val" value="${eng.salary?.value||0}" min="0" style="padding:8px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;">
        </div>
        <div style="font-size:11px;color:var(--text3);margin-top:4px;">لا يظهر للعميل أو المهندس</div>
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('engModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="updateEngineer('${id}')">حفظ التعديلات ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function updateEngineer(id) {
  const name = document.getElementById('eng-name').value.trim();
  const username = document.getElementById('eng-username').value.trim();
  const password = document.getElementById('eng-password').value.trim();
  const active = document.getElementById('eng-active').checked;
  const checks = document.querySelectorAll('.eng-proj-check:checked');
  const allowedProjects = Array.from(checks).map(c => c.value);
  const tabChecks = document.querySelectorAll('.eng-tab-check:checked');
  const allowedTabs = Array.from(tabChecks).map(c => c.value);
  const salType = document.getElementById('eng-sal-type')?.value || '';
  const salVal  = Number(document.getElementById('eng-sal-val')?.value) || 0;
  const salaryObj = salType ? {type: salType, value: salVal, updatedAt: Date.now()} : {};
  const update = {name, username, allowedProjects, allowedTabs, active, salary: salaryObj};
  if(password) update.password = password;
  try {
    await fb.updateDoc(fb.doc(fb.db,'engineers',id), update);
    document.getElementById('engModal')?.remove();
    toast('✓ تم تحديث بيانات المهندس','success');
    renderEngineersTab(document.getElementById('dashBody'));
  } catch(e) { toast('خطأ في التحديث','error'); console.error(e); }
}


async function payEngineerSalary(id) {
  const snap = await fb.getDoc(fb.doc(fb.db,'engineers',id));
  if(!snap.exists()) return;
  const eng = snap.data();
  const amount = Number(eng.salary?.value)||0;
  if(!amount) { toast('لا يوجد راتب مسجل لهذا المهندس','error'); return; }
  if(!confirm(`تأكيد دفع راتب ${eng.name||'المهندس'} بقيمة ${fmt(amount)}؟`)) return;
  const history = eng.paymentHistory || [];
  history.push({type:'salary', amount, date:formatDateDMY(new Date()), paidAt:Date.now(), note:'Pay Salary'});
  await fb.updateDoc(fb.doc(fb.db,'engineers',id), {paymentHistory: history});
  toast('✓ تم تسجيل دفع الراتب','success');
  renderEngineersTab(document.getElementById('dashBody'));
}

function openEngineerBonusModal(id) {
  const modal = document.createElement('div');
  modal.id = 'engBonusModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:420px;">
      <button class="modal-close" onclick="document.getElementById('engBonusModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">+ Bonus</div>
      <div class="form-g"><label>قيمة الـ Bonus</label><input type="number" id="bonus-amount" placeholder="0"></div>
      <div class="form-g"><label>التاريخ</label><input id="bonus-date" value="${formatDateDMY(new Date())}" placeholder="dd/mm/yyyy"></div>
      <div class="form-g"><label>ملاحظة / سبب</label><input id="bonus-note" placeholder="اختياري"></div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('engBonusModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="saveEngineerBonus('${id}')">حفظ Bonus ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function saveEngineerBonus(id) {
  const amount = Number(document.getElementById('bonus-amount')?.value)||0;
  const date = document.getElementById('bonus-date')?.value || formatDateDMY(new Date());
  const note = document.getElementById('bonus-note')?.value.trim() || '';
  if(amount<=0) { toast('أدخل قيمة صحيحة','error'); return; }
  const snap = await fb.getDoc(fb.doc(fb.db,'engineers',id));
  if(!snap.exists()) return;
  const eng = snap.data();
  const bonuses = eng.bonuses || [];
  bonuses.push({id:'b'+Date.now(), amount, date, note, paid:false, createdAt:Date.now()});
  await fb.updateDoc(fb.doc(fb.db,'engineers',id), {bonuses});
  document.getElementById('engBonusModal')?.remove();
  toast('✓ تم إضافة Bonus','success');
  renderEngineersTab(document.getElementById('dashBody'));
}

async function payEngineerBonus(id, bonusId) {
  const snap = await fb.getDoc(fb.doc(fb.db,'engineers',id));
  if(!snap.exists()) return;
  const eng = snap.data();
  const bonuses = eng.bonuses || [];
  const bonus = bonuses.find(b=>b.id===bonusId);
  if(!bonus) return;
  if(!confirm(`تأكيد دفع Bonus بقيمة ${fmt(bonus.amount||0)}؟`)) return;
  bonus.paid = true;
  bonus.paidAt = Date.now();
  bonus.paidDate = formatDateDMY(new Date());
  const history = eng.paymentHistory || [];
  history.push({type:'bonus', amount:Number(bonus.amount)||0, date:bonus.paidDate, paidAt:bonus.paidAt, note:bonus.note||'Pay Bonus'});
  await fb.updateDoc(fb.doc(fb.db,'engineers',id), {bonuses, paymentHistory:history});
  toast('✓ تم تسجيل دفع Bonus','success');
  renderEngineersTab(document.getElementById('dashBody'));
}

async function openEngineerHistoryModal(id) {
  const snap = await fb.getDoc(fb.doc(fb.db,'engineers',id));
  if(!snap.exists()) return;
  const eng = snap.data();
  const history = (eng.paymentHistory||[]).slice().sort((a,b)=>(b.paidAt||0)-(a.paidAt||0));
  const unpaidBonuses = (eng.bonuses||[]).filter(b=>!b.paid);
  const histRows = history.map(h=>`
    <tr>
      <td>${h.type==='bonus'?'Bonus':'Salary'}</td>
      <td style="color:var(--gold);font-weight:900;">${fmt(h.amount||0)}</td>
      <td>${h.date||'—'}</td>
      <td style="font-size:11px;color:var(--text3);">${h.note||'—'}</td>
    </tr>`).join('');
  const bonusRows = unpaidBonuses.map(b=>`
    <tr>
      <td>Bonus غير مدفوع</td>
      <td style="color:var(--gold);font-weight:900;">${fmt(b.amount||0)}</td>
      <td>${b.date||'—'}</td>
      <td><button class="btn-sm btn-sm-gold" style="font-size:11px;" onclick="payEngineerBonus('${id}','${b.id}');document.getElementById('engHistModal')?.remove();">Pay Bonus</button></td>
    </tr>`).join('');
  const modal = document.createElement('div');
  modal.id = 'engHistModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:620px;">
      <button class="modal-close" onclick="document.getElementById('engHistModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">History — ${eng.name||''}</div>
      <div class="d-table-wrap"><table class="d-table">
        <tr><th>النوع</th><th>القيمة</th><th>التاريخ</th><th>ملاحظة / إجراء</th></tr>
        ${bonusRows}
        ${histRows || '<tr><td colspan="4" style="color:var(--text3);padding:20px;">لا يوجد History مسجل</td></tr>'}
      </table></div>
    </div>`;
  document.body.appendChild(modal);
}

async function deleteEngineer(id, name) {
  if(!confirm(`إيقاف حساب المهندس "${name}"؟\nسيتم إيقاف الحساب (Soft Delete) مع الحفاظ على جميع بياناته المرتبطة بالمشاريع.`)) return;
  try {
    // Soft Delete: نوقف الحساب بدل الحذف الكامل
    await fb.updateDoc(fb.doc(fb.db,'engineers',id), { active: false, deletedAt: Date.now() });
    toast('✓ تم إيقاف حساب المهندس (Soft Delete)','success');
    renderEngineersTab(document.getElementById('dashBody'));
  } catch(e) { toast('خطأ في الإيقاف','error'); console.error(e); }
}

async function hardDeleteEngineer(id, name) {
  if(!confirm(`حذف المهندس "${name}" نهائياً؟\n⚠️ هذا الإجراء لا يمكن التراجع عنه ولن يحذف بيانات المشاريع.`)) return;
  try {
    await fb.deleteDoc(fb.doc(fb.db,'engineers',id));
    toast('تم الحذف النهائي','success');
    renderEngineersTab(document.getElementById('dashBody'));
  } catch(e) { toast('خطأ في الحذف','error'); console.error(e); }
}

async function reactivateEngineer(id) {
  try {
    await fb.updateDoc(fb.doc(fb.db,'engineers',id), { active: true, deletedAt: null });
    toast('✓ تم تفعيل حساب المهندس','success');
    renderEngineersTab(document.getElementById('dashBody'));
  } catch(e) { toast('خطأ في التفعيل','error'); console.error(e); }
}

// ══════════════════════════════════════
// LOGIN TAB SWITCH (updated for engineer)
// ══════════════════════════════════════
function switchLoginTab(tab) {
  const tabs = document.querySelectorAll('.login-tab');
  tabs.forEach((t,i) => {
    const isActive = (tab==='client'&&i===0)||(tab==='engineer'&&i===1)||(tab==='admin'&&i===2);
    t.classList.toggle('active', isActive);
  });
  document.getElementById('clientLoginForm').style.display = tab==='client'?'block':'none';
  document.getElementById('engineerLoginForm').style.display = tab==='engineer'?'block':'none';
  document.getElementById('adminLoginForm').style.display = tab==='admin'?'block':'none';
  document.getElementById('loginError').style.display = 'none';
}

// ══════════════════════════════════════
// CLIENT REPORT — modal for admin/engineer, direct for client
// ══════════════════════════════════════
function openClientReportWithOptions() {
  // المهندس لا يرى خيار نسبة الإشراف
  if(currentRole === 'engineer') {
    window._showSupervisionInReport = false;
    openReport('client');
    return;
  }
  const modal = document.createElement('div');
  modal.id = 'reportOptModal';
  modal.className = 'modal-overlay open';
  const currentShow = window._showSupervisionInReport || false;
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:380px;">
      <button class="modal-close" onclick="document.getElementById('reportOptModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">📋 تقرير العميل</div>
      <div style="background:var(--cream2);border-radius:12px;padding:16px;margin-bottom:20px;">
        <label style="display:flex;align-items:center;gap:10px;cursor:pointer;font-size:14px;font-weight:600;">
          <input type="checkbox" id="showSupervisionCheck" ${currentShow?'checked':''} style="width:18px;height:18px;accent-color:var(--gold);">
          إظهار نسبة الإشراف والتنفيذ في التقرير
        </label>
        <div style="font-size:11px;color:var(--text3);margin-top:6px;padding-right:28px;">إذا تم التفعيل، سيظهر إجمالي النسبة في ملخص التقرير</div>
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('reportOptModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="applyReportOptions()">فتح التقرير ←</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

function applyReportOptions() {
  window._showSupervisionInReport = document.getElementById('showSupervisionCheck')?.checked || false;
  document.getElementById('reportOptModal')?.remove();
  openReport('client');
}

// ══════════════════════════════════════
// HIDDEN ADMIN TOOLS (BOQ & PRICES EDIT)
// ══════════════════════════════════════
function toggleHiddenAdminTools(btn) {
  const box = document.getElementById('hiddenAdminTools');
  if(!box) return;
  const isOpen = box.classList.contains('open');
  box.classList.toggle('open', !isOpen);
  box.style.display = isOpen ? 'none' : 'flex';
  if(btn) btn.classList.toggle('open', !isOpen);
  // Close on outside click
  if(!isOpen) {
    setTimeout(() => {
      document.addEventListener('click', function closeDropdown(e) {
        if(!box.contains(e.target) && e.target !== btn && !btn?.contains(e.target)) {
          box.classList.remove('open');
          box.style.display = 'none';
          if(btn) btn.classList.remove('open');
          document.removeEventListener('click', closeDropdown);
        }
      });
    }, 10);
  }
}

function openEditBoqModal() {
  document.getElementById('hiddenAdminTools').style.display = 'none';
  // فتح تاب التشطيبات مع وضع edit mode
  switchTab('finish');
  toast('وضع تعديل المقايسة — عدّل البنود مباشرة في الجدول');
}

function openEditPricesModal() {
  document.getElementById('hiddenAdminTools').style.display = 'none';
  openHasratSettingsModal();
}

// Fix goBackToProjects for engineer
const _origGoBack = window.goBackToProjects;
window.goBackToProjects = function() {
  currentProjectId = null; currentProjectData = null;
  document.getElementById('dashTabs').style.display = 'none';
  document.getElementById('backBtnRight').style.display = 'none';
  document.getElementById('backBtnLeft').style.display = 'none';
  if(currentRole === 'admin') showAdminDashboard();
  else if(currentRole === 'engineer') showEngineerDashboard(currentEngineer);
  else doLogout();
};

// ══════════════════════════════════════
// CREW TAB — طاقم العمل
// ══════════════════════════════════════


// ═══════════════════════════════════════════════════
// منطق التكلفة — القاعدة الأساسية:
//
//  costMode = 'hasrat'  (افتراضي — الحصر):
//    • x.cost = خامات فقط (من الحصر)
//    • إجمالي البند = x.cost + مصنعية الطاقم المرتبط
//    • المصنعية تُقرأ من crew.labor وتُعرض منفصلة
//
//  costMode = 'manual'  (يدوي):
//    • x.cost = الإجمالي الكامل (أدخله المستخدم)
//    • إجمالي البند = x.cost فقط
//    • الطاقم يُتجاهل في الحساب — لتسجيل الدفعات فقط
// ═══════════════════════════════════════════════════

function isItemManual(item) {
  return item?.costMode === 'manual';
}

function getLinkedCrewLabor(type, item, index) {
  if(isItemManual(item)) return 0;
  const crew = currentProjectData?.crew || [];
  return crew.reduce((sum,c)=>{
    const sameType = (c.workType || 'finish') === type;
    const matches = String(c.linkedItemId ?? '') === String(index)
      || (item?.id && String(c.linkedItemId ?? '') === String(item.id))
      || (c.linkedItemName && item?.name && c.linkedItemName === item.name);
    return sameType && matches ? sum + laborEff(c) : sum;
  }, 0);
}


/* ── حساب المورد (supplierInvoice / supplier / returns[]) ──
   الفاتورة = supplierInvoice، ولو فاضية أو 0 بتبقى خامات البند. المدفوع للمورد = دفعات نوع material بس
   (من غير مصنعية ولا متفرقات ولا توريد العميل). المتبقي = الفاتورة - المدفوع - المرتجعات، ومش بيقل عن صفر.
   لو المدفوع زاد، بيظهر رصيد عند المورد بدل المتبقي. */
function supplierAccount(item) {
  const own = Number(item?.cost) || 0;
  const inv = Number(item?.supplierInvoice) || 0;
  const invoice = inv > 0 ? inv : own;
  const paid = itemPayments(item).reduce((a,p) => (!p || p.clientSupply || (p.kind && p.kind !== 'material' && p.kind !== 'materials')) ? a : a + (Number(p.amount)||0), 0);
  const returns = (Array.isArray(item?.returns) ? item.returns : []).reduce((a,r) => a + (Number(r?.amount)||0), 0);
  const balance = invoice - paid - returns;
  return { invoice, defaulted: !(inv > 0), paid, returns,
           due: balance > 0 ? balance : 0,
           credit: balance < 0 ? -balance : 0,
           // المرتجع بيتخصم من حساب المورد بس، والعميل ليه رصيد بيه (زي التطبيق)
           clientCredit: item && item.clientSupply ? 0 : returns };
}

/* ── التعاقد مع المقاول على البند — نفس عقد التطبيق (item_contract.dart)
   المتعاقد عليه = مصنعية المقاول المربوط بالبند، ولو مش مربوط أو مصنعيته صفر بناخد بنود
   المصنعية اللي في تفاصيل البند. المدفوع للمقاول = دفعاته من تبويب الطاقم + دفعات البند نوعها
   "labor" (من غير المنسوخ من الطاقم عشان الدفعة ما تتعدّش مرتين). */
function isCrewMirroredPay(p){ return String((p && p.note) || '').trim().indexOf('من الطاقم') === 0; }
function isLaborPay(p){ return String((p && p.kind) || '') === 'labor' || isCrewMirroredPay(p); }
function laborPaidOnItem(item){
  return itemPayments(item).filter(p => p && isLaborPay(p) && !isCrewMirroredPay(p))
    .reduce((a,p) => a + (Number(p.amount) || 0), 0);
}
/* مصنعية سطر التفاصيل (الحصر): نفس قاعدة سطور الطاقم.
   price = مرجع القاهرة، والمعامل بيتطبق وقت القراءة، إلا لو السطر مكتوب بإيد المكتب. */
function laborSubPrice(s){
  if (!s) return null;
  if (s.laborManual === true) return (s.laborOverride === null || s.laborOverride === undefined) ? (Number(s.price) || 0) : (Number(s.laborOverride) || 0);
  if (!laborFactorKnown()) return null;
  return Math.round((Number(s.price) || 0) * projectLaborFactor() * 100) / 100;
}
window.laborSubPrice = laborSubPrice;

/* تعديل سطر مصنعية بإيد المكتب: بيثبت على رقمه ومش بيتبع المحافظة تاني. */
window._detailsUpdateLaborSub = function(i, value){
  const s = (window._detailsSubs || [])[i];
  if (!s) return;
  const n = parseFloat(value);
  s.laborManual = true;
  s.laborOverride = isNaN(n) ? null : n;
};

function laborSubsTotal(item){
  return (Array.isArray(item && item.subDetails) ? item.subDetails : [])
    .filter(s => s && s.subType === 'labor').reduce((a,s) => a + laborSubEff(s), 0);
}
function itemNameOf(x){ return String((x && (x.name || x.item)) || '').trim(); }
function crewIndexForItem(type, item, index){
  const want = type === 'furn' ? 'furn' : 'finish';
  const crew = (currentProjectData && currentProjectData.crew) || [];
  for(let i = 0; i < crew.length; i++){
    const c = crew[i] || {};
    const has = (c.workType || 'finish') === 'furn' ? 'furn' : 'finish';
    if(has !== want) continue;
    const id = String(c.linkedItemId ?? '').trim();
    if(id !== ''){ if(Number(id) === Number(index)) return i; continue; }
    const nm = String(c.linkedItemName ?? '').trim();
    if(nm !== '' && nm === itemNameOf(item)) return i;
  }
  return -1;
}
function itemContract(type, item, index){
  const ci = crewIndexForItem(type, item, index);
  const onItem = laborPaidOnItem(item);
  if(ci >= 0){
    const c = ((currentProjectData && currentProjectData.crew) || [])[ci] || {};
    const labor = laborEff(c);
    const agreed = labor > 0 ? labor : laborSubsTotal(item);
    const own = (Array.isArray(c.payments) ? c.payments : []).reduce((a,p) => a + (Number(p && p.amount) || 0), 0);
    const paid = own + onItem;
    return { agreed, own, onItem, paid, remaining: agreed - paid, linkedCrew: true, contractor: String(c.contractorName || '').trim() };
  }
  const agreed = laborSubsTotal(item);
  return { agreed, own: 0, onItem, paid: onItem, remaining: agreed - onItem, linkedCrew: false, contractor: '' };
}
function crewLinkedItem(c, raw){
  raw = raw || currentProjectData;
  const type = ((c && c.workType) || 'finish') === 'furn' ? 'furn' : 'finish';
  const arr = Array.isArray(raw && raw[type]) ? raw[type] : [];
  const id = String((c && c.linkedItemId) ?? '').trim();
  if(id !== '' && arr[Number(id)]) return arr[Number(id)];
  const nm = String((c && c.linkedItemName) ?? '').trim();
  if(nm) return arr.find(x => itemNameOf(x) === nm) || null;
  return null;
}
function crewContract(c, raw){
  const own = (Array.isArray(c && c.payments) ? c.payments : []).reduce((a,p) => a + (Number(p && p.amount) || 0), 0);
  const li = crewLinkedItem(c, raw);
  const onItem = li ? laborPaidOnItem(li) : 0;
  const agreed = laborEff(c);
  return { agreed, own, onItem, paid: own + onItem, remaining: agreed - (own + onItem) };
}
/* مرتجع على بند: بيتخصم من حساب المورد بس، وبيتضاف لحساب العميل (زي التطبيق).
   البند اللي العميل مورّده بالكامل مش داخل. */
function clientReturnsCredit(p){
  let out = 0;
  ['finish','furn'].forEach(k => {
    (Array.isArray(p && p[k]) ? p[k] : []).forEach(x => {
      if(!x || x.clientSupply) return;
      out += (Array.isArray(x.returns) ? x.returns : []).reduce((a,r) => a + (Number(r && r.amount) || 0), 0);
    });
  });
  return out;
}
/* النسبة (قراره 9 ديسمبر 10:51م): «من الدفعات» = النسبة كاملة على البنود المنفذة، وبتتخصم من
   رصيد العميل مرة واحدة، فمفيش متبقي عليها. «منفصلة» = هو اللي بيسجل القيمة والتاريخ، ومفيش خصم.
   اللي مش محدد بيتعامل «منفصلة» عشان أرقام المشاريع القديمة ما تتغيرش. */
function supFromPayments(p){ return String((p && p.meta && p.meta.supMode) || '') === 'payments'; }
function supCollectedOf(p, current){ return supFromPayments(p) ? (Number(current)||0) : (Number(p && p.meta && p.meta.supCollected)||0); }
function supRemainingOf(p, current){ return supFromPayments(p) ? 0 : Math.max((Number(current)||0) - supCollectedOf(p, current), 0); }
function supBalanceDeduction(p, current){ return supFromPayments(p) ? (Number(current)||0) : 0; }
function contractBoxHtml(type, item, index){
  const ct = itemContract(type, item, index);
  if(!ct.agreed && !ct.paid) return '';
  const rem = ct.agreed - ct.paid;
  const over = rem < 0 ? -rem : 0;
  const cell = (label, val, color) => `<div><div style="font-size:10px;color:var(--text3);">${label}</div><div style="font-size:13px;font-weight:900;color:${color};">${fmt(val)}</div></div>`;
  const src = ct.contractor ? ' — ' + ct.contractor : (ct.linkedCrew ? '' : ' (من بنود المصنعية)');
  return `<div style="background:var(--cream2);border-radius:8px;padding:8px 10px;margin-bottom:10px;">
    <div style="font-size:10px;color:var(--text3);margin-bottom:6px;">🔨 التعاقد مع المقاول${src}</div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;text-align:center;">
      ${cell('إجمالي المصنعية المتعاقد عليها', ct.agreed, 'var(--text)')}
      ${cell('المدفوع للمقاول', ct.paid, '#059669')}
      ${cell('المتبقي من التعاقد', over ? 0 : Math.max(rem, 0), rem > 0 ? '#dc2626' : '#059669')}
    </div>
    ${over ? `<div style="margin-top:5px;text-align:center;font-size:11px;font-weight:800;color:#059669;">دفعت زيادة عن التعاقد ${fmt(over)}</div>` : ''}
    ${ct.onItem && ct.own ? `<div style="margin-top:4px;text-align:center;font-size:10px;color:var(--text3);">من المدفوع ${fmt(ct.onItem)} متسجلين على البند نفسه</div>` : ''}
  </div>`;
}
window.setSupplierField = async (type, id, field, raw) => {
  const item = (currentProjectData[type]||[]).find(x => x.id === id); if(!item) return;
  if(field === 'supplier') { const v = String(raw||'').trim(); if(v) item.supplier = v; else delete item.supplier; }
  else { const n = Number(raw); if(n > 0) item.supplierInvoice = n; else delete item.supplierInvoice; }
  await saveCurrentProject();
  renderItemsTab(document.getElementById('dashBody'), type);
};
window.addSupplierReturn = async (type, id) => {
  const item = (currentProjectData[type]||[]).find(x => x.id === id); if(!item) return;
  const amount = Number(document.getElementById('retamt-'+id)?.value);
  if(!(amount > 0)) { toast('اكتب مبلغ المرتجع','error'); return; }
  if(!Array.isArray(item.returns)) item.returns = [];
  item.returns.push({id:_payId(), amount, date:_todayISO(), note:String(document.getElementById('retnote-'+id)?.value||'').trim()});
  await saveCurrentProject();
  renderItemsTab(document.getElementById('dashBody'), type);
  toast('✓ تم تسجيل مرتجع ' + fmt(amount), 'success');
};
window.delSupplierReturn = async (type, id, rid) => {
  const item = (currentProjectData[type]||[]).find(x => x.id === id); if(!item || !Array.isArray(item.returns)) return;
  item.returns = item.returns.filter(r => r.id !== rid);
  if(!item.returns.length) delete item.returns;
  await saveCurrentProject();
  renderItemsTab(document.getElementById('dashBody'), type);
};
function supplierBoxHtml(type, x) {
  const a = supplierAccount(x);
  const inp = 'width:100%;font-size:12px;padding:4px 6px;min-width:0;';
  const rets = (Array.isArray(x.returns) ? x.returns : []).map(r => `<div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--text2);margin-top:3px;"><span>↩ ${fmt(r.amount)}${r.note ? ' · ' + String(r.note).replace(/</g,'&lt;') : ''}</span><button onclick="delSupplierReturn('${type}','${x.id}','${r.id}')" style="border:0;background:none;color:#dc2626;cursor:pointer;font-size:12px;">✕</button></div>`).join('');
  return `<div style="background:var(--cream2);border-radius:8px;padding:8px 10px;margin-bottom:10px;">
    <div style="font-size:10px;color:var(--text3);margin-bottom:6px;">🏭 حساب المورد</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
      <input type="text" value="${String(x.supplier||'').replace(/"/g,'&quot;')}" placeholder="اسم المورد" onchange="setSupplierField('${type}','${x.id}','supplier',this.value)" style="${inp}">
      <input type="number" min="0" value="${Number(x.supplierInvoice)>0 ? x.supplierInvoice : ''}" placeholder="الفاتورة (${fmt(a.invoice)})" onchange="setSupplierField('${type}','${x.id}','invoice',this.value)" style="${inp}">
    </div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px;text-align:center;">
      <div><div style="font-size:10px;color:var(--text3);">الفاتورة</div><div style="font-size:13px;font-weight:900;">${fmt(a.invoice)}</div></div>
      <div><div style="font-size:10px;color:var(--text3);">المدفوع (خامات)</div><div style="font-size:13px;font-weight:900;color:#059669;">${fmt(a.paid)}</div></div>
      <div><div style="font-size:10px;color:var(--text3);">المرتجعات</div><div style="font-size:13px;font-weight:900;">${fmt(a.returns)}</div></div>
    </div>
    <div style="margin-top:6px;text-align:center;font-size:12px;font-weight:900;color:${a.credit>0?'#059669':(a.due>0?'#dc2626':'#059669')};">${a.credit>0 ? 'رصيد عند المورد ' + fmt(a.credit) : (a.due>0 ? 'المتبقي للمورد ' + fmt(a.due) : '✓ مسدد')}</div>
    ${a.clientCredit > 0 ? `<div style="margin-top:2px;text-align:center;font-size:11px;font-weight:800;color:#b45309;">🤝 مرتجع للعميل ${fmt(a.clientCredit)}</div>` : ''}
    ${rets}
    <div style="display:flex;gap:4px;margin-top:6px;">
      <input type="number" min="0" id="retamt-${x.id}" placeholder="مرتجع" style="${inp}">
      <input type="text" id="retnote-${x.id}" placeholder="بيان" style="${inp}">
      <button onclick="addSupplierReturn('${type}','${x.id}')" style="font-size:11px;padding:4px 9px;border-radius:6px;cursor:pointer;font-family:Cairo;font-weight:700;white-space:nowrap;background:#fff;color:var(--text2);border:1px solid var(--cream3);">+ مرتجع</button>
    </div>
  </div>`;
}

/* توريد العميل: مجموع دفعات البند المعلّمة توريد عميل (payments[].clientSupply)، قيمة بتتضاف لإجمالي البند وللمنفذ وللنسبة، مش بتتخصم من رصيد العميل،
   ومش مستحقة لأي مورد. لو البند متعلّم توريد عميل كامل، القيمة الإضافية بتتجاهل. */
function clientSupplyEntries(item) {
  return Array.isArray(item?.payments) ? item.payments.filter(p => p && p.clientSupply) : [];
}
function getClientSupplyValue(item) {
  if(!item || item.clientSupply) return 0;
  const fromEntries = clientSupplyEntries(item).reduce((a,p) => a + Math.max(0, Number(p.amount)||0), 0);
  // قيمة قديمة (clientSupplyValue) لسه بتتقرا عشان مفيش رقم يتحرك
  return fromEntries + Math.max(0, Number(item.clientSupplyValue) || 0);
}
/* إجمالي البند = الخامات + المصنعية + توريد العميل */
function getItemLineTotal(type, item, index) {
  return getItemTotalCost(type, item, index) + getClientSupplyValue(item);
}
function getItemTotalCost(type, item, index) {
  if(isItemManual(item)) return Number(item?.cost)||0;
  return (Number(item?.cost)||0) + getLinkedCrewLabor(type, item, index);
}

function getItemCostBreakdown(type, item, index) {
  const manual = isItemManual(item);
  const materials = Number(item?.cost)||0;
  const labor = manual ? 0 : getLinkedCrewLabor(type, item, index);
  const total = manual ? materials : materials + labor;
  const supply = getClientSupplyValue(item);
  return { materials, labor, total, manual, supply, lineTotal: total + supply };
}

function getCrewLinkedWorkItem(crewMember) {
  if(!crewMember || !currentProjectData) return null;
  const type = crewMember.workType || 'finish';
  const arr = type === 'furn' ? (currentProjectData.furn || []) : (currentProjectData.finish || []);
  let linked = null;
  if(crewMember.linkedItemId !== undefined && crewMember.linkedItemId !== null && crewMember.linkedItemId !== '') {
    linked = arr[Number(crewMember.linkedItemId)] || null;
  }
  if(!linked && crewMember.linkedItemName) {
    linked = arr.find(x => (x.name || x.item || '') === crewMember.linkedItemName) || null;
  }
  return linked;
}

function applyCrewPaymentToLinkedItem(crewMember, amountDelta) {
  const linkedItem = getCrewLinkedWorkItem(crewMember);
  if(!linkedItem) return false;
  const delta = Number(amountDelta) || 0;
  if(!delta) return true;
  // دفعة الطاقم تتسجل سطر في سجل دفعات البند، عشان الإجمالي يفضل مجموع السطور
  _payAdjust(linkedItem, delta, delta > 0 ? ('من الطاقم' + (crewMember?.name ? ': ' + crewMember.name : '')) : '');
  return true;
}

function getWorkItemOptions(type='finish', selected='') {
  const arr = type === 'furn' ? (currentProjectData?.furn || []) : (currentProjectData?.finish || []);
  if(!arr.length) return '<option value="">— لا توجد بنود —</option>';
  return arr.map((x,i)=>{
    const label = x.name || x.item || `بند ${i+1}`;
    const val = String(i);
    return `<option value="${val}" ${String(selected)===val?'selected':''}>${label}</option>`;
  }).join('');
}
function refreshCrewLinkedItems() {
  const type = document.getElementById('crew-work-type')?.value || 'finish';
  const sel = document.getElementById('crew-linked-item');
  if(sel) sel.innerHTML = getWorkItemOptions(type, sel.dataset.selected || '');
  if(sel) sel.dataset.selected = '';
}
function getCrewLinkedItemData() {
  const workType = document.getElementById('crew-work-type')?.value || 'finish';
  const linkedItemId = document.getElementById('crew-linked-item')?.value || '';
  const arr = workType === 'furn' ? (currentProjectData?.furn || []) : (currentProjectData?.finish || []);
  const linkedItem = arr[Number(linkedItemId)] || null;
  return {
    workType,
    linkedItemId,
    linkedItemName: linkedItem ? (linkedItem.name || linkedItem.item || '') : ''
  };
}

function renderCrewTab(body) {
  const isAdmin = currentRole === 'admin';
  const isEngineer = currentRole === 'engineer';
  const crew = currentProjectData.crew || [];
  const pendingCrewRequests = currentProjectData.pendingCrewRequests || [];
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString('ar-EG-u-nu-latn') : '—';

  const rows = crew.map((c, i) => {
    const ctr = crewContract(c);
    const totalPaid = ctr.paid;
    const remaining = ctr.remaining;
    const payRows = (c.payments||[]).map((p,pi) => `
      <div style="display:flex;align-items:center;gap:8px;font-size:12px;padding:4px 0;border-bottom:1px solid var(--cream3);">
        <span style="color:var(--text3);min-width:80px;">${p.date||'—'}</span>
        <span style="color:#059669;font-weight:700;flex:1;">${fmt(p.amount)}</span>
        <span style="color:var(--text2);font-size:11px;">${p.note||''}</span>
        ${isAdmin ? `<button onclick="deleteCrewPayment(${i},${pi})" style="background:none;border:none;cursor:pointer;color:#dc2626;font-size:12px;padding:0 4px;">✕</button>` : ''}
      </div>`).join('');
    return `
      <div class="d-card" style="margin-bottom:12px;border-color:rgba(201,168,76,0.2);">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
          <div>
            <div style="font-size:16px;font-weight:900;color:var(--text);">${c.contractorName||'—'}</div>
            <div style="font-size:12px;color:var(--gold);font-weight:700;margin-top:4px;">${c.item||'—'}</div>
            ${c.workType ? `<div style="font-size:11px;color:var(--text3);margin-top:3px;">مرتبط بـ: ${c.workType==='furn'?'فرش':'تشطيبات'}${c.linkedItemName ? ' — '+c.linkedItemName : ''}</div>` : ''}
          </div>
          ${isAdmin ? `<div style="display:flex;gap:6px;">
            <button class="btn-sm btn-sm-outline" style="font-size:11px;" onclick="editCrewMember(${i})">✏️ تعديل</button>
            <button class="btn-sm" style="font-size:11px;background:rgba(220,38,38,0.1);border:1px solid rgba(220,38,38,0.2);color:#dc2626;" onclick="deleteCrewMember(${i})">🗑</button>
          </div>` : ''}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:14px;">
          <div style="background:var(--cream2);border-radius:8px;padding:10px;text-align:center;">
            <div style="font-size:11px;color:var(--text3);margin-bottom:4px;">تاريخ التعاقد</div>
            <div style="font-size:13px;font-weight:700;">${fmtDate(c.contractDate)}</div>
          </div>
          <div style="background:var(--cream2);border-radius:8px;padding:10px;text-align:center;">
            <div style="font-size:11px;color:var(--text3);margin-bottom:4px;">تاريخ التسليم</div>
            <div style="font-size:13px;font-weight:700;">${fmtDate(c.deliveryDate)}</div>
          </div>
          <div style="background:rgba(201,168,76,0.08);border-radius:8px;padding:10px;text-align:center;border:1px solid rgba(201,168,76,0.2);">
            <div style="font-size:11px;color:var(--text3);margin-bottom:2px;">🔨 مصنعية البند</div>
            ${c.linkedItemName ? `<div style="font-size:9px;color:var(--gold);margin-bottom:4px;font-weight:700;">${c.linkedItemName}</div>` : ''}
            <div style="font-size:14px;font-weight:900;color:var(--gold);">${laborOf(c)===null ? laborPromptHtml() : fmt(laborOf(c))}</div>
            ${laborOf(c)===null ? '' : ((Number(c.labor)||0) && Math.abs(laborOf(c)-(Number(c.labor)||0))>0.004 ? `<div style="font-size:9px;color:var(--text3);margin-top:2px;">من ${fmt(Number(c.labor)||0)} × ${Math.round(projectLaborFactor()*100)}٪</div>` : (c.laborManual ? `<div style="font-size:9px;color:var(--text3);margin-top:2px;">✍️ رقم مكتوب بإيدك</div>` : ''))}
          </div>
          <div style="background:rgba(5,150,105,0.08);border-radius:8px;padding:10px;text-align:center;border:1px solid rgba(5,150,105,0.2);">
            <div style="font-size:11px;color:var(--text3);margin-bottom:4px;">إجمالي المدفوع</div>
            <div style="font-size:14px;font-weight:900;color:#059669;">${fmt(totalPaid)}</div>
            ${ctr.onItem ? `<div style="font-size:9px;color:var(--text3);margin-top:2px;">منها ${fmt(ctr.onItem)} على البند</div>` : ''}
          </div>
          <div style="background:${remaining>0?'rgba(220,38,38,0.08)':'rgba(5,150,105,0.08)'};border-radius:8px;padding:10px;text-align:center;border:1px solid ${remaining>0?'rgba(220,38,38,0.2)':'rgba(5,150,105,0.2)'};">
            <div style="font-size:11px;color:var(--text3);margin-bottom:4px;">المتبقي</div>
            <div style="font-size:14px;font-weight:900;color:${remaining>0?'#dc2626':'#059669'};">${laborFactorKnown() ? fmt(remaining) : laborPromptHtml()}</div>
          </div>
        </div>
        <!-- سجل الدفعات -->
        <div style="background:var(--cream2);border-radius:8px;padding:10px 14px;">
          <div style="font-size:12px;font-weight:700;color:var(--gold);margin-bottom:8px;">سجل الدفعات</div>
          ${payRows || '<div style="font-size:12px;color:var(--text3);padding:4px 0;">لا توجد دفعات بعد</div>'}
          ${isAdmin ? `<!-- إضافة دفعة — Admin only -->
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;align-items:flex-end;">
            <div style="flex:0 0 120px;">
              <div style="font-size:10px;color:var(--text3);margin-bottom:4px;">المبلغ</div>
              <input type="number" id="crew-pay-amt-${i}" placeholder="0" style="width:100%;padding:6px 8px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;">
            </div>
            <div style="flex:0 0 130px;">
              <div style="font-size:10px;color:var(--text3);margin-bottom:4px;">التاريخ</div>
              <input type="date" id="crew-pay-date-${i}" value="${new Date().toISOString().split('T')[0]}" style="width:100%;padding:6px 8px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;">
            </div>
            <div style="flex:1;min-width:100px;">
              <div style="font-size:10px;color:var(--text3);margin-bottom:4px;">ملاحظة</div>
              <input type="text" id="crew-pay-note-${i}" placeholder="مقدم / دفعة ..." style="width:100%;padding:6px 8px;border:1px solid var(--cream3);border-radius:6px;font-family:Cairo;font-size:12px;">
            </div>
            <button onclick="addCrewPayment(${i})" style="background:linear-gradient(135deg,var(--gold),var(--gold-dk));color:#fff;border:none;border-radius:6px;padding:7px 16px;font-family:Cairo;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;">تسجيل ✓</button>
          </div>` : ''}
        </div>
      </div>`;
  }).join('');

  body.innerHTML = `
    ${isAdmin && pendingCrewRequests.length ? `
    <div class="d-card" style="border-color:rgba(220,38,38,0.3);background:rgba(220,38,38,0.04);">
      <div class="d-card-title" style="color:#dc2626;">🔔 طلبات تعديل الطاقم من المهندس</div>
      ${pendingCrewRequests.map((req,ri) => `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:var(--cream2);border-radius:8px;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
          <div>
            <div style="font-size:13px;font-weight:700;">${req.action === 'add' ? '➕ إضافة' : '🗑️ حذف'}: <span style="color:var(--gold);">${req.contractorName||req.item||'مقاول'}</span></div>
            <div style="font-size:11px;color:var(--text3);">${req.note||''} — ${req.requestedBy||'Engineer'} — ${req.requestedAt ? new Date(req.requestedAt).toLocaleDateString('ar-EG-u-nu-latn') : ''}</div>
          </div>
          <div style="display:flex;gap:6px;">
            <button onclick="approveCrewRequest(${ri})" style="background:#059669;color:#fff;border:none;border-radius:6px;padding:6px 14px;font-family:Cairo;font-size:12px;font-weight:700;cursor:pointer;">✓ موافقة</button>
            <button onclick="rejectCrewRequest(${ri})" style="background:rgba(220,38,38,0.1);color:#dc2626;border:1px solid rgba(220,38,38,0.3);border-radius:6px;padding:6px 12px;font-family:Cairo;font-size:12px;font-weight:700;cursor:pointer;">✕ رفض</button>
          </div>
        </div>`).join('')}
    </div>` : ''}
    <div class="d-card">
      <div class="d-card-title">
        <span>👷‍♂️ طاقم العمل والمقاولين</span>
        ${isAdmin ? `<button class="btn-sm btn-sm-gold" onclick="openAddCrewModal()">+ إضافة مقاول</button>` : ''}
        ${isEngineer ? `<button class="btn-sm btn-sm-outline" onclick="openCrewRequestModal()" style="font-size:12px;">📨 طلب تعديل الطاقم</button>` : ''}
      </div>
      ${isAdmin ? `<div style="background:rgba(201,168,76,0.07);border:1px solid rgba(201,168,76,0.2);border-radius:8px;padding:10px 14px;margin-top:10px;font-size:12px;color:var(--text2);line-height:1.7;">
        <strong style="color:var(--gold);">💡 كيف يعمل الربط؟</strong><br>
        لما تربط مقاول بـ <strong>بند تشطيبات</strong>، مصنعيته (labor) بتتضاف على تكلفة البند تلقائياً في كل الحسابات.<br>
        <span style="color:#dc2626;font-weight:700;">⚠️ تجنب الازدواج:</span> لو تكلفة البند المُدخلة بتشمل المصنعية بالفعل → اجعل <strong>مصنعية المقاول هنا = 0</strong>، وسجل دفعاته فقط.
        <br>أو: اجعل تكلفة البند = الخامات فقط، والمصنعية تُدخل هنا في الطاقم.
      </div>` : ''}
    </div>
    ${rows || `<div class="d-card" style="text-align:center;padding:40px;color:var(--text3);font-size:14px;"><div style="font-size:36px;margin-bottom:12px;">👷‍♂️</div><div>لم يتم إضافة مقاولين بعد</div></div>`}
  `;
}

function openAddCrewModal(editIdx = null) {
  const c = editIdx !== null ? (currentProjectData.crew||[])[editIdx] : {};
  const isEdit = editIdx !== null;
  const modal = document.createElement('div');
  modal.id = 'crewModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:460px;">
      <button class="modal-close" onclick="document.getElementById('crewModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">${isEdit?'✏️ تعديل بيانات المقاول':'👷‍♂️ إضافة مقاول جديد'}</div>
      <div class="form-g"><label>اسم المقاول</label><input id="crew-name" value="${c.contractorName||''}" placeholder="أبو أحمد النقاش"></div>
      <div class="form-g"><label>البند / التخصص</label><input id="crew-item" value="${c.item||''}" placeholder="نقاشة / سيراميك / كهرباء ..."></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div class="form-g">
          <label>نوع البند المرتبط</label>
          <select id="crew-work-type" onchange="refreshCrewLinkedItems()" style="padding:9px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;width:100%;">
            <option value="finish" ${(c.workType||'finish')==='finish'?'selected':''}>تشطيبات</option>
            <option value="furn" ${c.workType==='furn'?'selected':''}>فرش</option>
          </select>
        </div>
        <div class="form-g">
          <label>البند داخل المشروع</label>
          <select id="crew-linked-item" data-selected="${c.linkedItemId??''}" style="padding:9px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:13px;width:100%;">
            ${getWorkItemOptions(c.workType||'finish', c.linkedItemId??'')}
          </select>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div class="form-g"><label>تاريخ التعاقد</label><input type="date" id="crew-contract" value="${c.contractDate||''}"></div>
        <div class="form-g"><label>تاريخ التسليم</label><input type="date" id="crew-delivery" value="${c.deliveryDate||''}"></div>
      </div>
      <div class="form-g" style="background:rgba(201,168,76,0.06);border:1px solid rgba(201,168,76,0.2);border-radius:8px;padding:12px 14px;margin-top:4px;">
        <label style="color:var(--gold);font-weight:900;">🔨 مصنعية المقاول على هذا البند (جنيه)</label>
        <input type="number" id="crew-labor" value="${laborOf(c)===null ? '' : ((Math.round(laborOf(c)*100)/100)||'')}" placeholder="${laborOf(c)===null ? LABOR_LOCATION_PROMPT : '0'}" style="margin-top:6px;">
        ${laborOf(c)===null ? `<div style="font-size:11px;color:#b45309;font-weight:700;margin-top:4px;">${LABOR_LOCATION_PROMPT} — سعر المصنعية بيتحسب بعد ما تحدد المحافظة من بيانات المشروع.</div>` : ''}
        <div style="font-size:11px;color:var(--text3);margin-top:6px;line-height:1.6;">
          ${(Number(c.labor)||0) ? `مرجع القاهرة: <strong>${fmt(Number(c.labor)||0)}</strong> · معامل المشروع: <strong>${Math.round(projectLaborFactor()*100)}٪</strong>${c.laborManual?' · الرقم المكتوب بإيدك مش بيتغير مع المحافظة':''}<br>` : ''}
          هذا المبلغ يُضاف تلقائياً لإجمالي البند المرتبط في تاب التشطيبات.<br>
          البند = <strong style="color:#059669;">خامات</strong> + <strong style="color:var(--gold);">مصنعية الطاقم</strong> = الإجمالي (بدون ازدواج)
        </div>
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('crewModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="${isEdit?`saveEditCrew(${editIdx})`:'saveNewCrew()'}">حفظ ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

window.editCrewMember = (i) => openAddCrewModal(i);

async function saveNewCrew() {
  const name = document.getElementById('crew-name').value.trim();
  const item = document.getElementById('crew-item').value.trim();
  const contractDate = document.getElementById('crew-contract').value;
  const deliveryDate = document.getElementById('crew-delivery').value;
  const labor = Number(document.getElementById('crew-labor').value)||0;
  const linked = getCrewLinkedItemData();
  if(!name) { toast('أدخل اسم المقاول','error'); return; }
  if(!currentProjectData.crew) currentProjectData.crew = [];
  currentProjectData.crew.push({contractorName:name, item, contractDate, deliveryDate, labor, laborManual:true, laborOverride:labor, ...linked, payments:[], createdAt:Date.now()});
  await saveCurrentProject();
  document.getElementById('crewModal')?.remove();
  toast('✓ تم إضافة المقاول','success');
  renderCrewTab(document.getElementById('dashBody'));
}

async function saveEditCrew(i) {
  const name = document.getElementById('crew-name').value.trim();
  const item = document.getElementById('crew-item').value.trim();
  const contractDate = document.getElementById('crew-contract').value;
  const deliveryDate = document.getElementById('crew-delivery').value;
  const laborTyped = Number(document.getElementById('crew-labor').value)||0;
  const linked = getCrewLinkedItemData();
  if(!name) { toast('أدخل اسم المقاول','error'); return; }
  const c = (currentProjectData.crew||[])[i];
  if(c) {
    const oldWorkType = c.workType || 'finish';
    const oldLinkedItemId = c.linkedItemId ?? '';
    const oldLinkedItemName = c.linkedItemName || '';
    const paidTotalForCrew = (c.payments||[]).reduce((s,p)=>s+(Number(p.amount)||0),0);
    const linkChanged = String(oldWorkType) !== String(linked.workType) || String(oldLinkedItemId) !== String(linked.linkedItemId) || String(oldLinkedItemName) !== String(linked.linkedItemName || '');
    if(linkChanged && paidTotalForCrew) applyCrewPaymentToLinkedItem(c, -paidTotalForCrew);
    /* مرجع القاهرة (c.labor) بيفضل زي ما هو. لو الرقم اللي اتكتب مختلف عن المقترح،
       السطر ده بيتثبت على رقم المكتب ومش بيتبع المحافظة تاني. */
    const suggestedNow = Math.round((Number(c.labor)||0) * projectLaborFactor() * 100)/100;
    if (Math.abs(laborTyped - suggestedNow) < 0.005) { c.laborManual = false; c.laborOverride = null; }
    else { c.laborManual = true; c.laborOverride = laborTyped; }
    c.contractorName=name; c.item=item; c.contractDate=contractDate; c.deliveryDate=deliveryDate; c.workType=linked.workType; c.linkedItemId=linked.linkedItemId; c.linkedItemName=linked.linkedItemName;
    if(linkChanged && paidTotalForCrew) applyCrewPaymentToLinkedItem(c, paidTotalForCrew);
  }
  await saveCurrentProject();
  document.getElementById('crewModal')?.remove();
  toast('✓ تم التعديل','success');
  renderCrewTab(document.getElementById('dashBody'));
}

// ══════════════════════════════════════
// SUPERVISION RATES MODAL — نسب المكتب لكل مشروع
// ══════════════════════════════════════
function openSupRatesModal() {
  if(!currentProjectId || !currentProjectData) { toast('افتح مشروعاً أولاً','error'); return; }
  const m = currentProjectData.meta || {};
  const fsr = Math.round((parseFloat(m.finishSupRate??0.20))*100);
  const nsr = Math.round((parseFloat(m.furnSupRate??0.10))*100);
  const modal = document.createElement('div');
  modal.id = 'supRatesModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:400px;">
      <button class="modal-close" onclick="document.getElementById('supRatesModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">📐 نسب المكتب للمشروع</div>
      <div style="font-size:12px;color:var(--text2);margin-bottom:16px;">هذه النسب مستقلة لكل مشروع ولا تؤثر على المشاريع الأخرى.</div>
      <div class="form-g"><label>نسبة المكتب للتشطيبات %</label><input type="number" id="sup-fsr" value="${fsr}" min="0" max="100" style="padding:9px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:14px;width:100%;"></div>
      <div class="form-g"><label>نسبة المكتب للفرش %</label><input type="number" id="sup-nsr" value="${nsr}" min="0" max="100" style="padding:9px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:14px;width:100%;"></div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('supRatesModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="saveSupRates()">حفظ ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function saveSupRates() {
  const fsr = (parseFloat(document.getElementById('sup-fsr').value)||0)/100;
  const nsr = (parseFloat(document.getElementById('sup-nsr').value)||0)/100;
  if(!currentProjectData.meta) currentProjectData.meta = {};
  currentProjectData.meta.finishSupRate = fsr;
  currentProjectData.meta.furnSupRate = nsr;
  await saveCurrentProject();
  document.getElementById('supRatesModal')?.remove();
  toast('✓ تم حفظ نسب المكتب','success');
  if(currentTab === 'info') renderInfoTab(document.getElementById('dashBody'));
  if(currentTab === 'accounts') renderAccountsTab(document.getElementById('dashBody'));
}

window.openSupRatesModal = openSupRatesModal;

window.deleteCrewMember = async (i) => {
  if(!confirm('حذف هذا المقاول؟')) return;
  (currentProjectData.crew||[]).splice(i,1);
  await saveCurrentProject();
  toast('تم الحذف');
  renderCrewTab(document.getElementById('dashBody'));
};

window.addCrewPayment = async (i) => {
  const amount = Number(document.getElementById(`crew-pay-amt-${i}`).value)||0;
  const date = document.getElementById(`crew-pay-date-${i}`).value;
  const note = document.getElementById(`crew-pay-note-${i}`).value.trim();
  if(!amount||amount<=0) { toast('أدخل مبلغ صحيح','error'); return; }
  const c = (currentProjectData.crew||[])[i];
  if(!c) return;
  // نفس حماية التطبيق: دفعة تعدّي التعاقد بتتأكد قبل ما تتسجل
  const ctrNow = crewContract(c);
  if(ctrNow.agreed > 0 && ctrNow.paid + amount > ctrNow.agreed){
    const overAmt = ctrNow.paid + amount - ctrNow.agreed;
    const ok = confirm('الدفعة أكبر من التعاقد.\n\nالمدفوع للمقاول بعد الدفعة دي ' + fmt(ctrNow.paid + amount)
      + '، والتعاقد ' + fmt(ctrNow.agreed) + ' — زيادة ' + fmt(overAmt) + '.\n\nتسجلها زي ما هي؟');
    if(!ok) return;
  }
  if(!c.payments) c.payments = [];
  const dateObj = new Date(date);
  const displayDate = dateObj.toLocaleDateString('ar-EG-u-nu-latn',{year:'numeric',month:'long',day:'numeric'});
  c.payments.push({amount, date:displayDate, rawDate:date, note, addedAt:Date.now(), syncedToLinkedItem:true});
  c.payments.sort((a,b)=>new Date(b.rawDate||0)-new Date(a.rawDate||0));
  const linkedUpdated = applyCrewPaymentToLinkedItem(c, amount);
  await saveCurrentProject();
  toast(linkedUpdated ? '✓ تم تسجيل الدفعة وخصمها من متبقي البند المرتبط' : '✓ تم تسجيل الدفعة — اربط المقاول ببند لتخصم من المتبقي','success');
  renderCrewTab(document.getElementById('dashBody'));
};

window.deleteCrewPayment = async (ci, pi) => {
  const c = (currentProjectData.crew||[])[ci];
  if(!c) return;
  const removedPayment = c.payments[pi];
  c.payments.splice(pi,1);
  if(removedPayment && removedPayment.syncedToLinkedItem !== false) {
    applyCrewPaymentToLinkedItem(c, -(Number(removedPayment.amount)||0));
  }
  await saveCurrentProject();
  toast('تم حذف الدفعة وتحديث متبقي البند');
  renderCrewTab(document.getElementById('dashBody'));
};

// ══════════════════════════════════════
// CREW REQUEST SYSTEM (Engineer → Admin Approval)
// ══════════════════════════════════════
function openCrewRequestModal() {
  const modal = document.createElement('div');
  modal.id = 'crewReqModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:440px;">
      <button class="modal-close" onclick="document.getElementById('crewReqModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">📨 طلب تعديل طاقم العمل</div>
      <div class="form-g">
        <label>نوع الطلب</label>
        <select id="creq-action" style="padding:9px 12px;background:var(--cream2);border:1px solid var(--cream3);border-radius:8px;font-family:Cairo;font-size:14px;">
          <option value="add">➕ طلب إضافة مقاول</option>
          <option value="remove">🗑️ طلب حذف مقاول</option>
        </select>
      </div>
      <div class="form-g"><label>اسم المقاول</label><input id="creq-name" placeholder="أبو أحمد النقاش"></div>
      <div class="form-g"><label>التخصص / البند</label><input id="creq-item" placeholder="نقاشة / سيراميك ..."></div>
      <div class="form-g"><label>Note for Admin</label><input id="creq-note" placeholder="سبب الطلب ..."></div>
      <div style="background:rgba(201,168,76,0.07);border:1px solid rgba(201,168,76,0.2);border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:12px;color:var(--text2);">
        ⏳ Request will be reviewed by Admin. Status: <strong>Pending</strong>
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('crewReqModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="submitCrewRequest()">إرسال الطلب ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

async function submitCrewRequest() {
  const action = document.getElementById('creq-action').value;
  const contractorName = document.getElementById('creq-name').value.trim();
  const item = document.getElementById('creq-item').value.trim();
  const note = document.getElementById('creq-note').value.trim();
  if(!contractorName) { toast('أدخل اسم المقاول','error'); return; }
  if(!currentProjectData.pendingCrewRequests) currentProjectData.pendingCrewRequests = [];
  currentProjectData.pendingCrewRequests.push({
    action, contractorName, item, note,
    requestedBy: currentEngineer?.name || 'مهندس',
    requestedAt: Date.now(),
    status: 'Pending'
  });
  await saveCurrentProject();
  document.getElementById('crewReqModal')?.remove();
  toast('✓ Request sent — awaiting Admin approval','success');
}

window.approveCrewRequest = async (ri) => {
  const requests = currentProjectData.pendingCrewRequests || [];
  const req = requests[ri];
  if(!req) return;
  if(req.action === 'add') {
    if(!currentProjectData.crew) currentProjectData.crew = [];
    currentProjectData.crew.push({
      contractorName: req.contractorName,
      item: req.item||'',
      contractDate: '', deliveryDate: '',
      labor: 0, payments: [],
      createdAt: Date.now(),
      addedByRequest: true
    });
  } else if(req.action === 'remove') {
    currentProjectData.crew = (currentProjectData.crew||[]).filter(c => c.contractorName !== req.contractorName);
  }
  currentProjectData.pendingCrewRequests.splice(ri,1);
  await saveCurrentProject();
  toast('✓ تمت الموافقة وتحديث الطاقم','success');
  renderCrewTab(document.getElementById('dashBody'));
};

window.rejectCrewRequest = async (ri) => {
  if(!currentProjectData.pendingCrewRequests) return;
  currentProjectData.pendingCrewRequests.splice(ri,1);
  await saveCurrentProject();
  toast('تم رفض الطلب');
  renderCrewTab(document.getElementById('dashBody'));
};

function openCrewRequestsAdmin() {
  if(currentTab !== 'crew') switchTab('crew');
  document.getElementById('hiddenAdminTools').style.display = 'none';
}

// ══════════════════════════════════════
// CLIENT PERMISSIONS — إعدادات ما يراه العميل
// ══════════════════════════════════════
function openClientPermissionsModal() {
  const p = currentProjectData;
  const perms = p.meta?.clientPerms || {finish:true, furn:true, gallery:true, payments:true, balance:true};
  const modal = document.createElement('div');
  modal.id = 'clientPermsModal';
  modal.className = 'modal-overlay open';
  modal.innerHTML = `
    <div class="modal modal-wrapper" style="max-width:420px;">
      <button class="modal-close" onclick="document.getElementById('clientPermsModal').remove()">✕</button>
      <div style="font-size:16px;font-weight:700;color:var(--gold);margin-bottom:20px;">👤 Client Account Settings</div>
      <div style="font-size:12px;color:var(--text3);margin-bottom:16px;">Control what data & tabs the Client can see</div>
      <div style="background:var(--cream2);border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:10px;">
        ${[
          {k:'finish', l:'🪟 التشطيبات'},
          {k:'furn',   l:'🛋️ الفرش'},
          {k:'gallery',l:'📷 الصور'},
          {k:'setup',   l:'🧾 اختيارات التأسيس'},
          {k:'payments',l:'💳 سجل دفعاتي'},
          {k:'balance', l:'💰 بطاقة الرصيد'},
          {k:'engineer',l:'🏗️ Responsible Engineer Info'},
        ].map(item=>`
          <label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;font-size:14px;font-weight:600;">
            <span>${item.l}</span>
            <input type="checkbox" id="perm-${item.k}" ${(perms[item.k]!==false)?'checked':''} style="width:18px;height:18px;accent-color:var(--gold);">
          </label>`).join('')}
      </div>
      <div class="modal-actions">
        <button class="btn-cancel" onclick="document.getElementById('clientPermsModal').remove()">إلغاء</button>
        <button class="btn-confirm" onclick="saveClientPermissions()">حفظ ✓</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
}

/* The switches live on projects/{id}, but the app and the site's client pages
   both read client_projects/{id}. Mirror just the permission block into the
   published copy so every surface reads one answer. This never creates the
   copy: if the office has not published the project yet, there is nothing to
   mirror into and we leave it alone. */
async function mirrorClientPerms(projectId) {
  const id = projectId || currentProjectId;
  if (!id || !currentProjectData || !currentProjectData.meta) return;
  try {
    const ref = fb.doc(fb.db, 'client_projects', id);
    const snap = await fb.getDoc(ref);
    if (!snap.exists()) return;
    await fb.setDoc(ref, { meta: { clientPerms: currentProjectData.meta.clientPerms || {} } }, { merge: true });
  } catch (e) { console.warn('client perms mirror failed', e); }
}
window.mirrorClientPerms = mirrorClientPerms;

async function saveClientPermissions() {
  const keys = ['finish','furn','gallery','payments','balance','engineer','setup'];
  const perms = {};
  keys.forEach(k => { perms[k] = document.getElementById('perm-'+k)?.checked !== false && document.getElementById('perm-'+k)?.checked; });
  if(!currentProjectData.meta) currentProjectData.meta = {};
  currentProjectData.meta.clientPerms = perms;
  await saveCurrentProject();
  await mirrorClientPerms();
  document.getElementById('clientPermsModal')?.remove();
  toast('✓ تم حفظ Client Settings','success');
}

// ══════════════════════════════════════
// HERO GALLERY FUNCTIONS
// ══════════════════════════════════════
let currentGalleryIndex = 0;
const galleryImages = document.querySelectorAll('.hero-gallery-item');

// ══ HERO SLIDER — load photos as the slider needs them ══
// Only the visible photo and the next two are fetched up front; the rest
// load one by one while the browser is idle, so the first screen stays light.
function _heroLoad(el) {
  if (!el || !el.dataset.bg || el.dataset.bgLoaded) return;
  el.style.backgroundImage = "url('" + el.dataset.bg + "')";
  el.dataset.bgLoaded = '1';
}
function _heroLoadAround(i) {
  if (!galleryImages.length) return;
  const n = galleryImages.length;
  _heroLoad(galleryImages[i % n]);
  _heroLoad(galleryImages[(i + 1) % n]);
  _heroLoad(galleryImages[(i + 2) % n]);
}
_heroLoadAround(0);
(function () {
  let i = 3;
  const idle = window.requestIdleCallback || function (cb) { return setTimeout(cb, 400); };
  function step() {
    if (i >= galleryImages.length) return;
    _heroLoad(galleryImages[i]);
    i++;
    idle(step);
  }
  window.addEventListener('load', function () { setTimeout(step, 1200); });
})();
const galleryDots = document.querySelectorAll('.gallery-dot');

function switchGalleryImage(index) {
  if(!galleryImages.length) return;
  currentGalleryIndex = index % galleryImages.length;
  _heroLoadAround(currentGalleryIndex);
  
  galleryImages.forEach((img, i) => {
    img.classList.toggle('active', i === currentGalleryIndex);
  });
  galleryDots.forEach((dot, i) => {
    dot.classList.toggle('active', i === currentGalleryIndex);
  });
}

function nextGalleryImage() {
  switchGalleryImage(currentGalleryIndex + 1);
}

function prevGalleryImage() {
  switchGalleryImage(currentGalleryIndex - 1);
}

// Auto rotate gallery every 5 seconds
setInterval(() => {
  if(document.querySelector('#hero:target') !== document.querySelector('#hero')) {
    nextGalleryImage();
  }
}, 5000);

// Initialize gallery on page load
window.addEventListener('load', () => {
  const gallery = document.querySelector('.hero-gallery');
  if(gallery) {
    setTimeout(() => gallery.classList.add('loaded'), 100);
  }
});



/* Tap or click a field and the whole value is selected, so typing replaces it instead of appending.
   Delegated, so it covers fields inside modals and rows that are created later. */
(function(){
  if (window.__maiSelectAll) return; window.__maiSelectAll = true;
  var skip = {checkbox:1,radio:1,file:1,range:1,color:1,date:1,time:1,'datetime-local':1,month:1,week:1,button:1,submit:1,reset:1,image:1,hidden:1};
  document.addEventListener('focusin', function(e){
    var el = e.target;
    if (!el || !el.tagName) return;
    var t = el.tagName.toLowerCase();
    if (t !== 'input' && t !== 'textarea') return;
    if (t === 'input') {
      var ty = (el.getAttribute('type') || 'text').toLowerCase();
      if (skip[ty]) return;
    }
    if (el.readOnly || el.disabled) return;
    try { el.select(); } catch (err) {}
  });
})();

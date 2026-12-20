/**
 * sign-learning.js
 * Interactive frontend-only Indian Sign Language (ISL) learning catalog.
 * Uses only verified assets in frontend/assets/sign-animations/ and tracks
 * temporary learning progress in browser localStorage only.
 */

(function () {
  'use strict';

  var STORAGE_KEY = 'signconnect_learned_signs_v1';
  var TOKEN_STORAGE_KEY = 'signconnect_auth_token';
  var API_BASE_URL = 'http://127.0.0.1:5001';

  var ALPHA_SOURCE = 'Ayesha Hannure et al. — Indian Sign Language Alphabet Dataset';
  var ALPHA_LICENSE = 'Apache-2.0';
  var INCLUDE_SOURCE = 'AI4Bharat INCLUDE Dataset (via vidit031/isl-isolated-40words)';
  var INCLUDE_LICENSE = 'CC BY 4.0';
  var ISLRTC_SOURCE = 'ISLRTC Indian Sign Language Dictionary (data.gov.in / MIT re-encode)';
  var ISLRTC_LICENSE = 'MIT / ISLRTC Acknowledgement (Non-Commercial)';

  var WORD_SIGNS = [
    // Greetings
    { id: 'word-hello', label: 'Hello', category: 'Greetings', url: 'assets/sign-animations/hello.mp4', mediaType: 'video', source: INCLUDE_SOURCE, license: INCLUDE_LICENSE },
    { id: 'word-thank-you', label: 'Thank You', category: 'Greetings', url: 'assets/sign-animations/thank_you.mp4', mediaType: 'video', source: INCLUDE_SOURCE, license: INCLUDE_LICENSE },
    { id: 'word-good', label: 'Good', category: 'Greetings', url: 'assets/sign-animations/good.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-good-morning', label: 'Good Morning', category: 'Greetings', url: 'assets/sign-animations/good_morning.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-sorry', label: 'Sorry', category: 'Greetings', url: 'assets/sign-animations/sorry.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },

    // Daily Life
    { id: 'word-yes', label: 'Yes', category: 'Daily Life', url: 'assets/sign-animations/yes.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-no', label: 'No', category: 'Daily Life', url: 'assets/sign-animations/no.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-please', label: 'Please', category: 'Daily Life', url: 'assets/sign-animations/please.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-okay', label: 'Okay', category: 'Daily Life', url: 'assets/sign-animations/okay.mp4', mediaType: 'video', source: INCLUDE_SOURCE, license: INCLUDE_LICENSE },
    { id: 'word-name', label: 'Name', category: 'Daily Life', url: 'assets/sign-animations/name.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-friend', label: 'Friend', category: 'Daily Life', url: 'assets/sign-animations/friend.mp4', mediaType: 'video', source: INCLUDE_SOURCE, license: INCLUDE_LICENSE },
    { id: 'word-market', label: 'Market', category: 'Daily Life', url: 'assets/sign-animations/market.mp4', mediaType: 'video', source: INCLUDE_SOURCE, license: INCLUDE_LICENSE },
    { id: 'word-school', label: 'School', category: 'Daily Life', url: 'assets/sign-animations/school.mp4', mediaType: 'video', source: INCLUDE_SOURCE, license: INCLUDE_LICENSE },

    // Family
    { id: 'word-family', label: 'Family', category: 'Family', url: 'assets/sign-animations/family.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-mother', label: 'Mother', category: 'Family', url: 'assets/sign-animations/mother.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },

    // Food
    { id: 'word-water', label: 'Water', category: 'Food', url: 'assets/sign-animations/water.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-food', label: 'Food', category: 'Food', url: 'assets/sign-animations/food.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-eat', label: 'Eat', category: 'Food', url: 'assets/sign-animations/eat.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-drink', label: 'Drink', category: 'Food', url: 'assets/sign-animations/drink.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },

    // Emergency
    { id: 'word-help', label: 'Help', category: 'Emergency', url: 'assets/sign-animations/help.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-emergency', label: 'Emergency', category: 'Emergency', url: 'assets/sign-animations/emergency.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-hospital', label: 'Hospital', category: 'Emergency', url: 'assets/sign-animations/hospital.mp4', mediaType: 'video', source: INCLUDE_SOURCE, license: INCLUDE_LICENSE },
    { id: 'word-medicine', label: 'Medicine', category: 'Emergency', url: 'assets/sign-animations/medicine.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE },
    { id: 'word-police', label: 'Police', category: 'Emergency', url: 'assets/sign-animations/police.gif', mediaType: 'gif', source: ISLRTC_SOURCE, license: ISLRTC_LICENSE }
  ];

  var ALPHABET_SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(function (letter) {
    var lower = letter.toLowerCase();
    return {
      id: 'alpha-' + lower,
      label: letter,
      category: 'Alphabet',
      url: 'assets/sign-animations/' + lower + '.jpg',
      mediaType: 'image',
      source: ALPHA_SOURCE,
      license: ALPHA_LICENSE
    };
  });

  var ALL_SIGNS = ALPHABET_SIGNS.concat(WORD_SIGNS);

  var state = {
    searchQuery: '',
    category: 'all',
    learnedIds: [],
    filteredList: ALL_SIGNS.slice(),
    activeSignId: null,
    lastFocusedEl: null
  };

  var els = {};

  function cacheElements() {
    els.statusText = document.getElementById('learning-status-text');
    els.progressPct = document.getElementById('progress-percentage-pill');
    els.progressBar = document.getElementById('learning-progressbar');
    els.progressFill = document.getElementById('learning-progress-fill');
    els.resetProgressBtn = document.getElementById('reset-progress-btn');
    els.syncNote = document.getElementById('learning-sync-note');

    els.matchingCountPill = document.getElementById('matching-count-pill');
    els.searchInput = document.getElementById('learning-search-input');
    els.clearSearchBtn = document.getElementById('clear-learning-search-btn');
    els.categoryPills = document.querySelectorAll('#learning-category-pills .filter-pill[data-category]');

    els.emptyState = document.getElementById('learning-empty-state');
    els.resetFiltersBtn = document.getElementById('reset-filters-btn');

    els.alphabetSection = document.getElementById('alphabet-section');
    els.alphabetCountPill = document.getElementById('alphabet-count-pill');
    els.alphabetGrid = document.getElementById('alphabet-grid');

    els.wordsSection = document.getElementById('words-section');
    els.wordsCountPill = document.getElementById('words-count-pill');
    els.wordsGrid = document.getElementById('words-grid');

    els.modalBackdrop = document.getElementById('preview-modal-backdrop');
    els.modalCategory = document.getElementById('preview-modal-category');
    els.modalTitle = document.getElementById('preview-modal-title');
    els.modalCloseBtn = document.getElementById('preview-close-btn');
    els.previewVideo = document.getElementById('preview-video');
    els.previewImage = document.getElementById('preview-image');
    els.previewCanvas = document.getElementById('preview-canvas');

    els.playBtn = document.getElementById('preview-play-btn');
    els.pauseBtn = document.getElementById('preview-pause-btn');
    els.prevBtn = document.getElementById('preview-prev-btn');
    els.nextBtn = document.getElementById('preview-next-btn');
    els.learnedBtn = document.getElementById('preview-learned-btn');
    els.playbackStatus = document.getElementById('preview-playback-status');
    els.attribution = document.getElementById('preview-attribution');
  }

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return API_BASE_URL;
  }

  function getAuthToken() {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    } catch (err) {
      return '';
    }
  }

  function loadProgress() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      state.learnedIds = Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      state.learnedIds = [];
    }
  }

  function saveProgressLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.learnedIds));
    } catch (err) {
      // Ignore storage errors if blocked
    }
  }

  async function syncProgressToServer() {
    var token = getAuthToken();
    if (!token) return;
    try {
      var resp = await fetch(getApiBaseUrl() + '/api/user/learning-progress', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token
        },
        body: JSON.stringify({ learned_ids: state.learnedIds })
      });
      if (resp.ok && els.syncNote) {
        els.syncNote.textContent = 'Synced with your SignConnect AI MySQL account.';
      }
    } catch (err) {
      // Retain localStorage progress cleanly
    }
  }

  async function resetProgressOnServer() {
    var token = getAuthToken();
    if (!token) return;
    try {
      await fetch(getApiBaseUrl() + '/api/user/learning-progress', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + token }
      });
    } catch (err) {
      // Retain cleared local progress cleanly
    }
  }

  async function loadServerProgressIfSignedIn() {
    var token = getAuthToken();
    if (!token) return;
    try {
      var resp = await fetch(getApiBaseUrl() + '/api/user/learning-progress', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token }
      });
      if (resp.status === 401 || resp.status === 403) {
        state.learnedIds = [];
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch (e) {}
        updateProgressUI();
        renderCatalog();
        return;
      }
      if (!resp.ok) return;
      var data = await resp.json();
      if (data && data.success && Array.isArray(data.learned_ids)) {
        state.learnedIds = data.learned_ids.slice();
        saveProgressLocal();
        updateProgressUI();
        renderCatalog();
        if (state.activeSignId) renderPreviewSign(state.activeSignId);
        if (els.syncNote) {
          els.syncNote.textContent = 'Synced with your SignConnect AI MySQL account.';
        }
      }
    } catch (err) {
      // Keep local fallback quietly if offline
    }
  }

  function saveProgress() {
    saveProgressLocal();
    syncProgressToServer();
  }

  function isLearned(signId) {
    return state.learnedIds.indexOf(signId) !== -1;
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function updateProgressUI() {
    var total = ALL_SIGNS.length;
    var count = state.learnedIds.length;
    var pct = total > 0 ? Math.round((count / total) * 100) : 0;

    if (els.statusText) els.statusText.textContent = count + ' / ' + total + ' Signs Learned';
    if (els.progressPct) els.progressPct.textContent = pct + '% Complete';
    if (els.progressBar) els.progressBar.setAttribute('aria-valuenow', String(count));
    if (els.progressFill && els.progressFill.style) {
      els.progressFill.style.width = pct + '%';
    }
  }

  function createSignCard(sign, triggerBtnMap) {
    var learned = isLearned(sign.id);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'learn-card' + (learned ? ' is-learned' : '');
    btn.setAttribute('role', 'listitem');
    btn.setAttribute('data-sign-id', sign.id);
    btn.setAttribute(
      'aria-label',
      'Learn ISL sign for ' + sign.label + ' (' + sign.category + ')' + (learned ? ', learned' : '')
    );

    var thumb = document.createElement('div');
    thumb.className = 'learn-thumb';

    if (sign.mediaType === 'video') {
      var vid = document.createElement('video');
      vid.src = sign.url;
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'metadata';
      vid.setAttribute('aria-hidden', 'true');
      thumb.appendChild(vid);
    } else {
      var img = document.createElement('img');
      img.src = sign.url;
      img.alt = 'ISL sign demonstration for ' + sign.label;
      img.loading = 'lazy';
      thumb.appendChild(img);
    }

    var meta = document.createElement('div');
    meta.className = 'learn-card-meta';

    var title = document.createElement('span');
    title.className = 'learn-card-title';
    title.textContent = sign.label;

    var badge = document.createElement('span');
    if (learned) {
      badge.className = 'learn-learned-tag';
      badge.textContent = 'Learned';
    } else {
      badge.className = 'learn-card-sub';
      badge.textContent = sign.mediaType === 'video' ? 'MP4' : (sign.mediaType === 'gif' ? 'GIF' : 'JPG');
    }

    meta.appendChild(title);
    meta.appendChild(badge);

    var cat = document.createElement('span');
    cat.className = 'learn-card-sub';
    cat.textContent = sign.category;

    btn.appendChild(thumb);
    btn.appendChild(meta);
    btn.appendChild(cat);

    btn.addEventListener('click', function () {
      openPreviewModal(sign.id, btn);
    });

    if (triggerBtnMap) {
      triggerBtnMap[sign.id] = btn;
    }

    return btn;
  }

  function renderCatalog() {
    var query = state.searchQuery.trim().toLowerCase();
    var category = state.category;

    var matching = ALL_SIGNS.filter(function (sign) {
      var catMatch = category === 'all' || sign.category === category;
      if (!catMatch) return false;
      if (!query) return true;
      return (
        sign.label.toLowerCase().indexOf(query) !== -1 ||
        sign.category.toLowerCase().indexOf(query) !== -1
      );
    });

    state.filteredList = matching;

    var alphaMatches = matching.filter(function (s) { return s.category === 'Alphabet'; });
    var wordMatches = matching.filter(function (s) { return s.category !== 'Alphabet'; });

    if (els.matchingCountPill) {
      els.matchingCountPill.textContent =
        matching.length + (matching.length === 1 ? ' Sign Shown' : ' Signs Shown');
    }

    if (els.emptyState) {
      els.emptyState.hidden = matching.length > 0;
    }

    if (els.alphabetSection && els.alphabetGrid && els.alphabetCountPill) {
      els.alphabetGrid.innerHTML = '';
      alphaMatches.forEach(function (sign) {
        els.alphabetGrid.appendChild(createSignCard(sign));
      });
      els.alphabetSection.hidden = alphaMatches.length === 0;
      els.alphabetCountPill.textContent =
        alphaMatches.length + (alphaMatches.length === 1 ? ' Letter' : ' Letters');
    }

    if (els.wordsSection && els.wordsGrid && els.wordsCountPill) {
      els.wordsGrid.innerHTML = '';
      wordMatches.forEach(function (sign) {
        els.wordsGrid.appendChild(createSignCard(sign));
      });
      els.wordsSection.hidden = wordMatches.length === 0;
      els.wordsCountPill.textContent =
        wordMatches.length + (wordMatches.length === 1 ? ' Word' : ' Words');
    }
  }

  function getActiveIndex() {
    for (var i = 0; i < state.filteredList.length; i++) {
      if (state.filteredList[i].id === state.activeSignId) return i;
    }
    return -1;
  }

  function findSignById(signId) {
    for (var i = 0; i < ALL_SIGNS.length; i++) {
      if (ALL_SIGNS[i].id === signId) return ALL_SIGNS[i];
    }
    return null;
  }

  function renderPreviewSign(signId) {
    var sign = findSignById(signId);
    if (!sign || !els.modalBackdrop) return;
    state.activeSignId = sign.id;

    if (els.modalCategory) els.modalCategory.textContent = sign.category;
    if (els.modalTitle) {
      els.modalTitle.textContent =
        sign.category === 'Alphabet' ? 'Letter "' + sign.label + '"' : sign.label;
    }

    if (els.previewVideo) {
      if (typeof els.previewVideo.pause === 'function') els.previewVideo.pause();
      els.previewVideo.hidden = true;
    }
    if (els.previewImage) els.previewImage.hidden = true;
    if (els.previewCanvas) els.previewCanvas.hidden = true;

    if (sign.mediaType === 'video' && els.previewVideo) {
      els.previewVideo.src = sign.url;
      els.previewVideo.hidden = false;
      if (typeof els.previewVideo.play === 'function') {
        var p = els.previewVideo.play();
        if (p && typeof p.catch === 'function') p.catch(function () {});
      }
      if (els.playBtn) els.playBtn.disabled = false;
      if (els.pauseBtn) els.pauseBtn.disabled = false;
      if (els.playbackStatus) els.playbackStatus.textContent = 'Playing ISL MP4 video demonstration.';
    } else if (els.previewImage) {
      els.previewImage.src = sign.url;
      els.previewImage.alt = 'Large ISL sign demonstration for ' + sign.label;
      els.previewImage.hidden = false;

      var isGif = sign.mediaType === 'gif';
      if (els.playBtn) els.playBtn.disabled = !isGif;
      if (els.pauseBtn) els.pauseBtn.disabled = !isGif;
      if (els.playbackStatus) {
        els.playbackStatus.textContent = isGif
          ? 'Showing animated ISL GIF. Use Play/Replay or Pause Frame.'
          : 'Showing static ISL fingerspelling photograph.';
      }
    }

    if (els.attribution) {
      els.attribution.textContent = 'Source: ' + sign.source + ' • License: ' + sign.license;
    }

    if (els.learnedBtn) {
      var learned = isLearned(sign.id);
      els.learnedBtn.textContent = learned ? 'Learned (Click to Unmark)' : 'Mark as Learned';
      els.learnedBtn.setAttribute('aria-pressed', String(learned));
    }

    var idx = getActiveIndex();
    if (els.prevBtn) els.prevBtn.disabled = idx <= 0;
    if (els.nextBtn) els.nextBtn.disabled = idx === -1 || idx >= state.filteredList.length - 1;
  }

  function openPreviewModal(signId, triggerEl) {
    state.lastFocusedEl = triggerEl || null;
    if (els.modalBackdrop) els.modalBackdrop.hidden = false;
    renderPreviewSign(signId);
    if (els.modalCloseBtn && typeof els.modalCloseBtn.focus === 'function') {
      els.modalCloseBtn.focus();
    }
  }

  function closePreviewModal() {
    if (els.previewVideo && typeof els.previewVideo.pause === 'function') {
      els.previewVideo.pause();
    }
    if (els.modalBackdrop) els.modalBackdrop.hidden = true;
    state.activeSignId = null;
    if (state.lastFocusedEl && typeof state.lastFocusedEl.focus === 'function') {
      state.lastFocusedEl.focus();
      state.lastFocusedEl = null;
    }
  }

  function initPreviewControls() {
    if (els.modalCloseBtn) {
      els.modalCloseBtn.addEventListener('click', closePreviewModal);
    }

    if (els.modalBackdrop) {
      els.modalBackdrop.addEventListener('click', function (event) {
        if (event.target === els.modalBackdrop) {
          closePreviewModal();
        }
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && els.modalBackdrop && !els.modalBackdrop.hidden) {
        closePreviewModal();
      }
    });

    if (els.playBtn) {
      els.playBtn.addEventListener('click', function () {
        var sign = findSignById(state.activeSignId);
        if (!sign) return;
        if (sign.mediaType === 'video' && els.previewVideo) {
          if (els.previewVideo.ended) els.previewVideo.currentTime = 0;
          var p = els.previewVideo.play();
          if (p && typeof p.catch === 'function') p.catch(function () {});
          if (els.playbackStatus) els.playbackStatus.textContent = 'Playing ISL video.';
        } else if (sign.mediaType === 'gif' && els.previewImage) {
          if (els.previewCanvas) els.previewCanvas.hidden = true;
          els.previewImage.hidden = false;
          els.previewImage.src = '';
          els.previewImage.src = sign.url;
          if (els.playbackStatus) els.playbackStatus.textContent = 'Replaying animated ISL GIF.';
        }
      });
    }

    if (els.pauseBtn) {
      els.pauseBtn.addEventListener('click', function () {
        var sign = findSignById(state.activeSignId);
        if (!sign) return;
        if (sign.mediaType === 'video' && els.previewVideo) {
          els.previewVideo.pause();
          if (els.playbackStatus) els.playbackStatus.textContent = 'Video paused.';
        } else if (sign.mediaType === 'gif' && els.previewImage && els.previewCanvas) {
          var w = els.previewImage.naturalWidth || 320;
          var h = els.previewImage.naturalHeight || 240;
          els.previewCanvas.width = w;
          els.previewCanvas.height = h;
          var ctx = typeof els.previewCanvas.getContext === 'function' ? els.previewCanvas.getContext('2d') : null;
          if (ctx) {
            ctx.drawImage(els.previewImage, 0, 0, w, h);
            els.previewImage.hidden = true;
            els.previewCanvas.hidden = false;
          }
          if (els.playbackStatus) els.playbackStatus.textContent = 'GIF paused on current frame.';
        }
      });
    }

    if (els.prevBtn) {
      els.prevBtn.addEventListener('click', function () {
        var idx = getActiveIndex();
        if (idx > 0) renderPreviewSign(state.filteredList[idx - 1].id);
      });
    }

    if (els.nextBtn) {
      els.nextBtn.addEventListener('click', function () {
        var idx = getActiveIndex();
        if (idx !== -1 && idx < state.filteredList.length - 1) {
          renderPreviewSign(state.filteredList[idx + 1].id);
        }
      });
    }

    if (els.learnedBtn) {
      els.learnedBtn.addEventListener('click', function () {
        var sign = findSignById(state.activeSignId);
        if (!sign) return;
        var pos = state.learnedIds.indexOf(sign.id);
        if (pos === -1) {
          state.learnedIds.push(sign.id);
          notifyUser('Marked "' + sign.label + '" as learned.');
        } else {
          state.learnedIds.splice(pos, 1);
          notifyUser('Unmarked "' + sign.label + '".');
        }
        saveProgress();
        updateProgressUI();
        renderCatalog();
        renderPreviewSign(sign.id);
      });
    }
  }

  function initFiltersAndSearch() {
    if (els.searchInput) {
      els.searchInput.addEventListener('input', function () {
        state.searchQuery = els.searchInput.value;
        renderCatalog();
      });
    }

    if (els.clearSearchBtn) {
      els.clearSearchBtn.addEventListener('click', function () {
        state.searchQuery = '';
        if (els.searchInput) {
          els.searchInput.value = '';
          els.searchInput.focus();
        }
        renderCatalog();
      });
    }

    if (els.categoryPills && els.categoryPills.length) {
      els.categoryPills.forEach(function (pill) {
        pill.addEventListener('click', function () {
          state.category = pill.getAttribute('data-category') || 'all';
          els.categoryPills.forEach(function (btn) {
            btn.classList.toggle('is-active', btn === pill);
          });
          renderCatalog();
        });
      });
    }

    if (els.resetFiltersBtn) {
      els.resetFiltersBtn.addEventListener('click', function () {
        state.searchQuery = '';
        state.category = 'all';
        if (els.searchInput) els.searchInput.value = '';
        els.categoryPills.forEach(function (btn) {
          btn.classList.toggle('is-active', btn.getAttribute('data-category') === 'all');
        });
        renderCatalog();
      });
    }

    if (els.resetProgressBtn) {
      els.resetProgressBtn.addEventListener('click', function () {
        state.learnedIds = [];
        saveProgressLocal();
        resetProgressOnServer();
        updateProgressUI();
        renderCatalog();
        if (state.activeSignId) renderPreviewSign(state.activeSignId);
        notifyUser('Learning progress cleared.');
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    if (!getAuthToken()) {
      loadProgress();
    }
    updateProgressUI();
    initFiltersAndSearch();
    initPreviewControls();
    renderCatalog();
    loadServerProgressIfSignedIn();
  });
})();

/**
 * sign-learning.js
 * Interactive Indian Sign Language (ISL) learning workspace for SignConnect AI.
 * Uses only the 50 verified ISL assets in frontend/assets/sign-animations/
 * with attribution from ATTRIBUTION.json, real category & level counts,
 * Featured Sign of the Day, Recently Learned Signs, interactive modal preview,
 * and persistent MySQL /api/user/learning-progress sync when signed in.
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

  var CATEGORIES = [
    { key: 'Alphabets (A–Z)', subtitle: 'Fingerspelling A to Z photos' },
    { key: 'Numbers', subtitle: 'Numeric ISL demonstrations' },
    { key: 'Greetings', subtitle: 'Polite conversation openers' },
    { key: 'Common Words', subtitle: 'Core everyday responses' },
    { key: 'Daily Conversations', subtitle: 'People, food & places' },
    { key: 'Emergency Signs', subtitle: 'Safety & urgent assistance' }
  ];

  var WORD_SIGNS = [
    // Greetings (5) — Intermediate
    {
      id: 'word-hello', label: 'Hello', category: 'Greetings', level: 'Intermediate',
      url: 'assets/sign-animations/hello.mp4', mediaType: 'video',
      meaning: 'Friendly greeting used when meeting someone.',
      description: 'ISL video demonstration showing the greeting hand motion and posture.',
      source: INCLUDE_SOURCE, license: INCLUDE_LICENSE
    },
    {
      id: 'word-thank-you', label: 'Thank You', category: 'Greetings', level: 'Intermediate',
      url: 'assets/sign-animations/thank_you.mp4', mediaType: 'video',
      meaning: 'Expressing gratitude or appreciation politely.',
      description: 'ISL video showing the two-word gratitude gesture from the AI4Bharat INCLUDE dataset.',
      source: INCLUDE_SOURCE, license: INCLUDE_LICENSE
    },
    {
      id: 'word-good', label: 'Good', category: 'Greetings', level: 'Intermediate',
      url: 'assets/sign-animations/good.gif', mediaType: 'gif',
      meaning: 'Positive quality, well-being, or approval.',
      description: 'Animated ISLRTC dictionary GIF demonstrating the sign for Good.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-good-morning', label: 'Good Morning', category: 'Greetings', level: 'Intermediate',
      url: 'assets/sign-animations/good_morning.gif', mediaType: 'gif',
      meaning: 'Morning greeting shared at the start of the day.',
      description: 'Animated ISLRTC dictionary GIF combining Good and Morning in sequence.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-sorry', label: 'Sorry', category: 'Greetings', level: 'Intermediate',
      url: 'assets/sign-animations/sorry.gif', mediaType: 'gif',
      meaning: 'Apologizing or expressing regret.',
      description: 'Animated ISLRTC dictionary GIF showing the ISL apology gesture.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },

    // Common Words (5) — Intermediate
    {
      id: 'word-yes', label: 'Yes', category: 'Common Words', level: 'Intermediate',
      url: 'assets/sign-animations/yes.gif', mediaType: 'gif',
      meaning: 'Affirmative agreement or confirmation.',
      description: 'Animated ISLRTC dictionary GIF demonstrating affirmative Yes.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-no', label: 'No', category: 'Common Words', level: 'Intermediate',
      url: 'assets/sign-animations/no.gif', mediaType: 'gif',
      meaning: 'Negative response or refusal.',
      description: 'Animated ISLRTC dictionary GIF demonstrating negative No.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-please', label: 'Please', category: 'Common Words', level: 'Intermediate',
      url: 'assets/sign-animations/please.gif', mediaType: 'gif',
      meaning: 'Polite request marker.',
      description: 'Animated ISLRTC dictionary GIF demonstrating polite Please.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-okay', label: 'Okay', category: 'Common Words', level: 'Intermediate',
      url: 'assets/sign-animations/okay.mp4', mediaType: 'video',
      meaning: 'Acknowledgment that things are fine or understood.',
      description: 'ISL video demonstration from AI4Bharat INCLUDE for Okay.',
      source: INCLUDE_SOURCE, license: INCLUDE_LICENSE
    },
    {
      id: 'word-name', label: 'Name', category: 'Common Words', level: 'Intermediate',
      url: 'assets/sign-animations/name.gif', mediaType: 'gif',
      meaning: 'Referring to someone’s or something’s name.',
      description: 'Animated ISLRTC dictionary GIF showing the ISL sign for Name.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },

    // Daily Conversations (9): 5 Intermediate + 4 Advanced
    {
      id: 'word-friend', label: 'Friend', category: 'Daily Conversations', level: 'Intermediate',
      url: 'assets/sign-animations/friend.mp4', mediaType: 'video',
      meaning: 'Companion or close acquaintance.',
      description: 'ISL video demonstration from AI4Bharat INCLUDE for Friend.',
      source: INCLUDE_SOURCE, license: INCLUDE_LICENSE
    },
    {
      id: 'word-family', label: 'Family', category: 'Daily Conversations', level: 'Intermediate',
      url: 'assets/sign-animations/family.gif', mediaType: 'gif',
      meaning: 'Parents, siblings, or household members.',
      description: 'Animated ISLRTC dictionary GIF demonstrating Family.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-mother', label: 'Mother', category: 'Daily Conversations', level: 'Intermediate',
      url: 'assets/sign-animations/mother.gif', mediaType: 'gif',
      meaning: 'Female parent / Mom.',
      description: 'Animated ISLRTC dictionary GIF demonstrating Mother.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-water', label: 'Water', category: 'Daily Conversations', level: 'Intermediate',
      url: 'assets/sign-animations/water.gif', mediaType: 'gif',
      meaning: 'Drinking water.',
      description: 'Animated ISLRTC dictionary GIF showing the ISL sign for Water.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-food', label: 'Food', category: 'Daily Conversations', level: 'Intermediate',
      url: 'assets/sign-animations/food.gif', mediaType: 'gif',
      meaning: 'Meal or nourishment.',
      description: 'Animated ISLRTC dictionary GIF demonstrating Food.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-eat', label: 'Eat', category: 'Daily Conversations', level: 'Advanced',
      url: 'assets/sign-animations/eat.gif', mediaType: 'gif',
      meaning: 'Action of eating a meal.',
      description: 'Animated ISLRTC dictionary GIF demonstrating Eat.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-drink', label: 'Drink', category: 'Daily Conversations', level: 'Advanced',
      url: 'assets/sign-animations/drink.gif', mediaType: 'gif',
      meaning: 'Action of drinking beverage or water.',
      description: 'Animated ISLRTC dictionary GIF demonstrating Drink.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-market', label: 'Market', category: 'Daily Conversations', level: 'Advanced',
      url: 'assets/sign-animations/market.mp4', mediaType: 'video',
      meaning: 'Public marketplace or shopping area.',
      description: 'ISL video demonstration from AI4Bharat INCLUDE for Market.',
      source: INCLUDE_SOURCE, license: INCLUDE_LICENSE
    },
    {
      id: 'word-school', label: 'School', category: 'Daily Conversations', level: 'Advanced',
      url: 'assets/sign-animations/school.mp4', mediaType: 'video',
      meaning: 'Educational institution for students.',
      description: 'ISL video demonstration from AI4Bharat INCLUDE for School.',
      source: INCLUDE_SOURCE, license: INCLUDE_LICENSE
    },

    // Emergency Signs (5) — Advanced
    {
      id: 'word-help', label: 'Help', category: 'Emergency Signs', level: 'Advanced',
      url: 'assets/sign-animations/help.gif', mediaType: 'gif',
      meaning: 'Requesting immediate assistance or support.',
      description: 'Animated ISLRTC dictionary GIF demonstrating the urgent ISL sign for Help.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-emergency', label: 'Emergency', category: 'Emergency Signs', level: 'Advanced',
      url: 'assets/sign-animations/emergency.gif', mediaType: 'gif',
      meaning: 'Urgent situation requiring fast action.',
      description: 'Animated ISLRTC dictionary GIF demonstrating Emergency.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-hospital', label: 'Hospital', category: 'Emergency Signs', level: 'Advanced',
      url: 'assets/sign-animations/hospital.mp4', mediaType: 'video',
      meaning: 'Medical care center or clinic.',
      description: 'ISL video demonstration from AI4Bharat INCLUDE for Hospital.',
      source: INCLUDE_SOURCE, license: INCLUDE_LICENSE
    },
    {
      id: 'word-medicine', label: 'Medicine', category: 'Emergency Signs', level: 'Advanced',
      url: 'assets/sign-animations/medicine.gif', mediaType: 'gif',
      meaning: 'Medical treatment or pharmacy item.',
      description: 'Animated ISLRTC dictionary GIF demonstrating Medicine.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    },
    {
      id: 'word-police', label: 'Police', category: 'Emergency Signs', level: 'Advanced',
      url: 'assets/sign-animations/police.gif', mediaType: 'gif',
      meaning: 'Law enforcement / emergency responder.',
      description: 'Animated ISLRTC dictionary GIF demonstrating Police.',
      source: ISLRTC_SOURCE, license: ISLRTC_LICENSE
    }
  ];

  var ALPHABET_SIGNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(function (letter) {
    var lower = letter.toLowerCase();
    return {
      id: 'alpha-' + lower,
      label: 'Letter ' + letter,
      shortLabel: letter,
      category: 'Alphabets (A–Z)',
      level: 'Beginner',
      url: 'assets/sign-animations/' + lower + '.jpg',
      mediaType: 'image',
      meaning: 'Fingerspelling sign for the letter "' + letter + '".',
      description: 'Verified static ISL fingerspelling handshape photograph for "' + letter + '".',
      source: ALPHA_SOURCE,
      license: ALPHA_LICENSE
    };
  });

  var ALL_SIGNS = ALPHABET_SIGNS.concat(WORD_SIGNS);
  var FEATURED_SIGN_IDS = ['word-hello', 'word-thank-you', 'word-good-morning', 'word-help', 'word-water', 'word-please'];

  var state = {
    searchQuery: '',
    category: 'all',
    learnedIds: [],
    filteredList: ALL_SIGNS.slice(),
    activeSignId: null,
    featuredSignId: FEATURED_SIGN_IDS[0],
    lastFocusedEl: null
  };

  var els = {};

  function cacheElements() {
    els.totalSignsStat = document.getElementById('stat-total-signs');
    els.learnedCountStat = document.getElementById('stat-signs-learned-count');
    els.progressPctStat = document.getElementById('stat-progress-pct');
    els.currentLevelStat = document.getElementById('stat-current-level');
    els.completedSummary = document.getElementById('learning-completed-summary');

    els.statusText = document.getElementById('learning-status-text');
    els.progressPct = document.getElementById('progress-percentage-pill');
    els.progressBar = document.getElementById('learning-progressbar');
    els.progressFill = document.getElementById('learning-progress-fill');
    els.resetProgressBtn = document.getElementById('reset-progress-btn');
    els.syncNote = document.getElementById('learning-sync-note');

    els.featuredCategory = document.getElementById('featured-sign-category');
    els.featuredMedia = document.getElementById('featured-sign-media');
    els.featuredName = document.getElementById('featured-sign-name');
    els.featuredMeaning = document.getElementById('featured-sign-meaning');
    els.featuredDesc = document.getElementById('featured-sign-description');
    els.featuredAttr = document.getElementById('featured-sign-attribution');
    els.featuredBtn = document.getElementById('featured-practice-btn');

    els.recentPill = document.getElementById('recent-learned-pill');
    els.recentList = document.getElementById('recent-learned-list');

    els.categoriesGrid = document.getElementById('explore-categories-grid');
    els.showAllCategoriesBtn = document.getElementById('show-all-categories-btn');
    els.levelsGrid = document.getElementById('learning-levels-grid');

    els.matchingCountPill = document.getElementById('matching-count-pill');
    els.searchInput = document.getElementById('learning-search-input');
    els.clearSearchBtn = document.getElementById('clear-learning-search-btn');
    els.categoryPills = document.querySelectorAll('#learning-category-pills .filter-pill[data-category]');

    els.emptyState = document.getElementById('learning-empty-state');
    els.emptyTitle = document.getElementById('learning-empty-title');
    els.emptyMessage = document.getElementById('learning-empty-message');
    els.resetFiltersBtn = document.getElementById('reset-filters-btn');
    els.libraryGrid = document.getElementById('library-grid');

    els.modalBackdrop = document.getElementById('preview-modal-backdrop');
    els.modalCategory = document.getElementById('preview-modal-category');
    els.modalTitle = document.getElementById('preview-modal-title');
    els.modalDesc = document.getElementById('preview-modal-description');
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
        refreshAllDynamicViews();
        return;
      }
      if (!resp.ok) return;
      var data = await resp.json();
      if (data && data.success && Array.isArray(data.learned_ids)) {
        state.learnedIds = data.learned_ids.slice();
        saveProgressLocal();
        refreshAllDynamicViews();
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

  function computeCurrentLevel(learnedCount) {
    if (learnedCount >= 35) return 'Advanced';
    if (learnedCount >= 15) return 'Intermediate';
    return 'Beginner';
  }

  function updateProgressUI() {
    var total = ALL_SIGNS.length;
    var count = state.learnedIds.length;
    var pct = total > 0 ? Math.round((count / total) * 100) : 0;

    if (els.totalSignsStat) els.totalSignsStat.textContent = String(total);
    if (els.learnedCountStat) els.learnedCountStat.textContent = String(count);
    if (els.progressPctStat) els.progressPctStat.textContent = pct + '%';
    if (els.currentLevelStat) els.currentLevelStat.textContent = computeCurrentLevel(count);
    if (els.completedSummary) els.completedSummary.textContent = count + ' of ' + total + ' mastered';

    if (els.statusText) els.statusText.textContent = count + ' / ' + total + ' Signs Learned';
    if (els.progressPct) els.progressPct.textContent = pct + '% Complete';
    if (els.progressBar) els.progressBar.setAttribute('aria-valuenow', String(count));
    if (els.progressFill && els.progressFill.style) {
      els.progressFill.style.width = pct + '%';
    }
  }

  function findSignById(signId) {
    for (var i = 0; i < ALL_SIGNS.length; i++) {
      if (ALL_SIGNS[i].id === signId) return ALL_SIGNS[i];
    }
    return null;
  }

  function createMediaThumb(sign, preloadVideo) {
    if (sign.mediaType === 'video') {
      var vid = document.createElement('video');
      vid.src = preloadVideo ? sign.url : (sign.url + '#t=0.5');
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = preloadVideo ? 'auto' : 'metadata';
      if (preloadVideo) {
        vid.autoplay = true;
        vid.loop = true;
      }
      vid.setAttribute('aria-label', 'ISL sign video for ' + sign.label);
      return vid;
    }
    var img = document.createElement('img');
    img.src = sign.url;
    img.alt = 'ISL sign demonstration for ' + sign.label;
    img.loading = preloadVideo ? 'eager' : 'lazy';
    return img;
  }

  function renderFeaturedSign() {
    var dayIdx = new Date().getDate() % FEATURED_SIGN_IDS.length;
    var sign = findSignById(FEATURED_SIGN_IDS[dayIdx]) || WORD_SIGNS[0];
    if (!sign) return;
    state.featuredSignId = sign.id;

    if (els.featuredCategory) els.featuredCategory.textContent = sign.category;
    if (els.featuredName) els.featuredName.textContent = sign.label;
    if (els.featuredMeaning) els.featuredMeaning.textContent = sign.meaning;
    if (els.featuredDesc) els.featuredDesc.textContent = sign.description;
    if (els.featuredAttr) {
      els.featuredAttr.textContent = 'Source: ' + sign.source + ' • License: ' + sign.license;
    }
    if (els.featuredMedia) {
      els.featuredMedia.innerHTML = '';
      els.featuredMedia.appendChild(createMediaThumb(sign, true));
    }
  }

  function renderRecentlyLearned() {
    if (!els.recentList || !els.recentPill) return;
    var learnedCount = state.learnedIds.length;
    els.recentPill.textContent = learnedCount + (learnedCount === 1 ? ' Mastered' : ' Mastered');
    els.recentList.innerHTML = '';

    if (!learnedCount) {
      var emptyDiv = document.createElement('div');
      emptyDiv.className = 'stitch-recent-empty';
      emptyDiv.innerHTML =
        'No mastered signs yet. Click <strong>Learn</strong> on any card below and mark it as mastered to track it here.';
      els.recentList.appendChild(emptyDiv);
      return;
    }

    var recentIds = state.learnedIds.slice().reverse().slice(0, 6);
    recentIds.forEach(function (signId) {
      var sign = findSignById(signId);
      if (!sign) return;

      var row = document.createElement('div');
      row.className = 'stitch-recent-item';

      var left = document.createElement('div');
      left.className = 'stitch-recent-item-left';

      var thumb = document.createElement('div');
      thumb.className = 'stitch-recent-thumb';
      thumb.appendChild(createMediaThumb(sign, false));

      var meta = document.createElement('div');
      meta.className = 'stitch-recent-meta';

      var nameEl = document.createElement('strong');
      nameEl.textContent = sign.label;

      var statusBadge = document.createElement('span');
      statusBadge.className = 'stitch-status-badge stitch-status-badge--mastered';
      statusBadge.textContent = 'Mastered';

      meta.appendChild(nameEl);
      meta.appendChild(statusBadge);
      left.appendChild(thumb);
      left.appendChild(meta);

      var practiceBtn = document.createElement('button');
      practiceBtn.type = 'button';
      practiceBtn.className = 'btn stitch-btn-soft btn-sm';
      practiceBtn.textContent = 'Practice Again';
      practiceBtn.addEventListener('click', function () {
        openPreviewModal(sign.id, practiceBtn);
      });

      row.appendChild(left);
      row.appendChild(practiceBtn);
      els.recentList.appendChild(row);
    });
  }

  function setCategoryFilter(categoryKey) {
    state.category = categoryKey || 'all';

    if (els.categoryPills && els.categoryPills.length) {
      els.categoryPills.forEach(function (btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-category') === state.category);
      });
    }
    if (els.categoriesGrid) {
      var catCards = els.categoriesGrid.querySelectorAll('.stitch-category-card');
      catCards.forEach(function (card) {
        card.classList.toggle('is-active', card.getAttribute('data-category') === state.category);
      });
    }
    renderCatalog();
  }

  function renderExploreCategories() {
    if (!els.categoriesGrid) return;
    els.categoriesGrid.innerHTML = '';

    CATEGORIES.forEach(function (catInfo) {
      var count = ALL_SIGNS.filter(function (s) {
        return s.category === catInfo.key;
      }).length;

      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'stitch-category-card' + (state.category === catInfo.key ? ' is-active' : '');
      card.setAttribute('role', 'listitem');
      card.setAttribute('data-category', catInfo.key);

      var copy = document.createElement('div');
      var title = document.createElement('strong');
      title.textContent = catInfo.key;
      var sub = document.createElement('span');
      sub.textContent = catInfo.subtitle;
      copy.appendChild(title);
      copy.appendChild(sub);

      var countPill = document.createElement('span');
      countPill.className = 'stitch-category-count';
      countPill.textContent = count + (count === 1 ? ' Sign' : ' Signs');

      card.appendChild(copy);
      card.appendChild(countPill);

      card.addEventListener('click', function () {
        setCategoryFilter(catInfo.key);
        if (els.libraryGrid && typeof els.libraryGrid.scrollIntoView === 'function') {
          els.libraryGrid.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });

      els.categoriesGrid.appendChild(card);
    });
  }

  function renderLearningLevels() {
    if (!els.levelsGrid) return;
    els.levelsGrid.innerHTML = '';

    var levels = [
      {
        name: 'Beginner',
        subtitle: 'Foundational A–Z ISL fingerspelling images'
      },
      {
        name: 'Intermediate',
        subtitle: 'Greetings, common phrases & daily basics'
      },
      {
        name: 'Advanced',
        subtitle: 'Applied conversation actions & emergency signs'
      }
    ];

    levels.forEach(function (lvl) {
      var levelSigns = ALL_SIGNS.filter(function (s) {
        return s.level === lvl.name;
      });
      var completed = levelSigns.filter(function (s) {
        return isLearned(s.id);
      }).length;
      var total = levelSigns.length;
      var pct = total > 0 ? Math.round((completed / total) * 100) : 0;

      var card = document.createElement('article');
      card.className = 'stitch-level-card';

      var head = document.createElement('div');
      head.className = 'stitch-level-head';
      var title = document.createElement('strong');
      title.textContent = lvl.name;
      var pctBadge = document.createElement('span');
      pctBadge.className = 'status-pill ' + (pct === 100 ? 'status-pill--success' : 'status-pill--info');
      pctBadge.textContent = pct + '%';
      head.appendChild(title);
      head.appendChild(pctBadge);

      var sub = document.createElement('p');
      sub.className = 'stitch-level-sub';
      sub.textContent = lvl.subtitle;

      var meta = document.createElement('div');
      meta.className = 'stitch-level-meta';
      var countSpan = document.createElement('span');
      countSpan.textContent = completed + ' / ' + total + ' completed';
      var remSpan = document.createElement('span');
      remSpan.textContent = (total - completed) + ' remaining';
      meta.appendChild(countSpan);
      meta.appendChild(remSpan);

      var track = document.createElement('div');
      track.className = 'learn-progress-track';
      track.setAttribute('role', 'progressbar');
      track.setAttribute('aria-label', lvl.name + ' level progress');
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', String(total));
      track.setAttribute('aria-valuenow', String(completed));
      var fill = document.createElement('div');
      fill.className = 'learn-progress-fill';
      fill.style.width = pct + '%';
      track.appendChild(fill);

      card.appendChild(head);
      card.appendChild(sub);
      card.appendChild(meta);
      card.appendChild(track);
      els.levelsGrid.appendChild(card);
    });
  }

  function createLibraryCard(sign) {
    var learned = isLearned(sign.id);
    var card = document.createElement('article');
    card.className = 'stitch-learn-card' + (learned ? ' is-learned' : '');
    card.setAttribute('role', 'listitem');
    card.setAttribute('data-sign-id', sign.id);

    var thumb = document.createElement('div');
    thumb.className = 'stitch-learn-thumb';
    thumb.appendChild(createMediaThumb(sign, false));

    var topRow = document.createElement('div');
    topRow.className = 'stitch-learn-card-top';

    var titleEl = document.createElement('h3');
    titleEl.textContent = sign.label;

    var statusBadge = document.createElement('span');
    statusBadge.className = learned
      ? 'stitch-status-badge stitch-status-badge--mastered'
      : 'stitch-status-badge stitch-status-badge--practicing';
    statusBadge.textContent = learned ? 'Mastered' : 'Not Learned';

    topRow.appendChild(titleEl);
    topRow.appendChild(statusBadge);

    var catTag = document.createElement('span');
    catTag.className = 'stitch-learn-cat-tag';
    catTag.textContent = sign.category;

    var desc = document.createElement('p');
    desc.className = 'stitch-learn-desc';
    desc.textContent = sign.description;

    var learnBtn = document.createElement('button');
    learnBtn.type = 'button';
    learnBtn.className = 'btn stitch-btn-primary btn-sm stitch-btn-full';
    learnBtn.textContent = learned ? 'Review Sign' : 'Learn';
    learnBtn.setAttribute(
      'aria-label',
      'Open preview to learn ISL sign ' + sign.label + ' (' + sign.category + ')'
    );
    learnBtn.addEventListener('click', function () {
      openPreviewModal(sign.id, learnBtn);
    });

    card.appendChild(thumb);
    card.appendChild(topRow);
    card.appendChild(catTag);
    card.appendChild(desc);
    card.appendChild(learnBtn);
    return card;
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
        sign.category.toLowerCase().indexOf(query) !== -1 ||
        sign.meaning.toLowerCase().indexOf(query) !== -1 ||
        sign.description.toLowerCase().indexOf(query) !== -1
      );
    });

    state.filteredList = matching;

    if (els.matchingCountPill) {
      els.matchingCountPill.textContent =
        matching.length + (matching.length === 1 ? ' Sign Shown' : ' Signs Shown');
    }

    if (els.emptyState) {
      els.emptyState.hidden = matching.length > 0;
      if (matching.length === 0 && els.emptyTitle && els.emptyMessage) {
        if (category === 'Numbers' && !query) {
          els.emptyTitle.textContent = 'No Numbers Assets Available Yet';
          els.emptyMessage.textContent =
            'The verified ISL asset directory currently contains 50 assets across A–Z Alphabets (26) and common ISL words (24). No synthetic number signs are fabricated.';
        } else {
          els.emptyTitle.textContent = 'No matching ISL signs found';
          els.emptyMessage.textContent =
            'Try searching for a letter (A–Z) or verified words such as Hello, Thank You, Help, Water, Yes, No, Please, or Sorry.';
        }
      }
    }

    if (els.libraryGrid) {
      els.libraryGrid.innerHTML = '';
      matching.forEach(function (sign) {
        els.libraryGrid.appendChild(createLibraryCard(sign));
      });
    }
  }

  function refreshAllDynamicViews() {
    updateProgressUI();
    renderRecentlyLearned();
    renderExploreCategories();
    renderLearningLevels();
    renderCatalog();
  }

  function getActiveIndex() {
    for (var i = 0; i < state.filteredList.length; i++) {
      if (state.filteredList[i].id === state.activeSignId) return i;
    }
    return -1;
  }

  function renderPreviewSign(signId) {
    var sign = findSignById(signId);
    if (!sign || !els.modalBackdrop) return;
    state.activeSignId = sign.id;

    if (els.modalCategory) els.modalCategory.textContent = sign.category + ' • ' + sign.level;
    if (els.modalTitle) els.modalTitle.textContent = sign.label;
    if (els.modalDesc) els.modalDesc.textContent = sign.meaning + ' ' + sign.description;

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
      els.learnedBtn.textContent = learned ? 'Mastered (Click to Unmark)' : 'Mark as Mastered';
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
    if (els.featuredBtn) {
      els.featuredBtn.addEventListener('click', function () {
        openPreviewModal(state.featuredSignId, els.featuredBtn);
      });
    }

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
          notifyUser('Marked "' + sign.label + '" as mastered.');
        } else {
          state.learnedIds.splice(pos, 1);
          notifyUser('Removed "' + sign.label + '" from mastered signs.');
        }
        saveProgress();
        refreshAllDynamicViews();
        renderPreviewSign(sign.id);
      });
    }
  }

  function initFiltersAndSearch() {
    if (els.searchInput) {
      els.searchInput.addEventListener('input', function () {
        state.searchQuery = els.searchInput.value || '';
        renderCatalog();
      });
    }

    function resetAllFilters() {
      state.searchQuery = '';
      if (els.searchInput) els.searchInput.value = '';
      setCategoryFilter('all');
    }

    if (els.clearSearchBtn) {
      els.clearSearchBtn.addEventListener('click', resetAllFilters);
    }

    if (els.showAllCategoriesBtn) {
      els.showAllCategoriesBtn.addEventListener('click', function () {
        setCategoryFilter('all');
      });
    }

    if (els.categoryPills && els.categoryPills.length) {
      els.categoryPills.forEach(function (pill) {
        pill.addEventListener('click', function () {
          setCategoryFilter(pill.getAttribute('data-category') || 'all');
        });
      });
    }

    if (els.resetFiltersBtn) {
      els.resetFiltersBtn.addEventListener('click', resetAllFilters);
    }

    if (els.resetProgressBtn) {
      els.resetProgressBtn.addEventListener('click', function () {
        state.learnedIds = [];
        saveProgressLocal();
        resetProgressOnServer();
        refreshAllDynamicViews();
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
    renderFeaturedSign();
    initFiltersAndSearch();
    initPreviewControls();
    refreshAllDynamicViews();
    loadServerProgressIfSignedIn();
  });
})();

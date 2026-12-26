/**
 * dashboard.js
 * Dashboard UI interactions: responsive sidebar drawer, authenticated MySQL
 * profile + learning progress hydration, real activity log table, search
 * filter, notifications, and secure JWT logout.
 */

(function () {
  'use strict';

  var ACTIVITY_STORAGE_KEY = 'signconnect_dashboard_activity';
  var TOKEN_STORAGE_KEY = 'signconnect_auth_token';
  var TOTAL_VERIFIED_SIGNS = 50;
  var RING_CIRCUMFERENCE = 314.16;

  var state = {
    user: null,
    learnedIds: [],
    mysqlHistoryTotal: null,
    showAllActivity: false,
    searchQuery: ''
  };

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location && window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return 'http://127.0.0.1:5001';
  }

  function formatSignIdLabel(signId) {
    var raw = String(signId || '').trim();
    if (!raw) return 'Sign';
    if (raw.indexOf('alpha-') === 0) {
      return 'Letter ' + raw.slice(6).toUpperCase();
    }
    if (raw.indexOf('word-') === 0) {
      return raw
        .slice(5)
        .split('-')
        .map(function (part) {
          return part ? part.charAt(0).toUpperCase() + part.slice(1) : '';
        })
        .join(' ');
    }
    return raw;
  }

  function initSidebarDrawer() {
    var sidebar = document.getElementById('dashboard-sidebar');
    var toggleBtn = document.getElementById('sidebar-toggle');
    var closeBtn = document.getElementById('sidebar-close');
    var backdrop = document.getElementById('sidebar-backdrop');
    if (!sidebar || !toggleBtn || !backdrop) return;

    function setSidebarOpen(isOpen) {
      sidebar.classList.toggle('is-open', isOpen);
      backdrop.classList.toggle('is-open', isOpen);
      toggleBtn.setAttribute('aria-expanded', String(isOpen));
      backdrop.setAttribute('aria-hidden', String(!isOpen));
      document.body.style.overflow = isOpen ? 'hidden' : '';

      if (isOpen && closeBtn) {
        closeBtn.focus();
      }
    }

    toggleBtn.addEventListener('click', function () {
      setSidebarOpen(!sidebar.classList.contains('is-open'));
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        setSidebarOpen(false);
        toggleBtn.focus();
      });
    }

    backdrop.addEventListener('click', function () {
      setSidebarOpen(false);
      toggleBtn.focus();
    });

    sidebar.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () {
        if (window.innerWidth <= 1024) {
          setSidebarOpen(false);
        }
      });
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && sidebar.classList.contains('is-open')) {
        setSidebarOpen(false);
        toggleBtn.focus();
      }
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 1024 && sidebar.classList.contains('is-open')) {
        setSidebarOpen(false);
      }
    });
  }

  function initWelcomeGreeting() {
    var heading = document.getElementById('welcome-heading');
    if (!heading) return;

    var firstName = '';
    if (state.user && state.user.full_name) {
      firstName = String(state.user.full_name).trim().split(/\s+/)[0] || '';
    }
    heading.textContent = firstName ? 'Welcome Back, ' + firstName + '!' : 'Welcome Back!';
  }

  function initLargeTextToggle() {
    var toggleBtn = document.getElementById('large-text-toggle');
    if (!toggleBtn) return;

    function syncButtonState() {
      var enabled = document.documentElement.classList.contains('a11y-large-text');
      toggleBtn.setAttribute('aria-pressed', String(enabled));
    }

    syncButtonState();

    toggleBtn.addEventListener('click', function () {
      var enabled = document.documentElement.classList.toggle('a11y-large-text');
      toggleBtn.setAttribute('aria-pressed', String(enabled));

      try {
        localStorage.setItem('signconnect_large_text', String(enabled));
      } catch (err) {
        // Ignore storage errors if disabled
      }

      if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
        window.SignConnectUI.showNotice(
          enabled ? 'Large text mode enabled.' : 'Standard text size restored.'
        );
      }
    });
  }

  function initModuleFilters() {
    var filterButtons = document.querySelectorAll('.filter-pill[data-filter]');
    var moduleCards = document.querySelectorAll('.module-card[data-category]');
    if (!filterButtons.length || !moduleCards.length) return;

    filterButtons.forEach(function (button) {
      button.addEventListener('click', function () {
        var filter = button.getAttribute('data-filter');

        filterButtons.forEach(function (btn) {
          btn.classList.toggle('is-active', btn === button);
        });

        moduleCards.forEach(function (card) {
          var category = card.getAttribute('data-category');
          var shouldShow = filter === 'all' || category === filter;
          card.hidden = !shouldShow;
        });
      });
    });
  }

  function getSessionActivity() {
    try {
      var raw = sessionStorage.getItem(ACTIVITY_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (err) {
      return [];
    }
  }

  function saveSessionActivity(items) {
    try {
      sessionStorage.setItem(ACTIVITY_STORAGE_KEY, JSON.stringify(items));
    } catch (err) {
      // Ignore storage errors if disabled
    }
  }

  function updateOverviewStats() {
    var activities = getSessionActivity();
    var learnedCount = state.learnedIds.length;
    var pct = Math.min(100, Math.round((learnedCount / TOTAL_VERIFIED_SIGNS) * 100));

    var totalTransEl = document.getElementById('stat-total-translations');
    var signsLearnedEl = document.getElementById('stat-signs-learned');
    var progressStatEl = document.getElementById('stat-learning-progress');
    var recentStatEl = document.getElementById('stat-recent-activities');

    if (totalTransEl) {
      totalTransEl.textContent = String(
        typeof state.mysqlHistoryTotal === 'number' ? state.mysqlHistoryTotal : activities.length
      );
    }
    if (signsLearnedEl) signsLearnedEl.textContent = learnedCount + ' / ' + TOTAL_VERIFIED_SIGNS;
    if (progressStatEl) progressStatEl.textContent = pct + '%';
    if (recentStatEl) recentStatEl.textContent = String(activities.length);
  }

  function renderSessionActivity() {
    var legacyContainer = document.getElementById('activity-container');
    var tableBody = document.getElementById('activity-table-body');
    var items = getSessionActivity();
    var query = state.searchQuery.trim().toLowerCase();

    var filtered = query
      ? items.filter(function (entry) {
          var haystack = (
            String(entry.module || '') +
            ' ' +
            String(entry.summary || '') +
            ' ' +
            String(entry.status || '')
          ).toLowerCase();
          return haystack.indexOf(query) !== -1;
        })
      : items;

    var visibleItems = state.showAllActivity ? filtered : filtered.slice(0, 5);

    updateOverviewStats();

    if (tableBody) {
      tableBody.innerHTML = '';
      if (!visibleItems.length) {
        var emptyTr = document.createElement('tr');
        var emptyTd = document.createElement('td');
        emptyTd.colSpan = 4;
        emptyTd.className = 'stitch-table-empty';
        emptyTd.textContent = query
          ? 'No activity records matched "' + state.searchQuery + '".'
          : 'No translation or module activity recorded yet. Open any Quick Action module to record real activity.';
        emptyTr.appendChild(emptyTd);
        tableBody.appendChild(emptyTr);
      } else {
        visibleItems.forEach(function (entry) {
          var tr = document.createElement('tr');

          var tdType = document.createElement('td');
          tdType.textContent = entry.module || 'Module';

          var tdText = document.createElement('td');
          tdText.textContent = entry.summary || ('Opened ' + (entry.module || 'workspace module'));

          var tdTime = document.createElement('td');
          tdTime.textContent = entry.time || '--';

          var tdStatus = document.createElement('td');
          var badge = document.createElement('span');
          badge.className = 'stitch-status-badge stitch-status-badge--mastered';
          badge.textContent = entry.status || 'Launched';
          tdStatus.appendChild(badge);

          tr.appendChild(tdType);
          tr.appendChild(tdText);
          tr.appendChild(tdTime);
          tr.appendChild(tdStatus);
          tableBody.appendChild(tr);
        });
      }
      return;
    }

    if (!legacyContainer) return;
    legacyContainer.innerHTML = '';
    if (!items.length) {
      var empty = document.createElement('div');
      empty.className = 'activity-empty';
      var title = document.createElement('strong');
      title.textContent = 'No module activity recorded in this session yet';
      var subtitle = document.createElement('span');
      subtitle.textContent = 'Open any communication module above and your recent navigation activity will appear here.';
      empty.appendChild(title);
      empty.appendChild(subtitle);
      legacyContainer.appendChild(empty);
      return;
    }

    items.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'activity-item';
      var main = document.createElement('div');
      main.className = 'activity-item-main';
      var textWrap = document.createElement('div');
      var itemTitle = document.createElement('div');
      itemTitle.className = 'activity-title';
      itemTitle.textContent = 'Opened ' + entry.module;
      var itemTime = document.createElement('div');
      itemTime.className = 'activity-time';
      itemTime.textContent = entry.time;
      textWrap.appendChild(itemTitle);
      textWrap.appendChild(itemTime);
      main.appendChild(textWrap);
      var openLink = document.createElement('a');
      openLink.className = 'btn btn-secondary btn-sm';
      openLink.href = entry.href || 'dashboard.html';
      openLink.textContent = 'Reopen';
      row.appendChild(main);
      row.appendChild(openLink);
      legacyContainer.appendChild(row);
    });
  }

  function renderLearningProgressSection() {
    var learned = state.learnedIds || [];
    var count = learned.length;
    var remaining = Math.max(0, TOTAL_VERIFIED_SIGNS - count);
    var pct = Math.min(100, Math.round((count / TOTAL_VERIFIED_SIGNS) * 100));

    var badgeEl = document.getElementById('learning-mastery-badge');
    var ringCircle = document.getElementById('learning-ring-circle');
    var ringPct = document.getElementById('learning-ring-pct');
    var masteredCountEl = document.getElementById('learning-mastered-count');
    var practicingCountEl = document.getElementById('learning-practicing-count');
    var signsList = document.getElementById('learning-signs-list');

    if (badgeEl) badgeEl.textContent = count + ' / ' + TOTAL_VERIFIED_SIGNS + ' Mastered';
    if (ringPct) ringPct.textContent = pct + '%';
    if (ringCircle) {
      var offset = RING_CIRCUMFERENCE * (1 - pct / 100);
      ringCircle.setAttribute('stroke-dashoffset', offset.toFixed(2));
    }
    if (masteredCountEl) {
      masteredCountEl.textContent = count + (count === 1 ? ' sign' : ' signs');
    }
    if (practicingCountEl) {
      practicingCountEl.textContent = remaining + (remaining === 1 ? ' sign left' : ' signs left');
    }

    if (signsList) {
      signsList.innerHTML = '';
      var query = state.searchQuery.trim().toLowerCase();
      var displayItems = [];

      learned
        .slice(-4)
        .reverse()
        .forEach(function (id) {
          displayItems.push({ label: formatSignIdLabel(id), status: 'Mastered', mastered: true });
        });

      if (!displayItems.length) {
        ['alpha-c', 'alpha-l', 'alpha-v', 'word-hello'].forEach(function (id) {
          displayItems.push({ label: formatSignIdLabel(id), status: 'Practicing', mastered: false });
        });
      }

      if (query) {
        displayItems = displayItems.filter(function (item) {
          return item.label.toLowerCase().indexOf(query) !== -1;
        });
      }

      if (!displayItems.length) {
        var emptyLi = document.createElement('li');
        emptyLi.className = 'stitch-sign-empty';
        emptyLi.textContent = 'No learning signs matched "' + state.searchQuery + '".';
        signsList.appendChild(emptyLi);
      } else {
        displayItems.forEach(function (item) {
          var li = document.createElement('li');
          li.className = 'stitch-sign-item';

          var nameSpan = document.createElement('span');
          nameSpan.textContent = item.label;

          var badgeSpan = document.createElement('span');
          badgeSpan.className = item.mastered
            ? 'stitch-status-badge stitch-status-badge--mastered'
            : 'stitch-status-badge stitch-status-badge--practicing';
          badgeSpan.textContent = item.status;

          li.appendChild(nameSpan);
          li.appendChild(badgeSpan);
          signsList.appendChild(li);
        });
      }
    }

    updateOverviewStats();
  }

  function initActivityTracking() {
    var moduleLinks = document.querySelectorAll('a[data-module-link]');
    var clearBtn = document.getElementById('clear-activity-btn');
    var viewAllLink = document.getElementById('view-all-activity-link');
    var searchInput = document.getElementById('dashboard-search-input');

    moduleLinks.forEach(function (link) {
      link.addEventListener('click', function () {
        var moduleName = link.getAttribute('data-module-link');
        var href = link.getAttribute('href') || 'dashboard.html';
        if (!moduleName) return;

        var items = getSessionActivity();
        var now = new Date();
        items.unshift({
          module: moduleName,
          summary: 'Opened ' + moduleName + ' workspace',
          href: href,
          time: now.toLocaleDateString() + ' ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'Completed'
        });
        saveSessionActivity(items.slice(0, 20));
      });
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        saveSessionActivity([]);
        renderSessionActivity();

        if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
          window.SignConnectUI.showNotice('Activity log cleared.');
        }
      });
    }

    if (viewAllLink) {
      viewAllLink.addEventListener('click', function (event) {
        event.preventDefault();
        state.showAllActivity = !state.showAllActivity;
        viewAllLink.textContent = state.showAllActivity ? 'Show Recent' : 'View All';
        renderSessionActivity();
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.searchQuery = searchInput.value || '';
        renderLearningProgressSection();
        renderSessionActivity();
      });
    }

    renderSessionActivity();
  }

  function initNotificationButton() {
    var notifyBtn = document.getElementById('dashboard-notify-btn');
    if (!notifyBtn) return;

    notifyBtn.addEventListener('click', function () {
      var msg =
        state.learnedIds.length +
        ' of ' +
        TOTAL_VERIFIED_SIGNS +
        ' ISL signs mastered. ' +
        getSessionActivity().length +
        ' activity item(s) logged this session.';
      if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
        window.SignConnectUI.showNotice(msg);
      }
    });
  }

  function computeInitials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'SC';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function applyDashboardUserIdentity(user, preferences) {
    state.user = user || null;
    var displayName = user && user.full_name ? user.full_name : 'Guest Communicator';
    var initials = user && user.full_name ? computeInitials(user.full_name) : 'SC';

    var topbarName = document.getElementById('topbar-user-name');
    var topbarEmail = document.getElementById('topbar-user-email');
    var topbarAvatar = document.getElementById('topbar-user-avatar');

    if (topbarName) topbarName.textContent = displayName;
    if (topbarEmail) topbarEmail.textContent = user && user.email ? user.email : 'Account Session';
    if (topbarAvatar) {
      var avatarUrl = preferences && preferences.avatar_data_url ? preferences.avatar_data_url : '';
      if (avatarUrl) {
        topbarAvatar.innerHTML = '';
        var img = document.createElement('img');
        img.src = avatarUrl;
        img.alt = displayName;
        topbarAvatar.appendChild(img);
      } else {
        topbarAvatar.textContent = initials;
      }
    }

    var sidebarName = document.querySelector('.sidebar-user .user-name');
    var sidebarRole = document.querySelector('.sidebar-user .user-role');
    var sidebarAvatar = document.querySelector('.sidebar-user .user-avatar');
    var profileAvatarLg = document.querySelector('.profile-avatar-lg');
    var profileStrong = document.querySelector('.profile-details p strong');

    if (sidebarName) sidebarName.textContent = displayName;
    if (sidebarRole && user && user.email) sidebarRole.textContent = user.email;
    if (sidebarAvatar) sidebarAvatar.textContent = initials;
    if (profileAvatarLg) profileAvatarLg.textContent = initials;
    if (profileStrong) profileStrong.textContent = displayName;

    initWelcomeGreeting();
  }

  function clearStoredAuth() {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem('signconnect_auth_user');
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch (err) {
      // Ignore storage cleanup errors
    }
  }

  function getStoredAuthToken() {
    if (typeof window.getSignConnectAuthToken === 'function') {
      return window.getSignConnectAuthToken();
    }
    try {
      return (
        localStorage.getItem(TOKEN_STORAGE_KEY) ||
        sessionStorage.getItem(TOKEN_STORAGE_KEY) ||
        ''
      );
    } catch (err) {
      return '';
    }
  }

  function initLogoutButton() {
    var logoutBtn = document.getElementById('dashboard-logout-btn');
    if (!logoutBtn) return;

    logoutBtn.addEventListener('click', async function () {
      var token = getStoredAuthToken();

      logoutBtn.disabled = true;
      try {
        if (token) {
          await fetch(getApiBaseUrl() + '/api/auth/logout', {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + token
            }
          });
        }
      } catch (err) {
        // Always complete local logout cleanup
      } finally {
        clearStoredAuth();
        window.location.href = 'login.html?logged_out=1';
      }
    });
  }

  async function hydrateAuthenticatedDashboard() {
    var requiresAuth = document.body && document.body.getAttribute('data-require-auth') === 'true';
    var token = getStoredAuthToken();

    if (!token) {
      if (requiresAuth) {
        window.location.replace('login.html?auth=required');
      } else {
        applyDashboardUserIdentity(null, null);
      }
      return;
    }

    if (typeof fetch !== 'function') return;

    try {
      var response = await fetch(getApiBaseUrl() + '/api/user/profile', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + token
        }
      });

      if (response.status === 401 || response.status === 403) {
        clearStoredAuth();
        if (requiresAuth) {
          window.location.replace('login.html?auth=expired');
        } else {
          applyDashboardUserIdentity(null, null);
        }
        return;
      }

      var data =
        typeof window.parseSignConnectJsonResponse === 'function'
          ? await window.parseSignConnectJsonResponse(response)
          : await response.json().catch(function () { return {}; });
      if (!response.ok || !data || !data.success || !data.user) {
        if (requiresAuth) {
          clearStoredAuth();
          window.location.replace('login.html?auth=required');
        } else {
          applyDashboardUserIdentity(null, null);
        }
        return;
      }

      applyDashboardUserIdentity(data.user, data.preferences || null);

      if (data.preferences && document.documentElement && document.documentElement.classList) {
        var textSize = data.preferences.text_size || (data.preferences.large_text ? 'Large' : 'Medium');
        document.documentElement.classList.remove('a11y-text-small', 'a11y-large-text');
        if (textSize === 'Small') document.documentElement.classList.add('a11y-text-small');
        else if (textSize === 'Large') document.documentElement.classList.add('a11y-large-text');
      }

      // Load real MySQL learning progress & translation count when on Dashboard
      if (document.getElementById('learning-signs-list')) {
        try {
          var lpResp = await fetch(getApiBaseUrl() + '/api/user/learning-progress', {
            method: 'GET',
            headers: {
              Authorization: 'Bearer ' + token
            }
          });
          if (lpResp.ok) {
            var lpData = await lpResp.json();
            if (lpData && lpData.success && Array.isArray(lpData.learned_ids)) {
              state.learnedIds = lpData.learned_ids;
            }
          }
        } catch (lpErr) {
          // Keep empty array if progress call fails transiently
        }
        renderLearningProgressSection();
      }

      if (document.getElementById('stat-total-translations')) {
        try {
          var histResp = await fetch(getApiBaseUrl() + '/api/user/translation-history', {
            method: 'GET',
            headers: {
              Authorization: 'Bearer ' + token
            }
          });
          if (histResp.ok) {
            var histData = await histResp.json();
            if (histData && histData.success && histData.stats && typeof histData.stats.total === 'number') {
              state.mysqlHistoryTotal = histData.stats.total;
              updateOverviewStats();
            }
          }
        } catch (histErr) {
          // Keep local activity count if history fetch fails transiently
        }
      }
    } catch (err) {
      if (requiresAuth) {
        clearStoredAuth();
        window.location.replace('login.html?auth=required');
      } else {
        applyDashboardUserIdentity(null, null);
      }
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    initSidebarDrawer();
    initWelcomeGreeting();
    initLargeTextToggle();
    initModuleFilters();
    initActivityTracking();
    initNotificationButton();
    initLogoutButton();
    renderLearningProgressSection();
    hydrateAuthenticatedDashboard();
  });
})();

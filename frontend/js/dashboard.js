/**
 * dashboard.js
 * Dashboard UI interactions: responsive sidebar drawer, time-aware greeting,
 * large-text accessibility toggle, module filtering, and session activity log.
 */

(function () {
  'use strict';

  var ACTIVITY_STORAGE_KEY = 'signconnect_dashboard_activity';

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

    var hour = new Date().getHours();
    var greeting = 'Welcome to SignConnect AI';

    if (hour >= 5 && hour < 12) {
      greeting = 'Good Morning! Welcome to SignConnect AI';
    } else if (hour >= 12 && hour < 17) {
      greeting = 'Good Afternoon! Welcome to SignConnect AI';
    } else if (hour >= 17 && hour < 22) {
      greeting = 'Good Evening! Welcome to SignConnect AI';
    }

    heading.textContent = greeting;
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

  function renderSessionActivity() {
    var container = document.getElementById('activity-container');
    if (!container) return;

    var items = getSessionActivity();
    container.innerHTML = '';

    if (!items.length) {
      var empty = document.createElement('div');
      empty.className = 'activity-empty';

      var title = document.createElement('strong');
      title.textContent = 'No module activity recorded in this session yet';

      var subtitle = document.createElement('span');
      subtitle.textContent = 'Open any communication module above and your recent navigation activity will appear here.';

      empty.appendChild(title);
      empty.appendChild(subtitle);
      container.appendChild(empty);
      return;
    }

    items.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'activity-item';

      var main = document.createElement('div');
      main.className = 'activity-item-main';

      var iconWrap = document.createElement('span');
      iconWrap.className = 'activity-icon';
      iconWrap.setAttribute('aria-hidden', 'true');
      iconWrap.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<circle cx="12" cy="12" r="10"></circle>' +
        '<polyline points="12 6 12 12 16 14"></polyline>' +
        '</svg>';

      var textWrap = document.createElement('div');
      var itemTitle = document.createElement('div');
      itemTitle.className = 'activity-title';
      itemTitle.textContent = 'Opened ' + entry.module;

      var itemTime = document.createElement('div');
      itemTime.className = 'activity-time';
      itemTime.textContent = entry.time;

      textWrap.appendChild(itemTitle);
      textWrap.appendChild(itemTime);
      main.appendChild(iconWrap);
      main.appendChild(textWrap);

      var openLink = document.createElement('a');
      openLink.className = 'btn btn-secondary btn-sm';
      openLink.href = entry.href;
      openLink.textContent = 'Reopen';

      row.appendChild(main);
      row.appendChild(openLink);
      container.appendChild(row);
    });
  }

  function initActivityTracking() {
    var moduleLinks = document.querySelectorAll('a[data-module-link]');
    var clearBtn = document.getElementById('clear-activity-btn');

    moduleLinks.forEach(function (link) {
      link.addEventListener('click', function () {
        var moduleName = link.getAttribute('data-module-link');
        var href = link.getAttribute('href') || 'dashboard.html';
        if (!moduleName) return;

        var items = getSessionActivity();
        items.unshift({
          module: moduleName,
          href: href,
          time: 'Accessed at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        });
        saveSessionActivity(items.slice(0, 5));
      });
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        saveSessionActivity([]);
        renderSessionActivity();

        if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
          window.SignConnectUI.showNotice('Session activity log cleared.');
        }
      });
    }

    renderSessionActivity();
  }

  function computeInitials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'SC';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location && window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return 'http://127.0.0.1:5001';
  }

  function applyDashboardUserIdentity(user) {
    var displayName = user && user.full_name ? user.full_name : 'Guest Communicator';
    var initials = user && user.full_name ? computeInitials(user.full_name) : 'SC';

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
  }

  async function hydrateAuthenticatedUser() {
    var token = '';
    try {
      token = localStorage.getItem('signconnect_auth_token') || '';
    } catch (err) {
      return;
    }
    if (!token || typeof fetch !== 'function') return;

    try {
      var response = await fetch(getApiBaseUrl() + '/api/user/profile', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + token
        }
      });
      if (response.status === 401 || response.status === 403) {
        try {
          localStorage.removeItem('signconnect_auth_token');
          localStorage.removeItem('signconnect_auth_user');
        } catch (err) {
          // Ignore storage cleanup errors
        }
        applyDashboardUserIdentity(null);
        return;
      }
      var data = await response.json();
      if (response.ok && data && data.success && data.user) {
        applyDashboardUserIdentity(data.user);
      }
    } catch (err) {
      // Preserve guest dashboard smoothly if API is offline
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    initSidebarDrawer();
    initWelcomeGreeting();
    initLargeTextToggle();
    initModuleFilters();
    initActivityTracking();
    hydrateAuthenticatedUser();
  });
})();

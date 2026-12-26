/**
 * translation-history.js
 * Authenticated MySQL Translation History controller for SignConnect AI.
 * Loads only the signed-in user's records from GET /api/user/translation-history,
 * filters by search/type/language/date_range, renders real aggregate stats,
 * supports View Modal, Copy (Clipboard), Speak (Web Speech Synthesis),
 * and confirmed database Delete (DELETE /api/user/translation-history/<id>).
 */

(function () {
  'use strict';

  var TOKEN_STORAGE_KEY = 'signconnect_auth_token';
  var synthesisSupported =
    'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';

  var state = {
    records: [],
    stats: {
      total: 0,
      sign_to_text: 0,
      speech_to_text: 0,
      text_to_speech: 0,
      text_to_sign: 0,
      two_way: 0
    },
    pendingDeleteMode: null, // { mode: 'single', id } | { mode: 'all' }
    activeDetailRecord: null,
    searchDebounceTimer: null
  };

  var els = {};

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return 'http://127.0.0.1:5001';
  }

  function getAuthToken() {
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

  function cacheElements() {
    els.alertBanner = document.getElementById('history-alert');
    els.alertTitle = document.getElementById('history-alert-title');
    els.alertMessage = document.getElementById('history-alert-message');

    els.statTotal = document.getElementById('stat-history-total');
    els.statSign = document.getElementById('stat-history-sign');
    els.statSpeech = document.getElementById('stat-history-speech');
    els.statTts = document.getElementById('stat-history-tts');

    els.searchInput = document.getElementById('history-search-input');
    els.typeFilter = document.getElementById('history-type-filter');
    els.langFilter = document.getElementById('history-lang-filter');
    els.dateFilter = document.getElementById('history-date-filter');
    els.clearFiltersBtn = document.getElementById('clear-history-filters-btn');

    els.recordsSummary = document.getElementById('history-records-summary');
    els.shownPill = document.getElementById('history-shown-pill');
    els.refreshBtn = document.getElementById('history-refresh-btn');
    els.clearAllBtn = document.getElementById('clear-all-history-btn');
    els.recordsBody = document.getElementById('history-records-body');

    els.recentPill = document.getElementById('history-recent-pill');
    els.recentList = document.getElementById('history-recent-list');

    els.detailBackdrop = document.getElementById('history-detail-backdrop');
    els.detailType = document.getElementById('detail-modal-type');
    els.detailLang = document.getElementById('detail-modal-language');
    els.detailStatus = document.getElementById('detail-modal-status');
    els.detailTime = document.getElementById('detail-modal-time');
    els.detailInput = document.getElementById('detail-modal-input');
    els.detailOutput = document.getElementById('detail-modal-output');
    els.detailCloseBtn = document.getElementById('detail-close-btn');
    els.detailCopyBtn = document.getElementById('detail-copy-btn');
    els.detailSpeakBtn = document.getElementById('detail-speak-btn');

    els.confirmBackdrop = document.getElementById('history-confirm-backdrop');
    els.confirmMsg = document.getElementById('confirm-modal-message');
    els.confirmDeleteBtn = document.getElementById('confirm-delete-btn');
    els.confirmCancelBtn = document.getElementById('confirm-cancel-btn');
    els.confirmAbortBtn = document.getElementById('confirm-abort-btn');
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function showAlert(title, message, variant) {
    if (!els.alertBanner) return;
    els.alertBanner.classList.remove('alert-banner--error', 'alert-banner--warning', 'alert-banner--success');
    els.alertBanner.classList.add('alert-banner--' + (variant || 'error'));
    els.alertTitle.textContent = title;
    els.alertMessage.textContent = message;
    els.alertBanner.hidden = false;
  }

  function hideAlert() {
    if (els.alertBanner) els.alertBanner.hidden = true;
  }

  function formatTimestamp(isoString) {
    if (!isoString) return '--';
    var d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return String(isoString);
    return (
      d.toLocaleDateString() +
      ' ' +
      d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    );
  }

  function inferSpeechLang(label) {
    var lower = String(label || '').toLowerCase();
    if (lower.indexOf('hi-in') !== -1 || lower.indexOf('hindi') !== -1) return 'hi-IN';
    if (lower.indexOf('mr-in') !== -1 || lower.indexOf('marathi') !== -1) return 'mr-IN';
    if (lower.indexOf('en-us') !== -1) return 'en-US';
    return 'en-IN';
  }

  function truncateText(text, maxLen) {
    var str = String(text || '');
    return str.length > maxLen ? str.slice(0, maxLen - 1) + '…' : str;
  }

  async function copyTranslation(text) {
    var clean = String(text || '').trim();
    if (!clean) {
      notifyUser('No text available to copy.');
      return;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(clean);
      } else {
        var helper = document.createElement('textarea');
        helper.value = clean;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      notifyUser('Translation copied to clipboard.');
    } catch (err) {
      notifyUser('Could not copy translation automatically.');
    }
  }

  function speakTranslation(text, langLabel) {
    var clean = String(text || '').trim();
    if (!clean) {
      notifyUser('No translation text to speak.');
      return;
    }
    if (!synthesisSupported) {
      showAlert('Speech Synthesis Unsupported', 'Your browser does not support Web Speech Synthesis.', 'warning');
      return;
    }
    window.speechSynthesis.cancel();
    var utterance = new window.SpeechSynthesisUtterance(clean);
    utterance.lang = inferSpeechLang(langLabel);
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
    notifyUser('Speaking translation (' + utterance.lang + ').');
  }

  function renderStats() {
    if (els.statTotal) els.statTotal.textContent = String(state.stats.total || 0);
    if (els.statSign) els.statSign.textContent = String(state.stats.sign_to_text || 0);
    if (els.statSpeech) els.statSpeech.textContent = String(state.stats.speech_to_text || 0);
    if (els.statTts) els.statTts.textContent = String(state.stats.text_to_speech || 0);
    if (els.clearAllBtn) els.clearAllBtn.disabled = (state.stats.total || 0) === 0;
  }

  function renderRecentActivity() {
    if (!els.recentList || !els.recentPill) return;
    var recent = state.records.slice(0, 5);
    els.recentPill.textContent = recent.length + (recent.length === 1 ? ' Item' : ' Items');
    els.recentList.innerHTML = '';

    if (!recent.length) {
      var emptyDiv = document.createElement('div');
      emptyDiv.className = 'stitch-recent-empty';
      emptyDiv.textContent = 'No recent translation activity recorded in your account yet.';
      els.recentList.appendChild(emptyDiv);
      return;
    }

    recent.forEach(function (rec) {
      var item = document.createElement('div');
      item.className = 'stitch-recent-item';

      var copyWrap = document.createElement('div');
      copyWrap.className = 'stitch-recent-meta';

      var badgeRow = document.createElement('div');
      badgeRow.className = 'stitch-recent-badges';

      var typePill = document.createElement('span');
      typePill.className = 'stitch-status-badge stitch-status-badge--practicing';
      typePill.textContent = rec.translation_type;

      var timeEl = document.createElement('span');
      timeEl.className = 'stitch-history-time';
      timeEl.textContent = formatTimestamp(rec.created_at);

      badgeRow.appendChild(typePill);
      badgeRow.appendChild(timeEl);

      var summary = document.createElement('strong');
      summary.textContent = truncateText(rec.translated_output || rec.original_input, 72);

      copyWrap.appendChild(badgeRow);
      copyWrap.appendChild(summary);

      var viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'btn stitch-btn-soft btn-sm';
      viewBtn.textContent = 'View';
      viewBtn.addEventListener('click', function () {
        openDetailModal(rec);
      });

      item.appendChild(copyWrap);
      item.appendChild(viewBtn);
      els.recentList.appendChild(item);
    });
  }

  function renderRecordsTable() {
    if (!els.recordsBody) return;
    els.recordsBody.innerHTML = '';

    var count = state.records.length;
    if (els.shownPill) els.shownPill.textContent = count + ' Shown';
    if (els.recordsSummary) {
      els.recordsSummary.textContent =
        count +
        (count === 1 ? ' matching translation record' : ' matching translation records') +
        ' (' +
        (state.stats.total || 0) +
        ' total stored in MySQL)';
    }

    if (!count) {
      var emptyTr = document.createElement('tr');
      var emptyTd = document.createElement('td');
      emptyTd.colSpan = 7;
      emptyTd.className = 'stitch-table-empty';
      var hasActiveFilters =
        (els.searchInput && els.searchInput.value.trim()) ||
        (els.typeFilter && els.typeFilter.value !== 'all') ||
        (els.langFilter && els.langFilter.value !== 'all') ||
        (els.dateFilter && els.dateFilter.value !== 'all');
      emptyTd.textContent = hasActiveFilters
        ? 'No saved translation records matched your active search or filters.'
        : 'No translation history recorded yet. Saved translations for your signed-in account will appear here.';
      emptyTr.appendChild(emptyTd);
      els.recordsBody.appendChild(emptyTr);
      return;
    }

    state.records.forEach(function (rec) {
      var tr = document.createElement('tr');
      tr.setAttribute('data-record-id', String(rec.id));

      var tdType = document.createElement('td');
      var typeBadge = document.createElement('span');
      typeBadge.className = 'stitch-status-badge stitch-status-badge--practicing';
      typeBadge.textContent = rec.translation_type;
      tdType.appendChild(typeBadge);

      var tdInput = document.createElement('td');
      tdInput.textContent = truncateText(rec.original_input, 48);
      tdInput.title = rec.original_input;

      var tdOutput = document.createElement('td');
      tdOutput.textContent = truncateText(rec.translated_output, 48);
      tdOutput.title = rec.translated_output;

      var tdLang = document.createElement('td');
      tdLang.textContent = rec.language;

      var tdTime = document.createElement('td');
      tdTime.textContent = formatTimestamp(rec.created_at);

      var tdStatus = document.createElement('td');
      var statusBadge = document.createElement('span');
      statusBadge.className =
        rec.status === 'Completed'
          ? 'stitch-status-badge stitch-status-badge--mastered'
          : 'stitch-status-badge stitch-status-badge--practicing';
      statusBadge.textContent = rec.status;
      tdStatus.appendChild(statusBadge);

      var tdActions = document.createElement('td');
      var actionsWrap = document.createElement('div');
      actionsWrap.className = 'stitch-row-actions';

      var viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'btn stitch-btn-soft btn-sm stitch-row-btn';
      viewBtn.textContent = 'View';
      viewBtn.setAttribute('aria-label', 'View translation record #' + rec.id);
      viewBtn.addEventListener('click', function () {
        openDetailModal(rec);
      });

      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn stitch-btn-soft btn-sm stitch-row-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.setAttribute('aria-label', 'Copy translated output #' + rec.id);
      copyBtn.addEventListener('click', function () {
        copyTranslation(rec.translated_output);
      });

      var speakBtn = document.createElement('button');
      speakBtn.type = 'button';
      speakBtn.className = 'btn stitch-btn-primary btn-sm stitch-row-btn';
      speakBtn.textContent = 'Speak';
      speakBtn.setAttribute('aria-label', 'Speak translated output #' + rec.id);
      speakBtn.addEventListener('click', function () {
        speakTranslation(rec.translated_output, rec.language);
      });

      var deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn stitch-btn-danger btn-sm stitch-row-btn';
      deleteBtn.textContent = 'Delete';
      deleteBtn.setAttribute('aria-label', 'Delete translation record #' + rec.id);
      deleteBtn.addEventListener('click', function () {
        openConfirmModal({ mode: 'single', record: rec });
      });

      actionsWrap.appendChild(viewBtn);
      actionsWrap.appendChild(copyBtn);
      actionsWrap.appendChild(speakBtn);
      actionsWrap.appendChild(deleteBtn);
      tdActions.appendChild(actionsWrap);

      tr.appendChild(tdType);
      tr.appendChild(tdInput);
      tr.appendChild(tdOutput);
      tr.appendChild(tdLang);
      tr.appendChild(tdTime);
      tr.appendChild(tdStatus);
      tr.appendChild(tdActions);
      els.recordsBody.appendChild(tr);
    });
  }

  function openDetailModal(rec) {
    state.activeDetailRecord = rec;
    if (!els.detailBackdrop) return;
    if (els.detailType) els.detailType.textContent = rec.translation_type;
    if (els.detailLang) els.detailLang.textContent = rec.language;
    if (els.detailStatus) els.detailStatus.textContent = rec.status;
    if (els.detailTime) els.detailTime.textContent = formatTimestamp(rec.created_at);
    if (els.detailInput) els.detailInput.textContent = rec.original_input;
    if (els.detailOutput) els.detailOutput.textContent = rec.translated_output;
    els.detailBackdrop.hidden = false;
    if (els.detailCloseBtn) els.detailCloseBtn.focus();
  }

  function closeDetailModal() {
    if (els.detailBackdrop) els.detailBackdrop.hidden = true;
    state.activeDetailRecord = null;
  }

  function openConfirmModal(pending) {
    state.pendingDeleteMode = pending;
    if (!els.confirmBackdrop) return;
    if (els.confirmMsg) {
      els.confirmMsg.textContent =
        pending.mode === 'all'
          ? 'Are you sure you want to permanently delete all saved translation records from your account?'
          : 'Delete record #' +
            pending.record.id +
            ' (' +
            pending.record.translation_type +
            ': "' +
            truncateText(pending.record.translated_output, 40) +
            '") permanently from MySQL?';
    }
    els.confirmBackdrop.hidden = false;
    if (els.confirmDeleteBtn) els.confirmDeleteBtn.focus();
  }

  function closeConfirmModal() {
    if (els.confirmBackdrop) els.confirmBackdrop.hidden = true;
    state.pendingDeleteMode = null;
  }

  async function loadHistoryFromServer() {
    var token = getAuthToken();
    if (!token) return;

    var params = new URLSearchParams();
    if (els.typeFilter && els.typeFilter.value) params.set('type', els.typeFilter.value);
    if (els.langFilter && els.langFilter.value) params.set('language', els.langFilter.value);
    if (els.dateFilter && els.dateFilter.value) params.set('date_range', els.dateFilter.value);
    if (els.searchInput && els.searchInput.value.trim()) params.set('q', els.searchInput.value.trim());

    try {
      var resp = await fetch(
        getApiBaseUrl() + '/api/user/translation-history?' + params.toString(),
        {
          method: 'GET',
          headers: { Authorization: 'Bearer ' + token }
        }
      );

      if (resp.status === 401 || resp.status === 403) {
        window.location.replace('login.html?auth=expired');
        return;
      }

      var data = await resp.json();
      if (!resp.ok || !data.success) {
        throw new Error(data.error || 'Could not load translation history.');
      }

      hideAlert();
      state.records = Array.isArray(data.records) ? data.records : [];
      state.stats = data.stats || {
        total: 0,
        sign_to_text: 0,
        speech_to_text: 0,
        text_to_speech: 0,
        text_to_sign: 0,
        two_way: 0
      };
      renderStats();
      renderRecordsTable();
      renderRecentActivity();
    } catch (err) {
      showAlert(
        'Could Not Load History',
        err && err.message ? err.message : 'Unable to fetch translation history from server.',
        'error'
      );
    }
  }

  async function executePendingDelete() {
    var pending = state.pendingDeleteMode;
    if (!pending) return;
    var token = getAuthToken();
    if (!token) return;

    if (els.confirmDeleteBtn) els.confirmDeleteBtn.disabled = true;
    try {
      var url =
        pending.mode === 'all'
          ? getApiBaseUrl() + '/api/user/translation-history'
          : getApiBaseUrl() + '/api/user/translation-history/' + encodeURIComponent(pending.record.id);

      var resp = await fetch(url, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + token }
      });

      if (resp.status === 401 || resp.status === 403) {
        window.location.replace('login.html?auth=expired');
        return;
      }

      var data = await resp.json();
      if (!resp.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete record.');
      }

      closeConfirmModal();
      notifyUser(pending.mode === 'all' ? 'All translation records deleted.' : 'Translation record deleted.');
      await loadHistoryFromServer();
    } catch (err) {
      closeConfirmModal();
      showAlert('Delete Failed', err && err.message ? err.message : 'Could not delete record.', 'error');
    } finally {
      if (els.confirmDeleteBtn) els.confirmDeleteBtn.disabled = false;
    }
  }

  function initEvents() {
    if (els.searchInput) {
      els.searchInput.addEventListener('input', function () {
        window.clearTimeout(state.searchDebounceTimer);
        state.searchDebounceTimer = window.setTimeout(loadHistoryFromServer, 220);
      });
    }

    [els.typeFilter, els.langFilter, els.dateFilter].forEach(function (selectEl) {
      if (!selectEl) return;
      selectEl.addEventListener('change', loadHistoryFromServer);
    });

    if (els.clearFiltersBtn) {
      els.clearFiltersBtn.addEventListener('click', function () {
        if (els.searchInput) els.searchInput.value = '';
        if (els.typeFilter) els.typeFilter.value = 'all';
        if (els.langFilter) els.langFilter.value = 'all';
        if (els.dateFilter) els.dateFilter.value = 'all';
        loadHistoryFromServer();
        notifyUser('Filters cleared.');
      });
    }

    if (els.refreshBtn) {
      els.refreshBtn.addEventListener('click', function () {
        loadHistoryFromServer();
        notifyUser('Refreshed translation history.');
      });
    }

    if (els.clearAllBtn) {
      els.clearAllBtn.addEventListener('click', function () {
        openConfirmModal({ mode: 'all' });
      });
    }

    if (els.detailCloseBtn) els.detailCloseBtn.addEventListener('click', closeDetailModal);
    if (els.detailBackdrop) {
      els.detailBackdrop.addEventListener('click', function (e) {
        if (e.target === els.detailBackdrop) closeDetailModal();
      });
    }
    if (els.detailCopyBtn) {
      els.detailCopyBtn.addEventListener('click', function () {
        if (state.activeDetailRecord) copyTranslation(state.activeDetailRecord.translated_output);
      });
    }
    if (els.detailSpeakBtn) {
      els.detailSpeakBtn.addEventListener('click', function () {
        if (state.activeDetailRecord) {
          speakTranslation(state.activeDetailRecord.translated_output, state.activeDetailRecord.language);
        }
      });
    }

    if (els.confirmDeleteBtn) els.confirmDeleteBtn.addEventListener('click', executePendingDelete);
    if (els.confirmCancelBtn) els.confirmCancelBtn.addEventListener('click', closeConfirmModal);
    if (els.confirmAbortBtn) els.confirmAbortBtn.addEventListener('click', closeConfirmModal);
    if (els.confirmBackdrop) {
      els.confirmBackdrop.addEventListener('click', function (e) {
        if (e.target === els.confirmBackdrop) closeConfirmModal();
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        if (els.detailBackdrop && !els.detailBackdrop.hidden) closeDetailModal();
        if (els.confirmBackdrop && !els.confirmBackdrop.hidden) closeConfirmModal();
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    initEvents();
    renderStats();
    loadHistoryFromServer();
  });
})();

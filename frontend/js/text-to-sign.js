/**
 * text-to-sign.js
 * Frontend Text-to-Sign sequence controller for SignConnect AI.
 * Maps English words, two-word phrases (such as "thank you"), and fingerspelled
 * letters strictly against real media files inside frontend/assets/sign-animations/
 * via the Flask API (port 5001) with graceful offline tokenization fallback.
 */

(function () {
  'use strict';

  var API_BASE_URL = 'http://127.0.0.1:5001';

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location && window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return API_BASE_URL;
  }
  var IMAGE_STEP_DURATION_MS = 1800;
  var VIDEO_FALLBACK_TIMEOUT_MS = 8000;
  var WORD_ALIASES = { ok: 'okay' };

  var state = {
    availableAssets: {},
    assetsLoaded: false,
    sequence: [],
    currentIndex: -1,
    isPlaying: false,
    playTimer: null
  };

  var els = {};

  function cacheElements() {
    els.input = document.getElementById('sign-text-input');
    els.charCount = document.getElementById('sign-input-count');
    els.convertBtn = document.getElementById('convert-sign-btn');
    els.playBtn = document.getElementById('play-sign-btn');
    els.pauseBtn = document.getElementById('pause-sign-btn');
    els.restartBtn = document.getElementById('restart-sign-btn');
    els.prevBtn = document.getElementById('prev-sign-btn');
    els.nextBtn = document.getElementById('next-sign-btn');
    els.clearBtn = document.getElementById('clear-sign-btn');
    els.quickSamples = document.querySelectorAll('.quick-phrase-chip[data-sample]');

    els.assetsStatusCard = document.getElementById('sign-assets-status-card');
    els.assetsStatusText = document.getElementById('sign-assets-status-text');
    els.alertBanner = document.getElementById('text-to-sign-alert');
    els.alertTitle = document.getElementById('text-to-sign-alert-title');
    els.alertMessage = document.getElementById('text-to-sign-alert-message');

    els.viewerStage = document.getElementById('sign-viewer-stage');
    els.stepIndicatorPill = document.getElementById('step-indicator-pill');
    els.stepTitle = document.getElementById('sign-step-title');
    els.stepNote = document.getElementById('sign-step-note');
    els.stepSource = document.getElementById('sign-step-source');

    els.progressText = document.getElementById('translation-progress-text');
    els.progressTrack = document.getElementById('translation-progress-track');
    els.progressFill = document.getElementById('translation-progress-fill');

    els.sequenceList = document.getElementById('sign-sequence-list');
    els.sequenceSummaryPill = document.getElementById('sequence-summary-pill');
    els.statTotal = document.getElementById('stat-total-steps');
    els.statAvailable = document.getElementById('stat-available-steps');
    els.statMissing = document.getElementById('stat-missing-steps');
    els.infoTotalWords = document.getElementById('info-total-words');
    els.infoTranslationStatus = document.getElementById('info-translation-status');
    els.infoStatusPill = document.getElementById('info-translation-status-pill');
    els.infoUnsupportedNote = document.getElementById('info-unsupported-note');
    els.availableWordsStrip = document.getElementById('available-words-strip');
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function showAlert(title, message, variant) {
    if (!els.alertBanner) return;
    els.alertBanner.classList.remove('alert-banner--error', 'alert-banner--warning', 'alert-banner--success');
    els.alertBanner.classList.add('alert-banner--' + (variant || 'warning'));
    els.alertTitle.textContent = title;
    els.alertMessage.textContent = message;
    els.alertBanner.hidden = false;
  }

  function hideAlert() {
    if (!els.alertBanner) return;
    els.alertBanner.hidden = true;
  }

  function setAssetsStatus(mode, text) {
    if (!els.assetsStatusCard || !els.assetsStatusText) return;
    els.assetsStatusCard.classList.remove('is-active', 'is-paused', 'is-error');
    if (mode === 'ready') {
      els.assetsStatusCard.classList.add('is-active');
    } else if (mode === 'empty') {
      els.assetsStatusCard.classList.add('is-paused');
    } else if (mode === 'error') {
      els.assetsStatusCard.classList.add('is-error');
    }
    els.assetsStatusText.textContent = text;
  }

  function syncAlertWithInput() {
    if (!els.input || !els.alertBanner || els.alertBanner.hidden) return;
    if (
      els.alertTitle &&
      els.alertTitle.textContent === 'Empty Text Input' &&
      els.input.value.trim().length > 0
    ) {
      hideAlert();
    }
  }

  function updateControls() {
    var rawLength = els.input ? els.input.value.length : 0;
    var hasSequence = state.sequence.length > 0;

    if (els.charCount) {
      els.charCount.textContent = rawLength + ' / 280 characters';
      els.charCount.classList.toggle('is-limit', rawLength >= 280);
    }
    syncAlertWithInput();

    if (els.playBtn) {
      els.playBtn.disabled = !hasSequence || state.isPlaying;
    }
    if (els.pauseBtn) {
      els.pauseBtn.disabled = !state.isPlaying;
    }
    if (els.restartBtn) {
      els.restartBtn.disabled = !hasSequence;
    }
    if (els.prevBtn) {
      els.prevBtn.disabled = !hasSequence || state.currentIndex <= 0;
    }
    if (els.nextBtn) {
      els.nextBtn.disabled = !hasSequence || state.currentIndex >= state.sequence.length - 1;
    }
    if (els.clearBtn) {
      els.clearBtn.disabled = rawLength === 0 && !hasSequence;
    }
  }

  function updateProgressIndicator(index) {
    var total = state.sequence.length;
    var current = total > 0 && index >= 0 ? index + 1 : 0;
    var pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;

    if (els.progressText) {
      els.progressText.textContent = current + ' / ' + total + ' signs (' + pct + '%)';
    }
    if (els.progressFill) {
      els.progressFill.style.width = pct + '%';
    }
    if (els.progressTrack) {
      els.progressTrack.setAttribute('aria-valuenow', String(pct));
    }
  }

  function normalizeKey(text) {
    return String(text || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }

  function buildAvailableStep(token, displayLabel, tokenType, asset, message) {
    return {
      token: token,
      display_label: displayLabel,
      token_type: tokenType,
      available: true,
      media_type: asset.media_type,
      url: asset.url,
      filename: asset.filename,
      source_name: asset.source_name || '',
      license: asset.license || '',
      source_url: asset.source_url || '',
      message: message
    };
  }

  function resolveAssetKey(rawKey) {
    if (rawKey && state.availableAssets[rawKey]) {
      return rawKey;
    }
    var aliased = WORD_ALIASES[rawKey];
    if (aliased && state.availableAssets[aliased]) {
      return aliased;
    }
    return null;
  }

  function buildLocalFallbackSequence(englishText) {
    var words = englishText.match(/[A-Za-z0-9']+/g) || [];
    if (!words.length) {
      return {
        error: 'Please enter at least one English word or letter (A-Z, 0-9).'
      };
    }

    var sequence = [];
    var i = 0;

    while (i < words.length) {
      var matchedPhrase = false;
      for (var span = 3; span >= 2; span--) {
        if (i + span <= words.length) {
          var phraseText = words.slice(i, i + span).join(' ');
          var phraseKey = resolveAssetKey(normalizeKey(phraseText));
          if (phraseKey) {
            sequence.push(
              buildAvailableStep(
                phraseText,
                phraseText,
                'word',
                state.availableAssets[phraseKey],
                "Showing ISL sign demonstration for '" + phraseText + "'."
              )
            );
            i += span;
            matchedPhrase = true;
            break;
          }
        }
      }
      if (matchedPhrase) continue;

      var rawWord = words[i];
      var wordKey = resolveAssetKey(normalizeKey(rawWord));
      if (rawWord.length > 1 && wordKey) {
        sequence.push(
          buildAvailableStep(
            rawWord,
            rawWord,
            'word',
            state.availableAssets[wordKey],
            "Showing ISL sign demonstration for word '" + rawWord + "'."
          )
        );
        i += 1;
        continue;
      }

      var chars = rawWord.toUpperCase().replace(/[^A-Z0-9]/g, '').split('');
      chars.forEach(function (ch) {
        var letterAsset = state.availableAssets[ch.toLowerCase()];
        if (letterAsset) {
          sequence.push(
            buildAvailableStep(
              ch,
              ch + " (in '" + rawWord + "')",
              'letter',
              letterAsset,
              "Showing ISL fingerspelling sign for letter '" + ch + "'."
            )
          );
        } else {
          sequence.push({
            token: ch,
            display_label: ch + " (in '" + rawWord + "')",
            token_type: 'letter',
            available: false,
            media_type: null,
            url: null,
            filename: null,
            source_name: '',
            license: '',
            source_url: '',
            message:
              "Sign demonstration unavailable for '" +
              ch +
              "' (word '" +
              rawWord +
              "'): no matching asset found in frontend/assets/sign-animations/."
          });
        }
      });
      i += 1;
    }

    var availableCount = sequence.filter(function (item) {
      return item.available;
    }).length;

    return {
      success: true,
      sequence: sequence,
      total_steps: sequence.length,
      available_steps: availableCount,
      missing_steps: sequence.length - availableCount,
      note:
        'Demonstrations rely strictly on verified media files inside frontend/assets/sign-animations/. Word and fingerspelling lookup is not complete ISL sentence grammar translation.'
    };
  }

  function createLoadingBadge() {
    var wrap = document.createElement('div');
    wrap.className = 'sign-loading-indicator';
    var spinner = document.createElement('span');
    spinner.className = 'sign-loading-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    var label = document.createElement('span');
    label.textContent = 'Loading ISL sign asset...';
    wrap.appendChild(spinner);
    wrap.appendChild(label);
    return wrap;
  }

  function scheduleNextStepAfterVideo(videoEl) {
    window.clearTimeout(state.playTimer);
    if (!state.isPlaying) return;

    function finishStep() {
      window.clearTimeout(state.playTimer);
      if (!state.isPlaying) return;
      advancePlayback();
    }

    if (videoEl) {
      videoEl.addEventListener('ended', finishStep, { once: true });
    }
    state.playTimer = window.setTimeout(finishStep, VIDEO_FALLBACK_TIMEOUT_MS);
  }

  function scheduleNextStepTimer() {
    window.clearTimeout(state.playTimer);
    if (!state.isPlaying) return;
    state.playTimer = window.setTimeout(advancePlayback, IMAGE_STEP_DURATION_MS);
  }

  function advancePlayback() {
    if (!state.isPlaying) return;
    if (state.currentIndex < state.sequence.length - 1) {
      renderViewerForStep(state.currentIndex + 1);
    } else {
      state.isPlaying = false;
      updateControls();
      notifyUser('Finished sign sequence.');
    }
  }

  function renderViewerMessage(titleText, detailText) {
    if (!els.viewerStage) return;
    els.viewerStage.classList.remove('is-available');
    els.viewerStage.innerHTML = '';

    var msgBox = document.createElement('div');
    msgBox.className = 'sign-viewer-message';

    var titleEl = document.createElement('strong');
    titleEl.textContent = titleText;

    var descEl = document.createElement('p');
    descEl.textContent = detailText;

    msgBox.appendChild(titleEl);
    msgBox.appendChild(descEl);
    els.viewerStage.appendChild(msgBox);
  }

  function renderViewerForStep(index) {
    if (!els.viewerStage) return;

    if (!state.sequence.length || index < 0 || index >= state.sequence.length) {
      els.viewerStage.classList.remove('is-available');
      els.viewerStage.innerHTML =
        '<div class="sign-viewer-message">' +
        '<strong>Ready to Display ISL Signs</strong>' +
        '<p>Enter English text or select a Quick Phrase on the left to view the corresponding Indian Sign Language demonstration.</p>' +
        '</div>';
      if (els.stepIndicatorPill) els.stepIndicatorPill.textContent = 'Sign 0 of 0';
      if (els.stepTitle) els.stepTitle.textContent = 'No translation run yet';
      if (els.stepNote) {
        els.stepNote.textContent =
          'Supported assets inside frontend/assets/sign-animations/ (such as hello.mp4, thank_you.mp4, good_morning.gif, a.jpg–z.jpg) display automatically.';
      }
      if (els.stepSource) {
        els.stepSource.hidden = true;
        els.stepSource.textContent = '';
      }
      updateProgressIndicator(-1);
      updateControls();
      return;
    }

    state.currentIndex = index;
    var item = state.sequence[index];

    if (els.stepIndicatorPill) {
      els.stepIndicatorPill.textContent = 'Sign ' + (index + 1) + ' of ' + state.sequence.length;
    }
    updateProgressIndicator(index);

    els.viewerStage.innerHTML = '';

    if (item.available && item.url) {
      els.viewerStage.classList.add('is-available');
      var assetUrl = item.url;
      var loadingBadge = createLoadingBadge();
      els.viewerStage.appendChild(loadingBadge);

      if (item.media_type === 'video') {
        var videoEl = document.createElement('video');
        videoEl.className = 'sign-media-element';
        videoEl.src = assetUrl;
        videoEl.autoplay = true;
        videoEl.loop = !state.isPlaying;
        videoEl.muted = true;
        videoEl.playsInline = true;
        videoEl.controls = true;
        videoEl.hidden = true;
        videoEl.setAttribute('aria-label', 'ISL sign video for ' + item.display_label);

        videoEl.addEventListener('loadeddata', function () {
          if (loadingBadge.parentNode) loadingBadge.parentNode.removeChild(loadingBadge);
          videoEl.hidden = false;
        });

        videoEl.addEventListener('error', function () {
          if (loadingBadge.parentNode) loadingBadge.parentNode.removeChild(loadingBadge);
          renderViewerMessage(
            'Unable to Load Video: "' + item.token + '"',
            'The video file (' + item.url + ') could not be decoded by this browser.'
          );
          if (state.isPlaying) scheduleNextStepTimer();
        });

        els.viewerStage.appendChild(videoEl);
        if (state.isPlaying) {
          scheduleNextStepAfterVideo(videoEl);
        }
      } else {
        var imgEl = document.createElement('img');
        imgEl.className = 'sign-media-element';
        imgEl.src = assetUrl;
        imgEl.alt = 'ISL sign demonstration for ' + item.display_label;
        imgEl.hidden = true;

        imgEl.addEventListener('load', function () {
          if (loadingBadge.parentNode) loadingBadge.parentNode.removeChild(loadingBadge);
          imgEl.hidden = false;
        });

        imgEl.addEventListener('error', function () {
          if (loadingBadge.parentNode) loadingBadge.parentNode.removeChild(loadingBadge);
          renderViewerMessage(
            'Unable to Load Sign Image: "' + item.token + '"',
            'The asset (' + item.url + ') could not be loaded.'
          );
          if (state.isPlaying) scheduleNextStepTimer();
        });

        els.viewerStage.appendChild(imgEl);
        if (state.isPlaying) {
          scheduleNextStepTimer();
        }
      }
    } else {
      els.viewerStage.classList.remove('is-available');
      var msgBox = document.createElement('div');
      msgBox.className = 'sign-viewer-message';

      var titleEl = document.createElement('strong');
      titleEl.textContent = 'Sign Unavailable: "' + item.token + '"';

      var descEl = document.createElement('p');
      descEl.textContent = item.message;

      msgBox.appendChild(titleEl);
      msgBox.appendChild(descEl);
      els.viewerStage.appendChild(msgBox);

      if (state.isPlaying) {
        scheduleNextStepTimer();
      }
    }

    if (els.stepTitle) {
      els.stepTitle.textContent =
        (item.token_type === 'word' ? 'Word / Phrase: ' : 'Letter: ') + item.display_label;
    }
    if (els.stepNote) {
      els.stepNote.textContent = item.message;
    }
    if (els.stepSource) {
      if (item.available && item.source_name) {
        els.stepSource.textContent =
          'Source: ' + item.source_name + (item.license ? ' • License: ' + item.license : '');
        els.stepSource.hidden = false;
      } else {
        els.stepSource.hidden = true;
        els.stepSource.textContent = '';
      }
    }

    highlightSequenceChip(index);
    updateControls();
  }

  function highlightSequenceChip(activeIdx) {
    if (!els.sequenceList) return;
    var chips = els.sequenceList.querySelectorAll('.sequence-chip');
    chips.forEach(function (chip, idx) {
      chip.classList.toggle('is-current', idx === activeIdx);
      chip.setAttribute('aria-current', idx === activeIdx ? 'step' : 'false');
    });
  }

  function renderSequenceList() {
    if (!els.sequenceList) return;
    els.sequenceList.innerHTML = '';

    if (!state.sequence.length) {
      var emptyMsg = document.createElement('p');
      emptyMsg.className = 'transcript-placeholder';
      emptyMsg.textContent = 'Converted words and fingerspelled letters will appear here.';
      els.sequenceList.appendChild(emptyMsg);
      return;
    }

    state.sequence.forEach(function (item, idx) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sequence-chip' + (item.available ? ' is-available' : '');
      btn.setAttribute('role', 'listitem');
      btn.setAttribute(
        'aria-label',
        item.display_label + (item.available ? ', asset available' : ', asset unavailable')
      );

      var labelSpan = document.createElement('span');
      labelSpan.textContent = item.token;

      var badgeSpan = document.createElement('span');
      badgeSpan.className = 'sequence-chip-badge';
      badgeSpan.textContent = item.available ? item.token_type : 'missing';

      btn.appendChild(labelSpan);
      btn.appendChild(badgeSpan);

      btn.addEventListener('click', function () {
        pauseSequence();
        renderViewerForStep(idx);
      });

      els.sequenceList.appendChild(btn);
    });
  }

  function resetTranslationInfo() {
    if (els.infoTotalWords) els.infoTotalWords.textContent = '0';
    if (els.statTotal) els.statTotal.textContent = '0';
    if (els.statAvailable) els.statAvailable.textContent = '0';
    if (els.statMissing) els.statMissing.textContent = '0';
    if (els.infoTranslationStatus) els.infoTranslationStatus.textContent = 'Waiting for Input';
    if (els.infoStatusPill) {
      els.infoStatusPill.className = 'status-pill status-pill--info';
      els.infoStatusPill.textContent = 'Ready';
    }
    if (els.infoUnsupportedNote) {
      els.infoUnsupportedNote.textContent =
        'Supported word and phrase signs play directly; words without a standalone video or GIF fall back to verified A–Z fingerspelling where available. Numbers or missing tokens are reported honestly as unsupported.';
    }
  }

  function applyConversionResult(data, inputText) {
    state.sequence = data.sequence || [];
    state.currentIndex = state.sequence.length ? 0 : -1;

    var sourceText = typeof inputText === 'string'
      ? inputText
      : (els.input ? String(els.input.value || '') : '');
    var rawWords = sourceText.match(/[A-Za-z0-9']+/g) || [];
    var missingTokens = state.sequence
      .filter(function (step) {
        return !step.available;
      })
      .map(function (step) {
        return step.token;
      });
    var letterSteps = state.sequence.filter(function (step) {
      return step.available && step.token_type === 'letter';
    }).length;

    if (els.infoTotalWords) {
      els.infoTotalWords.textContent = String(rawWords.length);
    }
    if (els.sequenceSummaryPill) {
      els.sequenceSummaryPill.textContent =
        state.sequence.length + (state.sequence.length === 1 ? ' sign' : ' signs');
    }
    if (els.statTotal) els.statTotal.textContent = String(data.total_steps || 0);
    if (els.statAvailable) els.statAvailable.textContent = String(data.available_steps || 0);
    if (els.statMissing) els.statMissing.textContent = String(data.missing_steps || 0);

    if (els.infoTranslationStatus && els.infoStatusPill) {
      if (data.available_steps > 0 && data.missing_steps === 0) {
        els.infoTranslationStatus.textContent = 'Completed';
        els.infoStatusPill.className = 'status-pill status-pill--success';
        els.infoStatusPill.textContent = 'Completed';
      } else if (data.available_steps > 0 && data.missing_steps > 0) {
        els.infoTranslationStatus.textContent = 'Partial Match';
        els.infoStatusPill.className = 'status-pill status-pill--warning';
        els.infoStatusPill.textContent = 'Partial Match';
      } else {
        els.infoTranslationStatus.textContent = 'Unavailable';
        els.infoStatusPill.className = 'status-pill status-pill--danger';
        els.infoStatusPill.textContent = 'Unavailable';
      }
    }

    if (els.infoUnsupportedNote) {
      if (missingTokens.length > 0) {
        els.infoUnsupportedNote.textContent =
          'Unsupported token(s) without verified local sign assets: ' +
          missingTokens.join(', ') +
          '. Clear fallback notices are displayed instead of fake signs.';
      } else if (letterSteps > 0) {
        els.infoUnsupportedNote.textContent =
          'Words without standalone word GIFs/videos were mapped honestly to verified A–Z ISL fingerspelling assets.';
      } else {
        els.infoUnsupportedNote.textContent =
          'All entered words/phrases matched verified local ISL word or phrase demonstrations directly.';
      }
    }

    renderSequenceList();

    if (state.sequence.length) {
      renderViewerForStep(0);
    } else {
      renderViewerForStep(-1);
    }

    if (data.available_steps === 0 && state.sequence.length > 0) {
      showAlert(
        'No Matching Sign Assets Found',
        'No matching word or letter assets were found in frontend/assets/sign-animations/ for this input.',
        'warning'
      );
    } else if (data.missing_steps > 0) {
      showAlert(
        'Partial Sign Assets Available',
        data.available_steps +
          ' step(s) matched verified ISL assets and ' +
          data.missing_steps +
          ' step(s) are currently unavailable.',
        'warning'
      );
    } else {
      hideAlert();
    }

    if (sourceText.trim() && state.sequence.length > 0 && typeof window.saveSignConnectTranslationHistory === 'function') {
      var sequenceSummary = state.sequence
        .map(function (step) {
          return step.available ? String(step.token || '') : String(step.token || '') + ' (unavailable)';
        })
        .filter(Boolean)
        .join(' -> ');
      var histStatus =
        data.available_steps > 0 && data.missing_steps === 0
          ? 'Completed'
          : data.available_steps > 0
            ? 'Partial Match'
            : 'Unavailable';
      window.saveSignConnectTranslationHistory({
        translation_type: 'Text-to-Sign',
        original_input: sourceText.trim(),
        translated_output: sequenceSummary || sourceText.trim(),
        language: 'Indian Sign Language (ISL)',
        status: histStatus
      });
    }
  }

  function renderAvailableWordsStrip() {
    if (!els.availableWordsStrip) return;
    els.availableWordsStrip.innerHTML = '';

    var wordKeys = Object.keys(state.availableAssets)
      .filter(function (k) {
        return k.length > 1;
      })
      .sort();

    if (!wordKeys.length) {
      var msg = document.createElement('span');
      msg.className = 'transcript-placeholder';
      msg.textContent = 'Connect Flask backend on port 5001 to load available ISL word chips.';
      els.availableWordsStrip.appendChild(msg);
      return;
    }

    wordKeys.forEach(function (key) {
      var label = key.replace(/_/g, ' ');
      var display = label.replace(/\b\w/g, function (c) {
        return c.toUpperCase();
      });

      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'stitch-phrase-btn quick-phrase-chip';
      chip.textContent = display;
      chip.addEventListener('click', function () {
        if (els.input) {
          els.input.value = display;
          els.input.focus();
        }
        updateControls();
        convertTextToSign();
      });
      els.availableWordsStrip.appendChild(chip);
    });
  }

  async function loadAvailableAssets() {
    setAssetsStatus('empty', 'Checking sign assets...');
    try {
      var response = await fetch(getApiBaseUrl() + '/api/sign/text-to-sign-assets', {
        method: 'GET'
      });
      var data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Could not load sign assets.');
      }

      state.availableAssets = data.assets || {};
      state.assetsLoaded = true;
      var count = data.count || 0;
      if (count > 0) {
        setAssetsStatus('ready', count + ' ISL Asset' + (count === 1 ? '' : 's') + ' Loaded');
      } else {
        setAssetsStatus('empty', '0 Sign Assets in sign-animations/');
      }
      renderAvailableWordsStrip();
    } catch (err) {
      state.availableAssets = {};
      state.assetsLoaded = false;
      setAssetsStatus('empty', 'Offline Mode (0 Assets)');
      renderAvailableWordsStrip();
    }
  }

  async function convertTextToSign() {
    pauseSequence();
    var inputEl = els.input || document.getElementById('sign-text-input');
    els.input = inputEl;
    var rawValue = inputEl ? String(inputEl.value || '') : '';
    var text = rawValue.trim();

    if (!text) {
      showAlert(
        'Empty Text Input',
        'Please enter English text before clicking Convert to Sign.',
        'warning'
      );
      if (inputEl) inputEl.focus();
      notifyUser('Enter English text to convert.');
      return;
    }

    hideAlert();

    try {
      var response = await fetch(getApiBaseUrl() + '/api/sign/text-to-sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text })
      });
      var data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Conversion failed.');
      }

      var assetCount = data.total_asset_files || 0;
      state.assetsLoaded = true;
      setAssetsStatus(
        assetCount > 0 ? 'ready' : 'empty',
        assetCount > 0
          ? assetCount + ' ISL Asset' + (assetCount === 1 ? '' : 's') + ' Loaded'
          : '0 Sign Assets in sign-animations/'
      );

      applyConversionResult(data, text);
      notifyUser('Converted text into ' + data.total_steps + ' sign step(s).');
    } catch (err) {
      setAssetsStatus('empty', 'Offline Mode (0 Assets)');
      var fallbackResult = buildLocalFallbackSequence(text);
      if (fallbackResult.error) {
        if (els.infoTranslationStatus) els.infoTranslationStatus.textContent = 'Invalid Input';
        showAlert('Invalid Input', fallbackResult.error, 'warning');
        return;
      }
      applyConversionResult(fallbackResult, text);
      notifyUser('Converted locally (' + fallbackResult.total_steps + ' step(s)).');
    }
  }

  function restartSequence() {
    if (!state.sequence.length) return;
    pauseSequence();
    state.isPlaying = true;
    renderViewerForStep(0);
    updateControls();
    notifyUser('Restarted sign animation from Sign 1.');
  }

  function playSequence() {
    if (!state.sequence.length || state.isPlaying) return;

    var startIndex =
      state.currentIndex >= state.sequence.length - 1 || state.currentIndex < 0
        ? 0
        : state.currentIndex;

    state.isPlaying = true;
    updateControls();

    // Resume an already-loaded paused video on the current step instead of restarting from 0:00
    if (startIndex === state.currentIndex && els.viewerStage && typeof els.viewerStage.querySelector === 'function') {
      var activeVideo = els.viewerStage.querySelector('video');
      if (activeVideo && !activeVideo.ended) {
        activeVideo.loop = false;
        if (typeof activeVideo.play === 'function') {
          var playPromise = activeVideo.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(function () {});
          }
        }
        scheduleNextStepAfterVideo(activeVideo);
        return;
      }
    }

    renderViewerForStep(startIndex);
  }

  function pauseSequence() {
    state.isPlaying = false;
    window.clearTimeout(state.playTimer);
    if (els.viewerStage && typeof els.viewerStage.querySelector === 'function') {
      var activeVideo = els.viewerStage.querySelector('video');
      if (activeVideo && typeof activeVideo.pause === 'function') {
        activeVideo.pause();
      }
    }
    updateControls();
  }

  function clearAll() {
    pauseSequence();
    state.sequence = [];
    state.currentIndex = -1;
    if (els.input) {
      els.input.value = '';
      els.input.focus();
    }
    if (els.sequenceSummaryPill) els.sequenceSummaryPill.textContent = '0 signs';
    resetTranslationInfo();
    hideAlert();
    renderSequenceList();
    renderViewerForStep(-1);
    updateControls();
    notifyUser('Text-to-Sign workspace cleared.');
  }

  function initControls() {
    if (els.input) {
      els.input.addEventListener('input', updateControls);
      els.input.addEventListener('keydown', function (event) {
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
          convertTextToSign();
        }
      });
    }
    if (els.convertBtn) {
      els.convertBtn.addEventListener('click', convertTextToSign);
    }
    if (els.playBtn) {
      els.playBtn.addEventListener('click', playSequence);
    }
    if (els.pauseBtn) {
      els.pauseBtn.addEventListener('click', pauseSequence);
    }
    if (els.restartBtn) {
      els.restartBtn.addEventListener('click', restartSequence);
    }
    if (els.prevBtn) {
      els.prevBtn.addEventListener('click', function () {
        pauseSequence();
        if (state.currentIndex > 0) {
          renderViewerForStep(state.currentIndex - 1);
        }
      });
    }
    if (els.nextBtn) {
      els.nextBtn.addEventListener('click', function () {
        pauseSequence();
        if (state.currentIndex < state.sequence.length - 1) {
          renderViewerForStep(state.currentIndex + 1);
        }
      });
    }
    if (els.clearBtn) {
      els.clearBtn.addEventListener('click', clearAll);
    }
    if (els.quickSamples && els.quickSamples.length) {
      els.quickSamples.forEach(function (chip) {
        chip.addEventListener('click', function () {
          var sample = chip.getAttribute('data-sample') || '';
          if (els.input) {
            els.input.value = sample;
            els.input.focus();
          }
          updateControls();
          convertTextToSign();
        });
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    initControls();
    updateControls();
    loadAvailableAssets();
  });
})();

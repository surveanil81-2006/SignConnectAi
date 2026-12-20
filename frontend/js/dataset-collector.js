/**
 * dataset-collector.js
 * Webcam-based ISL 126-coordinate landmark dataset collection controller.
 * Reuses window.SignConnectCamera and #webcam-video without saving raw images.
 */

(function () {
  'use strict';

  var CAPTURE_INTERVAL_MS = 450;
  var TARGET_SAMPLES_PER_CLASS = 30;
  var TARGET_SESSIONS_PER_CLASS = 3;
  var TARGET_STATIC_GESTURES = ['C', 'L', 'V'];
  var API_BASE_URL = 'http://127.0.0.1:5001';

  var state = {
    recording: false,
    inFlight: false,
    timerId: null,
    summarySeq: 0,
    sessionSaved: 0,
    sessionSkipped: 0,
    attempted: 0,
    timerTicks: 0,
    cameraPermission: 'unknown',
    cameraError: '',
    diagTimerText: 'Idle',
    diagLandmarksText: 'Waiting for camera',
    diagSaveText: 'Idle (0 saved / 0 skipped)',
    targetCount: 20,
    countsByLabel: {},
    verifiedLabels: [],
    totalSamples: 0
  };

  var els = {};

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return API_BASE_URL;
  }

  function generateSessionId() {
    var now = new Date();
    var pad = function (n) {
      return String(n).padStart(2, '0');
    };
    return (
      'sess_' +
      now.getFullYear() +
      pad(now.getMonth() + 1) +
      pad(now.getDate()) +
      '_' +
      pad(now.getHours()) +
      pad(now.getMinutes()) +
      pad(now.getSeconds())
    );
  }

  function cacheElements() {
    els.labelInput = document.getElementById('collector-label-input');
    els.datalist = document.getElementById('collector-verified-labels');
    els.targetInput = document.getElementById('collector-target-input');
    els.sessionInput = document.getElementById('collector-session-input');
    els.startBtn = document.getElementById('collector-start-btn');
    els.stopBtn = document.getElementById('collector-stop-btn');
    els.newSessionBtn = document.getElementById('collector-new-session-btn');
    els.exportLink = document.getElementById('collector-export-link');
    els.statusPill = document.getElementById('collector-status-pill');
    els.statusText = document.getElementById('collector-status-text');
    els.alertBanner = document.getElementById('collector-alert');
    els.alertTitle = document.getElementById('collector-alert-title');
    els.alertMessage = document.getElementById('collector-alert-message');
    els.sessionCount = document.getElementById('collector-session-count');
    els.labelCount = document.getElementById('collector-label-count');
    els.totalCount = document.getElementById('collector-total-count');
    els.progressText = document.getElementById('collector-progress-text');
    els.progressTrack = document.getElementById('collector-progress-track');
    els.progressFill = document.getElementById('collector-progress-fill');
    els.gestureBadges = document.getElementById('collector-gesture-badges');
    els.diagCamera = document.getElementById('collector-diag-camera');
    els.diagTimer = document.getElementById('collector-diag-timer');
    els.diagValidation = document.getElementById('collector-diag-validation');
    els.diagLandmarks = document.getElementById('collector-diag-landmarks');
    els.diagSave = document.getElementById('collector-diag-save');
    els.video = document.getElementById('webcam-video');
    els.captureCanvas = document.getElementById('capture-canvas');

    // Phase 7C Monitoring Dashboard elements
    els.monitorEligibilityPill = document.getElementById('monitor-eligibility-pill');
    els.monitorEligibilityText = document.getElementById('monitor-eligibility-text');
    els.monitorRefreshBtn = document.getElementById('monitor-refresh-btn');
    els.monitorAlert = document.getElementById('monitor-alert');
    els.monitorAlertTitle = document.getElementById('monitor-alert-title');
    els.monitorAlertMessage = document.getElementById('monitor-alert-message');
    els.monitorValidSamples = document.getElementById('monitor-valid-samples');
    els.monitorInvalidSamples = document.getElementById('monitor-invalid-samples');
    els.monitorDuplicateSamples = document.getElementById('monitor-duplicate-samples');
    els.monitorTotalSessions = document.getElementById('monitor-total-sessions');
    els.monitorUniqueGestures = document.getElementById('monitor-unique-gestures');
    els.monitorTrainingStatus = document.getElementById('monitor-training-status');
    els.monitorBreakdownBody = document.getElementById('monitor-breakdown-body');
    els.monitorIssuesList = document.getElementById('monitor-issues-list');
    els.monitorLastUpdated = document.getElementById('monitor-last-updated');
  }

  function showCollectorAlert(title, message, variant) {
    if (!els.alertBanner) return;
    els.alertBanner.classList.remove('alert-banner--error', 'alert-banner--warning', 'alert-banner--success');
    els.alertBanner.classList.add('alert-banner--' + (variant || 'error'));
    els.alertTitle.textContent = title;
    els.alertMessage.textContent = message;
    els.alertBanner.hidden = false;
  }

  function hideCollectorAlert() {
    if (!els.alertBanner) return;
    els.alertBanner.hidden = true;
  }

  function setCollectorStatus(mode, text) {
    if (!els.statusPill || !els.statusText) return;
    els.statusPill.classList.remove('status-pill--info', 'status-pill--success', 'status-pill--danger');
    if (mode === 'recording') {
      els.statusPill.classList.add('status-pill--success');
    } else if (mode === 'error') {
      els.statusPill.classList.add('status-pill--danger');
    } else {
      els.statusPill.classList.add('status-pill--info');
    }
    els.statusText.textContent = text;
  }

  function getNormalizedMatchForInput() {
    if (!els.labelInput) return '';
    var raw = els.labelInput.value.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
    for (var i = 0; i < state.verifiedLabels.length; i++) {
      if (state.verifiedLabels[i].toLowerCase().replace(/[\s_-]+/g, ' ') === raw) {
        return state.verifiedLabels[i];
      }
    }
    return els.labelInput.value.trim();
  }

  function updateProgressUI() {
    var target = Math.max(1, parseInt(els.targetInput ? els.targetInput.value : '20', 10) || 20);
    state.targetCount = target;
    var pct = Math.min(100, Math.round((state.sessionSaved / target) * 100));

    if (els.sessionCount) els.sessionCount.textContent = String(state.sessionSaved);
    if (els.totalCount) els.totalCount.textContent = String(state.totalSamples);

    var labelKey = getNormalizedMatchForInput();
    var currentLabelCount = labelKey && state.countsByLabel[labelKey] ? state.countsByLabel[labelKey] : 0;
    if (els.labelCount) els.labelCount.textContent = String(currentLabelCount);

    if (els.progressText) {
      els.progressText.textContent = state.sessionSaved + ' / ' + target + ' samples (' + pct + '%)';
    }
    if (els.progressFill) {
      els.progressFill.style.width = pct + '%';
    }
    if (els.progressTrack) {
      els.progressTrack.setAttribute('aria-valuenow', String(pct));
    }

    if (els.startBtn) els.startBtn.disabled = state.recording;
    if (els.stopBtn) els.stopBtn.disabled = !state.recording;
    if (els.labelInput) els.labelInput.disabled = state.recording;
    if (els.targetInput) els.targetInput.disabled = state.recording;
    updateDiagnosticsUI();
  }

  function updateDiagnosticsUI() {
    var camSupported = Boolean(window.SignConnectCamera && window.SignConnectCamera.isSupported());
    var camActive = Boolean(window.SignConnectCamera && window.SignConnectCamera.isActive());

    if (els.diagCamera) {
      if (!camSupported) {
        els.diagCamera.textContent = 'Unavailable (Use http://127.0.0.1:5001)';
      } else if (camActive) {
        var w = els.video && els.video.videoWidth ? els.video.videoWidth : 0;
        var h = els.video && els.video.videoHeight ? els.video.videoHeight : 0;
        var ready = els.video ? els.video.readyState : 0;
        els.diagCamera.textContent = w && h
          ? 'Active (' + w + 'x' + h + ', ready=' + ready + ')'
          : 'Starting video stream...';
      } else if (state.cameraError) {
        els.diagCamera.textContent = state.cameraError;
      } else if (state.cameraPermission === 'denied') {
        els.diagCamera.textContent = 'Permission Denied in Browser';
      } else {
        els.diagCamera.textContent = 'Inactive (Perm: ' + state.cameraPermission + ')';
      }
    }

    if (els.diagTimer) {
      els.diagTimer.textContent = state.diagTimerText;
    }

    if (els.diagValidation) {
      var rawLabel = els.labelInput ? els.labelInput.value.trim() : '';
      var sessId = els.sessionInput ? els.sessionInput.value.trim() : '';
      if (!rawLabel) {
        els.diagValidation.textContent = 'Label missing (' + (sessId || 'no session') + ')';
      } else if (state.verifiedLabels.length > 0) {
        var matched = getNormalizedMatchForInput();
        var ok = state.verifiedLabels.indexOf(matched) !== -1;
        els.diagValidation.textContent = ok
          ? 'Valid: "' + matched + '" | ' + (sessId || 'auto')
          : 'Unverified label "' + rawLabel + '"';
      } else {
        els.diagValidation.textContent = '"' + rawLabel + '" | ' + (sessId || 'auto');
      }
    }

    if (els.diagLandmarks) {
      els.diagLandmarks.textContent = state.diagLandmarksText;
    }

    if (els.diagSave) {
      els.diagSave.textContent = state.diagSaveText;
    }
  }

  function refreshCameraPermissionState() {
    if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
      state.cameraPermission = 'unavailable';
      updateDiagnosticsUI();
      return;
    }
    navigator.permissions
      .query({ name: 'camera' })
      .then(function (permStatus) {
        state.cameraPermission = permStatus.state || 'unknown';
        updateDiagnosticsUI();
        permStatus.onchange = function () {
          state.cameraPermission = permStatus.state || 'unknown';
          updateDiagnosticsUI();
        };
      })
      .catch(function () {
        state.cameraPermission = 'prompt';
        updateDiagnosticsUI();
      });
  }

  function renderGestureBadges() {
    if (!els.gestureBadges) return;
    var labels = Object.keys(state.countsByLabel);
    els.gestureBadges.innerHTML = '';

    if (!labels.length) {
      var emptyNote = document.createElement('span');
      emptyNote.className = 'field-hint';
      emptyNote.textContent = 'No landmark samples collected yet.';
      els.gestureBadges.appendChild(emptyNote);
      return;
    }

    labels.forEach(function (label) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-pill';
      if (getNormalizedMatchForInput() === label) {
        btn.classList.add('is-active');
      }
      btn.textContent = label + ' (' + state.countsByLabel[label] + ')';
      btn.addEventListener('click', function () {
        if (state.recording || !els.labelInput) return;
        els.labelInput.value = label;
        updateProgressUI();
        renderGestureBadges();
      });
      els.gestureBadges.appendChild(btn);
    });
  }

  function setMonitorRefreshLoading(isLoading) {
    if (els.monitorRefreshBtn) {
      els.monitorRefreshBtn.disabled = isLoading;
      var span = els.monitorRefreshBtn.querySelector('span');
      if (span) {
        span.textContent = isLoading ? 'Refreshing...' : 'Refresh Dataset Status';
      }
    }
    if (isLoading && els.monitorEligibilityPill && els.monitorEligibilityText) {
      els.monitorEligibilityPill.className = 'status-pill status-pill--info';
      els.monitorEligibilityText.textContent = 'Checking Dataset...';
    }
  }

  function showMonitorAlert(title, message, variant) {
    if (!els.monitorAlert) return;
    els.monitorAlert.classList.remove('alert-banner--error', 'alert-banner--warning', 'alert-banner--success');
    els.monitorAlert.classList.add('alert-banner--' + (variant || 'warning'));
    if (els.monitorAlertTitle) els.monitorAlertTitle.textContent = title;
    if (els.monitorAlertMessage) els.monitorAlertMessage.textContent = message;
    els.monitorAlert.hidden = false;
  }

  function hideMonitorAlert() {
    if (!els.monitorAlert) return;
    els.monitorAlert.hidden = true;
  }

  function renderTargetGestureCard(label, samples, sessions) {
    var lower = label.toLowerCase();
    var badgeEl = document.getElementById('monitor-' + lower + '-badge');
    var samplesEl = document.getElementById('monitor-' + lower + '-samples');
    var sessionsEl = document.getElementById('monitor-' + lower + '-sessions');
    var trackEl = document.getElementById('monitor-' + lower + '-track');
    var fillEl = document.getElementById('monitor-' + lower + '-fill');

    var pct = Math.min(100, Math.round((samples / TARGET_SAMPLES_PER_CLASS) * 100));
    if (samplesEl) samplesEl.textContent = samples + ' / ' + TARGET_SAMPLES_PER_CLASS + ' samples';
    if (sessionsEl) sessionsEl.textContent = sessions + ' / ' + TARGET_SESSIONS_PER_CLASS + ' sessions';
    if (fillEl) fillEl.style.width = pct + '%';
    if (trackEl) trackEl.setAttribute('aria-valuenow', String(pct));

    if (badgeEl) {
      badgeEl.className = 'status-pill';
      if (samples === 0) {
        badgeEl.classList.add('status-pill--info');
        badgeEl.textContent = 'Missing (0)';
      } else if (samples < TARGET_SAMPLES_PER_CLASS) {
        badgeEl.classList.add('status-pill--warning');
        badgeEl.textContent = 'Need ' + (TARGET_SAMPLES_PER_CLASS - samples) + ' more';
      } else if (sessions < TARGET_SESSIONS_PER_CLASS) {
        badgeEl.classList.add('status-pill--warning');
        badgeEl.textContent = 'Need ' + (TARGET_SESSIONS_PER_CLASS - sessions) + ' session(s)';
      } else {
        badgeEl.classList.add('status-pill--success');
        badgeEl.textContent = 'Target Met';
      }
    }
  }

  function renderMonitoringDashboard(summaryData, validateData, userTriggered) {
    var validSamples = typeof validateData.valid_samples === 'number'
      ? validateData.valid_samples
      : (summaryData.total_samples || 0);
    var corruptRows = validateData.missing_landmarks && typeof validateData.missing_landmarks.corrupt_row_count === 'number'
      ? validateData.missing_landmarks.corrupt_row_count
      : 0;
    var exactDups = validateData.duplicates && typeof validateData.duplicates.exact_duplicate_count === 'number'
      ? validateData.duplicates.exact_duplicate_count
      : 0;
    var nearDups = validateData.duplicates && typeof validateData.duplicates.near_duplicate_count === 'number'
      ? validateData.duplicates.near_duplicate_count
      : 0;
    var totalDups = exactDups + nearDups;

    var recSessions = validateData.recording_sessions || {};
    var totalSessions = typeof recSessions.total_sessions === 'number'
      ? recSessions.total_sessions
      : (summaryData.sessions_count || 0);
    var sessionsPerLabel = recSessions.sessions_per_label || {};
    var classBalance = validateData.class_balance || {};
    var countsByLabel = classBalance.counts_by_label || summaryData.counts_by_label || {};
    var uniqueGestures = typeof validateData.unique_gestures === 'number'
      ? validateData.unique_gestures
      : Object.keys(countsByLabel).length;
    var ready = Boolean(validateData.ready_for_training);

    if (els.monitorValidSamples) els.monitorValidSamples.textContent = String(validSamples);
    if (els.monitorInvalidSamples) els.monitorInvalidSamples.textContent = String(corruptRows);
    if (els.monitorDuplicateSamples) {
      els.monitorDuplicateSamples.textContent = totalDups + ' (' + exactDups + ' exact, ' + nearDups + ' near)';
    }
    if (els.monitorTotalSessions) els.monitorTotalSessions.textContent = String(totalSessions);
    if (els.monitorUniqueGestures) els.monitorUniqueGestures.textContent = String(uniqueGestures);
    if (els.monitorTrainingStatus) {
      els.monitorTrainingStatus.textContent = ready ? 'Eligible (Ready)' : 'Not Ready';
    }

    if (els.monitorEligibilityPill && els.monitorEligibilityText) {
      els.monitorEligibilityPill.className = 'status-pill ' + (ready ? 'status-pill--success' : 'status-pill--warning');
      els.monitorEligibilityText.textContent = ready ? 'Eligible for Training' : 'Not Ready for Training';
    }

    TARGET_STATIC_GESTURES.forEach(function (lbl) {
      renderTargetGestureCard(lbl, countsByLabel[lbl] || 0, sessionsPerLabel[lbl] || 0);
    });

    if (els.monitorBreakdownBody) {
      els.monitorBreakdownBody.innerHTML = '';
      var allLabels = Object.keys(countsByLabel);
      if (!allLabels.length) {
        var emptyTr = document.createElement('tr');
        var emptyTd = document.createElement('td');
        emptyTd.colSpan = 4;
        emptyTd.textContent = 'No genuine samples collected yet. Collect C, L, and V using Start Recording above.';
        emptyTr.appendChild(emptyTd);
        els.monitorBreakdownBody.appendChild(emptyTr);
      } else {
        allLabels.forEach(function (lbl) {
          var sCount = countsByLabel[lbl] || 0;
          var sessCount = sessionsPerLabel[lbl] || 0;
          var tr = document.createElement('tr');

          var tdLbl = document.createElement('td');
          tdLbl.textContent = lbl;
          var tdSamples = document.createElement('td');
          tdSamples.textContent = sCount + ' / ' + TARGET_SAMPLES_PER_CLASS;
          var tdSessions = document.createElement('td');
          tdSessions.textContent = sessCount + ' / ' + TARGET_SESSIONS_PER_CLASS;
          var tdStatus = document.createElement('td');
          var gaps = [];
          if (sCount < TARGET_SAMPLES_PER_CLASS) gaps.push('Needs ' + (TARGET_SAMPLES_PER_CLASS - sCount) + ' sample(s)');
          if (sessCount < TARGET_SESSIONS_PER_CLASS) gaps.push('Needs ' + (TARGET_SESSIONS_PER_CLASS - sessCount) + ' session(s)');
          tdStatus.textContent = gaps.length ? gaps.join(', ') : 'Eligible';

          tr.appendChild(tdLbl);
          tr.appendChild(tdSamples);
          tr.appendChild(tdSessions);
          tr.appendChild(tdStatus);
          els.monitorBreakdownBody.appendChild(tr);
        });
      }
    }

    var missingTargetLabels = TARGET_STATIC_GESTURES.filter(function (lbl) {
      return !countsByLabel[lbl];
    });
    var diagnosticItems = [];
    if (missingTargetLabels.length) {
      diagnosticItems.push('Missing target static gestures: ' + missingTargetLabels.join(', '));
    }
    if (Array.isArray(validateData.issues)) {
      validateData.issues.forEach(function (item) {
        diagnosticItems.push(item);
      });
    }

    if (els.monitorIssuesList) {
      els.monitorIssuesList.innerHTML = '';
      if (!diagnosticItems.length && ready) {
        var okLi = document.createElement('li');
        okLi.textContent = 'All dataset validation checks passed (balanced, multi-session, zero corrupt rows).';
        els.monitorIssuesList.appendChild(okLi);
      } else {
        diagnosticItems.forEach(function (text) {
          var li = document.createElement('li');
          li.textContent = text;
          els.monitorIssuesList.appendChild(li);
        });
      }
    }

    if (els.monitorLastUpdated) {
      els.monitorLastUpdated.textContent = 'Updated ' + new Date().toLocaleTimeString();
    }

    if (ready) {
      showMonitorAlert(
        'Dataset Ready for Training',
        validSamples + ' valid samples across ' + uniqueGestures + ' classes and ' + totalSessions + ' distinct sessions meet all training requirements.',
        'success'
      );
    } else if (validSamples === 0) {
      showMonitorAlert(
        'Dataset Collection Pending',
        'No genuine samples exist yet. Collect at least 30 samples across 3+ sessions for C, L, and V before training.',
        'warning'
      );
    } else if (userTriggered || diagnosticItems.length) {
      showMonitorAlert(
        'More Samples Needed Before Training',
        diagnosticItems[0] || 'Continue recording until all target classes reach 30+ samples and 3+ sessions.',
        'warning'
      );
    } else {
      hideMonitorAlert();
    }
  }

  async function refreshDatasetSummary(userTriggered) {
    var seq = ++state.summarySeq;
    setMonitorRefreshLoading(true);
    try {
      var base = getApiBaseUrl();
      var responses = await Promise.all([
        fetch(base + '/api/sign/dataset/summary', { method: 'GET', cache: 'no-store' }),
        fetch(base + '/api/sign/dataset/validate', { method: 'GET', cache: 'no-store' })
      ]);

      var summaryResp = responses[0];
      var validateResp = responses[1];

      if (!summaryResp.ok || !validateResp.ok) {
        throw new Error(
          'Backend returned HTTP ' + (!summaryResp.ok ? summaryResp.status : validateResp.status)
        );
      }

      var data = await summaryResp.json();
      var validateData = await validateResp.json();
      if (!data.success || !validateData.success) {
        throw new Error(data.error || validateData.error || 'Dataset validation API returned an error.');
      }

      if (seq !== state.summarySeq) {
        return;
      }

      state.totalSamples = data.total_samples || 0;
      state.countsByLabel = data.counts_by_label || {};
      state.verifiedLabels = Array.isArray(data.verified_labels) ? data.verified_labels : [];

      if (els.datalist) {
        els.datalist.innerHTML = '';
        state.verifiedLabels.forEach(function (lbl) {
          var opt = document.createElement('option');
          opt.value = lbl;
          els.datalist.appendChild(opt);
        });
      }

      updateProgressUI();
      renderGestureBadges();
      renderMonitoringDashboard(data, validateData, Boolean(userTriggered));
    } catch (err) {
      if (els.monitorEligibilityPill && els.monitorEligibilityText) {
        els.monitorEligibilityPill.className = 'status-pill status-pill--danger';
        els.monitorEligibilityText.textContent = 'API Error';
      }
      showMonitorAlert(
        'Unable to Load Dataset Status',
        (err && err.message ? err.message + '. ' : '') + 'Ensure the Flask backend is running on http://127.0.0.1:5001.',
        'error'
      );
      if (els.monitorIssuesList) {
        els.monitorIssuesList.innerHTML = '<li>Dataset summary/validation API request failed.</li>';
      }
    } finally {
      setMonitorRefreshLoading(false);
    }
  }

  function stopRecording(reasonMessage, variant) {
    state.recording = false;
    window.SignConnectDatasetRecording = false;
    window.clearTimeout(state.timerId);
    state.timerId = null;
    state.diagTimerText = 'Stopped (' + state.timerTicks + ' ticks)';

    setCollectorStatus('idle', 'Collector Idle');
    updateProgressUI();

    if (reasonMessage) {
      showCollectorAlert(
        variant === 'success' ? 'Recording Complete' : 'Recording Stopped',
        reasonMessage,
        variant || 'success'
      );
    }
  }

  function scheduleNextCapture() {
    if (!state.recording) return;
    window.clearTimeout(state.timerId);
    state.diagTimerText = 'Active (' + CAPTURE_INTERVAL_MS + ' ms loop, tick #' + state.timerTicks + ')';
    updateDiagnosticsUI();
    state.timerId = window.setTimeout(captureSingleSample, CAPTURE_INTERVAL_MS);
  }

  async function captureSingleSample() {
    if (!state.recording || state.inFlight) return;
    if (!window.SignConnectCamera || !window.SignConnectCamera.isActive()) {
      state.diagLandmarksText = 'Camera inactive';
      state.diagSaveText = 'Stopped: Webcam inactive';
      stopRecording('Webcam is inactive. Start Camera before recording.', 'warning');
      return;
    }

    state.timerTicks += 1;
    var frameDataUrl = window.SignConnectCamera.captureFrameDataUrl(els.video, els.captureCanvas, 0.72);
    if (!frameDataUrl) {
      var ready = els.video ? els.video.readyState : 0;
      state.diagTimerText = 'Waiting video frame (tick #' + state.timerTicks + ', ready=' + ready + ')';
      updateDiagnosticsUI();
      scheduleNextCapture();
      return;
    }

    var rawLabel = els.labelInput ? els.labelInput.value.trim() : '';
    var sessionId = els.sessionInput ? els.sessionInput.value.trim() : '';

    state.inFlight = true;
    state.attempted += 1;
    state.diagTimerText = 'Tick #' + state.timerTicks + ' — POST /api/sign/dataset/collect';
    state.diagSaveText = 'Uploading frame #' + state.attempted + '...';
    updateDiagnosticsUI();

    try {
      var resp = await fetch(getApiBaseUrl() + '/api/sign/dataset/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: frameDataUrl,
          gesture_label: rawLabel,
          session_id: sessionId
        })
      });

      var data = null;
      try {
        data = await resp.json();
      } catch (_jsonErr) {
        data = null;
      }

      if (!resp.ok || !data || !data.success) {
        var errMsg = (data && (data.error || data.message)) || ('Backend returned HTTP ' + resp.status);
        if (resp.status >= 500) {
          state.diagSaveText = 'HTTP ' + resp.status + ' Save Failed: ' + errMsg;
          stopRecording(errMsg, 'error');
          setCollectorStatus('error', 'Save Failed');
          return;
        }
        if (resp.status === 400 && /unverified gesture label|gesture label is required/i.test(errMsg)) {
          state.diagSaveText = 'HTTP 400 Invalid Label';
          stopRecording(errMsg, 'error');
          setCollectorStatus('error', 'Invalid Label');
          return;
        }
        state.sessionSkipped += 1;
        var noHand = /no hands? detected/i.test(errMsg);
        state.diagLandmarksText = noHand
          ? '0 hands detected (frame skipped)'
          : 'Skipped: ' + errMsg;
        state.diagSaveText = 'Skipped #' + state.sessionSkipped + ' (HTTP ' + resp.status + ', ' + state.sessionSaved + ' saved)';
        if (noHand && window.SignConnectRecognition && typeof window.SignConnectRecognition.renderResult === 'function') {
          window.SignConnectRecognition.renderResult({
            hands_detected: 0,
            hands: [],
            landmarks_per_hand: 0,
            processing_ms: 0,
            status_message: errMsg
          });
        }
        if (!state.recording) {
          updateDiagnosticsUI();
          return;
        }
        setCollectorStatus('recording', 'Recording (' + state.sessionSaved + '/' + state.targetCount + ')');
        showCollectorAlert('Frame Skipped', errMsg, 'warning');
        updateDiagnosticsUI();
        return;
      }

      if (
        !data ||
        data.success !== true ||
        data.persisted !== true ||
        !data.sample_id ||
        typeof data.total_samples !== 'number'
      ) {
        state.diagSaveText = 'Save Unconfirmed (missing persisted=true)';
        stopRecording(
          'Backend did not confirm CSV disk persistence for this sample. Check ai/dataset/isl_landmarks.csv permissions.',
          'error'
        );
        setCollectorStatus('error', 'Save Failed');
        return;
      }

      hideCollectorAlert();
      state.sessionSaved += 1;
      state.totalSamples = data.total_samples;
      state.countsByLabel = data.counts_by_label || {};
      if (els.labelInput && data.gesture_label) {
        els.labelInput.value = data.gesture_label;
      }

      var detectedHands = data.hands_detected || data.hand_count || 0;
      var ptsPerHand = data.landmarks_per_hand || 21;
      state.diagLandmarksText = detectedHands + ' hand(s), ' + ptsPerHand + ' pts/hand (' + (data.processing_ms || 0) + ' ms)';
      state.diagSaveText = 'HTTP 201 Saved ' + data.sample_id + ' (' + state.sessionSaved + ' saved / ' + state.sessionSkipped + ' skipped)';

      if (window.SignConnectRecognition && typeof window.SignConnectRecognition.renderResult === 'function') {
        window.SignConnectRecognition.renderResult({
          hands_detected: detectedHands,
          hands: data.hands || [],
          landmarks_per_hand: ptsPerHand,
          processing_ms: data.processing_ms || 0,
          status_message: 'Saved sample #' + data.label_count + ' (' + data.sample_id + ') for "' + data.gesture_label + '" to CSV.'
        });
      }

      if (!state.recording) {
        await refreshDatasetSummary(false);
        return;
      }

      setCollectorStatus('recording', 'Recording (' + state.sessionSaved + '/' + state.targetCount + ')');
      updateProgressUI();
      renderGestureBadges();
      await refreshDatasetSummary(false);

      if (state.recording && state.sessionSaved >= state.targetCount) {
        stopRecording(
          'Collected ' + state.sessionSaved + ' genuine landmark samples for "' + data.gesture_label + '".',
          'success'
        );
        return;
      }
    } catch (err) {
      state.diagSaveText = 'Network / API Error';
      stopRecording('Unable to reach Flask dataset API at http://127.0.0.1:5001.', 'error');
      setCollectorStatus('error', 'API Error');
      return;
    } finally {
      state.inFlight = false;
      if (state.recording) {
        scheduleNextCapture();
      }
    }
  }

  function startRecording() {
    hideCollectorAlert();

    var rawLabel = els.labelInput ? els.labelInput.value.trim() : '';
    if (!rawLabel) {
      showCollectorAlert(
        'Gesture Label Required',
        'Enter or select a verified ISL gesture label (e.g., Hello, Help, Thank You, A–Z) before starting.',
        'warning'
      );
      if (els.labelInput) els.labelInput.focus();
      return;
    }

    if (state.verifiedLabels.length > 0) {
      var matched = getNormalizedMatchForInput();
      var isVerified = state.verifiedLabels.indexOf(matched) !== -1;
      if (!isVerified) {
        showCollectorAlert(
          'Unverified ISL Label',
          'Please pick a gesture label from the verified ISL reference dropdown (A–Z or 24 verified words).',
          'error'
        );
        if (els.labelInput) els.labelInput.focus();
        return;
      }
      if (els.labelInput) els.labelInput.value = matched;
    }

    var target = parseInt(els.targetInput ? els.targetInput.value : '20', 10);
    if (!target || target < 1 || target > 100) {
      showCollectorAlert(
        'Invalid Target Count',
        'Target sample count must be between 1 and 100 per recording session.',
        'warning'
      );
      return;
    }

    if (!window.SignConnectCamera || !window.SignConnectCamera.isActive()) {
      showCollectorAlert(
        'Start Webcam First',
        'Click "Start Camera" above and position your hand(s) in view before recording landmark samples.',
        'warning'
      );
      return;
    }

    if (els.sessionInput && !els.sessionInput.value.trim()) {
      els.sessionInput.value = generateSessionId();
    }

    state.recording = true;
    state.sessionSaved = 0;
    state.sessionSkipped = 0;
    state.attempted = 0;
    state.timerTicks = 0;
    state.diagTimerText = 'Starting capture loop...';
    state.diagSaveText = 'Starting recording...';
    state.targetCount = target;
    window.SignConnectDatasetRecording = true;

    setCollectorStatus('recording', 'Recording (0/' + target + ')');
    updateProgressUI();
    captureSingleSample();
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    if (els.sessionInput && !els.sessionInput.value) {
      els.sessionInput.value = generateSessionId();
    }
    if (els.exportLink) {
      els.exportLink.href = getApiBaseUrl() + '/api/sign/dataset/export';
    }

    refreshCameraPermissionState();
    refreshDatasetSummary(false);

    if (els.monitorRefreshBtn) {
      els.monitorRefreshBtn.addEventListener('click', function () {
        refreshDatasetSummary(true);
      });
    }

    if (els.startBtn) {
      els.startBtn.addEventListener('click', startRecording);
    }
    if (els.stopBtn) {
      els.stopBtn.addEventListener('click', function () {
        stopRecording(
          'Recording paused/stopped (' + state.sessionSaved + ' samples saved this session).',
          'success'
        );
      });
    }
    if (els.newSessionBtn && els.sessionInput) {
      els.newSessionBtn.addEventListener('click', function () {
        if (state.recording) return;
        els.sessionInput.value = generateSessionId();
        state.sessionSaved = 0;
        updateProgressUI();
        hideCollectorAlert();
      });
    }
    if (els.labelInput) {
      els.labelInput.addEventListener('input', function () {
        updateProgressUI();
        renderGestureBadges();
      });
    }
    if (els.targetInput) {
      els.targetInput.addEventListener('input', updateProgressUI);
    }

    window.addEventListener('signconnect:camera-started', function () {
      state.cameraError = '';
      state.diagLandmarksText = 'Camera active — detecting landmarks...';
      refreshCameraPermissionState();
    });

    window.addEventListener('signconnect:camera-error', function (evt) {
      var detail = (evt && evt.detail) || {};
      state.cameraError = detail.title || 'Camera Error';
      state.diagLandmarksText = detail.message || 'Camera blocked';
      refreshCameraPermissionState();
    });

    window.addEventListener('signconnect:landmarks-updated', function (evt) {
      if (state.recording) return;
      var d = (evt && evt.detail) || {};
      var handsCount = d.hands_detected || 0;
      state.diagLandmarksText = handsCount > 0
        ? handsCount + ' hand(s), ' + (d.landmarks_per_hand || 21) + ' pts/hand'
        : '0 hands detected in frame';
      updateDiagnosticsUI();
    });

    window.addEventListener('signconnect:camera-stopped', function () {
      state.cameraError = '';
      state.diagLandmarksText = 'Camera stopped';
      if (state.recording) {
        stopRecording('Camera was stopped; recording ended cleanly.', 'warning');
      } else {
        updateDiagnosticsUI();
      }
    });
  });
})();

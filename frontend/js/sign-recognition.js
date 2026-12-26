/**
 * sign-recognition.js
 * Sends live webcam frames sequentially to the Flask MediaPipe backend,
 * draws the 21 hand landmarks per detected hand onto the overlay canvas,
 * manages Stitch Sign-to-Text controls (Start/Pause/Stop/Capture/Copy/Speak/Clear),
 * and displays genuine recognition results and history without fake predictions.
 */

(function () {
  'use strict';

  // Standard MediaPipe 21-point hand skeleton connections
  var HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17]
  ];

  var FRAME_INTERVAL_MS = 280;
  var RECENT_GESTURES_KEY = 'signconnect_recent_gestures';
  var MAX_RECENT_GESTURES = 15;

  var state = {
    running: false,
    paused: false,
    inFlight: false,
    backendConnected: false,
    modelTrained: false,
    loopTimer: null,
    consecutiveErrors: 0,
    recognizedTokens: [],
    lastLoggedGesture: '',
    lastLoggedAt: 0
  };

  var els = {};

  var API_BASE_URL = 'http://127.0.0.1:5001';

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return API_BASE_URL;
  }

  function cacheElements() {
    els.startBtn = document.getElementById('start-camera-btn');
    els.stopBtn = document.getElementById('stop-camera-btn');
    els.captureGestureBtn = document.getElementById('capture-gesture-btn');
    els.recheckBackendBtn = document.getElementById('recheck-backend-btn');
    els.overlayToggle = document.getElementById('toggle-overlay-checkbox');

    els.startTranslationBtn = document.getElementById('start-translation-btn');
    els.pauseTranslationBtn = document.getElementById('pause-translation-btn');
    els.stopTranslationBtn = document.getElementById('stop-translation-btn');
    els.clearResultsBtn = document.getElementById('clear-results-btn');
    els.translationBadge = document.getElementById('translation-state-badge');

    els.statusCard = document.getElementById('camera-status-card');
    els.statusText = document.getElementById('camera-status-text');
    els.permissionPill = document.getElementById('camera-permission-pill');
    els.permissionText = document.getElementById('camera-permission-text');

    els.alertBanner = document.getElementById('sign-alert');
    els.alertTitle = document.getElementById('sign-alert-title');
    els.alertMessage = document.getElementById('sign-alert-message');

    els.backendStatusPill = document.getElementById('backend-status-pill');
    els.backendStatusText = document.getElementById('backend-status-text');
    els.processingStatusText = document.getElementById('processing-status-text');

    els.cameraStage = document.getElementById('camera-stage');
    els.cameraPlaceholder = document.getElementById('camera-placeholder');
    els.video = document.getElementById('webcam-video');
    els.overlayCanvas = document.getElementById('landmark-overlay');
    els.captureCanvas = document.getElementById('capture-canvas');

    els.handDetectionPill = document.getElementById('hand-detection-pill');
    els.handDetectionBadge = document.getElementById('hand-detection-badge');

    els.gestureOutputBox = document.getElementById('gesture-output-box');
    els.recognizedTextOutput = document.getElementById('recognized-text-output');
    els.gestureOutputText = document.getElementById('gesture-output-text');
    els.gestureOutputNote = document.getElementById('gesture-output-note');
    els.confidenceBadge = document.getElementById('confidence-badge');
    els.confidenceValueText = document.getElementById('confidence-value-text');
    els.modelReadinessNote = document.getElementById('model-readiness-note');

    els.speakTextBtn = document.getElementById('speak-text-btn');
    els.copyTextBtn = document.getElementById('copy-text-btn');
    els.clearTextBtn = document.getElementById('clear-text-btn');

    els.latencyPill = document.getElementById('latency-pill');
    els.statHandsCount = document.getElementById('stat-hands-count');
    els.statPointsCount = document.getElementById('stat-points-count');
    els.statHandedness = document.getElementById('stat-handedness');
    els.landmarkList = document.getElementById('landmark-coordinates-list');

    els.recentGesturesBody = document.getElementById('recent-gestures-body');
    els.clearGestureHistoryBtn = document.getElementById('clear-gesture-history-btn');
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
    if (!els.alertBanner) return;
    els.alertBanner.hidden = true;
  }

  function setStatus(mode, label) {
    if (!els.statusCard || !els.statusText) return;
    els.statusCard.classList.remove('is-active', 'is-paused', 'is-error');
    if (mode === 'active') {
      els.statusCard.classList.add('is-active');
    } else if (mode === 'loading' || mode === 'paused') {
      els.statusCard.classList.add('is-paused');
    } else if (mode === 'error') {
      els.statusCard.classList.add('is-error');
    }
    els.statusText.textContent = label;
  }

  function setPermissionIndicator(permState) {
    if (!els.permissionPill || !els.permissionText) return;
    els.permissionPill.classList.remove('status-pill--info', 'status-pill--success', 'status-pill--danger', 'status-pill--warning');
    var normalized = String(permState || 'prompt').toLowerCase();

    if (normalized === 'granted') {
      els.permissionPill.classList.add('status-pill--success');
      els.permissionText.textContent = 'Permission: Granted';
    } else if (normalized === 'denied') {
      els.permissionPill.classList.add('status-pill--danger');
      els.permissionText.textContent = 'Permission: Denied';
    } else if (normalized === 'unavailable') {
      els.permissionPill.classList.add('status-pill--warning');
      els.permissionText.textContent = 'Permission: Unsupported';
    } else {
      els.permissionPill.classList.add('status-pill--info');
      els.permissionText.textContent = 'Permission: Prompt';
    }
  }

  function initCameraPermissionWatcher() {
    if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
      setPermissionIndicator(
        window.SignConnectCamera && window.SignConnectCamera.isSupported() ? 'prompt' : 'unavailable'
      );
      return;
    }
    navigator.permissions
      .query({ name: 'camera' })
      .then(function (status) {
        setPermissionIndicator(status.state);
        status.onchange = function () {
          setPermissionIndicator(status.state);
        };
      })
      .catch(function () {
        setPermissionIndicator('prompt');
      });
  }

  function updateTranslationControlButtons() {
    if (els.translationBadge) {
      els.translationBadge.className = 'status-pill';
      if (state.running && !state.paused) {
        els.translationBadge.classList.add('status-pill--success');
        els.translationBadge.textContent = 'Translating';
      } else if (state.running && state.paused) {
        els.translationBadge.classList.add('status-pill--warning');
        els.translationBadge.textContent = 'Paused';
      } else {
        els.translationBadge.classList.add('status-pill--info');
        els.translationBadge.textContent = 'Idle';
      }
    }

    if (els.startTranslationBtn) {
      els.startTranslationBtn.disabled = state.running && !state.paused;
    }
    if (els.pauseTranslationBtn) {
      els.pauseTranslationBtn.disabled = !state.running || state.paused;
    }
    if (els.stopTranslationBtn) {
      els.stopTranslationBtn.disabled = !state.running;
    }
  }

  function setBackendIndicator(connected, text) {
    state.backendConnected = connected;
    if (!els.backendStatusPill || !els.backendStatusText) return;
    els.backendStatusPill.classList.remove('status-pill--info', 'status-pill--success', 'status-pill--danger');
    els.backendStatusPill.classList.add(connected ? 'status-pill--success' : 'status-pill--danger');
    els.backendStatusText.textContent = text;
  }

  function getRecognizedTextString() {
    return state.recognizedTokens.join(' ').trim();
  }

  function renderRecognizedTextOutput(latestConfidence) {
    if (!els.recognizedTextOutput) return;
    var combined = getRecognizedTextString();

    if (!combined) {
      els.recognizedTextOutput.textContent = 'Waiting for recognized ISL gesture output...';
      els.recognizedTextOutput.classList.add('is-empty');
    } else {
      els.recognizedTextOutput.textContent = combined;
      els.recognizedTextOutput.classList.remove('is-empty');
    }

    if (els.confidenceBadge && els.confidenceValueText) {
      if (state.modelTrained && typeof latestConfidence === 'number') {
        els.confidenceValueText.textContent = (latestConfidence * 100).toFixed(1) + '%';
        els.confidenceBadge.hidden = false;
      } else {
        els.confidenceValueText.textContent = '--';
        els.confidenceBadge.hidden = true;
      }
    }
  }

  function loadRecentGestures() {
    try {
      var raw = sessionStorage.getItem(RECENT_GESTURES_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  function saveRecentGestures(items) {
    try {
      sessionStorage.setItem(RECENT_GESTURES_KEY, JSON.stringify(items));
    } catch (err) {
      // Ignore storage failures safely
    }
  }

  function renderRecentGestures() {
    if (!els.recentGesturesBody) return;
    var items = loadRecentGestures();
    els.recentGesturesBody.innerHTML = '';

    if (!items.length) {
      var emptyTr = document.createElement('tr');
      var emptyTd = document.createElement('td');
      emptyTd.colSpan = 3;
      emptyTd.className = 'stitch-table-empty';
      emptyTd.textContent =
        'No recognized gestures recorded yet. Verified ISL detections appear here once a trained gesture model is available.';
      emptyTr.appendChild(emptyTd);
      els.recentGesturesBody.appendChild(emptyTr);
      return;
    }

    items.forEach(function (entry) {
      var tr = document.createElement('tr');

      var tdName = document.createElement('td');
      var strong = document.createElement('strong');
      strong.textContent = entry.gesture || '--';
      tdName.appendChild(strong);

      var tdText = document.createElement('td');
      tdText.textContent = entry.text || entry.gesture || '--';

      var tdTime = document.createElement('td');
      tdTime.textContent = entry.timestamp || '--';

      tr.appendChild(tdName);
      tr.appendChild(tdText);
      tr.appendChild(tdTime);
      els.recentGesturesBody.appendChild(tr);
    });
  }

  function recordRecognizedGesture(gestureName, confidence) {
    var cleanName = String(gestureName || '').trim();
    if (!cleanName) return;

    var nowMs = Date.now();
    // Append token if different from previous token or separated by >2s hold
    var lastToken = state.recognizedTokens.length
      ? state.recognizedTokens[state.recognizedTokens.length - 1]
      : '';
    if (cleanName !== lastToken || nowMs - state.lastLoggedAt > 2500) {
      state.recognizedTokens.push(cleanName);
      state.lastLoggedGesture = cleanName;
      state.lastLoggedAt = nowMs;

      var now = new Date();
      var items = loadRecentGestures();
      var textSummary =
        typeof confidence === 'number'
          ? cleanName + ' (' + (confidence * 100).toFixed(1) + '%)'
          : cleanName;

      items.unshift({
        gesture: cleanName,
        text: textSummary,
        timestamp:
          now.toLocaleDateString() +
          ' ' +
          now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      });
      saveRecentGestures(items.slice(0, MAX_RECENT_GESTURES));
      renderRecentGestures();

      if (typeof window.saveSignConnectTranslationHistory === 'function') {
        window.saveSignConnectTranslationHistory({
          translation_type: 'Sign-to-Text',
          original_input: 'ISL Hand Gesture (' + cleanName + ')',
          translated_output: textSummary,
          language: 'Indian Sign Language (ISL)',
          status: 'Completed'
        });
      }
    }
  }

  function clearOverlay() {
    if (!els.overlayCanvas) return;
    var ctx = els.overlayCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, els.overlayCanvas.width, els.overlayCanvas.height);
    }
  }

  function drawHandLandmarks(hands) {
    if (!els.overlayCanvas || !els.video) return;
    if (els.overlayToggle && !els.overlayToggle.checked) {
      clearOverlay();
      return;
    }

    var width = els.video.videoWidth || 640;
    var height = els.video.videoHeight || 480;
    if (els.overlayCanvas.width !== width || els.overlayCanvas.height !== height) {
      els.overlayCanvas.width = width;
      els.overlayCanvas.height = height;
    }

    var ctx = els.overlayCanvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    if (!hands || !hands.length) return;

    hands.forEach(function (hand, handIdx) {
      var points = hand.landmarks || [];
      if (!points.length) return;

      // Distinct accessible colors for Hand 1 (sky blue) and Hand 2 (emerald)
      var lineColor = handIdx === 0 ? '#38bdf8' : '#4ade80';
      var dotColor = handIdx === 0 ? '#ffffff' : '#fef08a';

      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 3;
      HAND_CONNECTIONS.forEach(function (pair) {
        var start = points[pair[0]];
        var end = points[pair[1]];
        if (!start || !end) return;
        ctx.beginPath();
        ctx.moveTo(start.x * width, start.y * height);
        ctx.lineTo(end.x * width, end.y * height);
        ctx.stroke();
      });

      points.forEach(function (pt, idx) {
        ctx.beginPath();
        ctx.arc(pt.x * width, pt.y * height, idx === 0 ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0b1f3a';
        ctx.stroke();
      });
    });
  }

  function renderDetectionResult(data) {
    var handsCount = data.hands_detected || 0;
    var hands = data.hands || [];
    state.modelTrained = Boolean(data.model_trained);

    if (els.latencyPill) {
      els.latencyPill.textContent = (data.processing_ms || 0) + ' ms';
    }
    if (els.statHandsCount) {
      els.statHandsCount.textContent = handsCount + ' / ' + (data.max_hands || 2);
    }
    if (els.statPointsCount) {
      els.statPointsCount.textContent = String(data.landmarks_per_hand || 0);
    }
    if (els.statHandedness) {
      els.statHandedness.textContent = hands.length
        ? hands.map(function (h) { return h.handedness; }).join(', ')
        : '--';
    }

    if (els.handDetectionPill && els.handDetectionBadge) {
      els.handDetectionPill.classList.remove('status-pill--info', 'status-pill--success');
      els.handDetectionPill.classList.add(handsCount > 0 ? 'status-pill--success' : 'status-pill--info');
      els.handDetectionBadge.textContent =
        handsCount === 0
          ? 'No Hand Detected'
          : handsCount + (handsCount === 1 ? ' Hand Detected' : ' Hands Detected');
    }

    if (data.model_trained && data.recognized_gesture) {
      recordRecognizedGesture(data.recognized_gesture, data.confidence);
    }
    renderRecognizedTextOutput(data.model_trained ? data.confidence : null);

    if (els.gestureOutputBox && els.gestureOutputText && els.gestureOutputNote) {
      els.gestureOutputBox.classList.toggle('is-hand-detected', handsCount > 0);
      if (data.recognized_gesture) {
        els.gestureOutputText.textContent = data.recognized_gesture;
      } else {
        els.gestureOutputText.textContent =
          data.status_message || 'Hand detected – gesture recognition model not trained yet.';
      }
      if (data.translation_note) {
        els.gestureOutputNote.textContent = data.translation_note;
      }
    }

    if (els.landmarkList) {
      if (!hands.length) {
        els.landmarkList.textContent = 'No hand landmarks detected in the current frame.';
      } else {
        var lines = [];
        hands.forEach(function (hand) {
          lines.push(
            'Hand #' + (hand.hand_index + 1) +
            ' (' + hand.handedness + ', conf: ' + hand.confidence +
            ', points: ' + hand.landmark_count + ')'
          );
          (hand.landmarks || []).forEach(function (lm) {
            lines.push(
              '  [' + String(lm.id).padStart(2, '0') + '] ' +
              lm.name.padEnd(18, ' ') +
              ' x=' + lm.x.toFixed(4) +
              ' y=' + lm.y.toFixed(4) +
              ' z=' + lm.z.toFixed(4)
            );
          });
        });
        els.landmarkList.textContent = lines.join('\n');
      }
    }

    drawHandLandmarks(hands);
    window.dispatchEvent(new CustomEvent('signconnect:landmarks-updated', { detail: data }));
  }

  function resetDetectionUI() {
    clearOverlay();
    if (els.handDetectionPill && els.handDetectionBadge) {
      els.handDetectionPill.classList.remove('status-pill--success');
      els.handDetectionPill.classList.add('status-pill--info');
      els.handDetectionBadge.textContent = 'No Hand Detected';
    }
    if (els.gestureOutputBox) {
      els.gestureOutputBox.classList.remove('is-hand-detected');
    }
    if (els.gestureOutputText) {
      els.gestureOutputText.textContent =
        'Start the camera and place your hand in view to inspect hand tracking status.';
    }
    if (els.statHandsCount) els.statHandsCount.textContent = '0 / 2';
    if (els.statPointsCount) els.statPointsCount.textContent = '0';
    if (els.statHandedness) els.statHandedness.textContent = '--';
    if (els.latencyPill) els.latencyPill.textContent = '0 ms';
    if (els.landmarkList) els.landmarkList.textContent = 'Waiting for hand detection...';
  }

  async function checkModelStatus() {
    if (!els.modelReadinessNote) return;
    try {
      var response = await fetch(getApiBaseUrl() + '/api/sign/model/status', { method: 'GET' });
      var data = await response.json();

      if (!response.ok || !data.success) {
        els.modelReadinessNote.classList.remove('is-ready');
        els.modelReadinessNote.textContent = 'Could not verify ISL gesture model status.';
        return;
      }

      state.modelTrained = Boolean(data.model_trained);
      if (data.model_trained) {
        els.modelReadinessNote.classList.add('is-ready');
        var classes = Array.isArray(data.class_labels) ? data.class_labels.join(', ') : '';
        var acc =
          data.metrics && typeof data.metrics.test_accuracy === 'number'
            ? ' (test accuracy ' + (data.metrics.test_accuracy * 100).toFixed(1) + '%)'
            : '';
        els.modelReadinessNote.textContent =
          'Trained ISL static gesture model active' +
          (classes ? ': ' + classes : '') +
          acc +
          '.';
      } else {
        els.modelReadinessNote.classList.remove('is-ready');
        els.modelReadinessNote.textContent =
          'Model Status: Trained ISL gesture model is not available yet (isl_gesture_model.pkl missing). Live MediaPipe 21-point hand tracking is active without fabricated predictions.';
      }
      renderRecognizedTextOutput(null);
    } catch (err) {
      els.modelReadinessNote.classList.remove('is-ready');
      els.modelReadinessNote.textContent = 'Model status unavailable while Flask backend is offline.';
    }
  }

  async function checkBackendHealth() {
    var apiBase = getApiBaseUrl();
    setBackendIndicator(false, 'Checking Flask backend...');

    try {
      var response = await fetch(apiBase + '/api/sign/health', { method: 'GET' });
      var data = await response.json();

      if (!response.ok || !data.success) {
        var detail = data.error || data.message || ('HTTP ' + response.status);
        setBackendIndicator(false, 'Backend Error: ' + detail);
        return false;
      }

      state.modelTrained = Boolean(data.gesture_model_trained);
      setBackendIndicator(
        true,
        'Backend Connected (' + data.landmarks_per_hand + ' landmarks, max ' + data.max_hands + ' hands)'
      );
      checkModelStatus();
      return true;
    } catch (err) {
      setBackendIndicator(false, 'Backend Offline (Start Flask on port 5001)');
      return false;
    }
  }

  async function sendSingleFrame(manualCapture) {
    if (!window.SignConnectCamera || !window.SignConnectCamera.isActive()) {
      return null;
    }
    if (!manualCapture && (!state.running || state.paused || state.inFlight)) {
      return null;
    }
    if (manualCapture && state.inFlight) {
      return null;
    }

    if (!manualCapture && window.SignConnectDatasetRecording) {
      scheduleNextFrame();
      return null;
    }

    var frameDataUrl = window.SignConnectCamera.captureFrameDataUrl(
      els.video,
      els.captureCanvas,
      0.72
    );

    if (!frameDataUrl) {
      if (!manualCapture && state.running && !state.paused) {
        scheduleNextFrame();
      }
      return null;
    }

    state.inFlight = true;
    if (els.processingStatusText) {
      els.processingStatusText.textContent = manualCapture
        ? 'Processing: Capturing single gesture frame...'
        : 'Processing: Detecting hand landmarks...';
    }

    try {
      var response = await fetch(getApiBaseUrl() + '/api/sign/detect-landmarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: frameDataUrl })
      });

      var data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Landmark detection request failed.');
      }

      state.consecutiveErrors = 0;
      if (!state.backendConnected) {
        setBackendIndicator(true, 'Backend Connected');
      }
      hideAlert();
      renderDetectionResult(data);

      if (els.processingStatusText) {
        els.processingStatusText.textContent = state.paused
          ? 'Processing: Paused (Camera Live)'
          : 'Processing: Active (' + data.processing_ms + ' ms/frame)';
      }
      return data;
    } catch (err) {
      state.consecutiveErrors += 1;
      setBackendIndicator(false, 'Backend Connection Error');
      if (els.processingStatusText) {
        els.processingStatusText.textContent = 'Processing: Backend connection failed';
      }

      if (manualCapture || state.consecutiveErrors >= 2) {
        showAlert(
          'Backend Connection Error',
          'Cannot reach the Flask hand-tracking API at http://127.0.0.1:5001. Ensure "python backend/app.py" is running on port 5001.',
          'error'
        );
      }
      return null;
    } finally {
      state.inFlight = false;
      if (!manualCapture && state.running && !state.paused) {
        scheduleNextFrame();
      }
    }
  }

  function scheduleNextFrame() {
    window.clearTimeout(state.loopTimer);
    if (!state.running || state.paused) return;
    state.loopTimer = window.setTimeout(function () {
      sendSingleFrame(false);
    }, FRAME_INTERVAL_MS);
  }

  async function handleStartCamera() {
    if (state.running) {
      if (state.paused) {
        state.paused = false;
        setStatus('active', 'Camera Active');
        updateTranslationControlButtons();
        scheduleNextFrame();
      }
      return;
    }

    hideAlert();
    setStatus('loading', 'Starting Camera...');
    if (els.startBtn) els.startBtn.disabled = true;

    try {
      await window.SignConnectCamera.start(els.video);

      state.running = true;
      state.paused = false;
      state.consecutiveErrors = 0;
      setPermissionIndicator('granted');

      if (els.cameraStage) els.cameraStage.classList.add('is-active');
      if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = true;
      if (els.stopBtn) els.stopBtn.disabled = false;

      setStatus('active', 'Camera Active');
      updateTranslationControlButtons();
      window.dispatchEvent(
        new CustomEvent('signconnect:camera-started', {
          detail: {
            width: els.video ? els.video.videoWidth : 0,
            height: els.video ? els.video.videoHeight : 0
          }
        })
      );
      notifyUser('Camera started. Detecting hand landmarks.');

      scheduleNextFrame();
      checkBackendHealth().then(function (backendReady) {
        if (state.running && !backendReady) {
          showAlert(
            'Backend Not Connected',
            'Camera preview is running, but the Flask API at http://127.0.0.1:5001 is offline. Start "python backend/app.py" to enable landmark detection.',
            'warning'
          );
        }
      });
    } catch (err) {
      state.running = false;
      state.paused = false;
      window.SignConnectCamera.stop();
      if (els.startBtn) els.startBtn.disabled = false;
      if (els.stopBtn) els.stopBtn.disabled = true;
      if (els.cameraStage) els.cameraStage.classList.remove('is-active');
      if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = false;

      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        setPermissionIndicator('denied');
      }

      var mapped = window.SignConnectCamera.mapError(err);
      setStatus('error', 'Camera Blocked');
      updateTranslationControlButtons();
      window.dispatchEvent(new CustomEvent('signconnect:camera-error', { detail: mapped }));
      showAlert(mapped.title, mapped.message, 'error');
    }
  }

  function handleStopCamera() {
    state.running = false;
    state.paused = false;
    state.inFlight = false;
    window.clearTimeout(state.loopTimer);
    window.SignConnectCamera.stop();

    if (els.cameraStage) els.cameraStage.classList.remove('is-active');
    if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = false;
    if (els.startBtn) els.startBtn.disabled = false;
    if (els.stopBtn) els.stopBtn.disabled = true;
    if (els.processingStatusText) {
      els.processingStatusText.textContent = 'Processing: Camera stopped';
    }

    setStatus('idle', 'Camera Inactive');
    updateTranslationControlButtons();
    resetDetectionUI();
    window.dispatchEvent(new CustomEvent('signconnect:camera-stopped'));
    notifyUser('Camera stopped.');
  }

  async function handleCaptureGesture() {
    if (!window.SignConnectCamera || !window.SignConnectCamera.isActive()) {
      showAlert(
        'Camera Not Active',
        'Click Start Camera first so a live frame can be captured for MediaPipe hand landmark detection.',
        'warning'
      );
      notifyUser('Start the camera before capturing a gesture.');
      return;
    }

    hideAlert();
    var result = await sendSingleFrame(true);
    if (!result) return;

    if (result.model_trained && result.recognized_gesture) {
      notifyUser('Captured gesture: ' + result.recognized_gesture);
    } else if (result.hands_detected > 0) {
      notifyUser(
        'Captured ' +
          result.hands_detected +
          ' hand(s) with 21 landmarks. No trained gesture model is loaded yet.'
      );
    } else {
      notifyUser('Frame captured: no hand detected in view.');
    }
  }

  function handleStartTranslation() {
    if (!state.running) {
      handleStartCamera();
      return;
    }
    if (state.paused) {
      state.paused = false;
      setStatus('active', 'Camera Active');
      if (els.processingStatusText) {
        els.processingStatusText.textContent = 'Processing: Resuming landmark detection...';
      }
      updateTranslationControlButtons();
      scheduleNextFrame();
      notifyUser('Translation resumed.');
    }
  }

  function handlePauseTranslation() {
    if (!state.running || state.paused) return;
    state.paused = true;
    window.clearTimeout(state.loopTimer);
    setStatus('paused', 'Translation Paused');
    if (els.processingStatusText) {
      els.processingStatusText.textContent = 'Processing: Paused (Camera Live)';
    }
    updateTranslationControlButtons();
    notifyUser('Translation paused.');
  }

  function handleClearTextOnly() {
    state.recognizedTokens = [];
    state.lastLoggedGesture = '';
    state.lastLoggedAt = 0;
    renderRecognizedTextOutput(null);
    notifyUser('Recognized text cleared.');
  }

  function handleClearAllResults() {
    handleClearTextOnly();
    resetDetectionUI();
    notifyUser('Translation results cleared.');
  }

  async function handleCopyText() {
    var text = getRecognizedTextString();
    if (!text) {
      notifyUser('No recognized gesture text available to copy yet.');
      return;
    }

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        var helper = document.createElement('textarea');
        helper.value = text;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      notifyUser('Recognized text copied to clipboard.');
    } catch (err) {
      notifyUser('Unable to copy recognized text.');
    }
  }

  function handleSpeakText() {
    var text = getRecognizedTextString();
    if (!text) {
      notifyUser('No recognized gesture text available to speak yet.');
      return;
    }

    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance !== 'function') {
      notifyUser('Speech synthesis is not supported in this browser.');
      return;
    }

    window.speechSynthesis.cancel();
    var utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
    notifyUser('Speaking recognized text.');
  }

  window.SignConnectRecognition = {
    renderResult: renderDetectionResult,
    drawLandmarks: drawHandLandmarks
  };

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    resetDetectionUI();
    renderRecognizedTextOutput(null);
    renderRecentGestures();
    initCameraPermissionWatcher();
    updateTranslationControlButtons();

    if (!window.SignConnectCamera || !window.SignConnectCamera.isSupported()) {
      var mapped = window.SignConnectCamera
        ? window.SignConnectCamera.mapError({ name: 'NotSupportedError' })
        : {
            title: 'Camera Helper Missing',
            message: 'camera.js failed to load. Please refresh the page.'
          };
      setStatus('error', 'Camera Unavailable');
      setPermissionIndicator('unavailable');
      showAlert(mapped.title, mapped.message, 'error');
    }

    checkBackendHealth();

    if (els.startBtn) {
      els.startBtn.addEventListener('click', handleStartCamera);
    }
    if (els.stopBtn) {
      els.stopBtn.addEventListener('click', handleStopCamera);
    }
    if (els.captureGestureBtn) {
      els.captureGestureBtn.addEventListener('click', handleCaptureGesture);
    }
    if (els.startTranslationBtn) {
      els.startTranslationBtn.addEventListener('click', handleStartTranslation);
    }
    if (els.pauseTranslationBtn) {
      els.pauseTranslationBtn.addEventListener('click', handlePauseTranslation);
    }
    if (els.stopTranslationBtn) {
      els.stopTranslationBtn.addEventListener('click', handleStopCamera);
    }
    if (els.clearResultsBtn) {
      els.clearResultsBtn.addEventListener('click', handleClearAllResults);
    }
    if (els.speakTextBtn) {
      els.speakTextBtn.addEventListener('click', handleSpeakText);
    }
    if (els.copyTextBtn) {
      els.copyTextBtn.addEventListener('click', handleCopyText);
    }
    if (els.clearTextBtn) {
      els.clearTextBtn.addEventListener('click', handleClearTextOnly);
    }
    if (els.clearGestureHistoryBtn) {
      els.clearGestureHistoryBtn.addEventListener('click', function () {
        saveRecentGestures([]);
        renderRecentGestures();
        notifyUser('Recent gesture history cleared.');
      });
    }
    if (els.recheckBackendBtn) {
      els.recheckBackendBtn.addEventListener('click', checkBackendHealth);
    }
    if (els.overlayToggle) {
      els.overlayToggle.addEventListener('change', function () {
        if (!els.overlayToggle.checked) {
          clearOverlay();
        }
      });
    }
  });
})();

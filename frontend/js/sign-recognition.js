/**
 * sign-recognition.js
 * Sends live webcam frames sequentially to the Flask MediaPipe backend,
 * draws the 21 hand landmarks per detected hand onto the overlay canvas,
 * and updates the accessible Sign-to-Text UI without fake gesture predictions.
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

  var state = {
    running: false,
    inFlight: false,
    backendConnected: false,
    loopTimer: null,
    consecutiveErrors: 0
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
    els.recheckBackendBtn = document.getElementById('recheck-backend-btn');
    els.overlayToggle = document.getElementById('toggle-overlay-checkbox');

    els.statusCard = document.getElementById('camera-status-card');
    els.statusText = document.getElementById('camera-status-text');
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
    els.gestureOutputText = document.getElementById('gesture-output-text');
    els.gestureOutputNote = document.getElementById('gesture-output-note');

    els.latencyPill = document.getElementById('latency-pill');
    els.statHandsCount = document.getElementById('stat-hands-count');
    els.statPointsCount = document.getElementById('stat-points-count');
    els.statHandedness = document.getElementById('stat-handedness');
    els.landmarkList = document.getElementById('landmark-coordinates-list');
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
    } else if (mode === 'loading') {
      els.statusCard.classList.add('is-paused');
    } else if (mode === 'error') {
      els.statusCard.classList.add('is-error');
    }
    els.statusText.textContent = label;
  }

  function setBackendIndicator(connected, text) {
    state.backendConnected = connected;
    if (!els.backendStatusPill || !els.backendStatusText) return;
    els.backendStatusPill.classList.remove('status-pill--info', 'status-pill--success', 'status-pill--danger');
    els.backendStatusPill.classList.add(connected ? 'status-pill--success' : 'status-pill--danger');
    els.backendStatusText.textContent = text;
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

      setBackendIndicator(
        true,
        'Backend Connected on port 5001 (MediaPipe ' + data.landmarks_per_hand + ' landmarks, max ' + data.max_hands + ' hands)'
      );
      return true;
    } catch (err) {
      setBackendIndicator(false, 'Backend Offline (Start python backend/app.py on port 5001)');
      return false;
    }
  }

  async function sendSingleFrame() {
    if (!state.running || state.inFlight || !window.SignConnectCamera.isActive()) {
      return;
    }

    if (window.SignConnectDatasetRecording) {
      scheduleNextFrame();
      return;
    }

    var frameDataUrl = window.SignConnectCamera.captureFrameDataUrl(
      els.video,
      els.captureCanvas,
      0.72
    );

    if (!frameDataUrl) {
      scheduleNextFrame();
      return;
    }

    state.inFlight = true;
    if (els.processingStatusText) {
      els.processingStatusText.textContent = 'Processing: Detecting hand landmarks...';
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
        els.processingStatusText.textContent =
          'Processing: Active (' + data.processing_ms + ' ms/frame)';
      }
    } catch (err) {
      state.consecutiveErrors += 1;
      setBackendIndicator(false, 'Backend Connection Error');
      if (els.processingStatusText) {
        els.processingStatusText.textContent = 'Processing: Backend connection failed';
      }

      if (state.consecutiveErrors >= 2) {
        showAlert(
          'Backend Connection Error',
          'Cannot reach the Flask hand-tracking API at http://127.0.0.1:5001. Ensure "python backend/app.py" is running on port 5001.',
          'error'
        );
      }
    } finally {
      state.inFlight = false;
      if (state.running) {
        scheduleNextFrame();
      }
    }
  }

  function scheduleNextFrame() {
    window.clearTimeout(state.loopTimer);
    if (!state.running) return;
    state.loopTimer = window.setTimeout(sendSingleFrame, FRAME_INTERVAL_MS);
  }

  async function handleStartCamera() {
    if (state.running) return;

    hideAlert();
    setStatus('loading', 'Starting Camera...');
    if (els.startBtn) els.startBtn.disabled = true;

    try {
      await window.SignConnectCamera.start(els.video);

      state.running = true;
      state.consecutiveErrors = 0;

      if (els.cameraStage) els.cameraStage.classList.add('is-active');
      if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = true;
      if (els.stopBtn) els.stopBtn.disabled = false;

      setStatus('active', 'Camera Active');
      window.dispatchEvent(
        new CustomEvent('signconnect:camera-started', {
          detail: {
            width: els.video ? els.video.videoWidth : 0,
            height: els.video ? els.video.videoHeight : 0
          }
        })
      );
      notifyUser('Camera started. Detecting hand landmarks.');

      // Start landmark polling immediately without blocking live video startup on health check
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
      window.SignConnectCamera.stop();
      if (els.startBtn) els.startBtn.disabled = false;
      if (els.stopBtn) els.stopBtn.disabled = true;
      if (els.cameraStage) els.cameraStage.classList.remove('is-active');
      if (els.cameraPlaceholder) els.cameraPlaceholder.hidden = false;

      var mapped = window.SignConnectCamera.mapError(err);
      setStatus('error', 'Camera Blocked');
      window.dispatchEvent(new CustomEvent('signconnect:camera-error', { detail: mapped }));
      showAlert(mapped.title, mapped.message, 'error');
    }
  }

  function handleStopCamera() {
    state.running = false;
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

    setStatus('idle', 'Camera Stopped');
    resetDetectionUI();
    window.dispatchEvent(new CustomEvent('signconnect:camera-stopped'));
    notifyUser('Camera stopped.');
  }

  window.SignConnectRecognition = {
    renderResult: renderDetectionResult,
    drawLandmarks: drawHandLandmarks
  };

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    resetDetectionUI();

    if (!window.SignConnectCamera || !window.SignConnectCamera.isSupported()) {
      var mapped = window.SignConnectCamera
        ? window.SignConnectCamera.mapError({ name: 'NotSupportedError' })
        : {
            title: 'Camera Helper Missing',
            message: 'camera.js failed to load. Please refresh the page.'
          };
      setStatus('error', 'Camera Unavailable');
      showAlert(mapped.title, mapped.message, 'error');
    }

    checkBackendHealth();

    if (els.startBtn) {
      els.startBtn.addEventListener('click', handleStartCamera);
    }
    if (els.stopBtn) {
      els.stopBtn.addEventListener('click', handleStopCamera);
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

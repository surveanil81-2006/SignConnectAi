/**
 * two-way-communication.js
 * Coordinates real Two-Way Communication workflows in SignConnect AI:
 *  - Webcam + Flask MediaPipe 21-landmark detection (via window.SignConnectCamera)
 *  - Browser Web Speech Recognition (Microphone -> Text)
 *  - Browser Web Speech Synthesis (Text -> Spoken Audio)
 *  - Live Conversation stream (Sign, Speech, Text) and real session metrics
 * Never fabricates gesture predictions when the ISL model is untrained.
 */

(function () {
  'use strict';

  var HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17]
  ];

  var FRAME_INTERVAL_MS = 300;
  var SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
  var synthesisSupported =
    'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';

  var MODE_LABELS = {
    'sign-to-text': 'Sign to Text',
    'speech-to-text': 'Speech to Text',
    'text-to-speech': 'Text to Speech'
  };

  var LANG_INFO = {
    isl: { badge: 'ISL', speechLang: 'en-IN', speechLabel: 'English (India) (en-IN)' },
    'en-IN': { badge: 'en-IN', speechLang: 'en-IN', speechLabel: 'English (India) (en-IN)' },
    'hi-IN': { badge: 'hi-IN', speechLang: 'hi-IN', speechLabel: 'Hindi (hi-IN)' },
    'mr-IN': { badge: 'mr-IN', speechLang: 'mr-IN', speechLabel: 'Marathi (mr-IN)' }
  };

  var state = {
    mode: 'sign-to-text',
    languageKey: 'isl',
    speechLang: 'en-IN',

    cameraRunning: false,
    frameInFlight: false,
    frameTimer: null,
    consecutiveBackendErrors: 0,
    modelTrained: false,
    lastRecognizedSignText: '',

    recognition: null,
    micListening: false,
    micStopping: false,
    speechBaseText: '',

    messages: [],
    signTranslations: 0,
    speechTranslations: 0,
    sessionSeconds: 0,
    sessionTimer: null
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

  function cacheElements() {
    els.alertBanner = document.getElementById('twoway-alert');
    els.alertTitle = document.getElementById('twoway-alert-title');
    els.alertMessage = document.getElementById('twoway-alert-message');

    els.activeModeBadge = document.getElementById('active-mode-badge');
    els.modeCards = document.querySelectorAll('.stitch-mode-card[data-mode]');
    els.langBadge = document.getElementById('twoway-lang-badge');
    els.langButtons = document.querySelectorAll('.stitch-twoway-lang-grid .stitch-lang-btn[data-lang]');

    els.signPanel = document.getElementById('sign-input-panel');
    els.speechPanel = document.getElementById('speech-output-panel');

    els.camStatusCard = document.getElementById('camera-status-card');
    els.camStatusText = document.getElementById('camera-status-text');
    els.camPermPill = document.getElementById('camera-permission-pill');
    els.camPermText = document.getElementById('camera-permission-text');
    els.camStage = document.getElementById('camera-stage');
    els.camPlaceholder = document.getElementById('camera-placeholder');
    els.video = document.getElementById('webcam-video');
    els.overlayCanvas = document.getElementById('landmark-overlay');
    els.captureCanvas = document.getElementById('capture-canvas');
    els.startCamBtn = document.getElementById('twoway-start-camera-btn');
    els.stopCamBtn = document.getElementById('twoway-stop-camera-btn');
    els.captureGestureBtn = document.getElementById('twoway-capture-gesture-btn');
    els.sendSignBtn = document.getElementById('send-sign-to-chat-btn');
    els.handPill = document.getElementById('hand-detection-pill');
    els.handBadge = document.getElementById('hand-detection-badge');
    els.backendPill = document.getElementById('backend-status-pill');
    els.backendText = document.getElementById('backend-status-text');
    els.signOutputText = document.getElementById('sign-output-text');
    els.signModelNote = document.getElementById('sign-model-status-note');

    els.micPermPill = document.getElementById('mic-permission-pill');
    els.micPermText = document.getElementById('mic-permission-text');
    els.textInput = document.getElementById('twoway-text-input');
    els.textCount = document.getElementById('twoway-text-count');
    els.speechStatus = document.getElementById('twoway-speech-status');
    els.micBtn = document.getElementById('twoway-mic-btn');
    els.micLabel = document.getElementById('twoway-mic-label');
    els.speakBtn = document.getElementById('twoway-speak-btn');
    els.copyBtn = document.getElementById('twoway-copy-btn');
    els.clearTextBtn = document.getElementById('twoway-clear-btn');
    els.sendTextOutputBtn = document.getElementById('twoway-send-to-chat-btn');

    els.chatDirection = document.getElementById('chat-direction-select');
    els.chatFeed = document.getElementById('chat-messages-feed');
    els.chatForm = document.getElementById('chat-composer-form');
    els.chatInput = document.getElementById('chat-message-input');
    els.chatClearBtn = document.getElementById('chat-clear-btn');

    els.statTotalMessages = document.getElementById('stat-total-messages');
    els.statSignTranslations = document.getElementById('stat-sign-translations');
    els.statSpeechTranslations = document.getElementById('stat-speech-translations');
    els.statSessionDuration = document.getElementById('stat-session-duration');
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

  function formatDuration(totalSeconds) {
    var s = Math.max(0, Math.floor(totalSeconds || 0));
    var mins = Math.floor(s / 60);
    var secs = s % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function updateStatsUI() {
    if (els.statTotalMessages) els.statTotalMessages.textContent = String(state.messages.length);
    if (els.statSignTranslations) els.statSignTranslations.textContent = String(state.signTranslations);
    if (els.statSpeechTranslations) els.statSpeechTranslations.textContent = String(state.speechTranslations);
    if (els.statSessionDuration) els.statSessionDuration.textContent = formatDuration(state.sessionSeconds);
  }

  function startSessionTimer() {
    updateStatsUI();
    state.sessionTimer = window.setInterval(function () {
      state.sessionSeconds += 1;
      if (els.statSessionDuration) {
        els.statSessionDuration.textContent = formatDuration(state.sessionSeconds);
      }
    }, 1000);
  }

  function setMode(modeKey) {
    if (!MODE_LABELS[modeKey]) return;
    state.mode = modeKey;
    if (els.activeModeBadge) {
      els.activeModeBadge.textContent = 'Active: ' + MODE_LABELS[modeKey];
    }
    if (els.modeCards && els.modeCards.length) {
      els.modeCards.forEach(function (card) {
        var match = card.getAttribute('data-mode') === modeKey;
        card.classList.toggle('is-selected', match);
        card.setAttribute('aria-pressed', String(match));
      });
    }
    if (modeKey === 'speech-to-text' || modeKey === 'text-to-speech') {
      if (els.textInput && typeof els.textInput.focus === 'function') {
        els.textInput.focus();
      }
    }
  }

  function setLanguage(langKey) {
    var info = LANG_INFO[langKey] || LANG_INFO.isl;
    var changedSpeech = state.speechLang !== info.speechLang;
    state.languageKey = langKey;
    state.speechLang = info.speechLang;

    if (els.langBadge) els.langBadge.textContent = info.badge;
    if (els.langButtons && els.langButtons.length) {
      els.langButtons.forEach(function (btn) {
        var match = btn.getAttribute('data-lang') === langKey;
        btn.classList.toggle('is-selected', match);
        btn.setAttribute('aria-pressed', String(match));
      });
    }

    if (changedSpeech && state.micListening) {
      stopMicrophone();
    }

    if (els.speechStatus && !state.micListening) {
      els.speechStatus.textContent =
        'Speech recognition idle. Selected speech language: ' + info.speechLabel + '.';
    }
  }

  function setCameraStatus(mode, text) {
    if (!els.camStatusCard || !els.camStatusText) return;
    els.camStatusCard.classList.remove('is-active', 'is-paused', 'is-error');
    if (mode === 'active') els.camStatusCard.classList.add('is-active');
    else if (mode === 'loading') els.camStatusCard.classList.add('is-paused');
    else if (mode === 'error') els.camStatusCard.classList.add('is-error');
    els.camStatusText.textContent = text;
  }

  function setCameraPermission(permState) {
    if (!els.camPermPill || !els.camPermText) return;
    els.camPermPill.className = 'status-pill';
    var val = String(permState || 'prompt').toLowerCase();
    if (val === 'granted') {
      els.camPermPill.classList.add('status-pill--success');
      els.camPermText.textContent = 'Permission: Granted';
    } else if (val === 'denied') {
      els.camPermPill.classList.add('status-pill--danger');
      els.camPermText.textContent = 'Permission: Denied';
    } else {
      els.camPermPill.classList.add('status-pill--info');
      els.camPermText.textContent = 'Permission: Prompt';
    }
  }

  function setMicPermission(mode, text) {
    if (els.micPermText) els.micPermText.textContent = text;
    if (els.micPermPill) {
      els.micPermPill.className = 'status-pill';
      if (mode === 'granted' || mode === 'active') els.micPermPill.classList.add('status-pill--success');
      else if (mode === 'denied' || mode === 'error') els.micPermPill.classList.add('status-pill--danger');
      else els.micPermPill.classList.add('status-pill--info');
    }
  }

  function watchDevicePermissions() {
    if (!navigator.permissions || typeof navigator.permissions.query !== 'function') return;
    navigator.permissions.query({ name: 'camera' }).then(function (status) {
      setCameraPermission(status.state);
      status.onchange = function () { setCameraPermission(status.state); };
    }).catch(function () {});
    navigator.permissions.query({ name: 'microphone' }).then(function (status) {
      if (status.state === 'granted') setMicPermission('granted', 'Mic: Granted');
      else if (status.state === 'denied') setMicPermission('denied', 'Mic: Denied');
      else setMicPermission('info', 'Mic: Ready');
      status.onchange = function () {
        if (status.state === 'granted') setMicPermission('granted', 'Mic: Granted');
        else if (status.state === 'denied') setMicPermission('denied', 'Mic: Denied');
        else setMicPermission('info', 'Mic: Ready');
      };
    }).catch(function () {});
  }

  async function checkBackendSignStatus() {
    var base = getApiBaseUrl();
    try {
      var [healthResp, modelResp] = await Promise.all([
        fetch(base + '/api/sign/health'),
        fetch(base + '/api/sign/model/status')
      ]);
      var health = await healthResp.json();
      var model = await modelResp.json();

      if (healthResp.ok && health.success) {
        if (els.backendPill && els.backendText) {
          els.backendPill.className = 'status-pill status-pill--success';
          els.backendText.textContent = 'Flask MediaPipe Ready (21 landmarks/hand)';
        }
      } else if (els.backendPill && els.backendText) {
        els.backendPill.className = 'status-pill status-pill--danger';
        els.backendText.textContent = 'Backend API Error';
      }

      state.modelTrained = Boolean(model && model.model_trained);
      if (els.signModelNote) {
        if (state.modelTrained) {
          els.signModelNote.classList.add('is-ready');
          els.signModelNote.textContent =
            'Trained ISL static gesture model loaded (' +
            (Array.isArray(model.class_labels) ? model.class_labels.join(', ') : '') +
            ').';
        } else {
          els.signModelNote.classList.remove('is-ready');
          els.signModelNote.textContent =
            'Model Status: ISL gesture classifier is untrained (isl_gesture_model.pkl missing). Live webcam landmark detection works without fabricated predictions.';
        }
      }
    } catch (err) {
      if (els.backendPill && els.backendText) {
        els.backendPill.className = 'status-pill status-pill--danger';
        els.backendText.textContent = 'Flask Backend Offline (Port 5001)';
      }
      if (els.signModelNote) {
        els.signModelNote.textContent = 'Cannot verify ISL model status while Flask backend is offline.';
      }
    }
  }

  function clearOverlay() {
    if (!els.overlayCanvas) return;
    var ctx = els.overlayCanvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, els.overlayCanvas.width, els.overlayCanvas.height);
  }

  function drawHandLandmarks(hands) {
    if (!els.overlayCanvas || !els.video) return;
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

      ctx.strokeStyle = handIdx === 0 ? '#38bdf8' : '#4ade80';
      ctx.lineWidth = 3;
      HAND_CONNECTIONS.forEach(function (pair) {
        var a = points[pair[0]];
        var b = points[pair[1]];
        if (!a || !b) return;
        ctx.beginPath();
        ctx.moveTo(a.x * width, a.y * height);
        ctx.lineTo(b.x * width, b.y * height);
        ctx.stroke();
      });

      points.forEach(function (pt, idx) {
        ctx.beginPath();
        ctx.arc(pt.x * width, pt.y * height, idx === 0 ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = handIdx === 0 ? '#ffffff' : '#fef08a';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0b1f3a';
        ctx.stroke();
      });
    });
  }

  function renderLandmarkResult(data) {
    var count = data.hands_detected || 0;
    var hands = data.hands || [];
    state.modelTrained = Boolean(data.model_trained);

    if (els.handPill && els.handBadge) {
      els.handPill.className = 'status-pill ' + (count > 0 ? 'status-pill--success' : 'status-pill--info');
      els.handBadge.textContent =
        count === 0 ? 'No Hand Detected' : count + (count === 1 ? ' Hand Detected' : ' Hands Detected');
    }

    if (data.model_trained && data.recognized_gesture) {
      state.lastRecognizedSignText = data.recognized_gesture;
      state.signTranslations += 1;
      updateStatsUI();
      if (els.signOutputText) {
        var confTxt = typeof data.confidence === 'number' ? ' (' + (data.confidence * 100).toFixed(1) + '%)' : '';
        els.signOutputText.textContent = data.recognized_gesture + confTxt;
      }
    } else if (els.signOutputText) {
      state.lastRecognizedSignText = '';
      els.signOutputText.textContent =
        count > 0
          ? count + ' hand(s) detected with 21 landmarks/hand. Gesture classifier is untrained.'
          : (data.status_message || 'No hand detected in frame.');
    }

    drawHandLandmarks(hands);
  }

  async function detectSingleFrame(manual) {
    if (!window.SignConnectCamera || !window.SignConnectCamera.isActive()) return null;
    if (!manual && (!state.cameraRunning || state.frameInFlight)) return null;
    if (manual && state.frameInFlight) return null;

    var frameDataUrl = window.SignConnectCamera.captureFrameDataUrl(els.video, els.captureCanvas, 0.72);
    if (!frameDataUrl) {
      if (!manual && state.cameraRunning) scheduleNextFrame();
      return null;
    }

    state.frameInFlight = true;
    try {
      var resp = await fetch(getApiBaseUrl() + '/api/sign/detect-landmarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: frameDataUrl })
      });
      var data = await resp.json();
      if (!resp.ok || !data.success) throw new Error(data.error || 'Detection failed');
      state.consecutiveBackendErrors = 0;
      hideAlert();
      renderLandmarkResult(data);
      return data;
    } catch (err) {
      state.consecutiveBackendErrors += 1;
      if (manual || state.consecutiveBackendErrors >= 2) {
        showAlert(
          'Landmark API Error',
          'Could not process frame through Flask /api/sign/detect-landmarks.',
          'error'
        );
      }
      return null;
    } finally {
      state.frameInFlight = false;
      if (!manual && state.cameraRunning) scheduleNextFrame();
    }
  }

  function scheduleNextFrame() {
    window.clearTimeout(state.frameTimer);
    if (!state.cameraRunning) return;
    state.frameTimer = window.setTimeout(function () {
      detectSingleFrame(false);
    }, FRAME_INTERVAL_MS);
  }

  async function startCamera() {
    if (state.cameraRunning) return;
    if (!window.SignConnectCamera || !window.SignConnectCamera.isSupported()) {
      showAlert('Camera Unavailable', 'Your browser does not support webcam access here.', 'error');
      return;
    }

    hideAlert();
    setMode('sign-to-text');
    setCameraStatus('loading', 'Starting Camera...');
    if (els.startCamBtn) els.startCamBtn.disabled = true;

    try {
      await window.SignConnectCamera.start(els.video);
      state.cameraRunning = true;
      setCameraPermission('granted');
      if (els.camStage) els.camStage.classList.add('is-active');
      if (els.camPlaceholder) els.camPlaceholder.hidden = true;
      if (els.stopCamBtn) els.stopCamBtn.disabled = false;
      setCameraStatus('active', 'Camera Active');
      notifyUser('Camera started for Sign-to-Text.');
      scheduleNextFrame();
    } catch (err) {
      state.cameraRunning = false;
      window.SignConnectCamera.stop();
      if (els.startCamBtn) els.startCamBtn.disabled = false;
      if (els.stopCamBtn) els.stopCamBtn.disabled = true;
      if (els.camStage) els.camStage.classList.remove('is-active');
      if (els.camPlaceholder) els.camPlaceholder.hidden = false;
      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        setCameraPermission('denied');
      }
      var mapped = window.SignConnectCamera.mapError(err);
      setCameraStatus('error', 'Camera Blocked');
      showAlert(mapped.title, mapped.message, 'error');
    }
  }

  function stopCamera() {
    state.cameraRunning = false;
    state.frameInFlight = false;
    window.clearTimeout(state.frameTimer);
    if (window.SignConnectCamera) window.SignConnectCamera.stop();

    if (els.camStage) els.camStage.classList.remove('is-active');
    if (els.camPlaceholder) els.camPlaceholder.hidden = false;
    if (els.startCamBtn) els.startCamBtn.disabled = false;
    if (els.stopCamBtn) els.stopCamBtn.disabled = true;
    clearOverlay();
    if (els.handPill && els.handBadge) {
      els.handPill.className = 'status-pill status-pill--info';
      els.handBadge.textContent = 'No Hand Detected';
    }
    setCameraStatus('idle', 'Camera Inactive');
  }

  async function captureGestureOnce() {
    if (!window.SignConnectCamera || !window.SignConnectCamera.isActive()) {
      showAlert('Camera Inactive', 'Click Start Camera first before capturing a gesture.', 'warning');
      notifyUser('Start the camera first.');
      return;
    }
    hideAlert();
    var res = await detectSingleFrame(true);
    if (!res) return;
    if (res.model_trained && res.recognized_gesture) {
      notifyUser('Captured sign gesture: ' + res.recognized_gesture);
    } else {
      notifyUser('Frame captured (' + res.hands_detected + ' hand(s) detected; classifier untrained).');
    }
  }

  function syncTextCounter() {
    if (!els.textInput || !els.textCount) return;
    var len = els.textInput.value.length;
    els.textCount.textContent = len + (len === 1 ? ' character' : ' characters');
  }

  async function ensureMicrophoneAccess() {
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      setMicPermission('error', 'Mic: HTTPS/Localhost Needed');
      showAlert('Secure Origin Required', 'Microphone speech recognition requires http://127.0.0.1 or HTTPS.', 'error');
      return false;
    }
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(function (t) { t.stop(); });
        await new Promise(function (r) { window.setTimeout(r, 140); });
        setMicPermission('granted', 'Mic: Granted');
        return true;
      } catch (err) {
        setMicPermission('denied', 'Mic: Denied');
        showAlert('Microphone Permission Error', 'Allow microphone permission in browser settings to use speech recognition.', 'error');
        return false;
      }
    }
    return true;
  }

  async function startMicrophone() {
    if (state.micListening) return;
    if (!SpeechRecognitionAPI) {
      setMicPermission('error', 'Mic: API Unsupported');
      showAlert('Speech Recognition Unsupported', 'This browser does not support Web Speech Recognition. Use Chrome or Edge.', 'error');
      return;
    }

    hideAlert();
    setMode('speech-to-text');
    var ready = await ensureMicrophoneAccess();
    if (!ready) return;

    state.micStopping = false;
    state.speechBaseText = els.textInput ? els.textInput.value.trim() : '';

    var rec = new SpeechRecognitionAPI();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = state.speechLang;

    rec.onstart = function () {
      state.micListening = true;
      setMicPermission('active', 'Mic: Listening (' + rec.lang + ')');
      if (els.micLabel) els.micLabel.textContent = 'Stop Mic';
      if (els.speechStatus) els.speechStatus.textContent = 'Listening live in ' + rec.lang + '...';
      notifyUser('Microphone listening started.');
    };

    rec.onresult = function (event) {
      var sessionFinal = '';
      var sessionInterim = '';
      for (var i = 0; i < event.results.length; i++) {
        var item = event.results[i];
        var txt = item[0] ? item[0].transcript.trim() : '';
        if (!txt) continue;
        if (item.isFinal) sessionFinal = sessionFinal ? sessionFinal + ' ' + txt : txt;
        else sessionInterim = sessionInterim ? sessionInterim + ' ' + txt : txt;
      }
      var combined = [state.speechBaseText, sessionFinal, sessionInterim].filter(Boolean).join(' ');
      if (els.textInput) {
        els.textInput.value = combined;
        syncTextCounter();
      }
      if (sessionFinal) {
        state.speechTranslations += 1;
        updateStatsUI();
      }
    };

    rec.onerror = function (event) {
      var code = event && event.error ? event.error : 'unknown';
      if (code === 'aborted' && state.micStopping) return;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setMicPermission('denied', 'Mic: Denied');
        showAlert('Microphone Denied', 'Browser blocked microphone access for speech recognition.', 'error');
      } else {
        showAlert('Speech Recognition Error', 'Speech recognition stopped (' + code + ').', 'warning');
      }
    };

    rec.onend = function () {
      state.micListening = false;
      state.recognition = null;
      setMicPermission('granted', 'Mic: Ready');
      if (els.micLabel) els.micLabel.textContent = 'Microphone';
      if (els.speechStatus) {
        var info = LANG_INFO[state.languageKey] || LANG_INFO.isl;
        els.speechStatus.textContent = 'Speech recognition idle. Selected speech language: ' + info.speechLabel + '.';
      }
    };

    state.recognition = rec;
    try {
      rec.start();
    } catch (err) {
      state.micListening = false;
      showAlert('Microphone Start Failed', 'Unable to start speech recognition.', 'error');
    }
  }

  function stopMicrophone() {
    if (!state.recognition || !state.micListening) return;
    state.micStopping = true;
    try {
      state.recognition.stop();
    } catch (err) {
      state.micListening = false;
      if (els.micLabel) els.micLabel.textContent = 'Microphone';
    }
  }

  function speakText(customText, incrementStat) {
    var txt = typeof customText === 'string'
      ? customText.trim()
      : (els.textInput ? els.textInput.value.trim() : '');

    if (!txt) {
      notifyUser('Enter or dictate text before speaking.');
      return;
    }
    if (!synthesisSupported) {
      showAlert('Text-to-Speech Unsupported', 'Your browser does not support Web Speech Synthesis.', 'error');
      return;
    }

    setMode('text-to-speech');
    window.speechSynthesis.cancel();
    var utt = new window.SpeechSynthesisUtterance(txt);
    utt.lang = state.speechLang;
    utt.rate = 1.0;
    window.speechSynthesis.speak(utt);

    if (incrementStat) {
      state.speechTranslations += 1;
      updateStatsUI();
    }
    notifyUser('Speaking message (' + state.speechLang + ').');
  }

  async function copyOutputText() {
    var txt = els.textInput ? els.textInput.value.trim() : '';
    if (!txt) {
      notifyUser('No text available to copy.');
      return;
    }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(txt);
      } else {
        var helper = document.createElement('textarea');
        helper.value = txt;
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      notifyUser('Text copied to clipboard.');
    } catch (err) {
      notifyUser('Could not copy text automatically.');
    }
  }

  function renderConversationFeed() {
    if (!els.chatFeed) return;
    els.chatFeed.innerHTML = '';

    if (!state.messages.length) {
      var empty = document.createElement('div');
      empty.className = 'stitch-chat-empty';
      empty.textContent =
        'No conversation messages yet. Type below, use Speech Recognition, or capture a trained sign gesture to start communicating.';
      els.chatFeed.appendChild(empty);
      updateStatsUI();
      return;
    }

    state.messages.forEach(function (msg) {
      var bubble = document.createElement('article');
      bubble.className =
        'stitch-chat-bubble ' +
        (msg.direction === 'incoming' ? 'stitch-chat-bubble--incoming' : 'stitch-chat-bubble--outgoing');

      var meta = document.createElement('div');
      meta.className = 'stitch-chat-bubble-meta';

      var typePill = document.createElement('span');
      typePill.className = 'stitch-chat-type-pill';
      typePill.textContent = msg.type;

      var timeSpan = document.createElement('span');
      timeSpan.textContent = msg.timestamp;

      meta.appendChild(typePill);
      meta.appendChild(timeSpan);

      var textEl = document.createElement('p');
      textEl.className = 'stitch-chat-bubble-text';
      textEl.textContent = msg.text;

      var actions = document.createElement('div');
      actions.className = 'stitch-chat-bubble-actions';
      var speakMini = document.createElement('button');
      speakMini.type = 'button';
      speakMini.className = 'stitch-bubble-speak-btn';
      speakMini.textContent = 'Speak';
      speakMini.addEventListener('click', function () {
        speakText(msg.text, false);
      });
      actions.appendChild(speakMini);

      bubble.appendChild(meta);
      bubble.appendChild(textEl);
      bubble.appendChild(actions);
      els.chatFeed.appendChild(bubble);
    });

    els.chatFeed.scrollTop = els.chatFeed.scrollHeight;
    updateStatsUI();
  }

  function addMessageToConversation(type, text, directionOverride) {
    var clean = String(text || '').trim();
    if (!clean) return;

    var direction =
      directionOverride ||
      (els.chatDirection ? els.chatDirection.value : 'outgoing');
    var now = new Date();
    state.messages.push({
      type: type,
      text: clean,
      direction: direction,
      timestamp: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    });
    renderConversationFeed();

    if (typeof window.saveSignConnectTranslationHistory === 'function') {
      window.saveSignConnectTranslationHistory({
        translation_type: 'Two-Way',
        original_input: String(type || 'Message') + ' (' + direction + ')',
        translated_output: clean,
        language: state.speechLang || 'en-IN',
        status: 'Completed'
      });
    }
  }

  function initEvents() {
    if (els.modeCards && els.modeCards.length) {
      els.modeCards.forEach(function (card) {
        card.addEventListener('click', function () {
          setMode(card.getAttribute('data-mode'));
        });
      });
    }

    if (els.langButtons && els.langButtons.length) {
      els.langButtons.forEach(function (btn) {
        btn.addEventListener('click', function () {
          setLanguage(btn.getAttribute('data-lang'));
        });
      });
    }

    if (els.startCamBtn) els.startCamBtn.addEventListener('click', startCamera);
    if (els.stopCamBtn) els.stopCamBtn.addEventListener('click', stopCamera);
    if (els.captureGestureBtn) els.captureGestureBtn.addEventListener('click', captureGestureOnce);

    if (els.sendSignBtn) {
      els.sendSignBtn.addEventListener('click', function () {
        if (state.modelTrained && state.lastRecognizedSignText) {
          addMessageToConversation('Sign', state.lastRecognizedSignText, 'outgoing');
          notifyUser('Sent recognized sign to conversation.');
        } else {
          showAlert(
            'Trained ISL Model Not Loaded',
            'No genuine recognized gesture can be sent yet because isl_gesture_model.pkl has not been trained. Use Text or Microphone to send messages.',
            'warning'
          );
          notifyUser('No trained gesture output available yet.');
        }
      });
    }

    if (els.textInput) {
      els.textInput.addEventListener('input', syncTextCounter);
    }

    if (els.micBtn) {
      els.micBtn.addEventListener('click', function () {
        if (state.micListening) {
          stopMicrophone();
        } else {
          startMicrophone();
        }
      });
    }

    if (els.speakBtn) {
      els.speakBtn.addEventListener('click', function () {
        speakText(null, true);
      });
    }

    if (els.copyBtn) els.copyBtn.addEventListener('click', copyOutputText);

    if (els.clearTextBtn) {
      els.clearTextBtn.addEventListener('click', function () {
        if (els.textInput) {
          els.textInput.value = '';
          syncTextCounter();
        }
        notifyUser('Text cleared.');
      });
    }

    if (els.sendTextOutputBtn) {
      els.sendTextOutputBtn.addEventListener('click', function () {
        var txt = els.textInput ? els.textInput.value.trim() : '';
        if (!txt) {
          notifyUser('Enter or dictate a message first.');
          return;
        }
        var type = state.mode === 'speech-to-text' ? 'Speech' : 'Text';
        addMessageToConversation(type, txt);
        if (els.textInput) {
          els.textInput.value = '';
          syncTextCounter();
        }
        notifyUser('Added ' + type + ' message to conversation.');
      });
    }

    if (els.chatForm) {
      els.chatForm.addEventListener('submit', function (event) {
        event.preventDefault();
        var val = els.chatInput ? els.chatInput.value.trim() : '';
        if (!val) {
          notifyUser('Type a message before sending.');
          return;
        }
        addMessageToConversation('Text', val);
        if (els.chatInput) els.chatInput.value = '';
      });
    }

    if (els.chatClearBtn) {
      els.chatClearBtn.addEventListener('click', function () {
        state.messages = [];
        renderConversationFeed();
        notifyUser('Conversation cleared.');
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    initEvents();
    watchDevicePermissions();
    checkBackendSignStatus();
    renderConversationFeed();
    startSessionTimer();

    window.addEventListener('beforeunload', function () {
      stopCamera();
      stopMicrophone();
      if (synthesisSupported) {
        try { window.speechSynthesis.cancel(); } catch (err) {}
      }
      window.clearInterval(state.sessionTimer);
    });
  });
})();

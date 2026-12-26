/**
 * speech-to-text.js
 * Live Speech-to-Text implementation using the browser Web Speech API
 * (SpeechRecognition / webkitSpeechRecognition) with language selection,
 * microphone permission handling, duration timer, waveform animation,
 * pause/resume flow, Speak/Copy/Clear actions, and session history.
 */

(function () {
  'use strict';

  var SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
  var HISTORY_STORAGE_KEY = 'signconnect_recent_transcriptions';
  var MAX_HISTORY_ITEMS = 15;

  var LANG_LABELS = {
    'en-IN': 'English (India)',
    'en-US': 'English (US)',
    'hi-IN': 'Hindi',
    'mr-IN': 'Marathi'
  };

  var state = {
    recognition: null,
    selectedLang: 'en-IN',
    isListening: false,
    isPaused: false,
    userRequestedStop: false,
    committedTranscript: '',
    finalTranscript: '',
    interimTranscript: '',
    elapsedSeconds: 0,
    timerId: null
  };

  var els = {};

  function cacheElements() {
    els.startBtn = document.getElementById('start-listening-btn');
    els.startLabel = document.getElementById('start-listening-label');
    els.pauseBtn = document.getElementById('pause-listening-btn');
    els.stopBtn = document.getElementById('stop-listening-btn');
    els.speakBtn = document.getElementById('speak-transcript-btn');
    els.copyBtn = document.getElementById('copy-transcript-btn');
    els.clearBtn = document.getElementById('clear-transcript-btn');

    els.languageSelect = document.getElementById('stt-language');
    els.langButtons = document.querySelectorAll('.stitch-lang-btn[data-lang]');
    els.langBadge = document.getElementById('stt-lang-badge');
    els.transcriptLangIndicator = document.getElementById('transcript-lang-indicator');

    els.micStage = document.getElementById('stitch-mic-stage');
    els.waveform = document.getElementById('stt-waveform');
    els.micPermPill = document.getElementById('mic-permission-pill');
    els.micStatus = document.getElementById('mic-permission-status');
    els.statusCard = document.getElementById('stt-status-card');
    els.statusText = document.getElementById('stt-status-text');
    els.timerDisplay = document.getElementById('recording-timer');

    els.alertBanner = document.getElementById('stt-alert');
    els.alertTitle = document.getElementById('stt-alert-title');
    els.alertMessage = document.getElementById('stt-alert-message');

    els.transcriptDisplay = document.getElementById('transcript-display');
    els.transcriptStats = document.getElementById('transcript-stats');
    els.interimLine = document.getElementById('stt-interim-line');
    els.interimText = document.getElementById('stt-interim-text');

    els.infoDuration = document.getElementById('info-duration');
    els.infoWords = document.getElementById('info-words-recognized');
    els.infoLang = document.getElementById('info-selected-lang');
    els.infoStatus = document.getElementById('info-recording-status');

    els.recentBody = document.getElementById('recent-transcriptions-body');
    els.clearHistoryBtn = document.getElementById('clear-stt-history-btn');
  }

  function formatDuration(totalSeconds) {
    var secs = Math.max(0, Math.floor(totalSeconds || 0));
    var mins = Math.floor(secs / 60);
    var rem = secs % 60;
    return String(mins).padStart(2, '0') + ':' + String(rem).padStart(2, '0');
  }

  function syncTimerDisplay() {
    var formatted = formatDuration(state.elapsedSeconds);
    if (els.timerDisplay) els.timerDisplay.textContent = formatted;
    if (els.infoDuration) els.infoDuration.textContent = formatted;
  }

  function startDurationTimer() {
    window.clearInterval(state.timerId);
    state.timerId = window.setInterval(function () {
      state.elapsedSeconds += 1;
      syncTimerDisplay();
    }, 1000);
  }

  function stopDurationTimer() {
    window.clearInterval(state.timerId);
    state.timerId = null;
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

  function setMicPermissionPill(mode, message) {
    if (els.micStatus) {
      els.micStatus.textContent = message;
    }
    if (els.micPermPill) {
      els.micPermPill.className = 'status-pill';
      if (mode === 'granted') {
        els.micPermPill.classList.add('status-pill--success');
      } else if (mode === 'denied' || mode === 'error') {
        els.micPermPill.classList.add('status-pill--danger');
      } else {
        els.micPermPill.classList.add('status-pill--info');
      }
    }
  }

  function setVisualStatus(mode, label, infoStatusLabel) {
    if (els.statusCard && els.statusText) {
      els.statusCard.classList.remove('is-active', 'is-paused', 'is-error');
      if (mode === 'listening') {
        els.statusCard.classList.add('is-active');
      } else if (mode === 'requesting' || mode === 'paused') {
        els.statusCard.classList.add('is-paused');
      } else if (mode === 'error') {
        els.statusCard.classList.add('is-error');
      }
      els.statusText.textContent = label;
    }

    if (els.infoStatus) {
      els.infoStatus.textContent = infoStatusLabel || label;
    }
    if (els.micStage) {
      els.micStage.classList.toggle('is-listening', mode === 'listening');
    }
    if (els.waveform) {
      els.waveform.classList.toggle('is-recording', mode === 'listening');
    }
  }

  function getCombinedTranscript() {
    return [state.finalTranscript.trim(), state.interimTranscript.trim()]
      .filter(Boolean)
      .join(' ')
      .trim();
  }

  function updateControlsState() {
    var textValue = els.transcriptDisplay && 'value' in els.transcriptDisplay
      ? els.transcriptDisplay.value.trim()
      : getCombinedTranscript();
    var hasText = textValue.length > 0;
    var supported = Boolean(SpeechRecognitionAPI);

    if (els.startBtn) {
      els.startBtn.disabled = !supported || state.isListening;
    }
    if (els.startLabel) {
      els.startLabel.textContent = state.isPaused ? 'Resume Recording' : 'Start Recording';
    }
    if (els.pauseBtn) {
      els.pauseBtn.disabled = !supported || !state.isListening || state.isPaused;
    }
    if (els.stopBtn) {
      els.stopBtn.disabled = !supported || (!state.isListening && !state.isPaused);
    }
    if (els.speakBtn) {
      els.speakBtn.disabled = !hasText;
    }
    if (els.copyBtn) {
      els.copyBtn.disabled = !hasText;
    }
    if (els.clearBtn) {
      els.clearBtn.disabled = !hasText;
    }
    if (els.transcriptDisplay) {
      els.transcriptDisplay.classList.toggle('is-listening', state.isListening);
    }
  }

  function renderTranscript(skipTextareaWrite) {
    var combined = skipTextareaWrite && els.transcriptDisplay && 'value' in els.transcriptDisplay
      ? els.transcriptDisplay.value
      : getCombinedTranscript();

    if (els.transcriptDisplay && !skipTextareaWrite) {
      if ('value' in els.transcriptDisplay) {
        els.transcriptDisplay.value = combined;
      } else {
        els.transcriptDisplay.textContent = combined;
      }
      els.transcriptDisplay.scrollTop = els.transcriptDisplay.scrollHeight;
    }

    if (els.interimLine && els.interimText) {
      var interimTrim = state.interimTranscript.trim();
      if (interimTrim && state.isListening) {
        els.interimText.textContent = interimTrim;
        els.interimLine.hidden = false;
      } else {
        els.interimText.textContent = '';
        els.interimLine.hidden = true;
      }
    }

    var trimmed = combined.trim();
    var words = trimmed ? trimmed.split(/\s+/).length : 0;

    if (els.transcriptStats) {
      els.transcriptStats.textContent =
        combined.length + (combined.length === 1 ? ' character' : ' characters');
    }
    if (els.infoWords) {
      els.infoWords.textContent = String(words);
    }

    updateControlsState();
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function loadHistory() {
    try {
      var raw = sessionStorage.getItem(HISTORY_STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  function saveHistory(items) {
    try {
      sessionStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items));
    } catch (err) {
      // Ignore storage errors if blocked
    }
  }

  function renderHistoryTable() {
    if (!els.recentBody) return;
    var items = loadHistory();
    els.recentBody.innerHTML = '';

    if (!items.length) {
      var emptyTr = document.createElement('tr');
      var emptyTd = document.createElement('td');
      emptyTd.colSpan = 3;
      emptyTd.className = 'stitch-table-empty';
      emptyTd.textContent =
        'No transcriptions recorded yet. Speak into your microphone to see real speech transcriptions here.';
      emptyTr.appendChild(emptyTd);
      els.recentBody.appendChild(emptyTr);
      return;
    }

    items.forEach(function (entry) {
      var tr = document.createElement('tr');

      var tdLang = document.createElement('td');
      var badge = document.createElement('span');
      badge.className = 'stitch-status-badge stitch-status-badge--practicing';
      badge.textContent = entry.language || 'en-IN';
      tdLang.appendChild(badge);

      var tdText = document.createElement('td');
      tdText.textContent = entry.text || '';

      var tdTime = document.createElement('td');
      tdTime.textContent = entry.timestamp || '--';

      tr.appendChild(tdLang);
      tr.appendChild(tdText);
      tr.appendChild(tdTime);
      els.recentBody.appendChild(tr);
    });
  }

  function recordCompletedTranscription() {
    var text = getCombinedTranscript();
    if (!text) return;

    var items = loadHistory();
    var now = new Date();
    var langDisplay = (LANG_LABELS[state.selectedLang] || state.selectedLang) + ' (' + state.selectedLang + ')';

    // Avoid duplicate consecutive save of identical text in the same session
    if (items.length && items[0].text === text && items[0].language === langDisplay) {
      return;
    }

    items.unshift({
      language: langDisplay,
      text: text,
      timestamp:
        now.toLocaleDateString() +
        ' ' +
        now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    });
    saveHistory(items.slice(0, MAX_HISTORY_ITEMS));
    renderHistoryTable();

    if (typeof window.saveSignConnectTranslationHistory === 'function') {
      window.saveSignConnectTranslationHistory({
        translation_type: 'Speech-to-Text',
        original_input: 'Spoken Audio (' + langDisplay + ')',
        translated_output: text,
        language: langDisplay,
        status: 'Completed'
      });
    }
  }

  function getErrorDetails(errorCode) {
    switch (errorCode) {
      case 'not-allowed':
      case 'service-not-allowed':
        return {
          title: 'Microphone Permission Denied',
          message: 'Please allow microphone access in your browser site settings and try again.'
        };
      case 'audio-capture':
        return {
          title: 'No Microphone Detected',
          message: 'No working microphone was found. Connect a microphone and check system audio input.'
        };
      case 'network':
        return {
          title: 'Speech Service Network Error',
          message: 'Your browser could not reach its speech recognition service. Check your internet connection.'
        };
      case 'language-not-supported':
        return {
          title: 'Language Not Supported',
          message: 'The selected recognition language is not supported by this browser speech service.'
        };
      case 'no-speech':
        return {
          title: 'No Speech Detected',
          message: 'Listening timed out because no speech was detected. Click Start Recording to try again.'
        };
      default:
        return {
          title: 'Speech Recognition Error',
          message: 'Speech recognition stopped unexpectedly (' + errorCode + '). Please try again.'
        };
    }
  }

  async function ensureMicrophonePermission() {
    if (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      setVisualStatus('error', 'Secure Context Required', 'Blocked');
      setMicPermissionPill('error', 'Requires HTTPS / Localhost');
      showAlert(
        'HTTPS or Localhost Required',
        'Web Speech Recognition and microphone access require HTTPS or http://127.0.0.1 / http://localhost.',
        'error'
      );
      return false;
    }

    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      try {
        var perm = await navigator.permissions.query({ name: 'microphone' });
        if (perm.state === 'granted') {
          setMicPermissionPill('granted', 'Microphone Granted');
          return true;
        }
        if (perm.state === 'denied') {
          setMicPermissionPill('denied', 'Permission Denied');
          setVisualStatus('error', 'Microphone Blocked', 'Blocked');
          showAlert(
            'Microphone Permission Denied',
            'Microphone permission is blocked. Allow microphone access in your browser site settings and try again.',
            'error'
          );
          return false;
        }
      } catch (permErr) {
        // Fallback to getUserMedia
      }
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setMicPermissionPill('info', 'Browser Will Prompt');
      return true;
    }

    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(function (track) {
        track.stop();
      });
      await new Promise(function (resolve) {
        window.setTimeout(resolve, 150);
      });
      setMicPermissionPill('granted', 'Microphone Granted');
      return true;
    } catch (err) {
      var title = 'Microphone Access Error';
      var message = 'Unable to access the microphone. Check browser permissions and hardware settings.';

      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        title = 'Microphone Permission Denied';
        message = 'Microphone permission was blocked. Allow microphone access in your browser settings and try again.';
        setMicPermissionPill('denied', 'Permission Denied');
      } else if (err && (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError')) {
        title = 'Microphone Not Found';
        message = 'No microphone device was detected on this system.';
        setMicPermissionPill('error', 'No Microphone Found');
      } else if (err && err.name === 'NotReadableError') {
        title = 'Microphone Busy';
        message = 'Your microphone is currently in use by another application.';
        setMicPermissionPill('error', 'Microphone Busy');
      }

      setVisualStatus('error', 'Microphone Blocked', 'Blocked');
      showAlert(title, message, 'error');
      return false;
    }
  }

  function createRecognitionInstance() {
    var recognition = new SpeechRecognitionAPI();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = state.selectedLang;

    recognition.onstart = function () {
      state.isListening = true;
      state.isPaused = false;
      hideAlert();
      setVisualStatus('listening', 'Listening Live', 'Recording');
      setMicPermissionPill('granted', 'Active (' + recognition.lang + ')');
      startDurationTimer();
      renderTranscript();
      notifyUser('Recording started in ' + recognition.lang + '.');
    };

    recognition.onresult = function (event) {
      var sessionFinal = '';
      var sessionInterim = '';
      for (var i = 0; i < event.results.length; i++) {
        var result = event.results[i];
        var transcript = result[0] ? result[0].transcript.trim() : '';
        if (!transcript) continue;
        if (result.isFinal) {
          sessionFinal = sessionFinal ? sessionFinal + ' ' + transcript : transcript;
        } else {
          sessionInterim = sessionInterim ? sessionInterim + ' ' + transcript : transcript;
        }
      }
      state.finalTranscript = [state.committedTranscript, sessionFinal].filter(Boolean).join(' ');
      state.interimTranscript = sessionInterim;
      renderTranscript();
    };

    recognition.onerror = function (event) {
      var errorCode = event && event.error ? event.error : 'unknown';
      if (errorCode === 'aborted' && state.userRequestedStop) {
        return;
      }

      var details = getErrorDetails(errorCode);
      if (errorCode === 'no-speech') {
        showAlert(details.title, details.message, 'warning');
      } else {
        state.userRequestedStop = true;
        state.isPaused = false;
        stopDurationTimer();
        setVisualStatus('error', 'Recognition Error', 'Error');
        showAlert(details.title, details.message, 'error');
      }
    };

    recognition.onend = function () {
      state.isListening = false;
      stopDurationTimer();

      if (state.interimTranscript.trim()) {
        state.finalTranscript = (state.finalTranscript + ' ' + state.interimTranscript).trim();
        state.interimTranscript = '';
      }
      state.committedTranscript = state.finalTranscript.trim();

      if (state.isPaused) {
        setVisualStatus('paused', 'Recording Paused', 'Paused');
        setMicPermissionPill('granted', 'Paused');
      } else if (!els.statusCard || !els.statusCard.classList.contains('is-error')) {
        setVisualStatus('idle', state.userRequestedStop ? 'Stopped' : 'Ready to Listen', state.userRequestedStop ? 'Stopped' : 'Idle');
        if (state.userRequestedStop) {
          recordCompletedTranscription();
        }
        if (els.micStatus && els.micStatus.textContent.indexOf('Active') === 0) {
          setMicPermissionPill('granted', 'Microphone Idle');
        }
      }

      renderTranscript();
    };

    return recognition;
  }

  async function startListening() {
    if (!SpeechRecognitionAPI || state.isListening) return;

    hideAlert();
    if (!state.isPaused) {
      state.elapsedSeconds = 0;
      syncTimerDisplay();
    }
    state.userRequestedStop = false;
    setVisualStatus('requesting', 'Checking Microphone...', 'Connecting');

    if (els.startBtn) {
      els.startBtn.disabled = true;
    }

    var micReady = await ensureMicrophonePermission();
    if (!micReady) {
      updateControlsState();
      return;
    }

    try {
      state.committedTranscript = state.finalTranscript.trim();
      state.recognition = createRecognitionInstance();
      state.recognition.start();
    } catch (err) {
      state.isListening = false;
      state.isPaused = false;
      stopDurationTimer();
      setVisualStatus('error', 'Start Failed', 'Error');
      showAlert(
        'Could Not Start Recording',
        'Unable to initialize speech recognition in this browser context. Ensure the page is served over HTTPS or localhost and try again.',
        'error'
      );
      updateControlsState();
    }
  }

  function pauseListening() {
    if (!state.recognition || !state.isListening || state.isPaused) return;
    state.isPaused = true;
    state.userRequestedStop = true;
    stopDurationTimer();
    try {
      state.recognition.stop();
      notifyUser('Recording paused. Click Resume Recording or Stop Recording.');
    } catch (err) {
      state.isListening = false;
      setVisualStatus('paused', 'Recording Paused', 'Paused');
      updateControlsState();
    }
  }

  function stopListening() {
    state.userRequestedStop = true;
    var wasPaused = state.isPaused;
    state.isPaused = false;
    stopDurationTimer();

    if (wasPaused && !state.isListening) {
      setVisualStatus('idle', 'Stopped', 'Stopped');
      setMicPermissionPill('granted', 'Microphone Idle');
      recordCompletedTranscription();
      renderTranscript();
      notifyUser('Recording stopped.');
      return;
    }

    if (!state.recognition || !state.isListening) return;
    try {
      state.recognition.stop();
      notifyUser('Recording stopped.');
    } catch (err) {
      state.isListening = false;
      setVisualStatus('idle', 'Stopped', 'Stopped');
      updateControlsState();
    }
  }

  async function copyTranscript() {
    var text = els.transcriptDisplay && 'value' in els.transcriptDisplay
      ? els.transcriptDisplay.value.trim()
      : getCombinedTranscript();

    if (!text) {
      notifyUser('No transcribed text available to copy yet.');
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
        helper.style.left = '-9999px';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      notifyUser('Transcription copied to clipboard.');
    } catch (err) {
      showAlert('Copy Failed', 'Could not copy transcript to clipboard automatically.', 'warning');
    }
  }

  function speakTranscript() {
    var text = els.transcriptDisplay && 'value' in els.transcriptDisplay
      ? els.transcriptDisplay.value.trim()
      : getCombinedTranscript();

    if (!text) {
      notifyUser('No transcribed text available to speak yet.');
      return;
    }
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance !== 'function') {
      showAlert('Speech Synthesis Unsupported', 'Your browser does not support text-to-speech playback.', 'warning');
      return;
    }

    window.speechSynthesis.cancel();
    var utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = state.selectedLang;
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
    notifyUser('Speaking transcription (' + state.selectedLang + ').');
  }

  function clearTranscript() {
    state.committedTranscript = '';
    state.finalTranscript = '';
    state.interimTranscript = '';
    if (els.transcriptDisplay && 'value' in els.transcriptDisplay) {
      els.transcriptDisplay.value = '';
    }
    hideAlert();
    renderTranscript();
    notifyUser('Transcription cleared.');
  }

  function setSelectedLanguage(langCode) {
    if (!langCode || !LANG_LABELS[langCode]) return;
    var changed = state.selectedLang !== langCode;
    state.selectedLang = langCode;

    if (els.languageSelect) {
      els.languageSelect.value = langCode;
    }
    if (els.langBadge) {
      els.langBadge.textContent = langCode;
    }
    if (els.transcriptLangIndicator) {
      els.transcriptLangIndicator.textContent = langCode;
    }
    if (els.infoLang) {
      els.infoLang.textContent = LANG_LABELS[langCode] + ' (' + langCode + ')';
    }
    if (els.langButtons && els.langButtons.length) {
      els.langButtons.forEach(function (btn) {
        var isMatch = btn.getAttribute('data-lang') === langCode;
        btn.classList.toggle('is-selected', isMatch);
        btn.setAttribute('aria-pressed', String(isMatch));
      });
    }

    if (changed && (state.isListening || state.isPaused)) {
      stopListening();
      notifyUser('Language switched to ' + LANG_LABELS[langCode] + ' (' + langCode + '). Click Start Recording to continue.');
    }
  }

  function initLanguageControls() {
    setSelectedLanguage(els.languageSelect ? els.languageSelect.value : 'en-IN');

    if (els.langButtons && els.langButtons.length) {
      els.langButtons.forEach(function (btn) {
        btn.addEventListener('click', function () {
          setSelectedLanguage(btn.getAttribute('data-lang'));
        });
      });
    }

    if (els.languageSelect) {
      els.languageSelect.addEventListener('change', function () {
        setSelectedLanguage(els.languageSelect.value);
      });
    }
  }

  function checkPermissionState() {
    if (!navigator.permissions || typeof navigator.permissions.query !== 'function') {
      return;
    }
    try {
      navigator.permissions.query({ name: 'microphone' }).then(function (result) {
        if (result.state === 'granted') {
          setMicPermissionPill('granted', 'Microphone Granted');
        } else if (result.state === 'denied') {
          setMicPermissionPill('denied', 'Permission Denied');
        } else {
          setMicPermissionPill('info', 'Prompt Ready');
        }
        result.onchange = function () {
          if (result.state === 'granted') {
            setMicPermissionPill('granted', 'Microphone Granted');
          } else if (result.state === 'denied') {
            setMicPermissionPill('denied', 'Permission Denied');
          } else {
            setMicPermissionPill('info', 'Prompt Ready');
          }
        };
      }).catch(function () {
        // Ignore if querying microphone permission is unsupported
      });
    } catch (err) {
      // Ignore permission query unsupported errors
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    initLanguageControls();
    syncTimerDisplay();
    renderHistoryTable();
    renderTranscript();

    if (els.transcriptDisplay) {
      els.transcriptDisplay.addEventListener('input', function () {
        state.finalTranscript = els.transcriptDisplay.value || '';
        state.committedTranscript = state.finalTranscript.trim();
        state.interimTranscript = '';
        renderTranscript(true);
      });
    }

    if (els.speakBtn) {
      els.speakBtn.addEventListener('click', speakTranscript);
    }
    if (els.copyBtn) {
      els.copyBtn.addEventListener('click', copyTranscript);
    }
    if (els.clearBtn) {
      els.clearBtn.addEventListener('click', clearTranscript);
    }
    if (els.clearHistoryBtn) {
      els.clearHistoryBtn.addEventListener('click', function () {
        saveHistory([]);
        renderHistoryTable();
        notifyUser('Recent transcription history cleared.');
      });
    }

    if (!SpeechRecognitionAPI) {
      setVisualStatus('error', 'Browser Unsupported', 'Unsupported');
      setMicPermissionPill('error', 'Web Speech Unavailable');
      showAlert(
        'Web Speech Recognition Not Supported',
        'Your current browser does not support the built-in Web Speech Recognition API. Please open this page in Google Chrome or Microsoft Edge.',
        'error'
      );
      updateControlsState();
      return;
    }

    checkPermissionState();

    if (els.startBtn) {
      els.startBtn.addEventListener('click', startListening);
    }
    if (els.pauseBtn) {
      els.pauseBtn.addEventListener('click', pauseListening);
    }
    if (els.stopBtn) {
      els.stopBtn.addEventListener('click', stopListening);
    }
  });
})();

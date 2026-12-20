/**
 * speech-to-text.js
 * Live Speech-to-Text implementation using the browser Web Speech API
 * (SpeechRecognition / webkitSpeechRecognition) with microphone permission handling
 * and support for English, Hindi, and Marathi.
 */

(function () {
  'use strict';

  var SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;

  var state = {
    recognition: null,
    isListening: false,
    userRequestedStop: false,
    committedTranscript: '',
    finalTranscript: '',
    interimTranscript: ''
  };

  var els = {};

  function cacheElements() {
    els.startBtn = document.getElementById('start-listening-btn');
    els.stopBtn = document.getElementById('stop-listening-btn');
    els.copyBtn = document.getElementById('copy-transcript-btn');
    els.clearBtn = document.getElementById('clear-transcript-btn');
    els.languageSelect = document.getElementById('stt-language');
    els.langBadge = document.getElementById('stt-lang-badge');
    els.micStatus = document.getElementById('mic-permission-status');
    els.statusCard = document.getElementById('stt-status-card');
    els.statusText = document.getElementById('stt-status-text');
    els.alertBanner = document.getElementById('stt-alert');
    els.alertTitle = document.getElementById('stt-alert-title');
    els.alertMessage = document.getElementById('stt-alert-message');
    els.transcriptDisplay = document.getElementById('transcript-display');
    els.transcriptStats = document.getElementById('transcript-stats');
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

  function setVisualStatus(mode, label) {
    if (!els.statusCard || !els.statusText) return;
    els.statusCard.classList.remove('is-active', 'is-paused', 'is-error');
    if (mode === 'listening') {
      els.statusCard.classList.add('is-active');
    } else if (mode === 'requesting') {
      els.statusCard.classList.add('is-paused');
    } else if (mode === 'error') {
      els.statusCard.classList.add('is-error');
    }
    els.statusText.textContent = label;
  }

  function updateControlsState() {
    var hasText = (state.finalTranscript + state.interimTranscript).trim().length > 0;
    var supported = Boolean(SpeechRecognitionAPI);

    if (els.startBtn) {
      els.startBtn.disabled = !supported || state.isListening;
    }
    if (els.stopBtn) {
      els.stopBtn.disabled = !supported || !state.isListening;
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

  function renderTranscript() {
    if (!els.transcriptDisplay) return;

    var finalText = state.finalTranscript.trim();
    var interimText = state.interimTranscript.trim();
    var combined = [finalText, interimText].filter(Boolean).join(' ');

    els.transcriptDisplay.innerHTML = '';

    if (!combined) {
      var placeholder = document.createElement('span');
      placeholder.className = 'transcript-placeholder';
      placeholder.textContent = state.isListening
        ? 'Listening... Speak clearly into your microphone.'
        : 'Your recognized speech will appear here in large, readable text once listening starts.';
      els.transcriptDisplay.appendChild(placeholder);
    } else {
      if (finalText) {
        var finalSpan = document.createElement('span');
        finalSpan.textContent = finalText + (interimText ? ' ' : '');
        els.transcriptDisplay.appendChild(finalSpan);
      }
      if (interimText) {
        var interimSpan = document.createElement('span');
        interimSpan.className = 'transcript-interim';
        interimSpan.textContent = interimText;
        els.transcriptDisplay.appendChild(interimSpan);
      }
    }

    if (els.transcriptStats) {
      var words = combined ? combined.split(/\s+/).length : 0;
      els.transcriptStats.textContent =
        words + (words === 1 ? ' word' : ' words') + ' • ' + combined.length + ' characters';
    }

    els.transcriptDisplay.scrollTop = els.transcriptDisplay.scrollHeight;
    updateControlsState();
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function getErrorDetails(errorCode) {
    switch (errorCode) {
      case 'not-allowed':
      case 'service-not-allowed':
        return {
          title: 'Microphone Permission Denied',
          message: 'Please allow microphone access in your browser site settings and reload or try again.'
        };
      case 'audio-capture':
        return {
          title: 'No Microphone Detected',
          message: 'No working microphone was found. Connect a microphone and verify your system audio input.'
        };
      case 'network':
        return {
          title: 'Speech Service Network Error',
          message: 'Your browser could not reach its speech recognition service. Check your internet connection and try again.'
        };
      case 'language-not-supported':
        return {
          title: 'Language Not Supported',
          message: 'The selected recognition language is not supported by this browser speech service.'
        };
      case 'no-speech':
        return {
          title: 'No Speech Detected',
          message: 'Listening timed out because no speech was detected. Click Start Listening to try again.'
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
      setVisualStatus('error', 'Secure Context Required');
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
          if (els.micStatus) {
            els.micStatus.textContent = 'Microphone access granted';
          }
          return true;
        }
        if (perm.state === 'denied') {
          if (els.micStatus) {
            els.micStatus.textContent = 'Permission denied';
          }
          setVisualStatus('error', 'Microphone Blocked');
          showAlert(
            'Microphone Permission Denied',
            'Microphone permission is blocked. Allow microphone access in your browser site settings and try again.',
            'error'
          );
          return false;
        }
      } catch (permErr) {
        // Continue to getUserMedia fallback if permission query is unsupported
      }
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      if (els.micStatus) {
        els.micStatus.textContent = 'Browser will prompt on recognition start';
      }
      return true;
    }

    try {
      var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(function (track) {
        track.stop();
      });
      // Brief pause so Windows audio drivers release the mic before SpeechRecognition opens it
      await new Promise(function (resolve) {
        window.setTimeout(resolve, 150);
      });
      if (els.micStatus) {
        els.micStatus.textContent = 'Microphone access granted';
      }
      return true;
    } catch (err) {
      var title = 'Microphone Access Error';
      var message = 'Unable to access the microphone. Check browser permissions and hardware settings.';

      if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
        title = 'Microphone Permission Denied';
        message = 'Microphone permission was blocked. Allow microphone access in your browser settings and try again.';
        if (els.micStatus) {
          els.micStatus.textContent = 'Permission denied';
        }
      } else if (err && (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError')) {
        title = 'Microphone Not Found';
        message = 'No microphone device was detected on this system.';
        if (els.micStatus) {
          els.micStatus.textContent = 'No microphone detected';
        }
      } else if (err && err.name === 'NotReadableError') {
        title = 'Microphone Busy';
        message = 'Your microphone is currently in use by another application.';
        if (els.micStatus) {
          els.micStatus.textContent = 'Microphone in use elsewhere';
        }
      }

      setVisualStatus('error', 'Microphone Blocked');
      showAlert(title, message, 'error');
      return false;
    }
  }

  function createRecognitionInstance() {
    var recognition = new SpeechRecognitionAPI();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.lang = els.languageSelect ? els.languageSelect.value : 'en-IN';

    recognition.onstart = function () {
      state.isListening = true;
      hideAlert();
      setVisualStatus('listening', 'Listening Live');
      if (els.micStatus) {
        els.micStatus.textContent = 'Microphone active (' + recognition.lang + ')';
      }
      renderTranscript();
      notifyUser('Listening started in ' + recognition.lang + '.');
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
        setVisualStatus('error', 'Recognition Error');
        showAlert(details.title, details.message, 'error');
      }
    };

    recognition.onend = function () {
      state.isListening = false;
      if (state.interimTranscript.trim()) {
        state.finalTranscript = (state.finalTranscript + ' ' + state.interimTranscript).trim();
        state.interimTranscript = '';
      }
      state.committedTranscript = state.finalTranscript;

      if (!els.statusCard.classList.contains('is-error')) {
        setVisualStatus('idle', state.userRequestedStop ? 'Stopped' : 'Ready to Listen');
      }

      if (els.micStatus && els.micStatus.textContent.indexOf('Microphone active') === 0) {
        els.micStatus.textContent = 'Microphone idle';
      }

      renderTranscript();
    };

    return recognition;
  }

  async function startListening() {
    if (!SpeechRecognitionAPI || state.isListening) return;

    hideAlert();
    state.userRequestedStop = false;
    setVisualStatus('requesting', 'Checking Microphone...');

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
      setVisualStatus('error', 'Start Failed');
      showAlert(
        'Could Not Start Listening',
        'Unable to initialize speech recognition in this browser context. Ensure the page is served over HTTPS or localhost and try again.',
        'error'
      );
      updateControlsState();
    }
  }

  function stopListening() {
    if (!state.recognition || !state.isListening) return;
    state.userRequestedStop = true;
    try {
      state.recognition.stop();
      notifyUser('Listening stopped.');
    } catch (err) {
      state.isListening = false;
      setVisualStatus('idle', 'Stopped');
      updateControlsState();
    }
  }

  async function copyTranscript() {
    var text = [state.finalTranscript.trim(), state.interimTranscript.trim()]
      .filter(Boolean)
      .join(' ');
    if (!text) return;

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
      notifyUser('Transcript copied to clipboard.');
    } catch (err) {
      showAlert('Copy Failed', 'Could not copy transcript to clipboard automatically.', 'warning');
    }
  }

  function clearTranscript() {
    state.committedTranscript = '';
    state.finalTranscript = '';
    state.interimTranscript = '';
    hideAlert();
    renderTranscript();
    notifyUser('Transcript cleared.');
  }

  function initLanguageSelector() {
    if (!els.languageSelect) return;

    function syncBadge() {
      if (els.langBadge) {
        els.langBadge.textContent = els.languageSelect.value;
      }
    }

    syncBadge();

    els.languageSelect.addEventListener('change', function () {
      syncBadge();
      if (state.isListening) {
        stopListening();
        notifyUser('Language changed to ' + els.languageSelect.value + '. Click Start Listening to continue.');
      }
    });
  }

  function checkPermissionState() {
    if (!navigator.permissions || typeof navigator.permissions.query !== 'function' || !els.micStatus) {
      return;
    }
    try {
      navigator.permissions.query({ name: 'microphone' }).then(function (result) {
        if (result.state === 'granted') {
          els.micStatus.textContent = 'Microphone permission granted';
        } else if (result.state === 'denied') {
          els.micStatus.textContent = 'Microphone permission blocked';
        } else {
          els.micStatus.textContent = 'Microphone permission prompt ready';
        }
      }).catch(function () {
        // Some browsers do not support querying 'microphone'; ignore cleanly.
      });
    } catch (err) {
      // Ignore permission query unsupported errors.
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    initLanguageSelector();
    renderTranscript();

    if (!SpeechRecognitionAPI) {
      setVisualStatus('error', 'Browser Unsupported');
      if (els.micStatus) {
        els.micStatus.textContent = 'Web Speech Recognition unavailable';
      }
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
    if (els.stopBtn) {
      els.stopBtn.addEventListener('click', stopListening);
    }
    if (els.copyBtn) {
      els.copyBtn.addEventListener('click', copyTranscript);
    }
    if (els.clearBtn) {
      els.clearBtn.addEventListener('click', clearTranscript);
    }
  });
})();

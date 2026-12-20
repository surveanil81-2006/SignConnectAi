/**
 * text-to-speech.js
 * Text-to-Speech implementation using the browser Web Speech Synthesis API
 * (window.speechSynthesis & SpeechSynthesisUtterance) with English, Hindi,
 * and Marathi support, voice selection, speed control, and playback controls.
 */

(function () {
  'use strict';

  var synthesisSupported =
    'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';

  var state = {
    voices: [],
    isSpeaking: false,
    isPaused: false,
    userStopped: false,
    currentUtterance: null,
    speakTimer: null
  };

  var els = {};

  function cacheElements() {
    els.input = document.getElementById('tts-input');
    els.charCount = document.getElementById('tts-char-count');
    els.languageSelect = document.getElementById('tts-language');
    els.langBadge = document.getElementById('tts-lang-badge');
    els.voiceSelect = document.getElementById('tts-voice');
    els.rateInput = document.getElementById('tts-rate');
    els.rateValue = document.getElementById('tts-rate-value');
    els.speakBtn = document.getElementById('tts-speak-btn');
    els.pauseBtn = document.getElementById('tts-pause-btn');
    els.resumeBtn = document.getElementById('tts-resume-btn');
    els.stopBtn = document.getElementById('tts-stop-btn');
    els.clearBtn = document.getElementById('tts-clear-btn');
    els.statusCard = document.getElementById('tts-status-card');
    els.statusText = document.getElementById('tts-status-text');
    els.alertBanner = document.getElementById('tts-alert');
    els.alertTitle = document.getElementById('tts-alert-title');
    els.alertMessage = document.getElementById('tts-alert-message');
    els.quickPhrases = document.querySelectorAll('.quick-phrase-chip[data-phrase]');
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
    if (mode === 'speaking') {
      els.statusCard.classList.add('is-active');
    } else if (mode === 'paused') {
      els.statusCard.classList.add('is-paused');
    } else if (mode === 'error') {
      els.statusCard.classList.add('is-error');
    }
    els.statusText.textContent = label;
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function updateControlsState() {
    var hasText = els.input && els.input.value.trim().length > 0;
    var rawLength = els.input ? els.input.value.length : 0;

    if (els.charCount) {
      els.charCount.textContent = rawLength + (rawLength === 1 ? ' character' : ' characters');
    }
    if (els.speakBtn) {
      els.speakBtn.disabled = !synthesisSupported;
    }
    if (els.pauseBtn) {
      els.pauseBtn.disabled = !synthesisSupported || !state.isSpeaking || state.isPaused;
    }
    if (els.resumeBtn) {
      els.resumeBtn.disabled = !synthesisSupported || !state.isPaused;
    }
    if (els.stopBtn) {
      els.stopBtn.disabled = !synthesisSupported || (!state.isSpeaking && !state.isPaused);
    }
    if (els.clearBtn) {
      els.clearBtn.disabled = rawLength === 0 && !state.isSpeaking && !state.isPaused;
    }
    if (els.quickPhrases && els.quickPhrases.length) {
      els.quickPhrases.forEach(function (chip) {
        chip.disabled = !synthesisSupported;
      });
    }
    if (!hasText && state.isSpeaking) {
      // Keep stop enabled while speaking even if input was edited
      if (els.stopBtn) els.stopBtn.disabled = false;
    }
  }

  function populateVoices() {
    if (!synthesisSupported || !els.voiceSelect) return;

    var allVoices = window.speechSynthesis.getVoices() || [];
    state.voices = allVoices;

    var selectedLang = els.languageSelect ? els.languageSelect.value : 'en-IN';
    var langPrefix = selectedLang.split('-')[0].toLowerCase();
    var previousValue = els.voiceSelect.value;

    els.voiceSelect.innerHTML = '';

    var defaultOption = document.createElement('option');
    defaultOption.value = '';
    defaultOption.textContent = allVoices.length
      ? 'Default system voice (' + selectedLang + ')'
      : 'Loading browser voices...';
    els.voiceSelect.appendChild(defaultOption);

    var matchingVoices = [];
    var otherVoices = [];

    allVoices.forEach(function (voice) {
      var voiceLang = (voice.lang || '').toLowerCase();
      if (voiceLang === selectedLang.toLowerCase() || voiceLang.indexOf(langPrefix) === 0) {
        matchingVoices.push(voice);
      } else {
        otherVoices.push(voice);
      }
    });

    if (matchingVoices.length) {
      var matchGroup = document.createElement('optgroup');
      matchGroup.label = 'Matching Voices (' + selectedLang + ')';
      matchingVoices.forEach(function (voice) {
        var opt = document.createElement('option');
        opt.value = voice.voiceURI || voice.name;
        opt.textContent = voice.name + ' (' + voice.lang + ')';
        matchGroup.appendChild(opt);
      });
      els.voiceSelect.appendChild(matchGroup);
    }

    if (otherVoices.length) {
      var otherGroup = document.createElement('optgroup');
      otherGroup.label = 'Other Available Voices';
      otherVoices.forEach(function (voice) {
        var opt = document.createElement('option');
        opt.value = voice.voiceURI || voice.name;
        opt.textContent = voice.name + ' (' + voice.lang + ')';
        otherGroup.appendChild(opt);
      });
      els.voiceSelect.appendChild(otherGroup);
    }

    if (previousValue) {
      var stillExists = Array.prototype.some.call(els.voiceSelect.options, function (opt) {
        return opt.value === previousValue;
      });
      if (stillExists) {
        els.voiceSelect.value = previousValue;
      }
    }

    if (!els.voiceSelect.value && matchingVoices.length) {
      els.voiceSelect.value = matchingVoices[0].voiceURI || matchingVoices[0].name;
    }

    if (allVoices.length && !matchingVoices.length) {
      defaultOption.textContent = 'Default system voice (no dedicated ' + selectedLang + ' voice installed)';
    }
  }

  function findSelectedVoice() {
    if (!els.voiceSelect || !els.voiceSelect.value) return null;
    var target = els.voiceSelect.value;
    for (var i = 0; i < state.voices.length; i++) {
      if ((state.voices[i].voiceURI || state.voices[i].name) === target) {
        return state.voices[i];
      }
    }
    return null;
  }

  function detachUtteranceHandlers(utterance) {
    if (!utterance) return;
    utterance.onstart = null;
    utterance.onpause = null;
    utterance.onresume = null;
    utterance.onend = null;
    utterance.onerror = null;
  }

  function speakText() {
    if (!synthesisSupported) return;

    var text = els.input ? els.input.value.trim() : '';
    if (!text) {
      showAlert(
        'Empty Text Input',
        'Please enter or select a message before clicking Speak.',
        'warning'
      );
      setVisualStatus('error', 'Input Required');
      if (els.input) els.input.focus();
      notifyUser('Enter text before speaking.');
      return;
    }

    hideAlert();
    window.clearTimeout(state.speakTimer);

    if (state.currentUtterance) {
      detachUtteranceHandlers(state.currentUtterance);
      state.currentUtterance = null;
    }

    try {
      var wasBusy =
        window.speechSynthesis.speaking ||
        window.speechSynthesis.pending ||
        window.speechSynthesis.paused;

      if (wasBusy) {
        state.userStopped = true;
        window.speechSynthesis.cancel();
      }
      state.userStopped = false;

      var utterance = new window.SpeechSynthesisUtterance(text);
      var selectedLang = els.languageSelect ? els.languageSelect.value : 'en-IN';
      var selectedVoice = findSelectedVoice();

      utterance.lang = selectedLang;
      if (selectedVoice) {
        utterance.voice = selectedVoice;
      }
      utterance.rate = els.rateInput ? parseFloat(els.rateInput.value) || 1.0 : 1.0;

      utterance.onstart = function () {
        if (state.currentUtterance !== utterance) return;
        state.isSpeaking = true;
        state.isPaused = Boolean(window.speechSynthesis && window.speechSynthesis.paused);
        setVisualStatus(
          state.isPaused ? 'paused' : 'speaking',
          state.isPaused ? 'Paused' : 'Speaking (' + selectedLang + ')'
        );
        updateControlsState();
      };

      utterance.onpause = function () {
        if (state.currentUtterance !== utterance) return;
        state.isPaused = true;
        setVisualStatus('paused', 'Paused');
        updateControlsState();
      };

      utterance.onresume = function () {
        if (state.currentUtterance !== utterance) return;
        state.isPaused = false;
        setVisualStatus('speaking', 'Speaking (' + selectedLang + ')');
        updateControlsState();
      };

      utterance.onend = function () {
        if (state.currentUtterance !== utterance) return;
        state.isSpeaking = false;
        state.isPaused = false;
        state.currentUtterance = null;
        if (!els.statusCard.classList.contains('is-error')) {
          setVisualStatus('idle', state.userStopped ? 'Stopped' : 'Ready to Speak');
        }
        updateControlsState();
      };

      utterance.onerror = function (event) {
        if (state.currentUtterance !== utterance) return;
        var errorCode = event && event.error ? event.error : 'unknown';
        state.isSpeaking = false;
        state.isPaused = false;
        state.currentUtterance = null;

        if ((errorCode === 'canceled' || errorCode === 'interrupted') && state.userStopped) {
          setVisualStatus('idle', 'Stopped');
          updateControlsState();
          return;
        }

        setVisualStatus('error', 'Speech Error');
        showAlert(
          'Speech Playback Error',
          'The browser could not play speech audio (' + errorCode + '). Try selecting a different voice or checking system audio.',
          'error'
        );
        updateControlsState();
      };

      state.currentUtterance = utterance;

      function startUtterance() {
        if (state.currentUtterance !== utterance) return;
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        state.isSpeaking = true;
        state.isPaused = false;
        setVisualStatus('speaking', 'Speaking (' + selectedLang + ')');
        updateControlsState();
        window.speechSynthesis.speak(utterance);
        notifyUser('Speaking message.');
      }

      // Brief delay after cancel() avoids Chromium silently dropping back-to-back speak() calls
      if (wasBusy) {
        state.speakTimer = window.setTimeout(startUtterance, 65);
      } else {
        startUtterance();
      }
    } catch (err) {
      state.isSpeaking = false;
      state.isPaused = false;
      setVisualStatus('error', 'Speech Error');
      showAlert(
        'Unable to Start Speech',
        'An unexpected browser error occurred while initializing speech synthesis.',
        'error'
      );
      updateControlsState();
    }
  }

  function pauseSpeech() {
    if (!synthesisSupported || !state.isSpeaking || state.isPaused) return;
    try {
      window.speechSynthesis.pause();
      state.isPaused = true;
      setVisualStatus('paused', 'Paused');
      updateControlsState();
      notifyUser('Speech paused.');
    } catch (err) {
      showAlert('Pause Unavailable', 'Your browser could not pause speech playback.', 'warning');
    }
  }

  function resumeSpeech() {
    if (!synthesisSupported || !state.isPaused) return;
    try {
      window.speechSynthesis.resume();
      state.isPaused = false;
      setVisualStatus('speaking', 'Speaking');
      updateControlsState();
      notifyUser('Speech resumed.');
    } catch (err) {
      showAlert('Resume Unavailable', 'Your browser could not resume speech playback.', 'warning');
    }
  }

  function stopSpeech() {
    if (!synthesisSupported) return;
    state.userStopped = true;
    window.clearTimeout(state.speakTimer);
    if (state.currentUtterance) {
      detachUtteranceHandlers(state.currentUtterance);
      state.currentUtterance = null;
    }
    try {
      window.speechSynthesis.cancel();
    } catch (err) {
      // Ignore cancel errors
    }
    state.isSpeaking = false;
    state.isPaused = false;
    setVisualStatus('idle', 'Stopped');
    updateControlsState();
    notifyUser('Speech stopped.');
  }

  function clearText() {
    if (state.isSpeaking || state.isPaused) {
      stopSpeech();
    }
    if (els.input) {
      els.input.value = '';
      els.input.focus();
    }
    hideAlert();
    setVisualStatus('idle', 'Ready to Speak');
    updateControlsState();
    notifyUser('Text cleared.');
  }

  function initControls() {
    if (els.input) {
      els.input.addEventListener('input', function () {
        if (els.input.value.trim().length > 0) {
          hideAlert();
          if (els.statusCard.classList.contains('is-error')) {
            setVisualStatus('idle', 'Ready to Speak');
          }
        }
        updateControlsState();
      });
    }

    if (els.languageSelect) {
      els.languageSelect.addEventListener('change', function () {
        if (els.langBadge) {
          els.langBadge.textContent = els.languageSelect.value;
        }
        populateVoices();
      });
    }

    if (els.rateInput) {
      els.rateInput.addEventListener('input', function () {
        var val = parseFloat(els.rateInput.value).toFixed(1);
        if (els.rateValue) {
          els.rateValue.textContent = val + 'x';
        }
        els.rateInput.setAttribute('aria-valuetext', val + ' times normal speed');
      });
    }

    if (els.quickPhrases && els.quickPhrases.length) {
      els.quickPhrases.forEach(function (chip) {
        chip.addEventListener('click', function () {
          var phrase = chip.getAttribute('data-phrase') || '';
          if (els.input) {
            els.input.value = phrase;
            els.input.focus();
          }
          hideAlert();
          if (els.statusCard.classList.contains('is-error')) {
            setVisualStatus('idle', 'Ready to Speak');
          }
          updateControlsState();
        });
      });
    }

    if (els.speakBtn) els.speakBtn.addEventListener('click', speakText);
    if (els.pauseBtn) els.pauseBtn.addEventListener('click', pauseSpeech);
    if (els.resumeBtn) els.resumeBtn.addEventListener('click', resumeSpeech);
    if (els.stopBtn) els.stopBtn.addEventListener('click', stopSpeech);
    if (els.clearBtn) els.clearBtn.addEventListener('click', clearText);
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    initControls();
    updateControlsState();

    if (!synthesisSupported) {
      setVisualStatus('error', 'Browser Unsupported');
      showAlert(
        'Web Speech Synthesis Not Supported',
        'Your current browser does not support the built-in Web Speech Synthesis API. Please use a modern browser such as Google Chrome, Microsoft Edge, or Firefox.',
        'error'
      );
      return;
    }

    populateVoices();
    if (typeof window.speechSynthesis.addEventListener === 'function') {
      window.speechSynthesis.addEventListener('voiceschanged', populateVoices);
    } else if ('onvoiceschanged' in window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = populateVoices;
    }

    // Retry voice loading if voices were not yet ready on initial load
    [250, 750, 1500].forEach(function (delayMs) {
      window.setTimeout(function () {
        if (!state.voices.length) {
          populateVoices();
        }
      }, delayMs);
    });

    window.addEventListener('beforeunload', function () {
      try {
        window.speechSynthesis.cancel();
      } catch (err) {
        // Ignore cleanup errors
      }
    });
  });
})();

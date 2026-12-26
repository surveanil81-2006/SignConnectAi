/**
 * text-to-speech.js
 * Text-to-Speech implementation using the browser Web Speech Synthesis API
 * (window.speechSynthesis & SpeechSynthesisUtterance) with English, Hindi,
 * and Marathi support, dynamic voice filtering, speed/pitch/volume sliders,
 * voice preview, paste/clear helpers, boundary progress, and playback controls.
 */

(function () {
  'use strict';

  var synthesisSupported =
    'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';

  var MAX_CHARS = 500;
  var LANG_LABELS = {
    'en-IN': 'English (India)',
    'en-US': 'English (US)',
    'hi-IN': 'Hindi',
    'mr-IN': 'Marathi'
  };
  var PREVIEW_SAMPLES = {
    'en-IN': 'Hello! Welcome to SignConnect AI voice preview.',
    'en-US': 'Hello! Welcome to SignConnect AI voice preview.',
    'hi-IN': 'नमस्ते! साइनकनेक्ट एआई में आपका स्वागत है।',
    'mr-IN': 'नमस्कार! साइनकनेक्ट एआय मध्ये आपले स्वागत आहे.'
  };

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
    els.liveWordBadge = document.getElementById('tts-live-word-badge');

    els.languageSelect = document.getElementById('tts-language');
    els.langBadge = document.getElementById('tts-lang-badge');
    els.voiceSelect = document.getElementById('tts-voice');

    els.rateInput = document.getElementById('tts-rate');
    els.rateValue = document.getElementById('tts-rate-value');
    els.pitchInput = document.getElementById('tts-pitch');
    els.pitchValue = document.getElementById('tts-pitch-value');
    els.volumeInput = document.getElementById('tts-volume');
    els.volumeValue = document.getElementById('tts-volume-value');
    els.previewBtn = document.getElementById('tts-preview-btn');

    els.pasteBtn = document.getElementById('tts-paste-btn');
    els.speakBtn = document.getElementById('tts-speak-btn');
    els.pauseBtn = document.getElementById('tts-pause-btn');
    els.resumeBtn = document.getElementById('tts-resume-btn');
    els.stopBtn = document.getElementById('tts-stop-btn');
    els.clearBtn = document.getElementById('tts-clear-btn');

    els.statusCard = document.getElementById('tts-status-card');
    els.statusText = document.getElementById('tts-status-text');
    els.speakerStage = document.getElementById('tts-speaker-stage');
    els.waveform = document.getElementById('tts-waveform');
    els.progressLabel = document.getElementById('tts-progress-label');
    els.progressTrack = document.getElementById('tts-progress-track');
    els.progressFill = document.getElementById('tts-progress-fill');

    els.infoChars = document.getElementById('info-chars');
    els.infoWords = document.getElementById('info-words');
    els.infoLang = document.getElementById('info-language');
    els.infoVoice = document.getElementById('info-voice');
    els.infoStatus = document.getElementById('info-speech-status');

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

  function updateProgress(pct, labelText) {
    var clamped = Math.max(0, Math.min(100, Math.round(pct || 0)));
    if (els.progressFill) els.progressFill.style.width = clamped + '%';
    if (els.progressTrack) els.progressTrack.setAttribute('aria-valuenow', String(clamped));
    if (els.progressLabel) els.progressLabel.textContent = labelText || (clamped + '%');
  }

  function setVisualStatus(mode, label) {
    if (els.statusCard && els.statusText) {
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

    if (els.infoStatus) {
      els.infoStatus.textContent = label;
    }
    if (els.speakerStage) {
      els.speakerStage.classList.toggle('is-speaking', mode === 'speaking');
    }
    if (els.waveform) {
      els.waveform.classList.toggle('is-recording', mode === 'speaking');
    }
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function syncSpeechInfoMeta() {
    var langCode = els.languageSelect ? els.languageSelect.value : 'en-IN';
    if (els.langBadge) {
      els.langBadge.textContent = langCode;
    }
    if (els.infoLang) {
      els.infoLang.textContent = (LANG_LABELS[langCode] || langCode) + ' (' + langCode + ')';
    }
    if (els.infoVoice && els.voiceSelect) {
      var selectedOpt = els.voiceSelect.options[els.voiceSelect.selectedIndex];
      els.infoVoice.textContent = selectedOpt ? selectedOpt.textContent : 'Default system voice';
    }
  }

  function updateControlsState() {
    var rawText = els.input ? els.input.value : '';
    var trimmed = rawText.trim();
    var hasText = trimmed.length > 0;
    var rawLength = rawText.length;
    var words = trimmed ? trimmed.split(/\s+/).length : 0;

    if (els.charCount) {
      els.charCount.textContent = rawLength + ' / ' + MAX_CHARS + ' characters';
      els.charCount.classList.toggle('is-limit', rawLength >= MAX_CHARS);
    }
    if (els.liveWordBadge) {
      els.liveWordBadge.textContent = words + (words === 1 ? ' word' : ' words');
    }
    if (els.infoChars) {
      els.infoChars.textContent = String(rawLength);
    }
    if (els.infoWords) {
      els.infoWords.textContent = String(words);
    }

    if (els.speakBtn) {
      els.speakBtn.disabled = !synthesisSupported;
    }
    if (els.previewBtn) {
      els.previewBtn.disabled = !synthesisSupported;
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
    if (!hasText && state.isSpeaking && els.stopBtn) {
      els.stopBtn.disabled = false;
    }
    syncSpeechInfoMeta();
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
      : 'No browser voices reported yet (system default)';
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

    // Prefer exact or matching voice when switching language, or reset to default fallback if none installed
    if (matchingVoices.length) {
      var currentSelectedVoice = findSelectedVoice();
      var currentMatchesLang =
        currentSelectedVoice &&
        ((currentSelectedVoice.lang || '').toLowerCase() === selectedLang.toLowerCase() ||
          (currentSelectedVoice.lang || '').toLowerCase().indexOf(langPrefix) === 0);
      if (!currentMatchesLang) {
        els.voiceSelect.value = matchingVoices[0].voiceURI || matchingVoices[0].name;
      }
    } else if (allVoices.length) {
      defaultOption.textContent = 'Default fallback (no dedicated ' + selectedLang + ' voice installed)';
      els.voiceSelect.value = '';
    }

    syncSpeechInfoMeta();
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
    utterance.onboundary = null;
    utterance.onend = null;
    utterance.onerror = null;
  }

  function startUtterancePlayback(textToSpeak, isPreview) {
    if (!synthesisSupported) return;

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

      var utterance = new window.SpeechSynthesisUtterance(textToSpeak);
      var selectedLang = els.languageSelect ? els.languageSelect.value : 'en-IN';
      var selectedVoice = findSelectedVoice();
      var rateVal = els.rateInput ? parseFloat(els.rateInput.value) : 1.0;
      var pitchVal = els.pitchInput ? parseFloat(els.pitchInput.value) : 1.0;
      var volumePct = els.volumeInput ? parseFloat(els.volumeInput.value) : 100;

      utterance.lang = selectedLang;
      if (selectedVoice) {
        utterance.voice = selectedVoice;
      }
      utterance.rate = Number.isFinite(rateVal) ? rateVal : 1.0;
      utterance.pitch = Number.isFinite(pitchVal) ? pitchVal : 1.0;
      utterance.volume = Number.isFinite(volumePct) ? Math.max(0, Math.min(1, volumePct / 100)) : 1.0;

      updateProgress(0, isPreview ? 'Preview starting...' : 'Starting speech...');

      utterance.onstart = function () {
        if (state.currentUtterance !== utterance) return;
        state.isSpeaking = true;
        state.isPaused = Boolean(window.speechSynthesis && window.speechSynthesis.paused);
        setVisualStatus(
          state.isPaused ? 'paused' : 'speaking',
          state.isPaused
            ? 'Paused'
            : (isPreview ? 'Previewing (' + selectedLang + ')' : 'Speaking (' + selectedLang + ')')
        );
        updateControlsState();
      };

      utterance.onboundary = function (event) {
        if (state.currentUtterance !== utterance || !textToSpeak.length) return;
        if (typeof event.charIndex === 'number') {
          var pct = Math.min(98, Math.round(((event.charIndex + (event.charLength || 1)) / textToSpeak.length) * 100));
          updateProgress(pct, pct + '% Spoken');
        }
      };

      utterance.onpause = function () {
        if (state.currentUtterance !== utterance) return;
        state.isPaused = true;
        setVisualStatus('paused', 'Paused');
        updateProgress(parseInt(els.progressTrack ? els.progressTrack.getAttribute('aria-valuenow') || '0' : '0', 10), 'Paused');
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
        if (!els.statusCard || !els.statusCard.classList.contains('is-error')) {
          setVisualStatus('idle', state.userStopped ? 'Stopped' : 'Ready to Speak');
          updateProgress(state.userStopped ? 0 : 100, state.userStopped ? '0% (Stopped)' : '100% (Completed)');
          if (!isPreview && !state.userStopped && typeof window.saveSignConnectTranslationHistory === 'function') {
            window.saveSignConnectTranslationHistory({
              translation_type: 'Text-to-Speech',
              original_input: textToSpeak,
              translated_output: 'Spoken Audio (' + selectedLang + ')',
              language: selectedLang,
              status: 'Completed'
            });
          }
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
          updateProgress(0, '0% (Stopped)');
          updateControlsState();
          return;
        }

        setVisualStatus('error', 'Speech Error');
        updateProgress(0, '0% (Error)');
        showAlert(
          'Speech Playback Error',
          'The browser could not play speech audio (' + errorCode + '). Try selecting another available voice or check audio output.',
          'error'
        );
        updateControlsState();
      };

      state.currentUtterance = utterance;

      function triggerSpeak() {
        if (state.currentUtterance !== utterance) return;
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
        state.isSpeaking = true;
        state.isPaused = false;
        setVisualStatus(
          'speaking',
          isPreview ? 'Previewing (' + selectedLang + ')' : 'Speaking (' + selectedLang + ')'
        );
        updateControlsState();
        window.speechSynthesis.speak(utterance);
        notifyUser(isPreview ? 'Playing voice preview.' : 'Speaking message.');
      }

      if (wasBusy) {
        state.speakTimer = window.setTimeout(triggerSpeak, 65);
      } else {
        triggerSpeak();
      }
    } catch (err) {
      state.isSpeaking = false;
      state.isPaused = false;
      setVisualStatus('error', 'Speech Error');
      updateProgress(0, '0% (Error)');
      showAlert(
        'Unable to Start Speech',
        'An unexpected browser error occurred while initializing speech synthesis.',
        'error'
      );
      updateControlsState();
    }
  }

  function speakText() {
    if (!synthesisSupported) return;

    var text = els.input ? els.input.value.trim() : '';
    if (!text) {
      showAlert(
        'Empty Text Input',
        'Please enter or paste text (up to 500 characters) before clicking Play Speech.',
        'warning'
      );
      setVisualStatus('error', 'Input Required');
      if (els.input) els.input.focus();
      notifyUser('Enter text before speaking.');
      return;
    }

    startUtterancePlayback(text, false);
  }

  function previewVoice() {
    if (!synthesisSupported) return;
    var selectedLang = els.languageSelect ? els.languageSelect.value : 'en-IN';
    var sample = PREVIEW_SAMPLES[selectedLang] || PREVIEW_SAMPLES['en-IN'];
    startUtterancePlayback(sample, true);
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
      var selectedLang = els.languageSelect ? els.languageSelect.value : 'en-IN';
      setVisualStatus('speaking', 'Speaking (' + selectedLang + ')');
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
    updateProgress(0, '0% (Stopped)');
    updateControlsState();
    notifyUser('Speech stopped.');
  }

  async function pasteFromClipboard() {
    if (!els.input) return;
    if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
      showAlert(
        'Clipboard Paste Unavailable',
        'Your browser blocked direct clipboard reading. Click inside the textarea and press Ctrl+V.',
        'warning'
      );
      els.input.focus();
      return;
    }

    try {
      var clipText = await navigator.clipboard.readText();
      if (!clipText) {
        notifyUser('Clipboard is empty.');
        return;
      }
      var trimmed = clipText.slice(0, MAX_CHARS);
      els.input.value = trimmed;
      els.input.focus();
      hideAlert();
      if (els.statusCard && els.statusCard.classList.contains('is-error')) {
        setVisualStatus('idle', 'Ready to Speak');
      }
      updateControlsState();
      notifyUser(
        clipText.length > MAX_CHARS
          ? 'Pasted first 500 characters from clipboard.'
          : 'Text pasted from clipboard.'
      );
    } catch (err) {
      showAlert(
        'Clipboard Permission Denied',
        'Allow clipboard permission or press Ctrl+V inside the text box to paste.',
        'warning'
      );
      els.input.focus();
    }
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
    updateProgress(0, '0% (Idle)');
    updateControlsState();
    notifyUser('Text cleared.');
  }

  function initControls() {
    if (els.input) {
      els.input.addEventListener('input', function () {
        if (els.input.value.length > MAX_CHARS) {
          els.input.value = els.input.value.slice(0, MAX_CHARS);
        }
        if (els.input.value.trim().length > 0) {
          hideAlert();
          if (els.statusCard && els.statusCard.classList.contains('is-error')) {
            setVisualStatus('idle', 'Ready to Speak');
          }
        }
        updateControlsState();
      });
    }

    if (els.languageSelect) {
      els.languageSelect.addEventListener('change', function () {
        populateVoices();
        syncSpeechInfoMeta();
      });
    }

    if (els.voiceSelect) {
      els.voiceSelect.addEventListener('change', syncSpeechInfoMeta);
    }

    if (els.rateInput) {
      els.rateInput.addEventListener('input', function () {
        var val = parseFloat(els.rateInput.value).toFixed(1);
        if (els.rateValue) els.rateValue.textContent = val + 'x';
        els.rateInput.setAttribute('aria-valuetext', val + ' times normal speed');
      });
    }

    if (els.pitchInput) {
      els.pitchInput.addEventListener('input', function () {
        var val = parseFloat(els.pitchInput.value).toFixed(1);
        if (els.pitchValue) els.pitchValue.textContent = val;
        els.pitchInput.setAttribute('aria-valuetext', val + ' pitch');
      });
    }

    if (els.volumeInput) {
      els.volumeInput.addEventListener('input', function () {
        var val = parseInt(els.volumeInput.value, 10) || 0;
        if (els.volumeValue) els.volumeValue.textContent = val + '%';
        els.volumeInput.setAttribute('aria-valuetext', val + ' percent volume');
      });
    }

    if (els.quickPhrases && els.quickPhrases.length) {
      els.quickPhrases.forEach(function (chip) {
        chip.addEventListener('click', function () {
          var phrase = chip.getAttribute('data-phrase') || '';
          if (els.input) {
            els.input.value = phrase.slice(0, MAX_CHARS);
            els.input.focus();
          }
          hideAlert();
          if (els.statusCard && els.statusCard.classList.contains('is-error')) {
            setVisualStatus('idle', 'Ready to Speak');
          }
          updateControlsState();
        });
      });
    }

    if (els.pasteBtn) els.pasteBtn.addEventListener('click', pasteFromClipboard);
    if (els.previewBtn) els.previewBtn.addEventListener('click', previewVoice);
    if (els.speakBtn) els.speakBtn.addEventListener('click', speakText);
    if (els.pauseBtn) els.pauseBtn.addEventListener('click', pauseSpeech);
    if (els.resumeBtn) els.resumeBtn.addEventListener('click', resumeSpeech);
    if (els.stopBtn) els.stopBtn.addEventListener('click', stopSpeech);
    if (els.clearBtn) els.clearBtn.addEventListener('click', clearText);
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    initControls();
    updateProgress(0, '0% (Idle)');
    updateControlsState();

    if (!synthesisSupported) {
      setVisualStatus('error', 'Browser Unsupported');
      showAlert(
        'Web Speech Synthesis Not Supported',
        'Your current browser does not support the built-in Web Speech Synthesis API. Please use Google Chrome, Microsoft Edge, or Firefox.',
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

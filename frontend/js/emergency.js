/**
 * emergency.js
 * Frontend-only Emergency Communication logic for SignConnect AI.
 * Handles quick communication phrase cards, high-contrast display toggle,
 * Clipboard API copying with fallback, and device-only localStorage demo info.
 * Makes zero backend or external API calls.
 */

(function () {
  'use strict';

  var STORAGE_KEY = 'signconnect_emergency_info_v1';
  var TOKEN_STORAGE_KEY = 'signconnect_auth_token';
  var API_BASE_URL = 'http://127.0.0.1:5001';
  var DEFAULT_DISPLAY_TEXT = 'Select a message card below to display it clearly.';
  var PHONE_PATTERN = /^\+?[0-9\s\-()]{7,18}$/;

  var state = {
    selectedMessage: '',
    highContrastCard: false,
    info: {
      userName: '',
      contactName: '',
      contactPhone: '',
      medicalInfo: ''
    }
  };

  var els = {};

  function cacheElements() {
    els.alert = document.getElementById('emergency-alert');
    els.alertTitle = document.getElementById('emergency-alert-title');
    els.alertMsg = document.getElementById('emergency-alert-message');

    els.messageStage = document.getElementById('emergency-message-stage');
    els.displayMessage = document.getElementById('emergency-display-message');
    els.contrastBtn = document.getElementById('emergency-contrast-btn');
    els.copyBtn = document.getElementById('copy-emergency-msg-btn');
    els.clearBtn = document.getElementById('clear-emergency-msg-btn');

    els.phraseBtns = document.querySelectorAll('.em-phrase-btn[data-phrase]');
    els.quickMsgBtns = document.querySelectorAll('[data-quick-msg]');

    els.quickContactSummary = document.getElementById('quick-contact-summary');
    els.quickCallBtn = document.getElementById('quick-call-contact-btn');
    els.savedInfoBanner = document.getElementById('saved-info-banner');
    els.syncBadge = document.getElementById('emergency-sync-badge');
    els.syncNote = document.getElementById('emergency-sync-note');
    els.savedInfoSummary = document.getElementById('saved-info-summary');
    els.savedContactTelLink = document.getElementById('saved-contact-tel-link');

    els.form = document.getElementById('emergency-info-form');
    els.userName = document.getElementById('em-user-name');
    els.contactName = document.getElementById('em-contact-name');
    els.contactPhone = document.getElementById('em-contact-phone');
    els.medicalInfo = document.getElementById('em-medical-info');

    els.userNameErr = document.getElementById('em-user-name-error');
    els.contactNameErr = document.getElementById('em-contact-name-error');
    els.contactPhoneErr = document.getElementById('em-contact-phone-error');
    els.medicalInfoErr = document.getElementById('em-medical-info-error');
    els.resetBtn = document.getElementById('reset-emergency-info-btn');
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function showAlert(title, message, variant) {
    if (!els.alert || !els.alertTitle || !els.alertMsg) return;
    els.alert.classList.remove('alert-banner--info', 'alert-banner--success', 'alert-banner--warning', 'alert-banner--error');
    els.alert.classList.add('alert-banner--' + (variant || 'info'));
    els.alertTitle.textContent = title;
    els.alertMsg.textContent = message;
    els.alert.hidden = false;
  }

  function hideAlert() {
    if (els.alert) els.alert.hidden = true;
  }

  function setFieldError(inputEl, errorEl, message) {
    if (errorEl) errorEl.textContent = message || '';
    if (inputEl) {
      inputEl.classList.toggle('is-invalid', Boolean(message));
      inputEl.setAttribute('aria-invalid', message ? 'true' : 'false');
    }
  }

  function selectMessage(phrase) {
    state.selectedMessage = phrase || '';

    if (els.displayMessage) {
      els.displayMessage.textContent = state.selectedMessage || DEFAULT_DISPLAY_TEXT;
    }
    if (els.copyBtn) els.copyBtn.disabled = !state.selectedMessage;
    if (els.clearBtn) els.clearBtn.disabled = !state.selectedMessage;

    if (els.phraseBtns && els.phraseBtns.length) {
      els.phraseBtns.forEach(function (btn) {
        var isMatch = btn.getAttribute('data-phrase') === state.selectedMessage;
        btn.classList.toggle('is-selected', isMatch);
        btn.setAttribute('aria-pressed', String(isMatch));
      });
    }
  }

  async function copySelectedMessage() {
    if (!state.selectedMessage) {
      showAlert('No Message Selected', 'Choose an emergency message card first before copying.', 'warning');
      return;
    }

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(state.selectedMessage);
      } else {
        var helper = document.createElement('textarea');
        helper.value = state.selectedMessage;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.left = '-9999px';
        document.body.appendChild(helper);
        helper.select();
        var copied = document.execCommand('copy');
        document.body.removeChild(helper);
        if (!copied) {
          throw new Error('Copy command failed');
        }
      }
      showAlert('Message Copied', 'Copied "' + state.selectedMessage + '" to clipboard.', 'success');
      notifyUser('Emergency message copied.');
    } catch (err) {
      showAlert(
        'Clipboard Unavailable',
        'Could not copy automatically in this browser. The selected message remains shown above in large text.',
        'warning'
      );
    }
  }

  function sanitizeTelHref(phone) {
    return 'tel:' + String(phone || '').replace(/[^0-9+]/g, '');
  }

  function countDigits(phone) {
    return String(phone || '').replace(/\D/g, '').length;
  }

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return API_BASE_URL;
  }

  function getAuthToken() {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    } catch (err) {
      return '';
    }
  }

  function loadDeviceInfo() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state.info = {
          userName: String(parsed.userName || ''),
          contactName: String(parsed.contactName || ''),
          contactPhone: String(parsed.contactPhone || ''),
          medicalInfo: String(parsed.medicalInfo || '')
        };
      }
    } catch (err) {
      // Ignore malformed localStorage data cleanly
    }
  }

  function saveDeviceInfo() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.info));
      return true;
    } catch (err) {
      return false;
    }
  }

  async function loadServerContactIfSignedIn() {
    var token = getAuthToken();
    if (!token) return;
    try {
      var resp = await fetch(getApiBaseUrl() + '/api/user/emergency-contact', {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + token }
      });
      if (resp.status === 401 || resp.status === 403) {
        state.info = { userName: '', contactName: '', contactPhone: '', medicalInfo: '' };
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch (e) {}
        renderDeviceInfo();
        return;
      }
      if (!resp.ok) return;
      var data = await resp.json();
      if (!data || !data.success) return;

      if (els.syncBadge) {
        els.syncBadge.textContent = 'Synced with MySQL Account';
        els.syncBadge.className = 'status-pill status-pill--success';
      }
      if (data.emergency_contact) {
        state.info = {
          userName: String(data.emergency_contact.user_name || ''),
          contactName: String(data.emergency_contact.contact_name || ''),
          contactPhone: String(data.emergency_contact.contact_phone || ''),
          medicalInfo: String(data.emergency_contact.medical_info || '')
        };
        saveDeviceInfo();
      } else {
        state.info = { userName: '', contactName: '', contactPhone: '', medicalInfo: '' };
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch (e) {}
      }
      renderDeviceInfo();
    } catch (err) {
      // Keep local fallback quietly
    }
  }

  function renderDeviceInfo() {
    if (els.userName) els.userName.value = state.info.userName;
    if (els.contactName) els.contactName.value = state.info.contactName;
    if (els.contactPhone) els.contactPhone.value = state.info.contactPhone;
    if (els.medicalInfo) els.medicalInfo.value = state.info.medicalInfo;

    var hasSavedContact = Boolean(state.info.contactName && state.info.contactPhone);
    var telHref = hasSavedContact ? sanitizeTelHref(state.info.contactPhone) : '#';

    if (els.quickContactSummary) {
      els.quickContactSummary.textContent = hasSavedContact
        ? 'Saved on this device: ' + state.info.contactName + ' (' + state.info.contactPhone + ')'
        : 'Add a trusted contact below to view or dial them from this device.';
    }

    if (els.quickCallBtn) {
      els.quickCallBtn.href = telHref;
      els.quickCallBtn.hidden = !hasSavedContact;
      if (hasSavedContact) {
        els.quickCallBtn.textContent = 'Call ' + state.info.contactName;
      }
    }

    if (els.savedInfoBanner && els.savedInfoSummary && els.savedContactTelLink) {
      if (state.info.userName && hasSavedContact) {
        var summary =
          'Saved on this device only — Name: ' +
          state.info.userName +
          ' • Contact: ' +
          state.info.contactName +
          ' (' +
          state.info.contactPhone +
          ')';
        if (state.info.medicalInfo) {
          summary += ' • Note: ' + state.info.medicalInfo;
        }
        els.savedInfoSummary.textContent = summary;
        els.savedContactTelLink.href = telHref;
        els.savedContactTelLink.hidden = false;
        els.savedInfoBanner.hidden = false;
      } else {
        els.savedInfoBanner.hidden = true;
        els.savedContactTelLink.hidden = true;
      }
    }
  }

  function initMessageControls() {
    if (els.phraseBtns && els.phraseBtns.length) {
      els.phraseBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          hideAlert();
          var phrase = btn.getAttribute('data-phrase') || '';
          selectMessage(phrase);
          notifyUser('Displayed: ' + phrase);
        });
      });
    }

    if (els.quickMsgBtns && els.quickMsgBtns.length) {
      els.quickMsgBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          hideAlert();
          var phrase = btn.getAttribute('data-quick-msg') || '';
          selectMessage(phrase);
          if (els.messageStage && typeof els.messageStage.scrollIntoView === 'function') {
            els.messageStage.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          notifyUser('Displayed urgent card: ' + phrase);
        });
      });
    }

    if (els.copyBtn) {
      els.copyBtn.addEventListener('click', copySelectedMessage);
    }

    if (els.clearBtn) {
      els.clearBtn.addEventListener('click', function () {
        selectMessage('');
        hideAlert();
        notifyUser('Emergency message cleared.');
      });
    }

    if (els.contrastBtn && els.messageStage) {
      els.contrastBtn.addEventListener('click', function () {
        state.highContrastCard = !state.highContrastCard;
        els.messageStage.classList.toggle('is-high-contrast', state.highContrastCard);
        els.contrastBtn.setAttribute('aria-pressed', String(state.highContrastCard));
        notifyUser(state.highContrastCard ? 'High-contrast card enabled.' : 'Standard card theme restored.');
      });
    }
  }

  function initEmergencyInfoForm() {
    [
      [els.userName, els.userNameErr],
      [els.contactName, els.contactNameErr],
      [els.contactPhone, els.contactPhoneErr],
      [els.medicalInfo, els.medicalInfoErr]
    ].forEach(function (pair) {
      if (pair[0]) {
        pair[0].addEventListener('input', function () {
          setFieldError(pair[0], pair[1], '');
        });
      }
    });

    if (els.form) {
      els.form.addEventListener('submit', async function (event) {
        event.preventDefault();
        hideAlert();

        var userName = els.userName ? els.userName.value.trim() : '';
        var contactName = els.contactName ? els.contactName.value.trim() : '';
        var contactPhone = els.contactPhone ? els.contactPhone.value.trim() : '';
        var medicalInfo = els.medicalInfo ? els.medicalInfo.value.trim() : '';
        var valid = true;

        if (!userName || userName.length < 2) {
          setFieldError(els.userName, els.userNameErr, 'Please enter your name (at least 2 characters).');
          valid = false;
        } else {
          setFieldError(els.userName, els.userNameErr, '');
        }

        if (!contactName || contactName.length < 2) {
          setFieldError(els.contactName, els.contactNameErr, 'Please enter an emergency contact name.');
          valid = false;
        } else {
          setFieldError(els.contactName, els.contactNameErr, '');
        }

        if (!contactPhone || !PHONE_PATTERN.test(contactPhone) || countDigits(contactPhone) < 7 || countDigits(contactPhone) > 15) {
          setFieldError(
            els.contactPhone,
            els.contactPhoneErr,
            'Enter a valid phone number (7 to 15 digits, e.g. +91 98765 43210).'
          );
          valid = false;
        } else {
          setFieldError(els.contactPhone, els.contactPhoneErr, '');
        }

        if (medicalInfo.length > 200) {
          setFieldError(els.medicalInfo, els.medicalInfoErr, 'Keep note under 200 characters.');
          valid = false;
        } else {
          setFieldError(els.medicalInfo, els.medicalInfoErr, '');
        }

        if (!valid) {
          showAlert('Validation Error', 'Please fix the highlighted fields before saving.', 'error');
          return;
        }

        state.info = {
          userName: userName,
          contactName: contactName,
          contactPhone: contactPhone,
          medicalInfo: medicalInfo
        };

        var stored = saveDeviceInfo();
        var token = getAuthToken();
        if (token) {
          try {
            var resp = await fetch(getApiBaseUrl() + '/api/user/emergency-contact', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: 'Bearer ' + token
              },
              body: JSON.stringify({
                user_name: userName,
                contact_name: contactName,
                contact_phone: contactPhone,
                medical_info: medicalInfo
              })
            });
            var data = await resp.json();
            if (resp.ok && data && data.success) {
              renderDeviceInfo();
              showAlert(
                'Emergency Contact Saved to MySQL',
                'Emergency contact saved in your SignConnect AI MySQL account and local cache. It is NOT sent automatically to emergency services.',
                'success'
              );
              notifyUser('Emergency contact saved to MySQL.');
              return;
            }
          } catch (err) {
            // Fall through to local notice if server unreachable
          }
        }

        renderDeviceInfo();
        if (stored) {
          showAlert(
            'Saved on This Device Only',
            'Emergency contact saved in browser localStorage only. Sign in to sync with MySQL. It is not transmitted to emergency services.',
            'success'
          );
          notifyUser('Emergency info saved on this device.');
        } else {
          showAlert(
            'Browser Storage Unavailable',
            'Could not access localStorage in this browser context.',
            'warning'
          );
        }
      });
    }

    if (els.resetBtn) {
      els.resetBtn.addEventListener('click', async function () {
        state.info = { userName: '', contactName: '', contactPhone: '', medicalInfo: '' };
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch (err) {
          // Ignore storage removal errors
        }

        var token = getAuthToken();
        if (token) {
          try {
            await fetch(getApiBaseUrl() + '/api/user/emergency-contact', {
              method: 'DELETE',
              headers: { Authorization: 'Bearer ' + token }
            });
          } catch (err) {
            // Ignore network error during reset
          }
        }

        [
          [els.userName, els.userNameErr],
          [els.contactName, els.contactNameErr],
          [els.contactPhone, els.contactPhoneErr],
          [els.medicalInfo, els.medicalInfoErr]
        ].forEach(function (pair) {
          setFieldError(pair[0], pair[1], '');
        });
        renderDeviceInfo();
        showAlert('Emergency Info Reset', 'Saved emergency contact information has been cleared.', 'info');
        notifyUser('Emergency info cleared.');
      });
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    if (!getAuthToken()) {
      loadDeviceInfo();
    }
    renderDeviceInfo();
    selectMessage('');
    initMessageControls();
    initEmergencyInfoForm();
    loadServerContactIfSignedIn();
  });
})();

/**
 * profile.js
 * Authenticated Profile Page controller for SignConnect AI.
 * Verifies the stored JWT via GET /api/user/profile, redirects unauthenticated
 * visitors to login.html, populates real MySQL user fields, and connects Logout
 * to POST /api/auth/logout with JTI revocation and session cleanup.
 */

(function () {
  'use strict';

  var API_BASE_URL = 'http://127.0.0.1:5001';
  var TOKEN_STORAGE_KEY = 'signconnect_auth_token';
  var USER_STORAGE_KEY = 'signconnect_auth_user';
  var MAX_AVATAR_BYTES = 2 * 1024 * 1024;
  var ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

  var EYE_OPEN_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />' +
    '<circle cx="12" cy="12" r="3" />' +
    '</svg>';

  var EYE_OFF_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />' +
    '<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />' +
    '<path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />' +
    '<line x1="2" x2="22" y1="2" y2="22" />' +
    '</svg>';

  var profileState = {
    id: null,
    fullName: '',
    email: '',
    createdAt: '',
    avatarDataUrl: '',
    signLanguage: 'Indian Sign Language (ISL)',
    visualAlerts: true,
    highContrast: false,
    authenticated: false,
    logoutInProgress: false
  };

  var draftAvatarDataUrl = '';
  var els = {};

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location && window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return API_BASE_URL;
  }

  function getStoredToken() {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY) || '';
    } catch (err) {
      return '';
    }
  }

  function saveStoredUser(user) {
    try {
      if (user) localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    } catch (err) {
      // Ignore storage errors if blocked
    }
  }

  function clearAuthSession() {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem('signconnect_learned_signs_v1');
      localStorage.removeItem('signconnect_emergency_info_v1');
    } catch (err) {
      // Ignore storage errors if blocked
    }
  }

  function redirectToLogin(reason) {
    var target = 'login.html' + (reason ? '?auth=' + encodeURIComponent(reason) : '');
    if (window.location && typeof window.location.replace === 'function') {
      window.location.replace(target);
    } else if (window.location) {
      window.location.href = target;
    }
  }

  function cacheElements() {
    els.statusCard = document.getElementById('profile-status-card');
    els.statusText = document.getElementById('profile-status-text');
    els.alert = document.getElementById('profile-alert');
    els.alertTitle = document.getElementById('profile-alert-title');
    els.alertMsg = document.getElementById('profile-alert-message');

    els.avatarImg = document.getElementById('profile-avatar-img');
    els.avatarInitials = document.getElementById('profile-avatar-initials');
    els.sidebarAvatar = document.getElementById('sidebar-avatar-initials');
    els.sidebarName = document.getElementById('sidebar-user-name');
    els.sidebarRole = document.getElementById('sidebar-user-role');

    els.displayName = document.getElementById('profile-display-name');
    els.displayEmail = document.getElementById('profile-display-email');
    els.accountBadge = document.getElementById('profile-account-badge');
    els.infoAccountId = document.getElementById('info-account-id');
    els.infoMemberSince = document.getElementById('info-member-since');
    els.infoSignPref = document.getElementById('info-sign-pref');
    els.infoSyncStatus = document.getElementById('info-sync-status');

    els.editBtn = document.getElementById('edit-profile-btn');
    els.logoutBtn = document.getElementById('profile-logout-btn');
    els.editPanel = document.getElementById('profile-edit-panel');
    els.editNameInput = document.getElementById('edit-full-name');
    els.editEmailInput = document.getElementById('edit-email-readonly');
    els.editNameError = document.getElementById('edit-full-name-error');
    els.photoInput = document.getElementById('profile-photo-input');
    els.photoError = document.getElementById('profile-photo-error');
    els.photoHint = document.getElementById('photo-file-hint');
    els.removePhotoBtn = document.getElementById('remove-photo-btn');
    els.cancelEditBtn = document.getElementById('cancel-profile-btn');

    els.signLangSelect = document.getElementById('setting-sign-language');
    els.visualAlertsCheck = document.getElementById('setting-visual-alerts');
    els.highContrastCheck = document.getElementById('setting-high-contrast');
    els.saveSettingsBtn = document.getElementById('save-settings-btn');

    els.passwordForm = document.getElementById('change-password-form');
    els.currentPw = document.getElementById('current-password');
    els.newPw = document.getElementById('new-password');
    els.confirmPw = document.getElementById('confirm-new-password');
    els.currentPwError = document.getElementById('current-password-error');
    els.newPwError = document.getElementById('new-password-error');
    els.confirmPwError = document.getElementById('confirm-new-password-error');
  }

  function computeInitials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '--';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function formatMemberDate(rawIso) {
    if (!rawIso) return '--';
    var parsed = new Date(rawIso);
    if (isNaN(parsed.getTime())) return String(rawIso);
    return parsed.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function notifyUser(message) {
    if (!profileState.visualAlerts) return;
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

  function setStatus(mode, text) {
    if (!els.statusCard || !els.statusText) return;
    els.statusCard.classList.remove('is-active', 'is-paused', 'is-error');
    if (mode === 'active') els.statusCard.classList.add('is-active');
    if (mode === 'warning') els.statusCard.classList.add('is-paused');
    if (mode === 'error') els.statusCard.classList.add('is-error');
    els.statusText.textContent = text;
  }

  function setFieldError(inputEl, errorEl, message) {
    if (errorEl) errorEl.textContent = message || '';
    if (inputEl) {
      inputEl.classList.toggle('is-invalid', Boolean(message));
      inputEl.setAttribute('aria-invalid', message ? 'true' : 'false');
    }
  }

  function renderAvatar(avatarSrc, fullName) {
    var initials = computeInitials(fullName);
    if (els.avatarInitials) els.avatarInitials.textContent = initials;
    if (els.sidebarAvatar) els.sidebarAvatar.textContent = initials;

    if (els.avatarImg && els.avatarInitials) {
      if (avatarSrc) {
        els.avatarImg.src = avatarSrc;
        els.avatarImg.hidden = false;
        els.avatarInitials.hidden = true;
      } else {
        els.avatarImg.removeAttribute('src');
        els.avatarImg.hidden = true;
        els.avatarInitials.hidden = false;
      }
    }
  }

  function renderProfileView() {
    var displayName = profileState.fullName || 'Unverified User';
    var displayEmail = profileState.email || 'Session verification pending';

    if (els.displayName) els.displayName.textContent = displayName;
    if (els.displayEmail) els.displayEmail.textContent = displayEmail;
    if (els.sidebarName) els.sidebarName.textContent = displayName;
    if (els.sidebarRole) {
      els.sidebarRole.textContent = profileState.authenticated ? displayEmail : 'Session unverified';
    }
    if (els.editNameInput && !els.editPanel.hidden) {
      els.editNameInput.value = profileState.fullName;
    }
    if (els.editEmailInput) {
      els.editEmailInput.value = profileState.email;
    }

    if (els.infoAccountId) {
      els.infoAccountId.textContent = profileState.id !== null ? '#' + profileState.id : '--';
    }
    if (els.infoMemberSince) {
      els.infoMemberSince.textContent = formatMemberDate(profileState.createdAt);
    }
    if (els.infoSignPref) els.infoSignPref.textContent = profileState.signLanguage;
    if (els.infoSyncStatus) {
      els.infoSyncStatus.textContent = profileState.authenticated
        ? 'Authenticated (MySQL)'
        : 'Not Authenticated';
    }
    if (els.accountBadge) {
      els.accountBadge.textContent = profileState.authenticated
        ? 'Verified Account'
        : 'Verification Required';
    }

    renderAvatar(profileState.avatarDataUrl, displayName);
  }

  function setEditPanelOpen(isOpen) {
    if (!els.editPanel || !els.editBtn) return;
    els.editPanel.hidden = !isOpen;
    els.editBtn.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      draftAvatarDataUrl = profileState.avatarDataUrl;
      if (els.editNameInput) {
        els.editNameInput.value = profileState.fullName;
        els.editNameInput.focus();
      }
      if (els.editEmailInput) {
        els.editEmailInput.value = profileState.email;
      }
      setFieldError(els.editNameInput, els.editNameError, '');
      setFieldError(els.photoInput, els.photoError, '');
    } else {
      draftAvatarDataUrl = profileState.avatarDataUrl;
      renderAvatar(profileState.avatarDataUrl, profileState.fullName);
      if (els.photoInput) els.photoInput.value = '';
      if (els.photoHint) {
        els.photoHint.textContent = 'PNG, JPG, or WebP up to 2 MB (previewed locally only).';
      }
    }
  }

  async function loadAuthenticatedProfile() {
    var token = getStoredToken();
    if (!token) {
      clearAuthSession();
      redirectToLogin('required');
      return false;
    }

    setStatus('warning', 'Loading Profile...');

    try {
      var response = await fetch(getApiBaseUrl() + '/api/user/profile', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + token
        }
      });

      if (response.status === 401 || response.status === 403) {
        clearAuthSession();
        redirectToLogin('expired');
        return false;
      }

      var data = await response.json();
      if (!response.ok || !data || !data.success || !data.user || !data.user.id) {
        clearAuthSession();
        redirectToLogin('expired');
        return false;
      }

      profileState.id = data.user.id;
      profileState.fullName = data.user.full_name || '';
      profileState.email = data.user.email || '';
      profileState.createdAt = data.user.created_at || '';
      profileState.authenticated = true;

      if (data.preferences && typeof data.preferences === 'object') {
        profileState.signLanguage = data.preferences.preferred_sign_language || 'Indian Sign Language (ISL)';
        profileState.visualAlerts = data.preferences.visual_alerts !== false;
        profileState.highContrast = Boolean(data.preferences.high_contrast);
        profileState.avatarDataUrl = data.preferences.avatar_data_url || '';

        if (els.signLangSelect) els.signLangSelect.value = profileState.signLanguage;
        if (els.visualAlertsCheck) els.visualAlertsCheck.checked = profileState.visualAlerts;
        if (els.highContrastCheck) els.highContrastCheck.checked = profileState.highContrast;
        if (document.documentElement && document.documentElement.classList) {
          document.documentElement.classList.toggle('a11y-high-contrast', profileState.highContrast);
          if (typeof data.preferences.large_text === 'boolean') {
            document.documentElement.classList.toggle('a11y-large-text', data.preferences.large_text);
            try {
              localStorage.setItem('signconnect_large_text', String(data.preferences.large_text));
            } catch (e) {}
          }
        }
      }

      saveStoredUser(data.user);
      renderProfileView();
      setStatus('active', 'Session Verified');
      return true;
    } catch (err) {
      profileState.authenticated = false;
      renderProfileView();
      setStatus('error', 'Server Unreachable');
      showAlert(
        'Connection Error',
        'Unable to verify your profile with the SignConnect AI backend at http://127.0.0.1:5001. Check that Flask is running or sign in again.',
        'error'
      );
      return false;
    }
  }

  function initProfileEditing() {
    if (els.editBtn) {
      els.editBtn.addEventListener('click', function () {
        if (!profileState.authenticated) return;
        hideAlert();
        var isCurrentlyHidden = els.editPanel ? els.editPanel.hidden : true;
        setEditPanelOpen(isCurrentlyHidden);
      });
    }

    if (els.cancelEditBtn) {
      els.cancelEditBtn.addEventListener('click', function () {
        setEditPanelOpen(false);
        hideAlert();
        notifyUser('Edit cancelled.');
      });
    }

    if (els.editNameInput) {
      els.editNameInput.addEventListener('input', function () {
        setFieldError(els.editNameInput, els.editNameError, '');
      });
    }

    if (els.photoInput) {
      els.photoInput.addEventListener('change', function () {
        setFieldError(els.photoInput, els.photoError, '');
        var file = els.photoInput.files && els.photoInput.files[0];
        if (!file) return;

        if (ALLOWED_IMAGE_TYPES.indexOf(file.type) === -1) {
          setFieldError(
            els.photoInput,
            els.photoError,
            'Unsupported file format. Choose a PNG, JPG, or WebP image.'
          );
          els.photoInput.value = '';
          return;
        }
        if (file.size > MAX_AVATAR_BYTES) {
          setFieldError(
            els.photoInput,
            els.photoError,
            'Image file exceeds 2 MB. Choose a smaller photo.'
          );
          els.photoInput.value = '';
          return;
        }

        if (typeof FileReader !== 'undefined') {
          var reader = new FileReader();
          reader.onload = function (loadEvt) {
            draftAvatarDataUrl = String(loadEvt.target.result || '');
            renderAvatar(draftAvatarDataUrl, els.editNameInput ? els.editNameInput.value : profileState.fullName);
            if (els.photoHint) {
              els.photoHint.textContent = 'Selected preview: ' + file.name + ' (click Save Changes to keep browser preview).';
            }
          };
          reader.readAsDataURL(file);
        }
      });
    }

    if (els.removePhotoBtn) {
      els.removePhotoBtn.addEventListener('click', function () {
        draftAvatarDataUrl = '';
        if (els.photoInput) els.photoInput.value = '';
        if (els.photoHint) {
          els.photoHint.textContent = 'Avatar reset to initials (click Save Changes to apply preview).';
        }
        setFieldError(els.photoInput, els.photoError, '');
        renderAvatar('', els.editNameInput ? els.editNameInput.value : profileState.fullName);
      });
    }

    if (els.editPanel) {
      els.editPanel.addEventListener('submit', async function (event) {
        event.preventDefault();
        hideAlert();

        var nextName = els.editNameInput ? els.editNameInput.value.trim() : '';
        if (!nextName) {
          setFieldError(els.editNameInput, els.editNameError, 'Full name cannot be empty.');
          showAlert('Validation Error', 'Please enter a valid Full Name before saving.', 'error');
          if (els.editNameInput) els.editNameInput.focus();
          return;
        }
        if (nextName.length < 2 || nextName.length > 120) {
          setFieldError(
            els.editNameInput,
            els.editNameError,
            'Full name must be between 2 and 120 characters.'
          );
          showAlert('Validation Error', 'Full name length must be between 2 and 120 characters.', 'error');
          if (els.editNameInput) els.editNameInput.focus();
          return;
        }

        var token = getStoredToken();
        if (!token) {
          redirectToLogin('required');
          return;
        }

        var saveBtn = els.editPanel.querySelector('button[type="submit"]');
        if (saveBtn) saveBtn.disabled = true;

        try {
          var resp = await fetch(getApiBaseUrl() + '/api/user/profile', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + token
            },
            body: JSON.stringify({
              full_name: nextName,
              avatar_data_url: draftAvatarDataUrl
            })
          });

          if (resp.status === 401 || resp.status === 403) {
            clearAuthSession();
            redirectToLogin('expired');
            return;
          }

          var data = await resp.json();
          if (!resp.ok || !data || !data.success || !data.user) {
            showAlert('Profile Update Failed', (data && data.error) || 'Could not update profile in MySQL.', 'error');
            return;
          }

          profileState.fullName = data.user.full_name || nextName;
          profileState.avatarDataUrl = (data.preferences && data.preferences.avatar_data_url) || '';
          saveStoredUser(data.user);
          renderProfileView();
          setEditPanelOpen(false);
          showAlert('Profile Saved', 'Your profile details have been updated in MySQL.', 'success');
          notifyUser('Profile saved to MySQL.');
        } catch (err) {
          showAlert('Connection Error', 'Unable to reach backend to update profile.', 'error');
        } finally {
          if (saveBtn) saveBtn.disabled = false;
        }
      });
    }
  }

  function initAccountSettings() {
    if (!els.saveSettingsBtn) return;

    els.saveSettingsBtn.addEventListener('click', async function () {
      hideAlert();
      var nextLang = els.signLangSelect ? els.signLangSelect.value : 'Indian Sign Language (ISL)';
      var nextVisual = els.visualAlertsCheck ? Boolean(els.visualAlertsCheck.checked) : true;
      var nextContrast = els.highContrastCheck ? Boolean(els.highContrastCheck.checked) : false;
      var largeTextEnabled = document.documentElement
        ? document.documentElement.classList.contains('a11y-large-text')
        : false;

      var token = getStoredToken();
      if (!token) {
        redirectToLogin('required');
        return;
      }

      els.saveSettingsBtn.disabled = true;
      try {
        var resp = await fetch(getApiBaseUrl() + '/api/user/preferences', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token
          },
          body: JSON.stringify({
            preferred_sign_language: nextLang,
            visual_alerts: nextVisual,
            high_contrast: nextContrast,
            large_text: largeTextEnabled
          })
        });

        if (resp.status === 401 || resp.status === 403) {
          clearAuthSession();
          redirectToLogin('expired');
          return;
        }

        var data = await resp.json();
        if (!resp.ok || !data || !data.success) {
          showAlert('Preferences Save Failed', (data && data.error) || 'Could not save preferences to MySQL.', 'error');
          return;
        }

        profileState.signLanguage = data.preferences.preferred_sign_language;
        profileState.visualAlerts = Boolean(data.preferences.visual_alerts);
        profileState.highContrast = Boolean(data.preferences.high_contrast);

        if (document.documentElement && document.documentElement.classList) {
          document.documentElement.classList.toggle('a11y-high-contrast', profileState.highContrast);
        }

        renderProfileView();
        showAlert('Preferences Saved', 'Accessibility preferences saved to your MySQL account.', 'success');
        notifyUser('Preferences saved to MySQL.');
      } catch (err) {
        showAlert('Connection Error', 'Unable to save preferences to the backend.', 'error');
      } finally {
        els.saveSettingsBtn.disabled = false;
      }
    });
  }

  function initPasswordSection() {
    var eyeButtons = document.querySelectorAll('.profile-eye-btn[data-toggle-pw]');
    eyeButtons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-toggle-pw');
        var input = document.getElementById(targetId);
        if (!input) return;
        var isVisible = input.type === 'text';
        input.type = isVisible ? 'password' : 'text';
        btn.setAttribute('aria-pressed', String(!isVisible));
        btn.setAttribute('aria-label', isVisible ? 'Show password' : 'Hide password');
        btn.innerHTML = isVisible ? EYE_OPEN_SVG : EYE_OFF_SVG;
      });
    });

    [
      [els.currentPw, els.currentPwError],
      [els.newPw, els.newPwError],
      [els.confirmPw, els.confirmPwError]
    ].forEach(function (pair) {
      if (pair[0]) {
        pair[0].addEventListener('input', function () {
          setFieldError(pair[0], pair[1], '');
        });
      }
    });

    if (!els.passwordForm) return;

    els.passwordForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      hideAlert();

      var currentVal = els.currentPw ? els.currentPw.value : '';
      var newVal = els.newPw ? els.newPw.value : '';
      var confirmVal = els.confirmPw ? els.confirmPw.value : '';
      var valid = true;

      if (!currentVal) {
        setFieldError(els.currentPw, els.currentPwError, 'Current password is required.');
        valid = false;
      } else {
        setFieldError(els.currentPw, els.currentPwError, '');
      }

      if (!newVal) {
        setFieldError(els.newPw, els.newPwError, 'New password is required.');
        valid = false;
      } else if (newVal.length < 8) {
        setFieldError(els.newPw, els.newPwError, 'New password must be at least 8 characters.');
        valid = false;
      } else if (newVal === currentVal && currentVal) {
        setFieldError(els.newPw, els.newPwError, 'New password must differ from current password.');
        valid = false;
      } else {
        setFieldError(els.newPw, els.newPwError, '');
      }

      if (!confirmVal) {
        setFieldError(els.confirmPw, els.confirmPwError, 'Please confirm your new password.');
        valid = false;
      } else if (newVal !== confirmVal) {
        setFieldError(els.confirmPw, els.confirmPwError, 'New passwords do not match.');
        valid = false;
      } else {
        setFieldError(els.confirmPw, els.confirmPwError, '');
      }

      if (!valid) {
        showAlert('Password Validation Error', 'Please fix the highlighted password fields.', 'error');
        return;
      }

      var token = getStoredToken();
      if (!token) {
        redirectToLogin('required');
        return;
      }

      var pwBtn = els.passwordForm.querySelector('button[type="submit"]');
      if (pwBtn) pwBtn.disabled = true;

      try {
        var resp = await fetch(getApiBaseUrl() + '/api/user/password', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token
          },
          body: JSON.stringify({
            current_password: currentVal,
            new_password: newVal,
            confirm_password: confirmVal
          })
        });

        var data = await resp.json();
        if (resp.status === 401) {
          var errMsg = (data && data.error) || 'Current password is incorrect.';
          if (/current password/i.test(errMsg)) {
            setFieldError(els.currentPw, els.currentPwError, errMsg);
            showAlert('Password Change Failed', errMsg, 'error');
            return;
          }
          clearAuthSession();
          redirectToLogin('expired');
          return;
        }

        if (!resp.ok || !data || !data.success) {
          showAlert('Password Change Failed', (data && data.error) || 'Unable to update password.', 'error');
          return;
        }

        els.passwordForm.reset();
        showAlert('Password Updated', 'Your password has been updated securely in MySQL.', 'success');
        notifyUser('Password updated in MySQL.');
      } catch (err) {
        showAlert('Connection Error', 'Unable to reach backend to update password.', 'error');
      } finally {
        if (pwBtn) pwBtn.disabled = false;
      }
    });
  }

  function initLogoutButton() {
    if (!els.logoutBtn) return;

    els.logoutBtn.addEventListener('click', async function () {
      if (profileState.logoutInProgress) return;
      profileState.logoutInProgress = true;
      els.logoutBtn.disabled = true;

      var token = getStoredToken();
      try {
        if (token) {
          await fetch(getApiBaseUrl() + '/api/auth/logout', {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + token
            }
          });
        }
      } catch (err) {
        // Proceed with local session clearance even if network call fails
      } finally {
        clearAuthSession();
        profileState.logoutInProgress = false;
        redirectToLogin('logged_out');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    setEditPanelOpen(false);
    initProfileEditing();
    initAccountSettings();
    initPasswordSection();
    initLogoutButton();
    loadAuthenticatedProfile();
  });
})();

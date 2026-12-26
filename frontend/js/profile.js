/**
 * profile.js
 * Authenticated Stitch My Profile controller for SignConnect AI.
 *
 * Security & Persistence Guarantees:
 * - Loads real user data & preferences from GET /api/user/profile.
 * - Redirects unauthenticated or expired sessions cleanly to login.html.
 * - Saves Personal Information + photo avatar via PUT /api/user/profile.
 * - Updates password via PUT /api/user/password (rotates server token_version).
 * - Saves Language, Text Size, and Notification Preferences via PUT /api/user/preferences.
 * - Revokes JWT on Logout (POST /api/auth/logout) and deletes own account via DELETE /api/user/account.
 */

(function () {
  'use strict';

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

  var state = {
    user: null,
    preferences: {
      preferred_sign_language: 'Indian Sign Language (ISL)',
      preferred_language: 'English',
      text_size: 'Medium',
      notify_translation_alerts: true,
      notify_learning_reminders: true,
      notify_security_updates: true,
      visual_alerts: true,
      high_contrast: false,
      large_text: false,
      avatar_data_url: ''
    },
    draftAvatarDataUrl: '',
    lastFocusedEl: null,
    logoutInProgress: false
  };

  var els = {};

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location && window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return 'http://127.0.0.1:5001';
  }

  function getToken() {
    try {
      return (
        localStorage.getItem(TOKEN_STORAGE_KEY) ||
        sessionStorage.getItem(TOKEN_STORAGE_KEY) ||
        ''
      );
    } catch (err) {
      return '';
    }
  }

  function storeTokenAndUser(token, user) {
    try {
      if (token) {
        if (sessionStorage.getItem(TOKEN_STORAGE_KEY) && !localStorage.getItem(TOKEN_STORAGE_KEY)) {
          sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
        } else {
          localStorage.setItem(TOKEN_STORAGE_KEY, token);
        }
      }
      if (user) {
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
      }
    } catch (err) {
      // ignore storage errors
    }
  }

  function clearAuthSession() {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem('signconnect_learned_signs_v1');
      localStorage.removeItem('signconnect_emergency_info_v1');
    } catch (err) {
      // ignore storage errors
    }
  }

  function redirectToLogin(query) {
    var suffix = query ? '?' + query : '?auth=required';
    window.location.replace('login.html' + suffix);
  }

  function cacheElements() {
    els.alert = document.getElementById('profile-alert');
    els.alertTitle = document.getElementById('profile-alert-title');
    els.alertMsg = document.getElementById('profile-alert-message');

    els.avatarImg = document.getElementById('profile-avatar-img');
    els.avatarInitials = document.getElementById('profile-avatar-initials');
    els.displayName = document.getElementById('profile-display-name');
    els.displayEmail = document.getElementById('profile-display-email');
    els.accountStatus = document.getElementById('profile-account-status');
    els.memberSince = document.getElementById('info-member-since');
    els.displayLocation = document.getElementById('profile-display-location');

    els.topbarAvatar = document.getElementById('topbar-user-avatar');
    els.topbarName = document.getElementById('topbar-user-name');
    els.topbarEmail = document.getElementById('topbar-user-email');

    els.personalFullName = document.getElementById('personal-full-name');
    els.personalEmail = document.getElementById('personal-email');
    els.personalPhone = document.getElementById('personal-phone');
    els.personalDob = document.getElementById('personal-dob');
    els.personalGender = document.getElementById('personal-gender');
    els.personalLocation = document.getElementById('personal-location');

    els.editProfileBtn = document.getElementById('edit-profile-btn');
    els.editPersonalBtn = document.getElementById('edit-personal-info-btn');
    els.editModal = document.getElementById('profile-edit-modal');
    els.editModalCloseBtn = document.getElementById('profile-modal-close-btn');
    els.editForm = document.getElementById('profile-edit-form');
    els.modalAvatarImg = document.getElementById('modal-avatar-img');
    els.modalAvatarInitials = document.getElementById('modal-avatar-initials');
    els.photoInput = document.getElementById('profile-photo-input');
    els.photoHint = document.getElementById('photo-file-hint');
    els.photoError = document.getElementById('profile-photo-error');
    els.removePhotoBtn = document.getElementById('remove-photo-btn');

    els.editNameInput = document.getElementById('edit-full-name');
    els.editNameError = document.getElementById('edit-full-name-error');
    els.editEmailReadonly = document.getElementById('edit-email-readonly');
    els.editPhoneInput = document.getElementById('edit-phone-number');
    els.editPhoneError = document.getElementById('edit-phone-error');
    els.editDobInput = document.getElementById('edit-date-of-birth');
    els.editDobError = document.getElementById('edit-dob-error');
    els.editGenderSelect = document.getElementById('edit-gender');
    els.editLocationInput = document.getElementById('edit-location');
    els.editLocationError = document.getElementById('edit-location-error');
    els.profileModalError = document.getElementById('profile-modal-error');
    els.saveProfileBtn = document.getElementById('save-profile-btn');
    els.cancelProfileBtn = document.getElementById('cancel-profile-btn');

    els.prefLangGroup = document.getElementById('pref-language-group');
    els.prefSizeGroup = document.getElementById('pref-size-group');
    els.notifyTranslation = document.getElementById('pref-notify-translation');
    els.notifyLearning = document.getElementById('pref-notify-learning');
    els.notifySecurity = document.getElementById('pref-notify-security');
    els.saveSettingsBtn = document.getElementById('save-settings-btn');

    els.passwordForm = document.getElementById('change-password-form');
    els.currentPw = document.getElementById('current-password');
    els.newPw = document.getElementById('new-password');
    els.confirmPw = document.getElementById('confirm-new-password');
    els.currentPwError = document.getElementById('current-password-error');
    els.newPwError = document.getElementById('new-password-error');
    els.confirmPwError = document.getElementById('confirm-new-password-error');
    els.updatePasswordBtn = document.getElementById('update-password-btn');

    els.logoutBtn = document.getElementById('profile-logout-btn');
    els.openDeleteBtn = document.getElementById('open-delete-account-btn');
    els.deleteModal = document.getElementById('delete-account-modal');
    els.deleteModalCloseBtn = document.getElementById('delete-modal-close-btn');
    els.deleteForm = document.getElementById('delete-account-form');
    els.deleteConfirmText = document.getElementById('delete-confirm-text-input');
    els.deleteConfirmPw = document.getElementById('delete-confirm-password-input');
    els.deleteError = document.getElementById('delete-account-error');
    els.confirmDeleteBtn = document.getElementById('confirm-delete-account-btn');
    els.cancelDeleteBtn = document.getElementById('cancel-delete-account-btn');

    els.toast = document.getElementById('visual-toast');
    els.toastMsg = document.getElementById('visual-toast-message');
  }

  function showToast(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
      return;
    }
    if (!els.toast || !els.toastMsg) return;
    els.toastMsg.textContent = message;
    els.toast.classList.add('is-visible');
    window.clearTimeout(els.toast._timer);
    els.toast._timer = window.setTimeout(function () {
      els.toast.classList.remove('is-visible');
    }, 3000);
  }

  function showAlert(title, message, variant) {
    if (!els.alert || !els.alertTitle || !els.alertMsg) return;
    els.alert.classList.remove(
      'alert-banner--info',
      'alert-banner--success',
      'alert-banner--warning',
      'alert-banner--error'
    );
    els.alert.classList.add('alert-banner--' + (variant || 'info'));
    els.alertTitle.textContent = title;
    els.alertMsg.textContent = message;
    els.alert.hidden = false;
  }

  function hideAlert() {
    if (els.alert) els.alert.hidden = true;
  }

  function computeInitials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'SC';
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

  function applyTextSizePreference(sizeValue) {
    var size = sizeValue === 'Small' || sizeValue === 'Large' ? sizeValue : 'Medium';
    if (document.documentElement && document.documentElement.classList) {
      document.documentElement.classList.remove('a11y-text-small', 'a11y-large-text');
      if (size === 'Small') {
        document.documentElement.classList.add('a11y-text-small');
      } else if (size === 'Large') {
        document.documentElement.classList.add('a11y-large-text');
      }
    }
    try {
      localStorage.setItem('signconnect_text_size', size);
      localStorage.setItem('signconnect_large_text', String(size === 'Large'));
    } catch (err) {
      // ignore storage errors
    }
  }

  function renderAvatarPair(imgEl, initialsEl, avatarDataUrl, fullName) {
    var initials = computeInitials(fullName);
    if (initialsEl) initialsEl.textContent = initials;
    if (!imgEl || !initialsEl) return;

    if (avatarDataUrl) {
      imgEl.src = avatarDataUrl;
      imgEl.hidden = false;
      initialsEl.hidden = true;
    } else {
      imgEl.removeAttribute('src');
      imgEl.hidden = true;
      initialsEl.hidden = false;
    }
  }

  function renderProfile() {
    var user = state.user || {};
    var prefs = state.preferences || {};
    var fullName = user.full_name || 'SignConnect User';
    var email = user.email || '--';
    var locationText = user.location ? user.location : 'Location not set';

    if (els.displayName) els.displayName.textContent = fullName;
    if (els.displayEmail) els.displayEmail.textContent = email;
    if (els.accountStatus) els.accountStatus.textContent = 'Verified Active Account';
    if (els.memberSince) els.memberSince.textContent = formatMemberDate(user.created_at);
    if (els.displayLocation) els.displayLocation.textContent = locationText;

    if (els.topbarAvatar) els.topbarAvatar.textContent = computeInitials(fullName);
    if (els.topbarName) els.topbarName.textContent = fullName;
    if (els.topbarEmail) els.topbarEmail.textContent = email;

    renderAvatarPair(els.avatarImg, els.avatarInitials, prefs.avatar_data_url || '', fullName);

    if (els.personalFullName) els.personalFullName.textContent = fullName;
    if (els.personalEmail) els.personalEmail.textContent = email;
    if (els.personalPhone) els.personalPhone.textContent = user.phone_number || 'Not provided';
    if (els.personalDob) els.personalDob.textContent = user.date_of_birth || 'Not provided';
    if (els.personalGender) els.personalGender.textContent = user.gender || 'Not specified';
    if (els.personalLocation) els.personalLocation.textContent = user.location || 'Not provided';

    renderPreferencesControls();
  }

  function renderPreferencesControls() {
    var prefs = state.preferences;
    if (els.prefLangGroup) {
      els.prefLangGroup.querySelectorAll('.stitch-segment-btn').forEach(function (btn) {
        var active = btn.getAttribute('data-pref-lang') === prefs.preferred_language;
        btn.classList.toggle('is-selected', active);
        btn.setAttribute('aria-checked', String(active));
      });
    }
    if (els.prefSizeGroup) {
      els.prefSizeGroup.querySelectorAll('.stitch-segment-btn').forEach(function (btn) {
        var active = btn.getAttribute('data-pref-size') === prefs.text_size;
        btn.classList.toggle('is-selected', active);
        btn.setAttribute('aria-checked', String(active));
      });
    }
    if (els.notifyTranslation) {
      els.notifyTranslation.checked = prefs.notify_translation_alerts !== false;
    }
    if (els.notifyLearning) {
      els.notifyLearning.checked = prefs.notify_learning_reminders !== false;
    }
    if (els.notifySecurity) {
      els.notifySecurity.checked = prefs.notify_security_updates !== false;
    }
  }

  function setFieldError(inputEl, errorEl, msg) {
    if (errorEl) errorEl.textContent = msg || '';
    if (inputEl) {
      inputEl.classList.toggle('is-invalid', Boolean(msg));
      inputEl.setAttribute('aria-invalid', msg ? 'true' : 'false');
    }
  }

  function openModal(modalEl, focusEl) {
    if (!modalEl) return;
    state.lastFocusedEl = document.activeElement;
    modalEl.hidden = false;
    if (focusEl && typeof focusEl.focus === 'function') focusEl.focus();
  }

  function closeModal(modalEl) {
    if (!modalEl) return;
    modalEl.hidden = true;
    if (state.lastFocusedEl && typeof state.lastFocusedEl.focus === 'function') {
      state.lastFocusedEl.focus();
    }
    state.lastFocusedEl = null;
  }

  function openEditModal() {
    var user = state.user || {};
    state.draftAvatarDataUrl = state.preferences.avatar_data_url || '';
    if (els.editNameInput) els.editNameInput.value = user.full_name || '';
    if (els.editEmailReadonly) els.editEmailReadonly.value = user.email || '';
    if (els.editPhoneInput) els.editPhoneInput.value = user.phone_number || '';
    if (els.editDobInput) els.editDobInput.value = user.date_of_birth || '';
    if (els.editGenderSelect) els.editGenderSelect.value = user.gender || '';
    if (els.editLocationInput) els.editLocationInput.value = user.location || '';
    if (els.photoInput) els.photoInput.value = '';
    if (els.photoHint) els.photoHint.textContent = 'PNG, JPG, or WebP up to 2 MB.';
    if (els.profileModalError) {
      els.profileModalError.hidden = true;
      els.profileModalError.textContent = '';
    }
    setFieldError(els.editNameInput, els.editNameError, '');
    setFieldError(els.editPhoneInput, els.editPhoneError, '');
    setFieldError(els.editDobInput, els.editDobError, '');
    setFieldError(els.editLocationInput, els.editLocationError, '');
    setFieldError(els.photoInput, els.photoError, '');

    renderAvatarPair(
      els.modalAvatarImg,
      els.modalAvatarInitials,
      state.draftAvatarDataUrl,
      user.full_name || ''
    );
    openModal(els.editModal, els.editNameInput);
  }

  async function apiRequest(path, options) {
    var token = getToken();
    if (!token) {
      clearAuthSession();
      redirectToLogin('auth=required');
      throw new Error('Authentication required.');
    }

    var opts = options || {};
    var headers = Object.assign(
      {
        Authorization: 'Bearer ' + token,
        Accept: 'application/json'
      },
      opts.headers || {}
    );

    var response = await fetch(getApiBaseUrl() + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body
    });

    var payload = await response.json().catch(function () {
      return {};
    });

    return { response: response, payload: payload };
  }

  async function loadProfile() {
    try {
      var res = await apiRequest('/api/user/profile');
      if (res.response.status === 401 || res.response.status === 403) {
        clearAuthSession();
        redirectToLogin('auth=expired');
        return;
      }
      if (!res.response.ok || !res.payload || !res.payload.success || !res.payload.user) {
        throw new Error((res.payload && res.payload.error) || 'Could not load profile.');
      }

      state.user = res.payload.user;
      if (res.payload.preferences) {
        state.preferences = Object.assign({}, state.preferences, res.payload.preferences);
        if (!res.payload.preferences.text_size && typeof res.payload.preferences.large_text === 'boolean') {
          state.preferences.text_size = res.payload.preferences.large_text ? 'Large' : 'Medium';
        }
      }

      storeTokenAndUser(null, state.user);
      applyTextSizePreference(state.preferences.text_size);
      renderProfile();
    } catch (err) {
      if (err && err.message === 'Authentication required.') return;
      showAlert('Profile Load Failed', err.message || 'Unable to connect to MySQL backend.', 'error');
    }
  }

  function bindEditProfileEvents() {
    if (els.editProfileBtn) els.editProfileBtn.addEventListener('click', openEditModal);
    if (els.editPersonalBtn) els.editPersonalBtn.addEventListener('click', openEditModal);
    if (els.editModalCloseBtn) {
      els.editModalCloseBtn.addEventListener('click', function () {
        closeModal(els.editModal);
      });
    }
    if (els.cancelProfileBtn) {
      els.cancelProfileBtn.addEventListener('click', function () {
        closeModal(els.editModal);
      });
    }

    if (els.photoInput) {
      els.photoInput.addEventListener('change', function () {
        setFieldError(els.photoInput, els.photoError, '');
        var file = els.photoInput.files && els.photoInput.files[0];
        if (!file) return;

        if (ALLOWED_IMAGE_TYPES.indexOf(file.type) === -1) {
          setFieldError(els.photoInput, els.photoError, 'Choose a valid PNG, JPG, or WebP image.');
          els.photoInput.value = '';
          return;
        }
        if (file.size > MAX_AVATAR_BYTES) {
          setFieldError(els.photoInput, els.photoError, 'Image file must be under 2 MB.');
          els.photoInput.value = '';
          return;
        }

        var reader = new FileReader();
        reader.onload = function (evt) {
          state.draftAvatarDataUrl = String(evt.target.result || '');
          renderAvatarPair(
            els.modalAvatarImg,
            els.modalAvatarInitials,
            state.draftAvatarDataUrl,
            els.editNameInput ? els.editNameInput.value : ''
          );
          if (els.photoHint) els.photoHint.textContent = 'Ready to save: ' + file.name;
        };
        reader.readAsDataURL(file);
      });
    }

    if (els.removePhotoBtn) {
      els.removePhotoBtn.addEventListener('click', function () {
        state.draftAvatarDataUrl = '';
        if (els.photoInput) els.photoInput.value = '';
        if (els.photoHint) els.photoHint.textContent = 'Reset to initials preview (Save Changes to apply).';
        renderAvatarPair(
          els.modalAvatarImg,
          els.modalAvatarInitials,
          '',
          els.editNameInput ? els.editNameInput.value : ''
        );
      });
    }

    if (els.editForm) {
      els.editForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        hideAlert();

        var fullName = els.editNameInput ? els.editNameInput.value.trim() : '';
        var phone = els.editPhoneInput ? els.editPhoneInput.value.trim() : '';
        var dob = els.editDobInput ? els.editDobInput.value.trim() : '';
        var gender = els.editGenderSelect ? els.editGenderSelect.value : '';
        var location = els.editLocationInput ? els.editLocationInput.value.trim() : '';
        var valid = true;

        if (fullName.length < 2 || fullName.length > 120) {
          setFieldError(els.editNameInput, els.editNameError, 'Full name must be 2 to 120 characters.');
          valid = false;
        } else {
          setFieldError(els.editNameInput, els.editNameError, '');
        }

        var phoneDigits = phone.replace(/\D/g, '');
        if (phone && (!/^[0-9+\-\s()]{7,32}$/.test(phone) || phoneDigits.length < 7 || phoneDigits.length > 15)) {
          setFieldError(els.editPhoneInput, els.editPhoneError, 'Enter 7 to 15 digits.');
          valid = false;
        } else {
          setFieldError(els.editPhoneInput, els.editPhoneError, '');
        }

        if (dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
          setFieldError(els.editDobInput, els.editDobError, 'Use a valid YYYY-MM-DD date.');
          valid = false;
        } else {
          setFieldError(els.editDobInput, els.editDobError, '');
        }

        if (location.length > 120) {
          setFieldError(els.editLocationInput, els.editLocationError, 'Max 120 characters.');
          valid = false;
        } else {
          setFieldError(els.editLocationInput, els.editLocationError, '');
        }

        if (!valid) return;

        if (els.profileModalError) els.profileModalError.hidden = true;
        if (els.saveProfileBtn) els.saveProfileBtn.disabled = true;

        try {
          var res = await apiRequest('/api/user/profile', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              full_name: fullName,
              phone_number: phone,
              date_of_birth: dob,
              gender: gender,
              location: location,
              avatar_data_url: state.draftAvatarDataUrl
            })
          });

          if (res.response.status === 401 || res.response.status === 403) {
            clearAuthSession();
            redirectToLogin('auth=expired');
            return;
          }
          if (!res.response.ok || !res.payload || !res.payload.success) {
            throw new Error((res.payload && res.payload.error) || 'Profile update failed.');
          }

          state.user = res.payload.user;
          if (res.payload.preferences) {
            state.preferences = Object.assign({}, state.preferences, res.payload.preferences);
          }
          storeTokenAndUser(null, state.user);
          renderProfile();
          closeModal(els.editModal);
          showAlert('Profile Saved', 'Your personal information has been saved to MySQL.', 'success');
          showToast('Profile details updated in MySQL.');
        } catch (err) {
          if (els.profileModalError) {
            els.profileModalError.textContent = err.message || 'Unable to save profile.';
            els.profileModalError.hidden = false;
          }
        } finally {
          if (els.saveProfileBtn) els.saveProfileBtn.disabled = false;
        }
      });
    }
  }

  function bindPreferencesEvents() {
    if (els.prefLangGroup) {
      els.prefLangGroup.addEventListener('click', function (event) {
        var btn = event.target.closest('.stitch-segment-btn[data-pref-lang]');
        if (!btn) return;
        state.preferences.preferred_language = btn.getAttribute('data-pref-lang');
        renderPreferencesControls();
      });
    }

    if (els.prefSizeGroup) {
      els.prefSizeGroup.addEventListener('click', function (event) {
        var btn = event.target.closest('.stitch-segment-btn[data-pref-size]');
        if (!btn) return;
        state.preferences.text_size = btn.getAttribute('data-pref-size');
        state.preferences.large_text = state.preferences.text_size === 'Large';
        renderPreferencesControls();
      });
    }

    if (els.saveSettingsBtn) {
      els.saveSettingsBtn.addEventListener('click', async function () {
        hideAlert();
        els.saveSettingsBtn.disabled = true;

        var payload = {
          preferred_language: state.preferences.preferred_language || 'English',
          text_size: state.preferences.text_size || 'Medium',
          notify_translation_alerts: els.notifyTranslation ? Boolean(els.notifyTranslation.checked) : true,
          notify_learning_reminders: els.notifyLearning ? Boolean(els.notifyLearning.checked) : true,
          notify_security_updates: els.notifySecurity ? Boolean(els.notifySecurity.checked) : true
        };

        try {
          var res = await apiRequest('/api/user/preferences', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });

          if (res.response.status === 401 || res.response.status === 403) {
            clearAuthSession();
            redirectToLogin('auth=expired');
            return;
          }
          if (!res.response.ok || !res.payload || !res.payload.success) {
            throw new Error((res.payload && res.payload.error) || 'Could not save preferences.');
          }

          state.preferences = Object.assign({}, state.preferences, res.payload.preferences);
          applyTextSizePreference(state.preferences.text_size);
          renderPreferencesControls();
          showAlert('Preferences Saved', 'Language, text size, and notification settings saved to MySQL.', 'success');
          showToast('Preferences saved to MySQL.');
        } catch (err) {
          showAlert('Preferences Failed', err.message || 'Unable to save preferences.', 'error');
        } finally {
          els.saveSettingsBtn.disabled = false;
        }
      });
    }
  }

  function bindPasswordToggleButtons() {
    document.querySelectorAll('.profile-eye-btn[data-toggle-pw]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-toggle-pw');
        var input = document.getElementById(targetId);
        if (!input) return;
        var visible = input.type === 'text';
        input.type = visible ? 'password' : 'text';
        btn.setAttribute('aria-pressed', String(!visible));
        btn.innerHTML = visible ? EYE_OPEN_SVG : EYE_OFF_SVG;
      });
    });
  }

  function bindPasswordEvents() {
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

      var cur = els.currentPw ? els.currentPw.value : '';
      var next = els.newPw ? els.newPw.value : '';
      var conf = els.confirmPw ? els.confirmPw.value : '';
      var valid = true;

      if (!cur) {
        setFieldError(els.currentPw, els.currentPwError, 'Current password is required.');
        valid = false;
      } else {
        setFieldError(els.currentPw, els.currentPwError, '');
      }

      if (next.length < 8) {
        setFieldError(els.newPw, els.newPwError, 'New password must be at least 8 characters.');
        valid = false;
      } else if (cur && next === cur) {
        setFieldError(els.newPw, els.newPwError, 'New password must differ from current password.');
        valid = false;
      } else {
        setFieldError(els.newPw, els.newPwError, '');
      }

      if (conf !== next || !conf) {
        setFieldError(els.confirmPw, els.confirmPwError, 'New passwords do not match.');
        valid = false;
      } else {
        setFieldError(els.confirmPw, els.confirmPwError, '');
      }

      if (!valid) return;

      if (els.updatePasswordBtn) els.updatePasswordBtn.disabled = true;

      try {
        var res = await apiRequest('/api/user/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            current_password: cur,
            new_password: next,
            confirm_password: conf
          })
        });

        if (res.response.status === 401) {
          var errMsg = (res.payload && res.payload.error) || 'Current password is incorrect.';
          if (/current password/i.test(errMsg)) {
            setFieldError(els.currentPw, els.currentPwError, errMsg);
            showAlert('Password Update Rejected', errMsg, 'error');
            return;
          }
          clearAuthSession();
          redirectToLogin('auth=expired');
          return;
        }

        if (!res.response.ok || !res.payload || !res.payload.success) {
          throw new Error((res.payload && res.payload.error) || 'Unable to update password.');
        }

        if (res.payload.token) {
          storeTokenAndUser(res.payload.token, state.user);
        }
        els.passwordForm.reset();
        showAlert('Password Updated', 'Password changed securely and prior sessions invalidated.', 'success');
        showToast('Password updated in MySQL.');
      } catch (err) {
        showAlert('Password Update Failed', err.message || 'Unable to update password.', 'error');
      } finally {
        if (els.updatePasswordBtn) els.updatePasswordBtn.disabled = false;
      }
    });
  }

  function bindAccountActions() {
    if (els.logoutBtn) {
      els.logoutBtn.addEventListener('click', async function () {
        if (state.logoutInProgress) return;
        state.logoutInProgress = true;
        els.logoutBtn.disabled = true;
        try {
          var token = getToken();
          if (token) {
            await fetch(getApiBaseUrl() + '/api/auth/logout', {
              method: 'POST',
              headers: { Authorization: 'Bearer ' + token }
            });
          }
        } catch (err) {
          // continue cleanup even if request fails
        } finally {
          clearAuthSession();
          state.logoutInProgress = false;
          redirectToLogin('auth=logged_out');
        }
      });
    }

    if (els.openDeleteBtn) {
      els.openDeleteBtn.addEventListener('click', function () {
        if (els.deleteForm) els.deleteForm.reset();
        if (els.deleteError) {
          els.deleteError.hidden = true;
          els.deleteError.textContent = '';
        }
        openModal(els.deleteModal, els.deleteConfirmText);
      });
    }

    if (els.deleteModalCloseBtn) {
      els.deleteModalCloseBtn.addEventListener('click', function () {
        closeModal(els.deleteModal);
      });
    }
    if (els.cancelDeleteBtn) {
      els.cancelDeleteBtn.addEventListener('click', function () {
        closeModal(els.deleteModal);
      });
    }

    if (els.deleteForm) {
      els.deleteForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        var confirmText = els.deleteConfirmText ? els.deleteConfirmText.value.trim().toUpperCase() : '';
        var password = els.deleteConfirmPw ? els.deleteConfirmPw.value : '';

        if (confirmText !== 'DELETE') {
          if (els.deleteError) {
            els.deleteError.textContent = 'Type DELETE exactly to confirm permanent deletion.';
            els.deleteError.hidden = false;
          }
          return;
        }
        if (!password) {
          if (els.deleteError) {
            els.deleteError.textContent = 'Enter your current password to verify deletion.';
            els.deleteError.hidden = false;
          }
          return;
        }

        if (els.deleteError) els.deleteError.hidden = true;
        if (els.confirmDeleteBtn) els.confirmDeleteBtn.disabled = true;

        try {
          var res = await apiRequest('/api/user/account', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              confirm_text: confirmText,
              password: password
            })
          });

          if (!res.response.ok || !res.payload || !res.payload.success) {
            throw new Error((res.payload && res.payload.error) || 'Account deletion failed.');
          }

          clearAuthSession();
          redirectToLogin('account=deleted');
        } catch (err) {
          if (els.deleteError) {
            els.deleteError.textContent = err.message || 'Unable to delete account.';
            els.deleteError.hidden = false;
          }
        } finally {
          if (els.confirmDeleteBtn) els.confirmDeleteBtn.disabled = false;
        }
      });
    }

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (els.deleteModal && !els.deleteModal.hidden) {
        closeModal(els.deleteModal);
      } else if (els.editModal && !els.editModal.hidden) {
        closeModal(els.editModal);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    cacheElements();
    bindEditProfileEvents();
    bindPreferencesEvents();
    bindPasswordToggleButtons();
    bindPasswordEvents();
    bindAccountActions();
    loadProfile();
  });
})();

/**
 * auth.js
 * Client-side authentication logic for login.html and register.html.
 * Handles accessible form validation, password visibility toggles, JWT session
 * storage, profile verification, and logout against Flask port 5001.
 */

(function () {
  'use strict';

  var API_BASE_URL = 'http://127.0.0.1:5001';
  var TOKEN_STORAGE_KEY = 'signconnect_auth_token';
  var USER_STORAGE_KEY = 'signconnect_auth_user';
  var REMEMBERED_EMAIL_KEY = 'signconnect_remembered_email';
  var EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var requestInProgress = false;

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

  function getApiBaseUrl() {
    if (typeof window.getSignConnectApiBaseUrl === 'function') {
      return window.getSignConnectApiBaseUrl();
    }
    if (window.location && window.location.protocol.indexOf('http') === 0 && window.location.port === '5001') {
      return '';
    }
    return API_BASE_URL;
  }

  function notifyUser(message) {
    if (window.SignConnectUI && typeof window.SignConnectUI.showNotice === 'function') {
      window.SignConnectUI.showNotice(message);
    }
  }

  function showAlert(title, message, variant) {
    var box = document.getElementById('auth-alert');
    var titleEl = document.getElementById('auth-alert-title');
    var msgEl = document.getElementById('auth-alert-message');
    if (!box || !titleEl || !msgEl) return;

    box.classList.remove('auth-alert--error', 'auth-alert--success', 'auth-alert--warning');
    box.classList.add('auth-alert--' + (variant || 'error'));
    titleEl.textContent = title;
    msgEl.textContent = message;
    box.hidden = false;
  }

  function hideAlert() {
    var box = document.getElementById('auth-alert');
    if (box) {
      box.hidden = true;
    }
  }

  function setFieldError(inputEl, errorEl, message) {
    if (errorEl) {
      errorEl.textContent = message || '';
    }
    if (inputEl) {
      inputEl.classList.toggle('is-invalid', Boolean(message));
      inputEl.setAttribute('aria-invalid', message ? 'true' : 'false');
    }
  }

  function saveAuthSession(token, user) {
    try {
      if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
      if (user) localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    } catch (err) {
      // Ignore storage errors if blocked
    }
  }

  function getStoredToken() {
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

  function clearAuthSession() {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem('signconnect_learned_signs_v1');
      localStorage.removeItem('signconnect_emergency_info_v1');
    } catch (err) {
      // Ignore storage errors if blocked
    }
  }

  function renderActiveSessionPanel(user) {
    var panel = document.getElementById('auth-session-panel');
    var nameEl = document.getElementById('session-user-name');
    var emailEl = document.getElementById('session-user-email');
    if (!panel || !nameEl || !emailEl) return;

    if (!user || !user.email) {
      nameEl.textContent = '';
      emailEl.textContent = '';
      panel.hidden = true;
      return;
    }

    nameEl.textContent = 'Signed in as ' + (user.full_name || 'User');
    emailEl.textContent = user.email;
    panel.hidden = false;
  }

  function initPasswordToggles() {
    var buttons = document.querySelectorAll('.password-toggle-btn[data-toggle-password]');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetId = btn.getAttribute('data-toggle-password');
        var inputEl = document.getElementById(targetId);
        if (!inputEl) return;

        var showing = inputEl.type === 'text';
        inputEl.type = showing ? 'password' : 'text';
        btn.setAttribute('aria-pressed', String(!showing));
        btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
        btn.innerHTML = showing ? EYE_OPEN_SVG : EYE_OFF_SVG;
      });
    });
  }

  function setButtonLoading(buttonEl, isLoading, busyLabel, idleLabel) {
    if (!buttonEl) return;
    buttonEl.disabled = isLoading;
    var span = buttonEl.querySelector('span');
    if (span) {
      span.textContent = isLoading ? busyLabel : idleLabel;
    } else {
      buttonEl.textContent = isLoading ? busyLabel : idleLabel;
    }
  }

  async function parseApiResponse(response) {
    if (typeof window.parseSignConnectJsonResponse === 'function') {
      return window.parseSignConnectJsonResponse(response);
    }
    var rawText = await response.text();
    if (!rawText || !rawText.trim()) {
      return { success: false, error: 'Server returned an empty response (HTTP ' + response.status + ').' };
    }
    try {
      return JSON.parse(rawText);
    } catch (err) {
      return { success: false, error: 'Server returned a non-JSON response (HTTP ' + response.status + ').' };
    }
  }

  async function verifyActiveSession() {
    var token = getStoredToken();
    if (!token) {
      clearAuthSession();
      renderActiveSessionPanel(null);
      return null;
    }

    try {
      var response = await fetch(getApiBaseUrl() + '/api/user/profile', {
        method: 'GET',
        headers: {
          Authorization: 'Bearer ' + token
        }
      });
      var data = await parseApiResponse(response);
      if (!response.ok || !data || !data.success || !data.user || !data.user.id) {
        clearAuthSession();
        renderActiveSessionPanel(null);
        return null;
      }

      saveAuthSession(token, data.user);
      renderActiveSessionPanel(data.user);
      return data.user;
    } catch (err) {
      clearAuthSession();
      renderActiveSessionPanel(null);
      return null;
    }
  }

  function showQueryNotice() {
    if (!window.location || !window.location.search) return;
    var params = new URLSearchParams(window.location.search);
    if (params.get('registered') === '1') {
      showAlert('Account Created', 'Registration succeeded! Please sign in with your email and password.', 'success');
    } else if (params.get('auth') === 'required') {
      showAlert('Sign In Required', 'Please sign in to access your profile page.', 'warning');
    } else if (params.get('auth') === 'expired') {
      showAlert('Session Expired', 'Your session expired or was logged out. Please sign in again.', 'warning');
    } else if (params.get('logged_out') === '1' || params.get('auth') === 'logged_out') {
      showAlert('Signed Out', 'You have been logged out securely.', 'success');
    } else if (params.get('account') === 'deleted') {
      showAlert('Account Deleted', 'Your SignConnect AI account and associated records were permanently deleted.', 'info');
    }
  }

  function initSessionLogoutButton() {
    var logoutBtn = document.getElementById('logout-session-btn');
    if (!logoutBtn) return;

    logoutBtn.addEventListener('click', async function () {
      if (requestInProgress) return;
      var token = getStoredToken();
      requestInProgress = true;
      logoutBtn.disabled = true;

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
        // Proceed with local sign out even if network call fails
      } finally {
        clearAuthSession();
        renderActiveSessionPanel(null);
        logoutBtn.disabled = false;
        requestInProgress = false;
        showAlert('Signed Out', 'Your session has been signed out successfully.', 'success');
        notifyUser('Signed out successfully.');
      }
    });
  }

  function initLoginForm() {
    var form = document.getElementById('login-form');
    if (!form) return;

    var emailInput = document.getElementById('login-email');
    var passwordInput = document.getElementById('login-password');
    var rememberCheckbox = document.getElementById('login-remember');
    var forgotLink = document.getElementById('forgot-password-link');
    var emailError = document.getElementById('login-email-error');
    var passwordError = document.getElementById('login-password-error');
    var submitBtn = document.getElementById('login-submit-btn');

    if (rememberCheckbox && emailInput) {
      try {
        var remembered = localStorage.getItem(REMEMBERED_EMAIL_KEY);
        if (remembered) {
          emailInput.value = remembered;
          rememberCheckbox.checked = true;
        }
      } catch (err) {
        // Ignore storage errors
      }
    }

    if (forgotLink) {
      forgotLink.addEventListener('click', function (event) {
        event.preventDefault();
        showAlert(
          'Password Recovery',
          'Self-service password reset via email is not enabled yet. After signing in, you can change your password in Profile > Account Settings, or create a new account.',
          'warning'
        );
      });
    }

    if (emailInput) {
      emailInput.addEventListener('input', function () {
        setFieldError(emailInput, emailError, '');
      });
    }
    if (passwordInput) {
      passwordInput.addEventListener('input', function () {
        setFieldError(passwordInput, passwordError, '');
      });
    }

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (requestInProgress) return;
      hideAlert();

      var email = emailInput ? emailInput.value.trim() : '';
      var password = passwordInput ? passwordInput.value : '';
      var valid = true;

      if (!email) {
        setFieldError(emailInput, emailError, 'Email address is required.');
        valid = false;
      } else if (!EMAIL_REGEX.test(email)) {
        setFieldError(emailInput, emailError, 'Enter a valid email address (for example, name@example.com).');
        valid = false;
      } else {
        setFieldError(emailInput, emailError, '');
      }

      if (!password) {
        setFieldError(passwordInput, passwordError, 'Password is required.');
        valid = false;
      } else {
        setFieldError(passwordInput, passwordError, '');
      }

      if (!valid) {
        showAlert('Validation Error', 'Please correct the highlighted fields and try again.', 'warning');
        return;
      }

      requestInProgress = true;
      setButtonLoading(submitBtn, true, 'Signing In...', 'Sign In');

      try {
        var response = await fetch(getApiBaseUrl() + '/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, password: password })
        });
        var data = await parseApiResponse(response);

        if (!response.ok || !data.success || !data.token) {
          throw new Error((data && data.error) || 'Login failed. Check your credentials and try again.');
        }

        saveAuthSession(data.token, data.user);
        if (rememberCheckbox) {
          try {
            if (rememberCheckbox.checked) {
              localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
            } else {
              localStorage.removeItem(REMEMBERED_EMAIL_KEY);
            }
          } catch (err) {
            // Ignore storage errors
          }
        }
        var verifiedUser = await verifyActiveSession();
        if (!verifiedUser) {
          clearAuthSession();
          renderActiveSessionPanel(null);
          throw new Error('Could not verify your session profile after login. Please try again.');
        }
        if (passwordInput) passwordInput.value = '';
        showAlert('Login Successful', 'Signed in as ' + verifiedUser.full_name + '. Redirecting to Dashboard...', 'success');
        notifyUser('Login successful. Redirecting...');
        window.setTimeout(function () {
          window.location.href = 'dashboard.html';
        }, 300);
      } catch (err) {
        clearAuthSession();
        renderActiveSessionPanel(null);
        showAlert('Login Failed', err.message || 'Unable to connect to the authentication server.', 'error');
      } finally {
        requestInProgress = false;
        setButtonLoading(submitBtn, false, 'Signing In...', 'Sign In');
      }
    });
  }

  function initRegisterForm() {
    var form = document.getElementById('register-form');
    if (!form) return;

    var fullNameInput = document.getElementById('register-full-name');
    var emailInput = document.getElementById('register-email');
    var passwordInput = document.getElementById('register-password');
    var confirmInput = document.getElementById('register-confirm-password');
    var termsCheckbox = document.getElementById('register-terms');

    var fullNameError = document.getElementById('register-full-name-error');
    var emailError = document.getElementById('register-email-error');
    var passwordError = document.getElementById('register-password-error');
    var confirmError = document.getElementById('register-confirm-password-error');
    var termsError = document.getElementById('register-terms-error');
    var strengthMeter = document.getElementById('password-strength-meter');
    var strengthLabel = document.getElementById('password-strength-label');
    var submitBtn = document.getElementById('register-submit-btn');

    function updatePasswordStrength(pw) {
      if (!strengthMeter || !strengthLabel) return;
      var value = String(pw || '');
      if (!value) {
        strengthMeter.setAttribute('data-strength', '0');
        strengthLabel.textContent = 'Password strength: Use at least 8 characters';
        return;
      }
      var score = 0;
      if (value.length >= 8) score += 1;
      if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
      if (/[0-9]/.test(value)) score += 1;
      if (/[^A-Za-z0-9]/.test(value) || value.length >= 12) score += 1;
      if (score < 1) score = 1;

      var labels = {
        1: 'Password strength: Weak (add length & variety)',
        2: 'Password strength: Fair (add numbers or symbols)',
        3: 'Password strength: Good',
        4: 'Password strength: Strong'
      };
      strengthMeter.setAttribute('data-strength', String(score));
      strengthLabel.textContent = labels[score];
    }

    if (passwordInput) {
      updatePasswordStrength(passwordInput.value);
      passwordInput.addEventListener('input', function () {
        updatePasswordStrength(passwordInput.value);
      });
    }

    if (termsCheckbox) {
      termsCheckbox.addEventListener('change', function () {
        if (termsError && termsCheckbox.checked) {
          termsError.textContent = '';
        }
      });
    }

    [
      [fullNameInput, fullNameError],
      [emailInput, emailError],
      [passwordInput, passwordError],
      [confirmInput, confirmError]
    ].forEach(function (pair) {
      if (pair[0]) {
        pair[0].addEventListener('input', function () {
          setFieldError(pair[0], pair[1], '');
        });
      }
    });

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (requestInProgress) return;
      hideAlert();

      var fullName = fullNameInput ? fullNameInput.value.trim() : '';
      var email = emailInput ? emailInput.value.trim() : '';
      var password = passwordInput ? passwordInput.value : '';
      var confirmPassword = confirmInput ? confirmInput.value : '';
      var valid = true;

      if (!fullName) {
        setFieldError(fullNameInput, fullNameError, 'Full name is required.');
        valid = false;
      } else if (fullName.length < 2) {
        setFieldError(fullNameInput, fullNameError, 'Full name must be at least 2 characters.');
        valid = false;
      } else {
        setFieldError(fullNameInput, fullNameError, '');
      }

      if (!email) {
        setFieldError(emailInput, emailError, 'Email address is required.');
        valid = false;
      } else if (!EMAIL_REGEX.test(email)) {
        setFieldError(emailInput, emailError, 'Please enter a valid email address.');
        valid = false;
      } else {
        setFieldError(emailInput, emailError, '');
      }

      if (!password) {
        setFieldError(passwordInput, passwordError, 'Password is required.');
        valid = false;
      } else if (password.length < 8) {
        setFieldError(passwordInput, passwordError, 'Password must be at least 8 characters long.');
        valid = false;
      } else {
        setFieldError(passwordInput, passwordError, '');
      }

      if (!confirmPassword) {
        setFieldError(confirmInput, confirmError, 'Please confirm your password.');
        valid = false;
      } else if (password !== confirmPassword) {
        setFieldError(confirmInput, confirmError, 'Passwords do not match.');
        valid = false;
      } else {
        setFieldError(confirmInput, confirmError, '');
      }

      if (termsCheckbox) {
        if (!termsCheckbox.checked) {
          if (termsError) {
            termsError.textContent = 'Please accept the Terms & Conditions and Privacy Policy to continue.';
          }
          valid = false;
        } else if (termsError) {
          termsError.textContent = '';
        }
      }

      if (!valid) {
        showAlert('Validation Error', 'Please fix the highlighted registration fields.', 'warning');
        return;
      }

      requestInProgress = true;
      setButtonLoading(submitBtn, true, 'Creating Account...', 'Create Account');

      try {
        var response = await fetch(getApiBaseUrl() + '/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            full_name: fullName,
            email: email,
            password: password,
            confirm_password: confirmPassword
          })
        });
        var data = await parseApiResponse(response);

        if (!response.ok || !data.success || !data.user) {
          throw new Error((data && data.error) || 'Registration failed. Please review your details.');
        }

        clearAuthSession();
        renderActiveSessionPanel(null);
        form.reset();
        updatePasswordStrength('');
        showAlert(
          'Registration Successful',
          'Account created for ' + data.user.full_name + '. Redirecting to Login...',
          'success'
        );
        notifyUser('Account created! Please sign in.');
        window.setTimeout(function () {
          window.location.href = 'login.html?registered=1';
        }, 450);
      } catch (err) {
        showAlert('Registration Failed', err.message || 'Unable to connect to the registration server.', 'error');
      } finally {
        requestInProgress = false;
        setButtonLoading(submitBtn, false, 'Creating Account...', 'Create Account');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    renderActiveSessionPanel(null);
    initPasswordToggles();
    initSessionLogoutButton();
    initLoginForm();
    initRegisterForm();
    showQueryNotice();
    verifyActiveSession();
  });
})();

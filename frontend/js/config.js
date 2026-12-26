/**
 * config.js
 * Public runtime API configuration for SignConnect AI frontend.
 *
 * SECURITY: Never place MySQL credentials, JWT secrets, or private API keys here.
 *
 * DEPLOYING TO NETLIFY:
 *   Set API_BASE_URL to your separately hosted Flask backend origin
 *   (e.g. 'https://signconnect-api.onrender.com', without a trailing slash),
 *   or leave empty ('') if using Netlify _redirects to proxy /api/*.
 */

(function (global) {
  'use strict';

  var existing = global.SIGNCONNECT_CONFIG || {};
  global.SIGNCONNECT_CONFIG = {
    API_BASE_URL: typeof existing.API_BASE_URL === 'string' ? existing.API_BASE_URL : ''
  };

  function isLocalHostname(hostname) {
    return hostname === '127.0.0.1' || hostname === 'localhost';
  }

  global.getSignConnectApiBaseUrl = function () {
    var configured =
      global.SIGNCONNECT_CONFIG && typeof global.SIGNCONNECT_CONFIG.API_BASE_URL === 'string'
        ? global.SIGNCONNECT_CONFIG.API_BASE_URL.trim().replace(/\/+$/, '')
        : '';

    if (configured) {
      return configured;
    }

    if (typeof window !== 'undefined' && window.location) {
      var protocol = window.location.protocol || '';
      var hostname = window.location.hostname || '';
      var port = window.location.port || '';

      if (protocol.indexOf('http') === 0 && isLocalHostname(hostname) && port === '5001') {
        return '';
      }
      if (isLocalHostname(hostname) || protocol === 'file:') {
        return 'http://127.0.0.1:5001';
      }
      if (protocol.indexOf('http') === 0) {
        return '';
      }
    }

    return 'http://127.0.0.1:5001';
  };

  var _lastSavedSignature = '';
  var _lastSavedAtMs = 0;

  global.getSignConnectAuthToken = function () {
    try {
      return (
        localStorage.getItem('signconnect_auth_token') ||
        sessionStorage.getItem('signconnect_auth_token') ||
        ''
      );
    } catch (err) {
      return '';
    }
  };

  global.saveSignConnectTranslationHistory = function (entry) {
    if (!entry || typeof entry !== 'object') return Promise.resolve(null);
    var token = global.getSignConnectAuthToken();
    if (!token || typeof fetch !== 'function') return Promise.resolve(null);

    var translationType = String(entry.translation_type || '').trim();
    var originalInput = String(entry.original_input || '').trim().slice(0, 2000);
    var translatedOutput = String(entry.translated_output || '').trim().slice(0, 2000);
    var language = String(entry.language || 'English (India) (en-IN)').trim().slice(0, 64);
    var status = String(entry.status || 'Completed').trim();

    if (!translationType || !originalInput || !translatedOutput) {
      return Promise.resolve(null);
    }

    var signature = [translationType, originalInput, translatedOutput, language, status].join('|');
    var nowMs = Date.now();
    if (signature === _lastSavedSignature && nowMs - _lastSavedAtMs < 6000) {
      return Promise.resolve(null);
    }
    _lastSavedSignature = signature;
    _lastSavedAtMs = nowMs;

    return fetch(global.getSignConnectApiBaseUrl() + '/api/user/translation-history', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token
      },
      body: JSON.stringify({
        translation_type: translationType,
        original_input: originalInput,
        translated_output: translatedOutput,
        language: language,
        status: status
      })
    })
      .then(function (resp) {
        return resp.ok ? resp.json().catch(function () { return null; }) : null;
      })
      .catch(function () {
        return null;
      });
  };
})(typeof window !== 'undefined' ? window : this);

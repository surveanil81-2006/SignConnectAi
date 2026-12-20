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
})(typeof window !== 'undefined' ? window : this);

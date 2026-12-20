/**
 * camera.js
 * Reusable browser webcam management helper for SignConnect AI.
 * Handles permission checks, stream startup, metadata readiness, frame capture,
 * and reliable MediaStreamTrack cleanup.
 */

(function () {
  'use strict';

  var activeStream = null;
  var boundVideoEl = null;

  function isCameraSupported() {
    return Boolean(
      navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'
    );
  }

  function mapCameraError(err) {
    var name = err && err.name ? err.name : 'CameraError';

    if (
      location.protocol === 'file:' ||
      (!window.isSecureContext && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1')
    ) {
      return {
        title: 'Local Server URL Required',
        message:
          'Browsers block webcam access on file:// or non-localhost HTTP URLs. Open http://127.0.0.1:5001/sign-to-text.html instead.'
      };
    }

    switch (name) {
      case 'NotAllowedError':
      case 'PermissionDeniedError':
        return {
          title: 'Camera Permission Denied',
          message: 'Please allow webcam access in your browser site settings and click Start Camera again.'
        };
      case 'NotFoundError':
      case 'DevicesNotFoundError':
        return {
          title: 'No Webcam Found',
          message: 'No camera device was detected. Connect a webcam and verify your system camera settings.'
        };
      case 'NotReadableError':
      case 'TrackStartError':
        return {
          title: 'Camera Busy',
          message: 'Your webcam is currently being used by another application (such as Zoom, Teams, or Camera app). Close it and try again.'
        };
      case 'OverconstrainedError':
      case 'ConstraintNotSatisfiedError':
        return {
          title: 'Unsupported Camera Resolution',
          message: 'The requested camera resolution is not supported on this device.'
        };
      case 'NotSupportedError':
        return {
          title: 'Camera API Unavailable',
          message: 'Your browser or current URL context does not support navigator.mediaDevices.getUserMedia(). Use Chrome or Edge at http://127.0.0.1:5001/sign-to-text.html.'
        };
      default:
        return {
          title: 'Camera Access Error',
          message: err && err.message ? err.message : 'Unable to start webcam stream.'
        };
    }
  }

  function waitForVideoMetadata(videoEl) {
    if (videoEl.readyState >= 1 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      return Promise.resolve();
    }
    return new Promise(function (resolve) {
      var settled = false;
      function done() {
        if (settled) return;
        settled = true;
        videoEl.removeEventListener('loadedmetadata', done);
        videoEl.removeEventListener('canplay', done);
        resolve();
      }
      videoEl.addEventListener('loadedmetadata', done);
      videoEl.addEventListener('canplay', done);
      window.setTimeout(done, 1500);
    });
  }

  async function requestCameraStream() {
    var preferredConstraints = {
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        facingMode: 'user'
      },
      audio: false
    };

    try {
      return await navigator.mediaDevices.getUserMedia(preferredConstraints);
    } catch (err) {
      if (
        err &&
        (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError')
      ) {
        // Fallback for USB webcams that reject facingMode or ideal resolution hints
        return await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      throw err;
    }
  }

  async function startCamera(videoEl) {
    if (!videoEl) {
      throw new Error('Video element (#webcam-video) is missing.');
    }

    if (!isCameraSupported()) {
      var unsupportedErr = new Error('navigator.mediaDevices.getUserMedia is not supported in this browser or context.');
      unsupportedErr.name = 'NotSupportedError';
      throw unsupportedErr;
    }

    stopCamera();

    var stream = await requestCameraStream();
    activeStream = stream;
    boundVideoEl = videoEl;

    // Set required attributes programmatically before assigning srcObject
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.srcObject = stream;

    await waitForVideoMetadata(videoEl);

    if (videoEl.paused) {
      try {
        await videoEl.play();
      } catch (playErr) {
        // Ignore benign AbortError caused when browser autoplay starts concurrently with play()
        if (!playErr || playErr.name !== 'AbortError' || !stream.active) {
          throw playErr;
        }
      }
    }

    return stream;
  }

  function stopCamera() {
    if (activeStream) {
      activeStream.getTracks().forEach(function (track) {
        track.stop();
      });
      activeStream = null;
    }

    if (boundVideoEl) {
      boundVideoEl.pause();
      boundVideoEl.srcObject = null;
      boundVideoEl = null;
    }
  }

  function captureFrameDataUrl(videoEl, canvasEl, quality) {
    if (!videoEl || !canvasEl || !activeStream) return null;
    if (videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
      return null;
    }

    var targetWidth = Math.min(videoEl.videoWidth, 640);
    var scale = targetWidth / videoEl.videoWidth;
    var targetHeight = Math.max(1, Math.round(videoEl.videoHeight * scale));

    canvasEl.width = targetWidth;
    canvasEl.height = targetHeight;

    var ctx = canvasEl.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(videoEl, 0, 0, targetWidth, targetHeight);
    return canvasEl.toDataURL('image/jpeg', typeof quality === 'number' ? quality : 0.72);
  }

  function isActive() {
    return activeStream !== null && activeStream.active;
  }

  window.addEventListener('beforeunload', stopCamera);
  window.addEventListener('pagehide', stopCamera);

  window.SignConnectCamera = {
    isSupported: isCameraSupported,
    isActive: isActive,
    start: startCamera,
    stop: stopCamera,
    captureFrameDataUrl: captureFrameDataUrl,
    mapError: mapCameraError
  };
})();

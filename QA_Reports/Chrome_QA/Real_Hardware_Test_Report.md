# SignConnect AI – Phase 6A Real Hardware Test Report

**Date:** 2026-12-12  
**Project Path:** `C:\Users\Asus\Desktop\SignConnectAI`  
**Backend:** `http://127.0.0.1:5001`  
**Browser:** Windowed Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`, `headless=False`, isolated profile)  
**Machine Audio/Video Devices Detected (`Get-PnpDevice -Status OK`):**
- Camera: `USB2.0 VGA UVC WebCam` (`OK`, `videoInputCount: 1`)
- Microphone: `Microphone (Realtek(R) Audio)` (`OK`, `audioInputCount: 1`)
- Speaker: `Speakers (Realtek(R) Audio)` (`OK`, `3` Windows SAPI voices available in Chrome)

**Privacy & Safety Compliance:** In accordance with strict testing rules (`Never access or record audio/video without explicit permission`, `Do not save webcam images or microphone recordings`), no live webcam video frames or microphone audio recordings were accessed or saved without explicit user permission. Tests requiring explicit permission grant or physical human presence (hand gestures, spoken speech, physical unplugging, or auditory confirmation) are marked **BLOCKED** rather than simulated or claimed as passed.

---

## 1. Webcam (`sign-to-text.html`)

| Test ID | Test Case | Expected Behavior | Actual Windowed Chrome Result | Status |
|---|---|---|---|---|
| HW-CAM-01 | Page load, secure context & camera hardware visibility | Secure localhost context, `getUserMedia` supported, backend MediaPipe ready, `videoinput` detected | `isSecureContext: true`, `hasGetUserMedia: true`, `videoInputCount: 1`, `initialPermissionState: "prompt"`, badge `"Backend Connected on port 5001 (MediaPipe 21 landmarks, max 2 hands)"` | **PASS** |
| HW-CAM-02 | Camera Permission Denied handling | Blocking camera permission shows clear denied banner without accessing camera | With CDP `Browser.setPermission("camera", "denied")`, clicking `#start-camera-btn` showed `"Camera Permission Denied"` and status `"Camera Blocked"` (`console_errors: 0`) | **PASS** |
| HW-CAM-03 | Camera Start & Stop with explicit permission grant | Granting camera prompt starts `#webcam-video` stream and Stop releases tracks | Not accessed without explicit user permission | **BLOCKED** |
| HW-CAM-04 | Live video feed rendering | Live frames render in `#webcam-video` | Not captured without explicit user permission | **BLOCKED** |
| HW-CAM-05 | Real hand landmark detection (`21` landmarks) | Showing physical hand detects up to 2 hands and `21` landmarks/hand | Requires explicit camera permission and physical hand in front of webcam | **BLOCKED** |
| HW-CAM-06 | Camera Unavailable (`NotFoundError` / disconnected) | Removing camera displays `"No Webcam Found"` | Integrated laptop `USB2.0 VGA UVC WebCam` is physically built in and cannot be unplugged via software | **BLOCKED** |

---

## 2. Microphone (`speech-to-text.html`)

| Test ID | Test Case | Expected Behavior | Actual Windowed Chrome Result | Status |
|---|---|---|---|---|
| HW-MIC-01 | Page load, SpeechRecognition API & microphone visibility | `SpeechRecognition` / `webkitSpeechRecognition` available and `audioinput` detected | `isSecureContext: true`, `hasSpeechRecognition: true`, `initialPermissionState: "prompt"`, `audioInputCount: 1` | **PASS** |
| HW-MIC-02 | Microphone Permission Denied handling | Denying microphone permission shows clear alert and does not start listening | With CDP `Browser.setPermission("microphone", "denied")`, clicking `#start-listening-btn` showed `"Microphone Permission Denied"`, `#mic-permission-status` = `"Permission denied"`, status = `"Microphone Blocked"` | **PASS** |
| HW-MIC-03 | Unsupported browser fallback UI | Missing `SpeechRecognition` disables Start Listening and alerts clearly | Deleting `SpeechRecognition` and `webkitSpeechRecognition` in init script displayed `"Web Speech Recognition Not Supported"`, status `"Browser Unsupported"`, `#start-listening-btn` disabled | **PASS** |
| HW-MIC-04 | Real microphone permission prompt grant & live speech capture | Granting mic prompt and speaking recognizes real speech into `#transcript-display` | Not recorded without explicit user permission and physical spoken input | **BLOCKED** |
| HW-MIC-05 | Live recognized transcript accuracy | Spoken English/Hindi/Marathi appears accurately in `#transcript-display` | Requires explicit microphone permission and live human speech | **BLOCKED** |

---

## 3. Speaker / Web Speech Synthesis (`text-to-speech.html`)

| Test ID | Test Case | Expected Behavior | Actual Windowed Chrome Result | Status |
|---|---|---|---|---|
| HW-SPK-01 | Browser `speechSynthesis` & OS voice loading | Windowed Chrome loads real system TTS voices | `supported: true`, `voiceCount: 3` (`Microsoft David`, `Microsoft Mark`, `Microsoft Zira` `en-US`) | **PASS** |
| HW-SPK-02 | Empty text validation | Clicking Speak with empty textarea shows warning alert | `#tts-alert` visible with `"Empty Text Input"`, status `"Input Required"` | **PASS** |
| HW-SPK-03 | Sample text Play / Pause / Resume / Stop | Controls update synthesis and UI state smoothly | Speak -> `speaking: true`, `status: "Speaking (en-IN)"`; Pause -> `paused: true`, `status: "Paused"`, Resume enabled; Resume -> `paused: false`, `status: "Speaking (en-IN)"`; Stop -> `speaking: false`, `paused: false`, `status: "Stopped"` | **PASS** |
| HW-SPK-04 | Long text handling (`699` characters) | Long passage starts synthesis cleanly without error banner | `charCount: "699 characters"`, `speaking: true`, `status: "Speaking (en-IN)"`, `alertTitle: null` | **PASS** |
| HW-SPK-05 | Physical loudspeaker audibility check | Audible sound heard from `Speakers (Realtek(R) Audio)` | Browser `speechSynthesis` API playback state verified, but physical speaker audibility requires human confirmation | **BLOCKED** *(human ear check)* |

---

## 4. Bugs Discovered & Fixed During Phase 6A

Windowed Chrome TTS testing exposed **two real concurrency/lifecycle bugs** in `frontend/js/text-to-speech.js`:
1. **False `"Speech Playback Error"` on back-to-back Speak:** In `speakText()`, `state.userStopped = false` was set before cancelling an active utterance, and stale `onerror`/`onend` listeners on the replaced utterance were not cleared, causing `canceled`/`interrupted` events to show an error banner on the next utterance.
   - **Fix:** Added `detachUtteranceHandlers()` and guarded callbacks with `state.currentUtterance !== utterance` checks.
2. **Pause/Stop stuck disabled & `onstart` overwriting `Paused`:** Setting `state.isSpeaking = true` inside `startUtterance()` enables Pause/Stop reliably during SAPI spin-up, and `utterance.onstart` now checks `window.speechSynthesis.paused` so a Pause click before `onstart` fires is preserved (`status: "Paused"`, `#tts-resume-btn` enabled).
- Re-verified with `node --check frontend/js/text-to-speech.js` (exit code `0`) and re-ran `run_phase6a_hardware_qa.py` (`task-1490`, exit code `0`, `console_errors: []`, `page_errors: []`).

---

## 5. Summary Counts & Next Interactive Step

- **PASS:** `9` checks (hardware API/device checks, Camera & Mic Permission Denied UI, Unsupported Browser Speech fallback, Windowed Chrome TTS voices + empty text + Play/Pause/Resume/Stop + `699`-char long text, zero console/page errors)
- **FAIL:** `0` checks (both TTS lifecycle bugs found during testing were fixed and re-verified)
- **BLOCKED:** `8` live interactive hardware/human checks (`HW-CAM-03..06`, `HW-MIC-04..05`, `HW-SPK-05`), pending explicit user permission / physical interaction in Chrome (`http://127.0.0.1:5001/sign-to-text.html`, `http://127.0.0.1:5001/speech-to-text.html`, `http://127.0.0.1:5001/text-to-speech.html`).
- **Artifacts:** Raw test output saved to `QA_Reports/Chrome_QA/real_hardware_results.json`.

# SignConnect AI – API Test Report

**Audit Stage:** Post-Fix Final Verification  
**Target Server:** `http://127.0.0.1:5001` (`backend/app.py`, Flask `3.1.3` on Python `3.15.2`)  
**Total API Test Cases Executed:** 32 (20 Implemented Sign/System + 5 Unimplemented Auth/User/Speech + 7 Input/Payload Validation & Error Cases)

---

## 1. Registered Blueprint & Endpoint Inventory

| Method | Endpoint | Handler | Status in App | HTTP Status Observed |
|---|---|---|---|---|
| `GET` | `/` | `serve_index()` | Implemented | `200 OK` |
| `GET` | `/<asset_path>` | `serve_frontend_asset()` | Implemented | `200 OK` / `404` |
| `GET` | `/api/health` | `api_health()` | Implemented | `200 OK` |
| `GET` | `/api/sign/health` | `handle_sign_health()` | Implemented | `200 OK` |
| `POST` | `/api/sign/detect-landmarks` | `handle_detect_landmarks()` | Implemented | `200 OK` / `400` / **`413` on `>5MB` (Fixed)** |
| `GET` | `/api/sign/text-to-sign-assets` | `handle_list_sign_assets()` | Implemented | `200 OK` (`50` assets) |
| `POST` | `/api/sign/text-to-sign` | `handle_text_to_sign()` | Implemented | `200 OK` / `400` / **`413` on `>5MB` (Fixed)** |
| `POST` | `/api/auth/register` | Stub (`auth_routes.py`) | Unimplemented | `404 API endpoint not found.` |
| `POST` | `/api/auth/login` | Stub (`auth_routes.py`) | Unimplemented | `404 API endpoint not found.` |
| `POST` | `/api/auth/logout` | Stub (`auth_routes.py`) | Unimplemented | `404 API endpoint not found.` |
| `GET` | `/api/user/profile` | Stub (`user_routes.py`) | Unimplemented | `404 API endpoint not found.` |
| `POST` | `/api/speech/transcribe` | Stub (`speech_routes.py`) | Unimplemented | `404 API endpoint not found.` |

---

## 2. Detailed Execution Results

### A. System & Method Validation Tests
| Test ID | Request | Expected | Actual | Result |
|---|---|---|---|---|
| `TC-API-01` | `GET /` | `200 OK` HTML | `200 OK` (`index.html`, `26,422` B) | **PASS** |
| `TC-API-02` | `GET /api/health` | `200 OK` JSON | `200 OK` `{"service":"SignConnect AI Backend","success":true}` | **PASS** |
| `TC-API-03` | `GET /api/sign/health` | `200 OK`, MediaPipe ready | `200 OK` (`hand_landmarker.task`, `max_hands=2`, `landmarks_per_hand=21`, `gesture_model_trained=false`) | **PASS** |
| `TC-API-04` | `GET /api/sign/text-to-sign-assets` | `200 OK`, 50 assets (`ATTRIBUTION.json` matched) | `200 OK`, `count=50`, all `50/50` files return `HEAD 200` | **PASS** |
| `TC-API-05` | `POST /api/health` | `405 Method Not Allowed` JSON | `405` `{"message":"Method POST is not allowed for /api/health.","status":"error","success":false}` | **PASS** |
| `TC-API-06` | `GET /api/sign/detect-landmarks` | `405 Method Not Allowed` JSON | `405` JSON | **PASS** |
| `TC-API-07` | `GET /api/sign/text-to-sign` | `405 Method Not Allowed` JSON | `405` JSON | **PASS** |
| `TC-API-08` | `GET /api/nonexistent` | `404 Not Found` JSON | `404` `{"message":"API endpoint not found.","status":"error","success":false}` | **PASS** |

### B. Sign-to-Text Landmark Detection API (`POST /api/sign/detect-landmarks`)
| Test ID | Payload Type | Expected | Actual | Result |
|---|---|---|---|---|
| `TC-API-09` | Malformed JSON `{not json` | `400 Bad Request` | `400` `{"error":"Missing image frame...","success":false}` | **PASS** |
| `TC-API-10` | Invalid base64 `{"image":"not_valid_base64!!!"}` | `400 Bad Request` | `400` `{"error":"Invalid base64 image data.","success":false}` | **PASS** |
| `TC-API-11` | Blank black `320x240` PNG (`0` hands) | `200 OK`, `hands_detected=0`, no fake label | `200 OK`, `hands_detected=0`, `recognized_gesture=null` | **PASS** |
| `TC-API-12` | Physical webcam JPEG (`cv2.VideoCapture(0, cv2.CAP_DSHOW)`) | `200 OK`, `success=true` | `200 OK`, `success=true`, `processing_ms=15.87` | **PASS** |
| `TC-API-13` | Valid multipart `form-data` PNG upload (`frame`) | `200 OK` | `200 OK`, `image_width=320`, `image_height=240` | **PASS** |
| `TC-API-14` | Empty multipart file (`0` bytes) | `400 Bad Request` | `400` `{"error":"Empty image file received.","success":false}` | **PASS** |
| `TC-API-15` | Non-image executable bytes (`evil.exe`) | `400 Bad Request` | `400` `{"error":"Uploaded file could not be decoded as an image.","success":false}` | **PASS** |
| `TC-API-16` | Oversized `> 5 MB` JSON payload | `413 Payload Too Large` | `413` JSON (`Uploaded image frame exceeds the 5 MB limit.`) | **PASS (BUG-04 Fixed)** |

### C. Text-to-Sign API (`POST /api/sign/text-to-sign`)
| Test ID | Input Text | Expected | Actual | Result |
|---|---|---|---|---|
| `TC-TTSG-01` | All `50` files verified via `HEAD` | `50/50` `200 OK` & in `ATTRIBUTION.json` | `50/50` `200 OK`, `missing_attr=[]` | **PASS** |
| `TC-TTSG-02` | `"Hello"` | `1` word step (`hello.mp4`) | `200 OK`, `total=1, available=1` | **PASS** |
| `TC-TTSG-03` | `"Thank you"` | `1` phrase step (`thank_you.mp4`) | `200 OK`, `total=1, available=1` | **PASS** |
| `TC-TTSG-04` | `"Help"` | `1` word GIF (`help.gif`) | `200 OK`, `total=1, available=1` | **PASS** |
| `TC-TTSG-05` | `"Water"` | `1` word GIF (`water.gif`) | `200 OK`, `total=1, available=1` | **PASS** |
| `TC-TTSG-06` | `"ABCDEFGHIJKLMNOPQRSTUVWXYZ"` | `26` letter steps, `26` available | `200 OK`, `total=26, available=26` | **PASS** |
| `TC-TTSG-07` | `"Good morning friend 9"` | Phrase + word + missing digit (`3` steps, `2` avail, `1` missing) | `200 OK`, `total=3, available=2, missing=1` | **PASS** |
| `TC-TTSG-08` | `"12345"` | `5` missing steps (`available=0`) | `200 OK`, `total=5, available=0, missing=5` | **PASS** |
| `TC-TTSG-09` | `""` (empty) | `400 Bad Request` | `400` `{"error":"Please enter English text to convert to sign.","success":false}` | **PASS** |
| `TC-TTSG-10` | `"   \t\n  "` (whitespace) | `400 Bad Request` | `400` | **PASS** |
| `TC-TTSG-11` | `"!@#$%^&*()"` (punctuation only) | `400 Bad Request` | `400` | **PASS** |
| `TC-TTSG-12` | Remaining 18 single words | `18/18` resolved | `200 OK`, `total=18, available=18, missing=0` | **PASS** |
| `TC-TTSG-13` | Malformed JSON `{bad` | `400 Bad Request` | `400` | **PASS** |
| `TC-TTSG-14` | Oversized `> 5 MB` JSON payload | `413 Payload Too Large` | `413` JSON (`Uploaded image frame exceeds the 5 MB limit.`) | **PASS (BUG-04 Fixed)** |

### D. Unimplemented Module Endpoints
- `TC-AUTH-01`..`05` (`/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/user/profile`, `/api/speech/transcribe`): All **FAIL** with `HTTP 404 API endpoint not found.` because the corresponding route/controller files are 1-line placeholder stubs.

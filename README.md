# SignConnect AI – Smart Sign Language Communication System

Final-year TYBSc Computer Science project designed to bridge communication between deaf/hard-of-hearing individuals and hearing users through sign language recognition, speech/text conversion, learning tools, and emergency assistance.

## Project Structure

- `frontend/` — Web interface pages, stylesheets, client-side scripts, and static media assets.
- `backend/` — Flask application server (`127.0.0.1:5001`), configuration, routes, controllers, models, and database setup.
- `ai/` — MediaPipe hand tracking, gesture recognition pipeline, sign classifier structure, text-to-sign asset mapping, datasets, and trained models.
- `tests/` — Automated unit and integration tests for authentication, sign, and speech modules.
- `docs/` — Project documentation and architecture/system diagrams.

## Implemented Features & ISL Assets

- **Camera Hand Landmark Detection (`sign-to-text.html`):** Real-time MediaPipe `HandLandmarker` detecting up to 2 hands and 21 landmarks per hand via `POST /api/sign/detect-landmarks`.
- **Speech-to-Text & Text-to-Speech (`speech-to-text.html`, `text-to-speech.html`):** Browser Web Speech APIs supporting English, Hindi, and Marathi.
- **Text-to-Sign (`text-to-sign.html`):** Maps English phrases/words (with A–Z fingerspelling fallback) against **50 verified ISL assets** inside `frontend/assets/sign-animations/`:
  - **24 ISL Words & Phrases:** `hello`, `thank you`, `help`, `water`, `friend`, `hospital`, `market`, `okay`, `school`, `yes`, `no`, `please`, `sorry`, `good`, `good morning`, `eat`, `drink`, `food`, `family`, `mother`, `medicine`, `emergency`, `police`, `name`.
  - **26 ISL Fingerspelling Alphabets:** `A`–`Z`.
  - **Sources & Licenses:** AI4Bharat INCLUDE (`CC BY 4.0`), ISLRTC Official ISL Dictionary via `data.gov.in` (`MIT` re-encode with non-commercial ISLRTC acknowledgement), and Ayesha Hannure et al. ISL Alphabet Dataset (`Apache-2.0`). See [ATTRIBUTION.json](frontend/assets/sign-animations/ATTRIBUTION.json) and [assets README](frontend/assets/sign-animations/README.md).

## Running the Application

1. Copy `.env.example` to `.env` and update database configuration if connecting a database.
2. Start the Flask backend (port `5001`):
   ```powershell
   & "C:\Users\Asus\AppData\Local\Python\pythoncore-3.15-64\python.exe" backend/app.py
   ```
3. Open `http://127.0.0.1:5001/` in Chrome or Edge.

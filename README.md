# Facial Recog

Desktop facial-recognition lock screen and security app built with **Tauri v2**, **React + TypeScript + Tailwind CSS**, and a **Python FastAPI** backend using **MediaPipe** (liveness detection) and **DeepFace (`Facenet512`)** (face embeddings & matching).

---

## Features

- **Face Enrollment & Liveness Detection**: Enrolls a user profile (Name, Age, and 512-dim `Facenet512` embedding) only after confirming live blink and head-movement checks via MediaPipe FaceMesh.
- **Persistent Face Lock**: On launch, if a face profile is already enrolled, the app opens directly into fullscreen always-on-top **Face Lock** mode.
- **Auto-Launch Windows 12 on Unlock**: Optionally launches the companion **Windows 12** desktop app and emits a `face-unlocked` Tauri event upon successful verification.
- **Intruder Alert & PC Lock**: On an unrecognized face scan, sounds a 3-beep alert, captures and saves the frame to your Desktop (`intruder_YYYY-MM-DD_HH-MM-SS.jpg`), logs the event in **Recent Activity**, and locks the Windows workstation (`LockWorkStation`).
- **Silent Background Backend**: The Rust Tauri host automatically starts and stops the Python Uvicorn server without opening a console window, storing the SQLite database (`face_auth.db`) in the user's AppData directory (`FACE_AUTH_DB_PATH`).

---

## Project Structure

```text
Facial Recog/
├── python-backend/          # FastAPI + WebSocket face auth server
│   ├── face_auth/
│   │   ├── database.py      # SQLite storage (respects FACE_AUTH_DB_PATH)
│   │   ├── liveness.py      # MediaPipe blink + head-turn detection
│   │   ├── recognizer.py    # DeepFace Facenet512 embedding & cosine matching
│   │   ├── router.py        # /ws/face WebSocket + /api/users REST endpoints
│   │   └── main.py          # FastAPI app entry point
│   └── requirements.txt
├── src/                     # React + TypeScript frontend
│   ├── components/
│   │   └── FaceLockModal.tsx
│   ├── hooks/
│   │   └── useFaceAuth.ts
│   ├── App.tsx
│   └── main.tsx
└── src-tauri/               # Tauri v2 Rust desktop shell
    ├── src/main.rs          # Python server lifecycle, window lock, LockWorkStation, Windows 12 launch
    ├── capabilities/default.json
    ├── tauri.conf.json
    ├── build.rs
    └── Cargo.toml
```

---

## Prerequisites

- **Node.js** (18+) & **npm**
- **Rust** (`rustup` / `cargo`)
- **Python 3.10–3.11** with `numpy<2` (required by MediaPipe)

Install Python dependencies:

```bash
cd python-backend
pip install -r requirements.txt
pip install "numpy<2"
```

---

## Development & Build

Install frontend dependencies:

```bash
npm install
```

Run in development mode:

```bash
npx tauri dev
```

Build the Windows installer (`.msi` and `-setup.exe`):

```bash
npx tauri build
```

Generated installers are output to:
- `src-tauri/target/release/bundle/msi/Facial Recog_1.0.0_x64_en-US.msi`
- `src-tauri/target/release/bundle/nsis/Facial Recog_1.0.0_x64-setup.exe`

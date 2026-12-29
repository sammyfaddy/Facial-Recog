"""FastAPI application entry point for the face-auth service."""

from __future__ import annotations

import os
import sys

# Allow running both as `uvicorn face_auth.main:app` (from python-backend/) and
# as `python face_auth/main.py` (from anywhere).
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from face_auth.router import router

app = FastAPI(title="Face Auth Service", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)

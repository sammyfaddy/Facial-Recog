import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";

export type FaceAuthState = "ENROLL" | "UNLOCKED" | "LOCKED" | "FAILED";

export interface FaceUser {
  id: number;
  name: string;
  age: number;
}

export interface FaceLiveness {
  blink: boolean;
  head: boolean;
  passed: boolean;
}

export interface UseFaceAuthOptions {
  wsUrl?: string;
  /** Frame capture interval in ms (default 150 => ~6-7 FPS). */
  fpsInterval?: number;
  onEnrolled?: (user: FaceUser) => void;
  onUnlocked?: (user: FaceUser) => void;
  onFailed?: () => void;
}

export interface UseFaceAuthReturn {
  state: FaceAuthState;
  user: FaceUser | null;
  statusMessage: string;
  liveness: FaceLiveness;
  isCameraOn: boolean;
  isConnected: boolean;
  autoLaunchWin12: boolean;
  setAutoLaunchWin12: (val: boolean) => void;
  lockPcOnFail: boolean;
  setLockPcOnFail: (val: boolean) => void;
  securityEvents: string[];
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Start the embedded Python FastAPI server (no-op if already running). */
  startPythonServer: () => Promise<void>;
  /** Stop the embedded Python FastAPI server. */
  stopPythonServer: () => Promise<void>;
  /** Request camera permission and attach the stream to the viewfinder video. */
  startCamera: () => Promise<void>;
  stopCamera: () => void;
  /** Begin enrollment for the given name/age (transitions to ENROLL). */
  startEnrollment: (name: string, age: number) => void;
  /** Lock the desktop window and begin verification (transitions to LOCKED). */
  lockScreen: () => Promise<void>;
  /** Unlock the window and return to the dashboard (transitions to UNLOCKED). */
  unlockScreen: () => Promise<void>;
  /** From FAILED, restart the verification scan loop (back to LOCKED). */
  tryAgain: () => void;
  /** Launch Windows 12 desktop app. */
  launchWindows12: () => Promise<void>;
  /** Lock the Windows workstation immediately. */
  lockPcNow: () => Promise<void>;
  /** Delete enrolled profile and return to ENROLL. */
  resetEnrollment: () => Promise<void>;
  cleanup: () => void;
}

const DEFAULT_WS_URL = "ws://127.0.0.1:8000/ws/face";
const DEFAULT_API_URL = "http://127.0.0.1:8000";
const DEFAULT_FPS_INTERVAL = 150;

function playAlertBeep(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.22, 0.44].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = 880;
      gain.gain.value = 0.15;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.14);
    });
  } catch {
    // Ignore audio errors
  }
}

function isTauri(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean((window as any).__TAURI__ || (window as any).__TAURI_INTERNALS__)
  );
}

export function useFaceAuth(
  options: UseFaceAuthOptions = {},
): UseFaceAuthReturn {
  const {
    wsUrl = DEFAULT_WS_URL,
    fpsInterval = DEFAULT_FPS_INTERVAL,
    onEnrolled,
    onUnlocked,
    onFailed,
  } = options;

  const [state, setState] = useState<FaceAuthState>("ENROLL");
  const [user, setUser] = useState<FaceUser | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [liveness, setLiveness] = useState<FaceLiveness>({
    blink: false,
    head: false,
    passed: false,
  });
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [autoLaunchWin12, setAutoLaunchWin12State] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("facial_recog_auto_win12");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [lockPcOnFail, setLockPcOnFailState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("facial_recog_lock_pc_on_fail");
      return saved === null ? true : saved === "true";
    } catch {
      return true;
    }
  });
  const [securityEvents, setSecurityEvents] = useState<string[]>([]);

  const autoLaunchWin12Ref = useRef(autoLaunchWin12);
  autoLaunchWin12Ref.current = autoLaunchWin12;
  const lockPcOnFailRef = useRef(lockPcOnFail);
  lockPcOnFailRef.current = lockPcOnFail;

  const setAutoLaunchWin12 = useCallback((val: boolean) => {
    setAutoLaunchWin12State(val);
    try {
      localStorage.setItem("facial_recog_auto_win12", String(val));
    } catch {}
  }, []);

  const setLockPcOnFail = useCallback((val: boolean) => {
    setLockPcOnFailState(val);
    try {
      localStorage.setItem("facial_recog_lock_pc_on_fail", String(val));
    } catch {}
  }, []);

  const addSecurityEvent = useCallback((entry: string) => {
    const time = new Date().toLocaleTimeString();
    setSecurityEvents((prev) => [`${time} — ${entry}`, ...prev].slice(0, 6));
  }, []);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const streamingRef = useRef(false);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const enrolledUserRef = useRef<FaceUser | null>(null);
  const mountingRef = useRef(true);
  const stateRef = useRef<FaceAuthState>(state);
  stateRef.current = state;

  // ------------------------------------------------------------------
  // Embedded Python server lifecycle (via Tauri commands)
  // ------------------------------------------------------------------
  const startPythonServer = useCallback(async (): Promise<void> => {
    if (!isTauri()) return;
    try {
      await invoke("start_python_server");
    } catch (err) {
      console.warn("Could not start embedded Python server:", err);
      setStatusMessage(
        "Face recognition server unavailable. Start it manually with: python -m uvicorn face_auth.main:app --host 127.0.0.1 --port 8000",
      );
    }
  }, []);

  const stopPythonServer = useCallback(async (): Promise<void> => {
    if (!isTauri()) return;
    try {
      await invoke("stop_python_server");
    } catch {
      // Ignore errors during cleanup
    }
  }, []);

  // ------------------------------------------------------------------
  // WebSocket lifecycle
  // ------------------------------------------------------------------
  const connectWs = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      return wsRef.current;
    }
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setIsConnected(true);
    };
    ws.onclose = () => {
      setIsConnected(false);
      wsRef.current = null;
      scheduleReconnect();
    };
    ws.onerror = () => {
      setIsConnected(false);
    };
    ws.onmessage = (event: MessageEvent) => {
      let msg: any;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      handleServerMessage(msg);
    };
    return ws;
  }, [wsUrl]);

  const scheduleReconnect = useCallback(() => {
    if (reconnectTimeoutRef.current !== null) return;
    reconnectTimeoutRef.current = setTimeout(() => {
      reconnectTimeoutRef.current = null;
      if (mountingRef.current) {
        connectWs();
      }
    }, 1000);
  }, [connectWs]);

  const handleServerMessage = useCallback(
    (msg: any) => {
      const { status, liveness: liv, user: u, message } = msg;
      if (message) setStatusMessage(message);
      if (liv) {
        setLiveness({
          blink: !!liv.blink_detected,
          head: !!liv.head_moved,
          passed: !!liv.liveness_passed,
        });
      }

      const currentState = stateRef.current;
      if (currentState === "ENROLL") {
        if (status === "enrolled" && u) {
          const enrolled: FaceUser = {
            id: u.id,
            name: u.name,
            age: u.age,
          };
          setUser(enrolled);
          enrolledUserRef.current = enrolled;
          setState("UNLOCKED");
          setStatusMessage(`Enrolled ${enrolled.name}`);
          addSecurityEvent(`Enrolled ${enrolled.name}`);
          stopStreaming();
          onEnrolled?.(enrolled);
        }
      } else if (currentState === "LOCKED") {
        if (status === "matched" && u) {
          const authed: FaceUser = {
            id: u.id,
            name: u.name,
            age: u.age,
          };
          setUser(authed);
          enrolledUserRef.current = authed;
          setState("UNLOCKED");
          setStatusMessage(`Welcome back, ${authed.name}!`);
          addSecurityEvent(`Unlocked by ${authed.name}`);
          stopStreaming();
          unlockWindow().then(() => {
            emit("face-unlocked", authed);
            if (isTauri() && autoLaunchWin12Ref.current) {
              invoke("launch_windows12")
                .then(() => addSecurityEvent("Launched Windows 12"))
                .catch((e) => console.warn("Windows 12 launch failed:", e));
            }
            onUnlocked?.(authed);
          });
        } else if (status === "failed" || status === "no_enrolled_user") {
          setState("FAILED");
          stopStreaming();
          if (status === "failed") {
            playAlertBeep();
            const savedPhoto = msg.intruder_image as string | undefined;
            addSecurityEvent(
              savedPhoto
                ? `ALERT: Unknown face saved to Desktop`
                : "ALERT: Unrecognized face detected!",
            );
            setStatusMessage(
              savedPhoto
                ? "Intruder alert! Photo saved to Desktop — locking PC..."
                : "Intruder alert! Unrecognized face — locking PC...",
            );
            if (isTauri() && lockPcOnFailRef.current) {
              setTimeout(() => {
                invoke("lock_pc").catch((e) => console.warn("lock_pc failed:", e));
              }, 1500);
            }
          }
          onFailed?.();
        }
      }
    },
    [state, onEnrolled, onUnlocked, onFailed],
  );

  // ------------------------------------------------------------------
  // Camera / capture loop
  // ------------------------------------------------------------------
  const startCamera = useCallback(async (): Promise<void> => {
    const video = videoRef.current;
    if (!video) throw new Error("No video element attached to useFaceAuth");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      });
      streamRef.current = stream;
      video.srcObject = stream;
      await video.play();
      setIsCameraOn(true);
      setStatusMessage((prev) =>
        prev.startsWith("Camera access denied") ? "" : prev,
      );
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      setStatusMessage(
        "Camera access denied. Enable your webcam to enroll or verify.",
      );
      throw err;
    }
  }, []);

  const stopCamera = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.srcObject = null;
    }
    setIsCameraOn(false);
  }, []);

  const captureAndSend = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ws = wsRef.current;
    if (!video || !canvas || !ws || ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (video.readyState !== HTMLMediaElement.HAVE_ENOUGH_DATA) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    const currentState = stateRef.current;
    const currentUser = enrolledUserRef.current;
    if (currentState === "ENROLL" && !currentUser) {
      return;
    }

    ctx.drawImage(video, 0, 0);
    const jpeg = canvas.toDataURL("image/jpeg", 0.7);
    const base64 = jpeg.split(",")[1];

    const mode = currentState === "ENROLL" ? "enroll" : "verify";
    const payload: Record<string, any> = { mode, frame: base64 };
    if (mode === "enroll" && currentUser) {
      payload.name = currentUser.name;
      payload.age = currentUser.age;
    }
    ws.send(JSON.stringify(payload));
  }, []);

  const loop = useCallback(() => {
    if (!streamingRef.current) return;
    const now = performance.now();
    if (now - lastFrameTimeRef.current >= fpsInterval) {
      lastFrameTimeRef.current = now;
      captureAndSend();
    }
    frameRef.current = requestAnimationFrame(loop);
  }, [fpsInterval, captureAndSend]);

  const startStreaming = useCallback(() => {
    if (streamingRef.current) return;
    streamingRef.current = true;
    lastFrameTimeRef.current = performance.now();
    connectWs();
    frameRef.current = requestAnimationFrame(loop);
  }, [connectWs, loop]);

  const stopStreaming = useCallback(() => {
    streamingRef.current = false;
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const ws = wsRef.current;
    if (ws) {
      ws.close();
      wsRef.current = null;
    }
    setIsConnected(false);
    if (reconnectTimeoutRef.current !== null) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
  }, []);

  // ------------------------------------------------------------------
  // Tauri window controls (via Rust commands)
  // ------------------------------------------------------------------
  const lockWindow = useCallback(async (): Promise<void> => {
    if (!isTauri()) return;
    await invoke("lock_window");
  }, []);

  const unlockWindow = useCallback(async (): Promise<void> => {
    if (!isTauri()) return;
    await invoke("unlock_window");
  }, []);

  // ------------------------------------------------------------------
  // Public actions
  // ------------------------------------------------------------------
  const startEnrollment = useCallback(
    (name: string, age: number) => {
      const tempUser: FaceUser = { id: -1, name, age };
      setUser(tempUser);
      enrolledUserRef.current = tempUser;
      setState("ENROLL");
      setStatusMessage("Blink and turn your head slightly");
      if (streamRef.current) {
        startStreaming();
      } else {
        startCamera().then(() => {
          startStreaming();
        });
      }
    },
    [startCamera, startStreaming],
  );

  const lockScreen = useCallback(async (): Promise<void> => {
    setState("LOCKED");
    setStatusMessage("Scan your face to unlock");
    try {
      await lockWindow();
    } catch {
      // Non-Tauri environment: window controls unavailable, continue anyway.
    }
    stopStreaming();
    startCamera().then(() => {
      startStreaming();
    });
  }, [lockWindow, startCamera, startStreaming, stopStreaming]);

  const unlockScreen = useCallback(async (): Promise<void> => {
    setState("UNLOCKED");
    setStatusMessage("");
    stopStreaming();
    try {
      await unlockWindow();
    } catch {
      // Non-Tauri environment: window controls unavailable.
    }
  }, [stopStreaming, unlockWindow]);

  const tryAgain = useCallback(() => {
    setState("LOCKED");
    setStatusMessage("Scan your face to unlock");
    setLiveness({ blink: false, head: false, passed: false });
    stopStreaming();
    startCamera().then(() => {
      startStreaming();
    });
  }, [startCamera, startStreaming, stopStreaming]);

  const cleanup = useCallback(() => {
    stopStreaming();
    stopCamera();
    setState("ENROLL");
    setUser(null);
    setStatusMessage("");
    if (isTauri()) {
      stopPythonServer();
    }
  }, [stopStreaming, stopCamera, stopPythonServer, isTauri]);

  const launchWindows12 = useCallback(async (): Promise<void> => {
    if (!isTauri()) return;
    try {
      await invoke("launch_windows12");
      addSecurityEvent("Launched Windows 12");
    } catch (err) {
      setStatusMessage(`Could not launch Windows 12: ${String(err)}`);
    }
  }, [addSecurityEvent]);

  const lockPcNow = useCallback(async (): Promise<void> => {
    if (!isTauri()) return;
    addSecurityEvent("Locked Windows PC");
    await invoke("lock_pc");
  }, [addSecurityEvent]);

  const resetEnrollment = useCallback(async (): Promise<void> => {
    try {
      await fetch(`${DEFAULT_API_URL}/api/users`, { method: "DELETE" });
    } catch {}
    enrolledUserRef.current = null;
    setUser(null);
    setLiveness({ blink: false, head: false, passed: false });
    setState("ENROLL");
    setStatusMessage("Enter your details to enroll a new face.");
    addSecurityEvent("Face profile reset");
  }, [addSecurityEvent]);

  // ------------------------------------------------------------------
  // Lifecycle
  // ------------------------------------------------------------------
  useEffect(() => {
    mountingRef.current = true;
    // Auto-start the embedded Python server when the app launches.
    startPythonServer();

    let cancelled = false;
    const checkExistingEnrollment = async () => {
      for (let attempt = 0; attempt < 15 && !cancelled; attempt++) {
        try {
          const res = await fetch(`${DEFAULT_API_URL}/api/users`);
          if (res.ok) {
            const data = await res.json();
            if (!cancelled && Array.isArray(data.users) && data.users.length > 0) {
              const existing = data.users[0] as FaceUser;
              setUser(existing);
              enrolledUserRef.current = existing;
              await lockScreen();
            }
            return;
          }
        } catch {
          // Server still starting
        }
        await new Promise((r) => setTimeout(r, 800));
      }
    };
    checkExistingEnrollment();

    return () => {
      cancelled = true;
      mountingRef.current = false;
      cleanup();
    };
  }, [startPythonServer, cleanup]);

  // Auto-start camera in ENROLL so the preview is live immediately.
  useEffect(() => {
    if (!mountingRef.current) return;
    if (state === "ENROLL" && !streamingRef.current && !isCameraOn) {
      startCamera().then(() => {
        startStreaming();
      });
    }
  }, [state, isCameraOn, startCamera, startStreaming]);

  return {
    state,
    user,
    statusMessage,
    liveness,
    isCameraOn,
    isConnected,
    autoLaunchWin12,
    setAutoLaunchWin12,
    lockPcOnFail,
    setLockPcOnFail,
    securityEvents,
    videoRef,
    canvasRef,
    startPythonServer,
    stopPythonServer,
    startCamera,
    stopCamera,
    startEnrollment,
    lockScreen,
    unlockScreen,
    tryAgain,
    launchWindows12,
    lockPcNow,
    resetEnrollment,
    cleanup,
  };
}

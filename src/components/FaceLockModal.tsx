import type { UseFaceAuthReturn } from "../hooks/useFaceAuth";
import { useCallback, useEffect, useRef, useState } from "react";
import { X, Camera, CheckCircle2, AlertCircle, Lock, Unlock, User } from "lucide-react";
import { useFaceAuth } from "../hooks/useFaceAuth";

type FaceAuthState = UseFaceAuthReturn["state"];

export interface FaceLockModalProps {
  /** Controlled open state. */
  open: boolean;
  /** Currently authenticated user, if any (used to pre-fill the dashboard). */
  user?: { name: string; age: number } | null;
  /** Fired when enrollment completes successfully. */
  onEnroll?: (user: { id: number; name: string; age: number }) => void;
  /** Fired when verification unlocks the screen. */
  onUnlock?: (user: { id: number; name: string; age: number }) => void;
  /** Fired when verification fails. */
  onFail?: () => void;
  /** Optional label override for the lock button. */
  lockLabel?: string;
}

const DEFAULT_LOCK_LABEL = "Lock";

export function FaceLockModal({
  open,
  user: initialUser,
  onEnroll,
  onUnlock,
  onFail,
  lockLabel = DEFAULT_LOCK_LABEL,
}: FaceLockModalProps) {
  const {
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
  } = useFaceAuth({
    onEnrolled: (u) => onEnroll?.({ id: u.id, name: u.name, age: u.age }),
    onUnlocked: (u) => onUnlock?.({ id: u.id, name: u.name, age: u.age }),
    onFailed: onFail,
  });

  const [enrollName, setEnrollName] = useState("");
  const [enrollAge, setEnrollAge] = useState("");
  const mountedRef = useRef(false);

  // Pre-fill dashboard user from the parent when available.
  useEffect(() => {
    if (initialUser && !user) {
      // Only set if not already managed internally.
    }
  }, [initialUser, user]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cleanup();
    };
  }, [cleanup]);

  // When the modal closes, release camera/resources.
  useEffect(() => {
    if (!open) {
      stopCamera();
    }
  }, [open, stopCamera]);

  const handleStartEnrollment = useCallback(() => {
    if (!enrollName.trim()) return;
    const age = parseInt(enrollAge, 10);
    if (!age || age < 1 || age > 120) return;
    startEnrollment(enrollName.trim(), age);
  }, [enrollName, enrollAge, startEnrollment]);

  const handleLock = useCallback(() => {
    lockScreen();
  }, [lockScreen]);

  const renderEnrollment = () => {
    return (
      <div className="flex flex-col items-center gap-4 text-center max-w-md mx-auto">
        <p className="text-sm text-slate-400">
          Enroll your face so you can lock and unlock this app.
        </p>

        <div className="flex flex-col items-center gap-4 w-full px-4">
          <div className="w-full flex flex-col items-center">
            <div className={`w-44 h-44 rounded-full border-2 ${isConnected ? "border-emerald-500 shadow-[0_0_20px_rgba(16,185,129,0.3)]" : "border-slate-600"} bg-black overflow-hidden relative flex items-center justify-center mb-2`}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover scale-x-[-1]"
              />
              <canvas ref={canvasRef} className="hidden" />
              {!isCameraOn && (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80">
                  <Camera className="w-8 h-8 text-slate-400 animate-pulse" />
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400 mb-3">
              <span className={`w-2 h-2 rounded-full ${isCameraOn ? "bg-emerald-400" : "bg-amber-400 animate-pulse"}`} />
              {isCameraOn ? "Camera ready" : "Starting camera…"}
              <span className="text-slate-600">•</span>
              <span className={`w-2 h-2 rounded-full ${isConnected ? "bg-emerald-400" : "bg-slate-600"}`} />
              {isConnected ? "Server connected" : "Connecting…"}
            </div>

            <div className="flex flex-col gap-3 w-full">
              <div className="relative">
                <User className="absolute left-3 top-3 h-5 w-5 text-slate-500" />
                <input
                  type="text"
                  placeholder="Name"
                  value={enrollName}
                  onChange={(e) => setEnrollName(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  autoComplete="off"
                />
              </div>
              <div className="relative">
                <User className="absolute left-3 top-3 h-5 w-5 text-slate-500" />
                <input
                  type="number"
                  placeholder="Age"
                  value={enrollAge}
                  onChange={(e) => setEnrollAge(e.target.value)}
                  min="1"
                  max="120"
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  autoComplete="off"
                />
              </div>
              <button
                onClick={handleStartEnrollment}
                disabled={!enrollName.trim() || !enrollAge || isCameraOn === false}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-semibold rounded-lg transition-colors"
              >
                Start Enrollment
              </button>
            </div>
          </div>

          {user && state === "ENROLL" && (
            <div className="flex items-center justify-center gap-4 text-xs text-slate-400">
              <div className="flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-full ${liveness.blink ? "bg-emerald-400" : "bg-slate-600"}`} />
                <span>Blink</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-full ${liveness.head ? "bg-emerald-400" : "bg-slate-600"}`} />
                <span>Turn head</span>
              </div>
            </div>
          )}

          {liveness.passed && (
            <div className="flex items-center gap-2 text-xs text-emerald-500">
              <CheckCircle2 className="w-3 h-3" />
              Liveness passed — ready to capture embedding.
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderUnlocked = () => {
    const activeUser = user || initialUser;
    return (
      <div className="flex flex-col items-center gap-4 text-center max-w-md mx-auto py-1">
        <div className="flex items-center justify-center gap-2.5 px-4 py-1.5 bg-emerald-900/30 border border-emerald-500/30 rounded-full">
          <Unlock className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold text-emerald-100">Face Profile Active</span>
        </div>

        <div className="flex flex-col items-center gap-0.5">
          <p className="text-lg font-semibold text-white">{activeUser?.name ?? "User"}</p>
          <p className="text-xs text-slate-400">Age: {activeUser?.age ?? "—"}</p>
        </div>

        <div className="w-full flex flex-col gap-2 text-left bg-slate-800/60 border border-slate-700/70 rounded-xl p-3 text-xs">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Auto-launch Windows 12 on unlock</span>
            <input
              type="checkbox"
              checked={autoLaunchWin12}
              onChange={(e) => setAutoLaunchWin12(e.target.checked)}
              className="h-4 w-4 accent-emerald-500 rounded cursor-pointer"
            />
          </label>
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-slate-200">Lock PC + alert on unknown face</span>
            <input
              type="checkbox"
              checked={lockPcOnFail}
              onChange={(e) => setLockPcOnFail(e.target.checked)}
              className="h-4 w-4 accent-red-500 rounded cursor-pointer"
            />
          </label>
        </div>

        <div className="w-full grid grid-cols-2 gap-2">
          <button
            onClick={handleLock}
            className="py-2.5 bg-red-600 hover:bg-red-500 text-white text-sm font-semibold rounded-lg shadow-lg shadow-red-900/20 transition-all active:scale-95"
          >
            {lockLabel} Screen
          </button>
          <button
            onClick={lockPcNow}
            className="py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 text-sm font-semibold rounded-lg transition-all active:scale-95"
          >
            Lock PC Now
          </button>
        </div>

        <div className="w-full grid grid-cols-2 gap-2">
          <button
            onClick={launchWindows12}
            className="py-2 bg-blue-600/90 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg transition-all active:scale-95"
          >
            Launch Windows 12
          </button>
          <button
            onClick={resetEnrollment}
            className="py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 text-xs font-medium rounded-lg transition-all active:scale-95"
          >
            Re-enroll Face
          </button>
        </div>

        {securityEvents.length > 0 && (
          <div className="w-full text-left bg-slate-950/60 border border-slate-800 rounded-lg p-2.5 max-h-24 overflow-y-auto">
            <p className="text-[10px] uppercase tracking-wider text-slate-500 mb-1">Recent Activity</p>
            {securityEvents.map((ev, i) => (
              <p key={i} className={`text-[11px] truncate ${ev.includes("ALERT") ? "text-red-400 font-medium" : "text-slate-400"}`}>
                {ev}
              </p>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderLocked = () => {
    const prompt =
      liveness.blink && liveness.head ? "Hold still — verifying..." : statusMessage || "Scan your face to unlock";
    const complete = liveness.passed;

    return (
      <div className="flex flex-col items-center gap-4 text-center w-full max-w-md mx-auto p-4">
        <div className="relative w-full max-w-xs mx-auto">
          <div className="relative">
            <div
              className={`w-full aspect-video rounded-2xl border border-slate-700 bg-black overflow-hidden relative shadow-2xl`}
            >
              {/* Webcam preview attached by useFaceAuth via refs. */}
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />
              {/* Status ring overlay. */}
              <div
                className={`absolute inset-0 rounded-2xl pointer-events-none transition-colors duration-300 ${
                  complete
                    ? "border-emerald-500/60 shadow-[0_0_24px_rgba(16,185,129,0.6)]"
                    : liveness.blink || liveness.head
                    ? "border-emerald-400/50"
                    : "border-blue-500/40"
                }`}
              />
              <div className="absolute inset-0 flex items-center justify-center">
                <div
                  className={`w-12 h-12 rounded-full border-2 ${
                    complete
                      ? "border-emerald-500"
                      : "border-blue-500"
                    } flex items-center justify-center`}
                  data-testid="status-ring"
                >
                  {complete ? (
                    <CheckCircle2 className="w-6 h-6 text-emerald-500" />
                  ) : (
                    <Camera className="w-6 h-6 text-blue-400 animate-pulse" />
                  )}
                </div>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-2 justify-center text-xs text-slate-400">
              <span className={`w-2 h-2 rounded-full ${isConnected ? "bg-emerald-400 animate-pulse" : "bg-slate-600"}`} />
              {isConnected ? "WebSocket connected" : "Connecting to face service…"}
            </div>
          </div>
        </div>

        <div className="w-full">
          <p className="text-sm font-medium text-slate-300 mb-1">
            {liveness.blink && liveness.head
              ? "Verifying your face…"
              : "Please blink and turn your head slightly"}
          </p>
          <div className="flex items-center justify-center gap-2 text-xs mb-3">
            <div className="flex items-center gap-1">
              <div
                className={`w-3 h-3 rounded-full ${liveness.blink ? "bg-emerald-400" : "bg-slate-700"}`}
              />
              <span className="text-slate-500">Blink</span>
            </div>
            <div className="flex items-center gap-1">
              <div
                className={`w-3 h-3 rounded-full ${liveness.head ? "bg-emerald-400" : "bg-slate-700"}`}
              />
              <span className="text-slate-500">Turn head</span>
            </div>
          </div>
          <p className="text-xs text-slate-500">{prompt}</p>
        </div>
      </div>
    );
  };

  const renderFailed = () => {
    return (
      <div className="flex flex-col items-center gap-4 text-center max-w-md mx-auto p-4">
        <div className="flex items-center justify-center gap-2 px-3 py-1 rounded-full bg-red-900/50 border border-red-500/60 animate-pulse">
          <AlertCircle className="w-5 h-5 text-red-400" />
          <span className="text-sm font-semibold text-red-200">Intruder Alert</span>
        </div>
        <h3 className="text-lg font-bold text-red-400">Unrecognized Face</h3>
        <p className="text-sm text-slate-400">
          {lockPcOnFail
            ? "Unauthorized face detected. Sounding alert and locking Windows PC..."
            : "Face not recognized or liveness not confirmed. Scan again to unlock."}
        </p>
        <button
          onClick={tryAgain}
          className="w-full py-3 bg-red-600 hover:bg-red-500 text-white font-semibold rounded-lg shadow-lg shadow-red-900/20 transition-all active:scale-95"
        >
          Try Again
        </button>
      </div>
    );
  };

  const renderContent = () => {
    switch (state) {
      case "ENROLL":
        return renderEnrollment();
      case "UNLOCKED":
        return renderUnlocked();
      case "LOCKED":
        return renderLocked();
      case "FAILED":
        return renderFailed();
      default:
        return null;
    }
  };

  if (!open) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm"
        aria-hidden="true"
      />
      {/* Modal panel */}
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby="face-lock-modal-title"
      >
        <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
            <h2 id="face-lock-modal-title" className="text-lg font-semibold text-white flex items-center gap-2">
              <Lock className="w-5 h-5 text-slate-400" />
              Face Auth
            </h2>
            <button
              onClick={() => {
                stopCamera();
                cleanup();
              }}
              className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6">{renderContent()}</div>

          <div className="px-6 py-4 border-t border-slate-800">
            <p className="text-xs text-slate-500 text-center">
              {statusMessage}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

export default FaceLockModal;

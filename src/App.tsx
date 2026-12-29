import { useState, useEffect } from 'react';
import FaceLockModal from './components/FaceLockModal';
import { useFaceAuth } from './hooks/useFaceAuth';

export default function App() {
  const [authOpen, setAuthOpen] = useState(true);
  const [user, setUser] = useState<{ name: string; age: number } | null>(null);
  const [unlocked, setUnlocked] = useState(false);

  return (
    <div className="w-full h-full flex items-center justify-center bg-slate-950 text-slate-100 font-sans">
      {authOpen ? (
        <FaceLockModal
          open
          user={user}
          onEnroll={(u) => {
            setUser({ name: u.name, age: u.age });
            setUnlocked(true);
          }}
          onUnlock={(u) => {
            setUser({ name: u.name, age: u.age });
            setUnlocked(true);
          }}
          onFail={() => {
            // stays in modal, user will click Try Again
          }}
          lockLabel="Lock"
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-6 max-w-md mx-auto px-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center">
              <svg className="w-6 h-6 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h1 className="text-2xl font-bold">Facial Recog</h1>
          </div>
          {unlocked && user && (
            <div className="flex flex-col items-center gap-2 text-center">
              <p className="text-lg font-semibold">Welcome back, {user.name}</p>
              <p className="text-sm text-slate-400">Age: {user.age}</p>
            </div>
          )}
          {!unlocked && (
            <p className="text-sm text-slate-500">Not authenticated</p>
          )}
        </div>
      )}
    </div>
  );
}

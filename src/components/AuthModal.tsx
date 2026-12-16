import React, { useState } from 'react';
import { sendEmailVerification, User } from 'firebase/auth';
import { Check, Cloud, Crown, LogIn, LogOut, Mail, ShieldCheck, UserPlus, X } from 'lucide-react';
import { PlayerProfile } from '../engine/types';
import {
  loginWithEmail,
  registerWithEmail,
  resetPasswordEmail,
  signInWithGoogle,
  signOutAccount,
} from '../firebase';
import { validateUsername } from '../utils/storage';

interface AuthModalProps {
  open: boolean;
  user: User | null;
  playerProfile: PlayerProfile;
  isSyncing: boolean;
  onUpdateUsername: (username: string) => void;
  onClose: () => void;
}

function mapAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Use "Continue with Google" below for instant login, or enable Email/Password in Firebase Console.';
  }
  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
    return 'Incorrect email or password.';
  }
  if (msg.includes('auth/user-not-found')) {
    return 'No Chess Master account found for that email.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Switch to Sign In.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters long.';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before finishing.';
  }
  if (msg.includes('auth/popup-blocked')) {
    return 'Popup was blocked by your browser. Please allow popups for Chess Master.';
  }
  return msg.replace(/^Firebase:\s*/i, '');
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  user,
  playerProfile,
  isSyncing,
  onUpdateUsername,
  onClose,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [editHandle, setEditHandle] = useState(playerProfile.username ?? '');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await signInWithGoogle();
      onClose();
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Please enter both email and password.');
      return;
    }

    if (mode === 'register') {
      const nameErr = validateUsername(username);
      if (nameErr) {
        setErrorMsg(nameErr);
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'register') {
        await registerWithEmail(email, password, username);
        setInfoMsg('Account created! Check your inbox to verify your email for cloud leaderboard sync.');
      } else {
        await loginWithEmail(email, password);
        onClose();
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!email.trim()) {
      setErrorMsg('Enter your email above first to receive a reset link.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await resetPasswordEmail(email);
      setInfoMsg('Password reset link sent to your email.');
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveHandle = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateUsername(editHandle);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    onUpdateUsername(editHandle.trim());
    setInfoMsg('Display handle updated and synced.');
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await sendEmailVerification(user);
      setInfoMsg('Verification email sent! Reload or sign back in after clicking the link.');
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Chess Master Account"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-[#16191D] border border-white/15 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-[#1D2129] border border-[#D4A853]/40 flex items-center justify-center">
              <Crown className="w-4 h-4 text-[#D4A853]" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#F3F1EC]">
                {user ? 'Chess Master Profile' : mode === 'login' ? 'Sign In to Chess Master' : 'Create Chess Master Account'}
              </h2>
              <p className="text-[11px] text-slate-400">
                {user ? 'Cloud rating, lessons & match archive active' : 'Sync your Elo, games, puzzles & leaderboard rank'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Account dialog"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {user ? (
            <div className="space-y-4">
              <div className="rounded-lg bg-[#111317] border border-white/10 p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F3F1EC] truncate">
                    {playerProfile.username || user.displayName || 'Chess Master'}
                  </div>
                  <div className="text-xs text-slate-400 truncate font-mono">{user.email}</div>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-mono text-emerald-300 shrink-0">
                  <Cloud className="w-3 h-3" />
                  {isSyncing ? 'Syncing...' : 'Synced'}
                </span>
              </div>

              {!user.emailVerified && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-400/35 p-3 space-y-2 text-xs text-amber-200">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                    Email Verification Needed for Cloud Sync
                  </div>
                  <p className="text-[11px] text-amber-100/80">
                    Click the verification link sent to your email so Firestore security rules authorize saving to the cloud leaderboard.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleResendVerification}
                    className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-[11px] font-semibold text-white cursor-pointer"
                  >
                    Resend Verification Email
                  </button>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5">
                  <div className="text-[10px] text-slate-400">Elo Rating</div>
                  <div className="text-base font-mono font-bold text-[#D4A853] tabular-nums">
                    {playerProfile.elo}
                  </div>
                </div>
                <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5">
                  <div className="text-[10px] text-slate-400">Peak Elo</div>
                  <div className="text-base font-mono font-bold text-[#F3F1EC] tabular-nums">
                    {playerProfile.peakElo}
                  </div>
                </div>
                <div className="rounded-lg bg-[#111317] border border-white/10 p-2.5">
                  <div className="text-[10px] text-slate-400">Lessons</div>
                  <div className="text-base font-mono font-bold text-emerald-400 tabular-nums">
                    {playerProfile.completedLessonIds.length}
                  </div>
                </div>
              </div>

              <form onSubmit={handleSaveHandle} className="space-y-2">
                <label htmlFor="account-handle-input" className="block text-xs font-medium text-slate-300">
                  Public Leaderboard Handle
                </label>
                <div className="flex gap-2">
                  <input
                    id="account-handle-input"
                    type="text"
                    value={editHandle}
                    onChange={(e) => setEditHandle(e.target.value)}
                    placeholder="GrandmasterHandle"
                    maxLength={32}
                    className="flex-1 rounded-lg bg-[#111317] border border-white/15 px-3 py-2 text-xs text-[#F3F1EC] focus:outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-lg bg-[#232833] hover:bg-[#2C3340] border border-white/10 text-xs font-semibold text-[#F3F1EC] flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Save
                  </button>
                </div>
              </form>

              {errorMsg && <p className="text-xs text-rose-400 leading-relaxed">{errorMsg}</p>}
              {infoMsg && <p className="text-xs text-emerald-400 leading-relaxed">{infoMsg}</p>}

              <button
                type="button"
                onClick={async () => {
                  await signOutAccount();
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-lg bg-[#20242D] hover:bg-rose-950/60 hover:border-rose-500/40 border border-white/10 text-xs font-semibold text-rose-300 flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          ) : (
            <>
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#111317] rounded-lg border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`py-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mode === 'login' ? 'bg-[#252A33] text-[#F3F1EC]' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5 text-emerald-400" />
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`py-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    mode === 'register' ? 'bg-[#252A33] text-[#F3F1EC]' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5 text-[#D4A853]" />
                  Register
                </button>
              </div>

              {/* Google 1-Click Sign-In */}
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="w-full py-2.5 px-4 rounded-lg bg-[#F3F1EC] hover:bg-white text-[#111317] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                Continue with Google
              </button>

              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-white/10" />
                <span className="px-2.5 bg-[#16191D] text-[10px] font-mono text-slate-500">OR</span>
              </div>

              {/* Email / Password Register or Login Form */}
              <form onSubmit={handleEmailSubmit} className="space-y-3">
                {mode === 'register' && (
                  <div className="space-y-1">
                    <label htmlFor="auth-username" className="block text-xs font-medium text-slate-300">
                      Username
                    </label>
                    <input
                      id="auth-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="MagnusChallenger"
                      maxLength={32}
                      required
                      className="w-full rounded-lg bg-[#111317] border border-white/15 px-3 py-2 text-xs text-[#F3F1EC] placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300">
                    Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="player@chessmaster.app"
                    required
                    className="w-full rounded-lg bg-[#111317] border border-white/15 px-3 py-2 text-xs text-[#F3F1EC] placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={handlePasswordReset}
                        className="text-[11px] text-emerald-400 hover:text-emerald-300 cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    minLength={6}
                    required
                    className="w-full rounded-lg bg-[#111317] border border-white/15 px-3 py-2 text-xs text-[#F3F1EC] placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                  />
                </div>

                {errorMsg && <p className="text-xs text-rose-400 leading-relaxed">{errorMsg}</p>}
                {infoMsg && <p className="text-xs text-emerald-400 leading-relaxed">{infoMsg}</p>}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  {busy
                    ? 'Processing...'
                    : mode === 'register'
                    ? 'Create Account'
                    : 'Sign In with Email'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

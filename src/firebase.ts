import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  BoardThemeId,
  LeaderboardEntry,
  PieceSetId,
  PlayerProfile,
  PuzzleStats,
  SavedGame,
  UserPreferences,
} from './engine/types';
import {
  DEFAULT_PLAYER_PROFILE,
  DEFAULT_PUZZLE_STATS,
  sanitizePreferences,
  sanitizeUsername,
} from './utils/storage';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeToAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function registerWithEmail(
  email: string,
  password: string,
  username: string
): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const safeName = sanitizeUsername(username, cred.user.uid);
  await updateProfile(cred.user, { displayName: safeName });
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Verification email optional if disabled in template
  }
  return cred.user;
}

export async function loginWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function resetPasswordEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export interface HydratedCloudState {
  profile: PlayerProfile;
  puzzleStats: PuzzleStats;
  prefsPatch: Partial<UserPreferences>;
  games: SavedGame[];
}

function getTitleBadgeForElo(elo: number): string {
  if (elo >= 2500) return 'GM';
  if (elo >= 2300) return 'IM';
  if (elo >= 2000) return 'FM';
  if (elo >= 1700) return 'CM';
  return '';
}

export async function syncOrHydrateUserAccount(
  user: User,
  localState: {
    profile: PlayerProfile;
    puzzleStats: PuzzleStats;
    prefs: UserPreferences;
  }
): Promise<HydratedCloudState | null> {
  if (!user.emailVerified) {
    return null;
  }

  const userPath = `users/${user.uid}`;
  const playerPath = `players/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const playerRef = doc(db, 'players', user.uid);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const defaultUsername = sanitizeUsername(
    user.displayName || localState.profile.username || user.email?.split('@')[0] || 'Player',
    user.uid
  );

  let resolvedProfile: PlayerProfile = {
    ...DEFAULT_PLAYER_PROFILE,
    ...localState.profile,
    username: defaultUsername,
  };
  let resolvedPuzzleStats: PuzzleStats = { ...DEFAULT_PUZZLE_STATS, ...localState.puzzleStats };
  let prefsPatch: Partial<UserPreferences> = {};

  if (!existingSnap.exists()) {
    const initialPrivatePayload = {
      uid: user.uid,
      email: (user.email || `${user.uid}@chessmaster.app`).slice(0, 160),
      username: defaultUsername,
      elo: resolvedProfile.elo,
      peakElo: resolvedProfile.peakElo,
      gamesPlayed: resolvedProfile.gamesPlayed,
      winStreak: resolvedProfile.winStreak,
      bestWinStreak: resolvedProfile.bestWinStreak,
      puzzleRating: resolvedPuzzleStats.rating,
      puzzleStreak: resolvedPuzzleStats.streak,
      puzzleBestStreak: resolvedPuzzleStats.bestStreak,
      rushHighScore: resolvedPuzzleStats.rushHighScore ?? 0,
      visionBestScore: resolvedProfile.visionBestScore,
      visionBestAccuracy: resolvedProfile.visionBestAccuracy,
      solvedPuzzleIds: resolvedPuzzleStats.solvedIds.slice(0, 500),
      unlockedAchievements: resolvedProfile.unlockedAchievements.slice(0, 30),
      completedLessonIds: (resolvedProfile.completedLessonIds ?? []).slice(0, 100),
      boardTheme: localState.prefs.boardTheme,
      pieceSet: localState.prefs.pieceSet,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(userRef, initialPrivatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else {
    const data = existingSnap.data();
    const mergedSolved = Array.from(
      new Set([...(Array.isArray(data.solvedPuzzleIds) ? data.solvedPuzzleIds : []), ...resolvedPuzzleStats.solvedIds])
    ).slice(0, 500);
    const mergedAch = Array.from(
      new Set([
        ...(Array.isArray(data.unlockedAchievements) ? data.unlockedAchievements : []),
        ...resolvedProfile.unlockedAchievements,
      ])
    ).slice(0, 30);
    const mergedLessons = Array.from(
      new Set([
        ...(Array.isArray(data.completedLessonIds) ? data.completedLessonIds : []),
        ...(resolvedProfile.completedLessonIds ?? []),
      ])
    ).slice(0, 100);

    resolvedProfile = {
      username: typeof data.username === 'string' ? data.username : defaultUsername,
      elo: typeof data.elo === 'number' ? data.elo : resolvedProfile.elo,
      peakElo: Math.max(
        typeof data.peakElo === 'number' ? data.peakElo : 1200,
        resolvedProfile.peakElo
      ),
      gamesPlayed: Math.max(
        typeof data.gamesPlayed === 'number' ? data.gamesPlayed : 0,
        resolvedProfile.gamesPlayed
      ),
      winStreak: typeof data.winStreak === 'number' ? data.winStreak : resolvedProfile.winStreak,
      bestWinStreak: Math.max(
        typeof data.bestWinStreak === 'number' ? data.bestWinStreak : 0,
        resolvedProfile.bestWinStreak
      ),
      visionBestScore: Math.max(
        typeof data.visionBestScore === 'number' ? data.visionBestScore : 0,
        resolvedProfile.visionBestScore
      ),
      visionBestAccuracy: Math.max(
        typeof data.visionBestAccuracy === 'number' ? data.visionBestAccuracy : 0,
        resolvedProfile.visionBestAccuracy
      ),
      unlockedAchievements: mergedAch,
      completedLessonIds: mergedLessons,
    };

    resolvedPuzzleStats = {
      rating: Math.max(
        typeof data.puzzleRating === 'number' ? data.puzzleRating : 1200,
        resolvedPuzzleStats.rating
      ),
      solvedIds: mergedSolved,
      streak: typeof data.puzzleStreak === 'number' ? data.puzzleStreak : resolvedPuzzleStats.streak,
      bestStreak: Math.max(
        typeof data.puzzleBestStreak === 'number' ? data.puzzleBestStreak : 0,
        resolvedPuzzleStats.bestStreak
      ),
      attempts: resolvedPuzzleStats.attempts,
      rushHighScore: Math.max(
        typeof data.rushHighScore === 'number' ? data.rushHighScore : 0,
        resolvedPuzzleStats.rushHighScore ?? 0
      ),
      rushBestStreak: resolvedPuzzleStats.rushBestStreak ?? 0,
    };

    const sanitized = sanitizePreferences({
      boardTheme: data.boardTheme as BoardThemeId | undefined,
      pieceSet: data.pieceSet as PieceSetId | undefined,
    });
    if (data.boardTheme) prefsPatch.boardTheme = sanitized.boardTheme;
    if (data.pieceSet) prefsPatch.pieceSet = sanitized.pieceSet;
  }

  // Ensure public leaderboard document exists/syncs
  let existingPlayerSnap;
  try {
    existingPlayerSnap = await getDoc(playerRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, playerPath);
  }

  const publicPayloadBase = {
    uid: user.uid,
    username: resolvedProfile.username || defaultUsername,
    titleBadge: getTitleBadgeForElo(resolvedProfile.elo),
    elo: resolvedProfile.elo,
    peakElo: resolvedProfile.peakElo,
    puzzleRating: resolvedPuzzleStats.rating,
    gamesPlayed: resolvedProfile.gamesPlayed,
    wins: 0,
    rushHighScore: resolvedPuzzleStats.rushHighScore ?? 0,
    visionBestScore: resolvedProfile.visionBestScore,
    isPublic: true,
    updatedAt: serverTimestamp(),
  };

  if (!existingPlayerSnap.exists()) {
    try {
      await setDoc(playerRef, {
        ...publicPayloadBase,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, playerPath);
    }
  } else {
    try {
      await setDoc(playerRef, publicPayloadBase, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, playerPath);
    }
  }

  // Load saved cloud games
  const gamesPath = `users/${user.uid}/games`;
  let cloudGames: SavedGame[] = [];
  try {
    const q = query(
      collection(db, 'users', user.uid, 'games'),
      where('ownerId', '==', user.uid),
      orderBy('date', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    cloudGames = snap.docs.map((d) => {
      const g = d.data();
      return {
        id: String(g.id),
        date: Number(g.date),
        playerColor: g.playerColor === 'b' ? 'b' : 'w',
        opponent: {
          id: String(g.opponentId || 'club'),
          name: String(g.opponentName || 'Opponent'),
          elo: Number(g.opponentElo || 1200),
          title: '',
          style: '',
          repertoireTag: '',
          preferredOpenings: [],
          aggression: 0.5,
          depth: 4,
          maxTimeMs: 400,
          blunderRate: 0,
          topPickSpread: 0,
          useOpeningBook: true,
        },
        timeControlLabel: String(g.timeControlLabel || '10+0'),
        result: g.result === 'win' || g.result === 'loss' ? g.result : 'draw',
        winner: g.winner === 'w' || g.winner === 'b' ? g.winner : 'draw',
        reason: (g.reason as SavedGame['reason']) || 'checkmate',
        pgn: String(g.pgn || ''),
        totalMoves: Number(g.totalMoves || 0),
        opening: {
          eco: String(g.openingEco || 'A00'),
          name: String(g.openingName || 'Starting Position'),
        },
        playerAccuracy: typeof g.playerAccuracy === 'number' ? g.playerAccuracy : undefined,
        opponentAccuracy: typeof g.opponentAccuracy === 'number' ? g.opponentAccuracy : undefined,
        brilliancies: typeof g.brilliancies === 'number' ? g.brilliancies : undefined,
        blunders: typeof g.blunders === 'number' ? g.blunders : undefined,
        mistakes: typeof g.mistakes === 'number' ? g.mistakes : undefined,
        misses: typeof g.misses === 'number' ? g.misses : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, gamesPath);
  }

  return {
    profile: resolvedProfile,
    puzzleStats: resolvedPuzzleStats,
    prefsPatch,
    games: cloudGames,
  };
}

export async function saveCloudProgress(
  user: User,
  profile: PlayerProfile,
  puzzleStats: PuzzleStats,
  prefs: UserPreferences,
  totalWins: number
): Promise<void> {
  if (!user.emailVerified) return;
  const safeName = sanitizeUsername(
    profile.username || user.displayName || user.email?.split('@')[0] || 'Player',
    user.uid
  );
  const userPath = `users/${user.uid}`;
  const playerPath = `players/${user.uid}`;

  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        username: safeName,
        elo: Math.max(100, Math.min(4000, profile.elo)),
        peakElo: Math.max(100, Math.min(4000, profile.peakElo)),
        gamesPlayed: Math.max(0, profile.gamesPlayed),
        winStreak: Math.max(0, profile.winStreak),
        bestWinStreak: Math.max(0, profile.bestWinStreak),
        puzzleRating: Math.max(100, Math.min(4500, puzzleStats.rating)),
        puzzleStreak: Math.max(0, puzzleStats.streak),
        puzzleBestStreak: Math.max(0, puzzleStats.bestStreak),
        rushHighScore: Math.max(0, Math.min(500, puzzleStats.rushHighScore ?? 0)),
        visionBestScore: Math.max(0, Math.min(500, profile.visionBestScore)),
        visionBestAccuracy: Math.max(0, Math.min(100, profile.visionBestAccuracy)),
        solvedPuzzleIds: puzzleStats.solvedIds.slice(0, 500),
        unlockedAchievements: profile.unlockedAchievements.slice(0, 30),
        completedLessonIds: (profile.completedLessonIds ?? []).slice(0, 100),
        boardTheme: prefs.boardTheme,
        pieceSet: prefs.pieceSet,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  try {
    await setDoc(
      doc(db, 'players', user.uid),
      {
        username: safeName,
        titleBadge: getTitleBadgeForElo(profile.elo),
        elo: Math.max(100, Math.min(4000, profile.elo)),
        peakElo: Math.max(100, Math.min(4000, profile.peakElo)),
        puzzleRating: Math.max(100, Math.min(4500, puzzleStats.rating)),
        gamesPlayed: Math.max(0, profile.gamesPlayed),
        wins: Math.max(0, totalWins),
        rushHighScore: Math.max(0, Math.min(500, puzzleStats.rushHighScore ?? 0)),
        visionBestScore: Math.max(0, Math.min(500, profile.visionBestScore)),
        isPublic: true,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, playerPath);
  }
}

export async function saveCloudGame(user: User, game: SavedGame): Promise<void> {
  if (!user.emailVerified) return;
  const safeId = game.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${user.uid}/games/${safeId}`;
  const gameRef = doc(db, 'users', user.uid, 'games', safeId);

  const payload: Record<string, unknown> = {
    id: safeId,
    ownerId: user.uid,
    date: game.date,
    playerColor: game.playerColor,
    opponentName: (game.opponent.name || 'Opponent').slice(0, 64),
    opponentElo: Math.max(100, Math.min(4000, game.opponent.elo)),
    opponentId: (game.opponent.id || 'ai').slice(0, 40),
    timeControlLabel: (game.timeControlLabel || '10+0').slice(0, 32),
    result: game.result,
    winner: game.winner,
    reason: String(game.reason).slice(0, 32),
    pgn: (game.pgn || '').slice(0, 25000),
    totalMoves: Math.max(0, Math.min(1000, game.totalMoves)),
    openingEco: (game.opening?.eco || 'A00').slice(0, 16),
    openingName: (game.opening?.name || 'Starting Position').slice(0, 120),
    createdAt: serverTimestamp(),
  };

  if (typeof game.playerAccuracy === 'number') payload.playerAccuracy = game.playerAccuracy;
  if (typeof game.opponentAccuracy === 'number') payload.opponentAccuracy = game.opponentAccuracy;
  if (typeof game.brilliancies === 'number') payload.brilliancies = game.brilliancies;
  if (typeof game.blunders === 'number') payload.blunders = game.blunders;
  if (typeof game.mistakes === 'number') payload.mistakes = game.mistakes;
  if (typeof game.misses === 'number') payload.misses = game.misses;

  try {
    await setDoc(gameRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudGame(user: User, gameId: string): Promise<void> {
  if (!user.emailVerified) return;
  const safeId = gameId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `users/${user.uid}/games/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'games', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchGlobalLeaderboard(): Promise<LeaderboardEntry[]> {
  if (!auth.currentUser) return [];
  const path = 'players';
  try {
    const q = query(
      collection(db, 'players'),
      where('isPublic', '==', true),
      orderBy('elo', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        username: String(data.username || 'Player'),
        titleBadge: typeof data.titleBadge === 'string' ? data.titleBadge : undefined,
        country: typeof data.country === 'string' ? data.country : undefined,
        elo: Number(data.elo || 1200),
        peakElo: Number(data.peakElo || 1200),
        puzzleRating: Number(data.puzzleRating || 1200),
        gamesPlayed: Number(data.gamesPlayed || 0),
        wins: Number(data.wins || 0),
        rushHighScore: Number(data.rushHighScore || 0),
        visionBestScore: Number(data.visionBestScore || 0),
        isCurrentUser: auth.currentUser?.uid === d.id,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

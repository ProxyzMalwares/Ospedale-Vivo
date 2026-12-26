import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  computeUnlockedBadges,
  isBadgeId,
  PROFILE_CONSTRAINTS,
  type BadgeId,
  type ProfileStats,
  type PublicProfileData,
} from '../shared/badges';
import { DOCTOR_ROLES, SCRUB_COLORS } from '../shared/hospitalData';
import type { DoctorRole, ScrubColor } from '../shared/types';

export type OtherProfileResult =
  | { status: 'ok'; profile: PublicProfileData }
  | { status: 'auth_required' }
  | { status: 'private' }
  | { status: 'not_found' }
  | { status: 'error'; message: string };

interface ProfilePresentationPatch {
  displayName?: string;
  role?: DoctorRole;
  scrubColor?: ScrubColor;
  bio?: string;
  isPublic?: boolean;
  featuredBadges?: BadgeId[];
}

interface AccountContextValue {
  authReady: boolean;
  user: User | null;
  profile: PublicProfileData | null;
  loadingProfile: boolean;
  authBusy: boolean;
  authError: string | null;
  recentlyUnlocked: BadgeId[];
  signInWithGoogle: () => Promise<PublicProfileData | null>;
  signOutAccount: () => Promise<void>;
  updateProfilePresentation: (patch: ProfilePresentationPatch) => Promise<boolean>;
  recordStatsDelta: (delta: Partial<ProfileStats>) => void;
  flushStatsNow: () => Promise<BadgeId[]>;
  fetchOtherProfile: (uid: string) => Promise<OtherProfileResult>;
  fetchPublicDirectory: () => Promise<PublicProfileData[]>;
  clearAuthError: () => void;
  dismissUnlockedToast: () => void;
}

const AccountContext = createContext<AccountContextValue | null>(null);

const ZERO_STATS: ProfileStats = {
  patientsSaved: 0,
  patientsCheckedIn: 0,
  ecgAttached: 0,
  defibShocks: 0,
  cprPerformed: 0,
  medsGiven: 0,
  totalScore: 0,
};

function sanitizeRole(raw: unknown): DoctorRole {
  return typeof raw === 'string' && (DOCTOR_ROLES as string[]).includes(raw)
    ? (raw as DoctorRole)
    : 'Medico di Urgenza';
}

function sanitizeScrubColor(raw: unknown): ScrubColor {
  return typeof raw === 'string' && raw in SCRUB_COLORS ? (raw as ScrubColor) : 'teal';
}

function sanitizeName(raw: string | null | undefined): string {
  const cleaned = (raw || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, PROFILE_CONSTRAINTS.NAME_MAX);
  return cleaned || 'Dott. Nuovo';
}

function sanitizeBio(raw: string | null | undefined): string {
  return (raw || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, PROFILE_CONSTRAINTS.BIO_MAX);
}

function clampStat(val: unknown, max: number): number {
  const n = Math.floor(Number(val) || 0);
  return Math.max(0, Math.min(max, n));
}

function normalizeProfileDoc(uid: string, raw: Record<string, unknown>): PublicProfileData {
  const unlockedRaw = Array.isArray(raw.unlockedBadges) ? raw.unlockedBadges : ['primo_turno'];
  const unlockedBadges = Array.from(new Set(unlockedRaw.filter(isBadgeId))).slice(
    0,
    PROFILE_CONSTRAINTS.MAX_UNLOCKED_BADGES
  );
  if (!unlockedBadges.includes('primo_turno')) unlockedBadges.unshift('primo_turno');

  const featuredRaw = Array.isArray(raw.featuredBadges) ? raw.featuredBadges : [];
  const featuredBadges = Array.from(
    new Set(featuredRaw.filter((b): b is BadgeId => isBadgeId(b) && unlockedBadges.includes(b)))
  ).slice(0, PROFILE_CONSTRAINTS.MAX_FEATURED_BADGES);

  return {
    uid,
    displayName: sanitizeName(typeof raw.displayName === 'string' ? raw.displayName : 'Dottore'),
    role: sanitizeRole(raw.role),
    scrubColor: sanitizeScrubColor(raw.scrubColor),
    bio: sanitizeBio(typeof raw.bio === 'string' ? raw.bio : ''),
    isPublic: raw.isPublic !== false,
    patientsSaved: clampStat(raw.patientsSaved, PROFILE_CONSTRAINTS.MAX_STAT),
    patientsCheckedIn: clampStat(raw.patientsCheckedIn, PROFILE_CONSTRAINTS.MAX_STAT),
    ecgAttached: clampStat(raw.ecgAttached, PROFILE_CONSTRAINTS.MAX_STAT),
    defibShocks: clampStat(raw.defibShocks, PROFILE_CONSTRAINTS.MAX_STAT),
    cprPerformed: clampStat(raw.cprPerformed, PROFILE_CONSTRAINTS.MAX_STAT),
    medsGiven: clampStat(raw.medsGiven, PROFILE_CONSTRAINTS.MAX_STAT),
    totalScore: clampStat(raw.totalScore, PROFILE_CONSTRAINTS.MAX_SCORE),
    unlockedBadges,
    featuredBadges,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

function readLocalGuestPrefs(): { name?: string; role?: DoctorRole; scrubColor?: ScrubColor } {
  try {
    return JSON.parse(localStorage.getItem('ps_vivo_profile_v1') || '{}');
  } catch {
    return {};
  }
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [recentlyUnlocked, setRecentlyUnlocked] = useState<BadgeId[]>([]);

  const profileRef = useRef<PublicProfileData | null>(null);
  profileRef.current = profile;
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const pendingDeltaRef = useRef<ProfileStats>({ ...ZERO_STATS });
  const flushTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const flushingRef = useRef(false);

  const pushUnlockedToast = useCallback((badgeIds: BadgeId[]) => {
    if (badgeIds.length === 0) return;
    setRecentlyUnlocked(badgeIds);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setRecentlyUnlocked([]);
    }, 5200);
  }, []);

  const ensureAccountDocs = useCallback(async (firebaseUser: User): Promise<PublicProfileData> => {
    const uid = firebaseUser.uid;
    const profilePath = `profiles/${uid}`;
    const privatePath = `users/${uid}`;

    // Ensure owner-only private PII document exists (email isolated from public profile)
    const privateRef = doc(db, 'users', uid);
    try {
      const privateSnap = await getDoc(privateRef);
      const safeEmail = (firebaseUser.email || '').slice(0, PROFILE_CONSTRAINTS.EMAIL_MAX);
      if (!privateSnap.exists()) {
        await setDoc(privateRef, {
          uid,
          email: safeEmail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privatePath);
    }

    // Ensure public profile document exists
    const pubRef = doc(db, 'profiles', uid);
    try {
      const pubSnap = await getDoc(pubRef);
      if (pubSnap.exists()) {
        return normalizeProfileDoc(uid, pubSnap.data() as Record<string, unknown>);
      }

      const prefs = readLocalGuestPrefs();
      const initialName = sanitizeName(prefs.name || firebaseUser.displayName || 'Dott. Nuovo');
      const initialRole = sanitizeRole(prefs.role);
      const initialColor = sanitizeScrubColor(prefs.scrubColor);

      const newDocPayload = {
        uid,
        displayName: initialName,
        role: initialRole,
        scrubColor: initialColor,
        bio: '',
        isPublic: true,
        ...ZERO_STATS,
        unlockedBadges: ['primo_turno'] as BadgeId[],
        featuredBadges: ['primo_turno'] as BadgeId[],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(pubRef, newDocPayload);

      return {
        uid,
        displayName: initialName,
        role: initialRole,
        scrubColor: initialColor,
        bio: '',
        isPublic: true,
        ...ZERO_STATS,
        unlockedBadges: ['primo_turno'],
        featuredBadges: ['primo_turno'],
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, profilePath);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (!fbUser) {
        setProfile(null);
        setLoadingProfile(false);
        setAuthReady(true);
        return;
      }

      setLoadingProfile(true);
      try {
        const loaded = await ensureAccountDocs(fbUser);
        setProfile(loaded);
      } catch (err) {
        console.error('Errore caricamento profilo account:', err);
        setAuthError('Impossibile caricare il profilo dell’account in questo momento.');
      } finally {
        setLoadingProfile(false);
        setAuthReady(true);
      }
    });
    return () => {
      unsub();
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [ensureAccountDocs]);

  const signInWithGoogle = useCallback(async (): Promise<PublicProfileData | null> => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const isNewCheck = await getDoc(doc(db, 'profiles', cred.user.uid)).catch(() => null);
      const existed = Boolean(isNewCheck?.exists());
      const loaded = await ensureAccountDocs(cred.user);
      setProfile(loaded);
      if (!existed) {
        pushUnlockedToast(['primo_turno']);
      }
      return loaded;
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError('Il browser ha bloccato il popup di accesso. Consenti i popup per questo sito e riprova.');
      } else {
        setAuthError('Accesso con Google non riuscito. Riprova tra qualche secondo.');
      }
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, [ensureAccountDocs, pushUnlockedToast]);

  const flushStatsNow = useCallback(async (): Promise<BadgeId[]> => {
    if (flushTimerRef.current) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
    const curUser = userRef.current;
    const curProfile = profileRef.current;
    if (!curUser || !curProfile || flushingRef.current) return [];

    const d = pendingDeltaRef.current;
    const hasChanges =
      d.patientsSaved > 0 ||
      d.patientsCheckedIn > 0 ||
      d.ecgAttached > 0 ||
      d.defibShocks > 0 ||
      d.cprPerformed > 0 ||
      d.medsGiven > 0 ||
      d.totalScore > 0;
    if (!hasChanges) return [];

    // Cap single batch to match Firestore security rule limits
    const batch: ProfileStats = {
      patientsSaved: Math.min(25, d.patientsSaved),
      patientsCheckedIn: Math.min(50, d.patientsCheckedIn),
      ecgAttached: Math.min(50, d.ecgAttached),
      defibShocks: Math.min(50, d.defibShocks),
      cprPerformed: Math.min(200, d.cprPerformed),
      medsGiven: Math.min(80, d.medsGiven),
      totalScore: Math.min(10000, d.totalScore),
    };
    pendingDeltaRef.current = {
      patientsSaved: d.patientsSaved - batch.patientsSaved,
      patientsCheckedIn: d.patientsCheckedIn - batch.patientsCheckedIn,
      ecgAttached: d.ecgAttached - batch.ecgAttached,
      defibShocks: d.defibShocks - batch.defibShocks,
      cprPerformed: d.cprPerformed - batch.cprPerformed,
      medsGiven: d.medsGiven - batch.medsGiven,
      totalScore: d.totalScore - batch.totalScore,
    };

    const nextStats: ProfileStats = {
      patientsSaved: clampStat(curProfile.patientsSaved + batch.patientsSaved, PROFILE_CONSTRAINTS.MAX_STAT),
      patientsCheckedIn: clampStat(
        curProfile.patientsCheckedIn + batch.patientsCheckedIn,
        PROFILE_CONSTRAINTS.MAX_STAT
      ),
      ecgAttached: clampStat(curProfile.ecgAttached + batch.ecgAttached, PROFILE_CONSTRAINTS.MAX_STAT),
      defibShocks: clampStat(curProfile.defibShocks + batch.defibShocks, PROFILE_CONSTRAINTS.MAX_STAT),
      cprPerformed: clampStat(curProfile.cprPerformed + batch.cprPerformed, PROFILE_CONSTRAINTS.MAX_STAT),
      medsGiven: clampStat(curProfile.medsGiven + batch.medsGiven, PROFILE_CONSTRAINTS.MAX_STAT),
      totalScore: clampStat(curProfile.totalScore + batch.totalScore, PROFILE_CONSTRAINTS.MAX_SCORE),
    };

    const nextUnlocked = computeUnlockedBadges(nextStats, curProfile.unlockedBadges);
    const newlyUnlocked = nextUnlocked.filter((id) => !curProfile.unlockedBadges.includes(id));

    flushingRef.current = true;
    const path = `profiles/${curUser.uid}`;
    try {
      await updateDoc(doc(db, 'profiles', curUser.uid), {
        patientsSaved: nextStats.patientsSaved,
        patientsCheckedIn: nextStats.patientsCheckedIn,
        ecgAttached: nextStats.ecgAttached,
        defibShocks: nextStats.defibShocks,
        cprPerformed: nextStats.cprPerformed,
        medsGiven: nextStats.medsGiven,
        totalScore: nextStats.totalScore,
        unlockedBadges: nextUnlocked,
        updatedAt: serverTimestamp(),
      });

      const updated: PublicProfileData = {
        ...curProfile,
        ...nextStats,
        unlockedBadges: nextUnlocked,
      };
      profileRef.current = updated;
      setProfile(updated);

      if (newlyUnlocked.length > 0) {
        pushUnlockedToast(newlyUnlocked);
      }
      return newlyUnlocked;
    } catch (error) {
      // Restore delta so it can retry cleanly
      pendingDeltaRef.current = {
        patientsSaved: pendingDeltaRef.current.patientsSaved + batch.patientsSaved,
        patientsCheckedIn: pendingDeltaRef.current.patientsCheckedIn + batch.patientsCheckedIn,
        ecgAttached: pendingDeltaRef.current.ecgAttached + batch.ecgAttached,
        defibShocks: pendingDeltaRef.current.defibShocks + batch.defibShocks,
        cprPerformed: pendingDeltaRef.current.cprPerformed + batch.cprPerformed,
        medsGiven: pendingDeltaRef.current.medsGiven + batch.medsGiven,
        totalScore: pendingDeltaRef.current.totalScore + batch.totalScore,
      };
      try {
        handleFirestoreError(error, OperationType.UPDATE, path);
      } catch {
        // Logged structured error without crashing gameplay
      }
      return [];
    } finally {
      flushingRef.current = false;
    }
  }, [pushUnlockedToast]);

  const signOutAccount = useCallback(async () => {
    await flushStatsNow();
    await signOut(auth);
    setProfile(null);
  }, [flushStatsNow]);

  const recordStatsDelta = useCallback(
    (delta: Partial<ProfileStats>) => {
      if (!userRef.current || !profileRef.current) return;
      const d = pendingDeltaRef.current;
      if (delta.patientsSaved) d.patientsSaved += Math.max(0, Math.floor(delta.patientsSaved));
      if (delta.patientsCheckedIn) d.patientsCheckedIn += Math.max(0, Math.floor(delta.patientsCheckedIn));
      if (delta.ecgAttached) d.ecgAttached += Math.max(0, Math.floor(delta.ecgAttached));
      if (delta.defibShocks) d.defibShocks += Math.max(0, Math.floor(delta.defibShocks));
      if (delta.cprPerformed) d.cprPerformed += Math.max(0, Math.floor(delta.cprPerformed));
      if (delta.medsGiven) d.medsGiven += Math.max(0, Math.floor(delta.medsGiven));
      if (delta.totalScore) d.totalScore += Math.max(0, Math.floor(delta.totalScore));

      if (!flushTimerRef.current) {
        flushTimerRef.current = window.setTimeout(() => {
          flushTimerRef.current = null;
          void flushStatsNow();
        }, 2800);
      }
    },
    [flushStatsNow]
  );

  const updateProfilePresentation = useCallback(
    async (patch: ProfilePresentationPatch): Promise<boolean> => {
      const curUser = userRef.current;
      const curProfile = profileRef.current;
      if (!curUser || !curProfile) return false;

      const nextDisplayName =
        patch.displayName !== undefined ? sanitizeName(patch.displayName) : curProfile.displayName;
      const nextRole = patch.role !== undefined ? sanitizeRole(patch.role) : curProfile.role;
      const nextScrubColor =
        patch.scrubColor !== undefined ? sanitizeScrubColor(patch.scrubColor) : curProfile.scrubColor;
      const nextBio = patch.bio !== undefined ? sanitizeBio(patch.bio) : curProfile.bio;
      const nextIsPublic = patch.isPublic !== undefined ? Boolean(patch.isPublic) : curProfile.isPublic;
      const nextFeatured =
        patch.featuredBadges !== undefined
          ? Array.from(
              new Set(
                patch.featuredBadges.filter(
                  (id): id is BadgeId => isBadgeId(id) && curProfile.unlockedBadges.includes(id)
                )
              )
            ).slice(0, PROFILE_CONSTRAINTS.MAX_FEATURED_BADGES)
          : curProfile.featuredBadges;

      const path = `profiles/${curUser.uid}`;
      try {
        await updateDoc(doc(db, 'profiles', curUser.uid), {
          displayName: nextDisplayName,
          role: nextRole,
          scrubColor: nextScrubColor,
          bio: nextBio,
          isPublic: nextIsPublic,
          featuredBadges: nextFeatured,
          updatedAt: serverTimestamp(),
        });

        const updated: PublicProfileData = {
          ...curProfile,
          displayName: nextDisplayName,
          role: nextRole,
          scrubColor: nextScrubColor,
          bio: nextBio,
          isPublic: nextIsPublic,
          featuredBadges: nextFeatured,
        };
        profileRef.current = updated;
        setProfile(updated);

        try {
          localStorage.setItem(
            'ps_vivo_profile_v1',
            JSON.stringify({ name: nextDisplayName, role: nextRole, scrubColor: nextScrubColor })
          );
        } catch {
          // ignore
        }
        return true;
      } catch (error) {
        setAuthError('Impossibile salvare le modifiche del profilo.');
        try {
          handleFirestoreError(error, OperationType.UPDATE, path);
        } catch {
          // logged
        }
        return false;
      }
    },
    []
  );

  const fetchOtherProfile = useCallback(async (uid: string): Promise<OtherProfileResult> => {
    if (!auth.currentUser) {
      return { status: 'auth_required' };
    }
    if (!uid || !PROFILE_CONSTRAINTS.UID_PATTERN.test(uid)) {
      return { status: 'not_found' };
    }
    const path = `profiles/${uid}`;
    try {
      const snap = await getDoc(doc(db, 'profiles', uid));
      if (!snap.exists()) {
        return { status: 'not_found' };
      }
      return {
        status: 'ok',
        profile: normalizeProfileDoc(uid, snap.data() as Record<string, unknown>),
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('permission') || msg.includes('insufficient')) {
        return { status: 'private' };
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // logged
      }
      return { status: 'error', message: 'Errore nel caricamento del profilo.' };
    }
  }, []);

  const fetchPublicDirectory = useCallback(async (): Promise<PublicProfileData[]> => {
    if (!auth.currentUser) return [];
    const path = 'profiles';
    try {
      const q = query(collection(db, path), where('isPublic', '==', true), limit(25));
      const snap = await getDocs(q);
      const list: PublicProfileData[] = [];
      snap.forEach((docSnap) => {
        list.push(normalizeProfileDoc(docSnap.id, docSnap.data() as Record<string, unknown>));
      });
      list.sort((a, b) => {
        if (b.unlockedBadges.length !== a.unlockedBadges.length) {
          return b.unlockedBadges.length - a.unlockedBadges.length;
        }
        return b.totalScore - a.totalScore;
      });
      return list;
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // logged
      }
      return [];
    }
  }, []);

  const value = useMemo<AccountContextValue>(
    () => ({
      authReady,
      user,
      profile,
      loadingProfile,
      authBusy,
      authError,
      recentlyUnlocked,
      signInWithGoogle,
      signOutAccount,
      updateProfilePresentation,
      recordStatsDelta,
      flushStatsNow,
      fetchOtherProfile,
      fetchPublicDirectory,
      clearAuthError: () => setAuthError(null),
      dismissUnlockedToast: () => setRecentlyUnlocked([]),
    }),
    [
      authReady,
      user,
      profile,
      loadingProfile,
      authBusy,
      authError,
      recentlyUnlocked,
      signInWithGoogle,
      signOutAccount,
      updateProfilePresentation,
      recordStatsDelta,
      flushStatsNow,
      fetchOtherProfile,
      fetchPublicDirectory,
    ]
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) {
    throw new Error('useAccount must be used inside AccountProvider');
  }
  return ctx;
}

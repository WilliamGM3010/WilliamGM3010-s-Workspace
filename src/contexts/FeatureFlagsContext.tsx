import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_FEATURE_FLAGS, type FeatureFlags } from '../types/schema';
import { supabase } from '../lib/supabase';
import { SEED_OWNER_ID } from '../data/seed';

const FEATURE_FLAGS_STORAGE_KEY = 'os_feature_flags_v1';
const LAUNCHPAD_ALWAYS_VISIBLE_KEY = 'os_ai_launchpad_always_visible_v1';

function mergeFeatureFlags(raw: unknown): FeatureFlags {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
  const source = raw as Record<string, unknown>;
  const merged: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
  (Object.keys(DEFAULT_FEATURE_FLAGS) as Array<keyof FeatureFlags>).forEach((key) => {
    if (typeof source[key] === 'boolean') {
      merged[key] = source[key] as boolean;
    }
  });
  return merged;
}

function readFlagsFromLocalStorage(): FeatureFlags {
  try {
    const raw = window.localStorage.getItem(FEATURE_FLAGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FEATURE_FLAGS };
    return mergeFeatureFlags(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}

function writeFlagsToLocalStorage(flags: FeatureFlags): void {
  try {
    window.localStorage.setItem(FEATURE_FLAGS_STORAGE_KEY, JSON.stringify(flags));
  } catch {
    // ignore quota errors
  }
}

function readAlwaysVisibleFromLocalStorage(): boolean {
  try {
    const raw = window.localStorage.getItem(LAUNCHPAD_ALWAYS_VISIBLE_KEY);
    if (raw === null) return true;
    return raw === 'true';
  } catch {
    return true;
  }
}

async function resolveOwnerId(): Promise<string> {
  if (!supabase) return SEED_OWNER_ID;
  try {
    const { data } = await supabase.auth.getUser();
    return data?.user?.id || SEED_OWNER_ID;
  } catch {
    return SEED_OWNER_ID;
  }
}

async function loadFlagsFromSupabase(): Promise<Partial<FeatureFlags> | null> {
  if (!supabase) return null;
  try {
    const ownerId = await resolveOwnerId();
    const { data, error } = await supabase
      .from('app_settings')
      .select('feature_flags_json')
      .eq('user_id', ownerId)
      .maybeSingle();

    if (!error && data && data.feature_flags_json) {
      return data.feature_flags_json as Partial<FeatureFlags>;
    }

    const fallback = await supabase
      .from('app_settings')
      .select('feature_flags_json')
      .eq('id', ownerId)
      .maybeSingle();

    if (!fallback.error && fallback.data && fallback.data.feature_flags_json) {
      return fallback.data.feature_flags_json as Partial<FeatureFlags>;
    }
    return null;
  } catch {
    return null;
  }
}

async function saveFlagsToSupabase(flags: FeatureFlags): Promise<void> {
  if (!supabase) return;
  try {
    const ownerId = await resolveOwnerId();
    const nowIso = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert(
      {
        user_id: ownerId,
        feature_flags_json: flags,
        updated_at: nowIso,
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      await supabase.from('app_settings').upsert(
        {
          id: ownerId,
          feature_flags_json: flags,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
    }
  } catch {
    // app_settings table is optional; localStorage remains source of truth
  }
}

export interface FeatureFlagsContextValue {
  flags: FeatureFlags;
  setFlag: <K extends keyof FeatureFlags>(key: K, value: boolean) => void;
  toggleFlag: (key: keyof FeatureFlags) => void;
  resetFlags: () => void;
  aiLaunchpadAlwaysVisible: boolean;
  setAiLaunchpadAlwaysVisible: (value: boolean) => void;
}

const FeatureFlagsContext = createContext<FeatureFlagsContextValue>({
  flags: DEFAULT_FEATURE_FLAGS,
  setFlag: () => {},
  toggleFlag: () => {},
  resetFlags: () => {},
  aiLaunchpadAlwaysVisible: true,
  setAiLaunchpadAlwaysVisible: () => {},
});

export function FeatureFlagsProvider({ children }: { children: ReactNode }) {
  // === 100% React Hooks unconditionally declared at top ===
  const [flags, setFlags] = useState<FeatureFlags>(() => readFlagsFromLocalStorage());
  const [aiLaunchpadAlwaysVisible, setAlwaysVisibleState] = useState<boolean>(() =>
    readAlwaysVisibleFromLocalStorage()
  );

  // Hydrate from Supabase app_settings.feature_flags_json and auto-merge new default keys (e.g. show_ai_launchpad: true)
  useEffect(() => {
    let active = true;
    void loadFlagsFromSupabase().then((remote) => {
      if (!active || !remote) return;
      const merged = mergeFeatureFlags(remote);
      setFlags(merged);
      writeFlagsToLocalStorage(merged);
    });
    return () => {
      active = false;
    };
  }, []);

  const setFlag = useCallback(<K extends keyof FeatureFlags>(key: K, value: boolean) => {
    setFlags((prev) => {
      const next: FeatureFlags = { ...prev, [key]: value };
      writeFlagsToLocalStorage(next);
      void saveFlagsToSupabase(next);
      return next;
    });
  }, []);

  const toggleFlag = useCallback((key: keyof FeatureFlags) => {
    setFlags((prev) => {
      const next: FeatureFlags = { ...prev, [key]: !prev[key] };
      writeFlagsToLocalStorage(next);
      void saveFlagsToSupabase(next);
      return next;
    });
  }, []);

  const resetFlags = useCallback(() => {
    const fresh: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
    setFlags(fresh);
    writeFlagsToLocalStorage(fresh);
    void saveFlagsToSupabase(fresh);
  }, []);

  const setAiLaunchpadAlwaysVisible = useCallback((value: boolean) => {
    setAlwaysVisibleState(value);
    try {
      window.localStorage.setItem(LAUNCHPAD_ALWAYS_VISIBLE_KEY, String(value));
    } catch {
      // ignore
    }
  }, []);

  const contextValue = useMemo<FeatureFlagsContextValue>(
    () => ({
      flags,
      setFlag,
      toggleFlag,
      resetFlags,
      aiLaunchpadAlwaysVisible,
      setAiLaunchpadAlwaysVisible,
    }),
    [flags, setFlag, toggleFlag, resetFlags, aiLaunchpadAlwaysVisible, setAiLaunchpadAlwaysVisible]
  );

  return (
    <FeatureFlagsContext.Provider value={contextValue}>
      {children}
    </FeatureFlagsContext.Provider>
  );
}

export function useFeatureFlags(): FeatureFlagsContextValue {
  return useContext(FeatureFlagsContext);
}

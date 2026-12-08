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
import { readAppSettingsRow, writeAppSettingsPatch } from '../services/appSettings';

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

async function loadFlagsFromSupabase(): Promise<Partial<FeatureFlags> | null> {
  try {
    const row = await readAppSettingsRow();
    if (row && row.feature_flags_json && typeof row.feature_flags_json === 'object') {
      return row.feature_flags_json as Partial<FeatureFlags>;
    }
    return null;
  } catch {
    return null;
  }
}

async function saveFlagsToSupabase(flags: FeatureFlags): Promise<void> {
  try {
    await writeAppSettingsPatch({ feature_flags_json: flags });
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

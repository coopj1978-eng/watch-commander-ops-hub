import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import backend from "@/lib/backend";
import { didntLoad, type Asked } from "@/lib/loads";
import { useAuth } from "@/App";

// Which pages firefighters (FF and RO) can open — one switch per page, set by
// the admin in Admin → What firefighters see. WC and CC always see everything.
// (dashboard / resources / inspections are kept for older settings rows.)
export interface FeatureFlags {
  dashboard: boolean;
  people: boolean;
  calendar: boolean;
  tasks: boolean;
  targets: boolean;
  detachments: boolean;
  equipment: boolean;
  handover: boolean;
  policies: boolean;
  resources: boolean;
  reports: boolean;
  inspections: boolean;
  requests: boolean;
  bulletins: boolean;
  training: boolean;
  hydrants: boolean;
  references: boolean;
  contacts: boolean;
  guides: boolean;
  links: boolean;
}

const DEFAULT_FLAGS: FeatureFlags = {
  dashboard: true,
  people: true,
  calendar: true,
  tasks: true,
  targets: true,
  detachments: true,
  equipment: true,
  handover: true,
  policies: true,
  resources: true,
  reports: true,
  inspections: true,
  requests: true,
  bulletins: true,
  training: true,
  hydrants: true,
  references: true,
  contacts: true,
  guides: true,
  links: true,
};

/** A switch missing from the saved settings (added after they were saved) is off. */
const ALL_OFF = Object.fromEntries(Object.keys(DEFAULT_FLAGS).map((k) => [k, false])) as unknown as FeatureFlags;

/** The station's settings, one copy for everything that reads them. */
export const SETTINGS_KEY = ["system-settings"] as const;

// The switches as this phone last had them. They stand in until this time's are
// in, and when they don't load, so a page that isn't on yet doesn't turn up in
// a firefighter's menu because the signal dropped.
const LAST_KEY = "page-switches";
function lastKnown(): Partial<FeatureFlags> | null {
  try { return JSON.parse(localStorage.getItem(LAST_KEY) ?? "null"); } catch { return null; }
}

interface FeatureFlagContextType {
  /** What's switched on: as saved, or as last known here, or (on a new phone) everything. */
  flags: FeatureFlags;
  isLoaded: boolean;
  /** Where they come from: the switches themselves aren't shown until they're in. */
  asked: Asked | null;
}

const FeatureFlagContext = createContext<FeatureFlagContextType>({
  flags: DEFAULT_FLAGS,
  isLoaded: false,
  asked: null,
});

export function FeatureFlagProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const asked = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => backend.settings.get(),
    enabled: !!user,
    meta: { extra: true },
  });
  const saved = asked.data?.feature_flags as Partial<FeatureFlags> | undefined;
  const flags = useMemo(() => {
    const on = saved ?? lastKnown();
    return on ? { ...ALL_OFF, ...on } : DEFAULT_FLAGS;
  }, [saved]);
  useEffect(() => {
    try { if (saved) localStorage.setItem(LAST_KEY, JSON.stringify(saved)); } catch { /* private browsing: nothing kept */ }
  }, [saved]);

  return (
    <FeatureFlagContext.Provider value={{ flags, isLoaded: !!asked.data || didntLoad(asked), asked }}>
      {children}
    </FeatureFlagContext.Provider>
  );
}

export function useFeatureFlags() {
  return useContext(FeatureFlagContext);
}

/**
 * Check if a feature is visible to the current user.
 * WC, CC and the admin always see everything regardless of the switches.
 */
export function useIsFeatureEnabled(feature: keyof FeatureFlags): boolean {
  const { user } = useAuth();
  const { flags } = useFeatureFlags();

  if (user?.role === "WC" || user?.role === "CC" || user?.is_admin) {
    return true;
  }

  return flags[feature] ?? false;
}

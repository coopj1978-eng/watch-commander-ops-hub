import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/App";
import backend from "@/lib/backend";

/**
 * The firefighters on your own watch, for a crew commander's Home. Asks for the
 * whole station: the server sends 50 people unless it's told otherwise, and
 * with 57 here the end of the alphabet was missing (Dec 2026).
 */
export function useMyCrew() {
  const { user } = useAuth();
  const watch = user?.watch_unit;
  return useQuery({
    queryKey: ["my-crew", watch],
    queryFn: async () => {
      const { users } = await backend.user.list({ limit: 200 });
      return users.filter((u) => u.role === "FF" && u.watch_unit === watch && !u.left_at);
    },
    enabled: !!watch,
    staleTime: 60_000,
  });
}

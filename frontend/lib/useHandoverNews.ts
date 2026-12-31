import { useQuery } from "@tanstack/react-query";
import backend from "@/lib/backend";

/**
 * What a watch has to read: the handovers for it that nobody on it has marked
 * read, and the lines kept up for every watch. The notes themselves are only on
 * the Crewing page and a WC's or CC's Home, which both say when there's one waiting.
 */
export const useHandoverNews = (watch: string | undefined) =>
  useQuery({
    queryKey: ["handover-notes", watch ?? ""],
    queryFn: () => backend.handover.forWatch({ watch }),
    refetchInterval: 60_000,
  });

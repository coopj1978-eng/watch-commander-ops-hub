import { useQueryClient } from "@tanstack/react-query";
import { CloudOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { askAgain, didntLoad, useSaysSo, type Asked } from "@/lib/loads";
import { cn } from "@/lib/utils";

/**
 * What stands where a list, a count or a board should be when it didn't
 * arrive (Dec 2026; the rule is in lib/loads.ts). "line" is a sentence inside
 * a card, "plain" has the look of an empty card, "card" stands on its own on a
 * page. "Try again" asks for everything on the page that's missing, not only
 * this, so one press is enough.
 *
 *   {didntLoad(q) ? <DidntLoad what="The contacts" of={q} variant="card" /> : …}
 */
export function DidntLoad({ what, so, of, variant = "line", onDark = false, className }: {
  /** Starts the sentence: "The contacts". */
  what: string;
  /** Ends it, when what's missing changes how the rest should be read: "so someone here may be off". */
  so?: string;
  /** The query, or queries, that should have filled this place. */
  of: Asked | Asked[];
  variant?: "line" | "plain" | "card";
  onDark?: boolean;
  className?: string;
}) {
  useSaysSo();
  const client = useQueryClient();
  const missing = [of].flat().filter((q) => didntLoad(q));
  const word = missing.some((q) => q.isFetching) ? "Trying…" : "Try again";
  const again = () => {
    // Its own by name too: a refusal isn't asked again with the rest.
    for (const q of missing) void q.refetch();
    askAgain(client);
  };

  if (variant === "line") {
    return (
      <p className={cn("text-sm", onDark ? "text-white/70" : "text-muted-foreground", className)}>
        <span role="status">{what} didn't load{so && `, ${so}`}.</span>{" "}
        <button
          type="button"
          onClick={again}
          className={cn("tap font-medium", onDark ? "text-white underline underline-offset-2" : "text-brand hover:underline")}
        >
          {word}
        </button>
      </p>
    );
  }
  return (
    <EmptyState
      icon={CloudOff}
      variant={variant === "card" ? "framed" : "plain"}
      title={`${what} didn't load`}
      description={so ? `So ${so.replace(/^so /, "")}.` : "Check your signal, then try again."}
      action={<Button variant="outline" onClick={again}>{word}</Button>}
      className={className}
    />
  );
}

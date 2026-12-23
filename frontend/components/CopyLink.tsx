import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/**
 * A one-time link to send someone, with its Copy button: an invite, or a new
 * password. The button says it worked; if the browser won't copy, the link is
 * selected so it can be copied by hand.
 */
export function CopyLink({ link, label }: { link: string; label: string }) {
  const box = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  useEffect(() => setCopied(null), [link]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("yes");
    } catch {
      box.current?.select();
      setCopied("no");
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Input ref={box} aria-label={label} readOnly value={link} onFocus={(e) => e.target.select()} className="min-w-0 flex-1 font-mono sm:text-xs" />
        <Button type="button" onClick={copy} className="shrink-0">
          {copied === "yes" ? <Check /> : <Copy />}
          {copied === "yes" ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="text-[13px] leading-snug text-muted-foreground" role="status">
        {copied === "no"
          ? "It wouldn't copy. The link is selected, so copy it from the box."
          : "Share it privately, by WhatsApp, Teams or email. Anyone with the link can set the password."}
      </p>
    </div>
  );
}

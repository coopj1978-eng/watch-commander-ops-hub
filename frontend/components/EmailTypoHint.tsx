import { emailTypoHint } from "~backend/lib/emailCheck";

/**
 * "Did you mean …@firescotland.gov.uk?" under an email box, when the domain
 * looks like a slip (Mark Thompson was set up as "…gov.yk", Dec 2026).
 * Tapping the suggestion puts it in the box.
 */
export default function EmailTypoHint({ email, onUse }: { email: string; onUse: (email: string) => void }) {
  const hint = emailTypoHint(email);
  if (!hint) return null;
  return (
    <p role="status" className="text-xs text-warning">
      Did you mean{" "}
      <button type="button" onClick={() => onUse(hint)} className="font-semibold underline underline-offset-2">
        {hint}
      </button>
      ?
    </p>
  );
}

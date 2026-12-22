import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { backendClient } from "@/lib/backend";
import { isAPIError } from "~backend/client";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import EmailTypoHint from "@/components/EmailTypoHint";
import { FormProblem, PasswordBox, SignedOutPage } from "@/components/SignedOutPage";

const LINK = "font-semibold underline underline-offset-2";

export default function SignUp() {
  const [params] = useSearchParams();
  // An old-style invite carries the email a Watch Commander set.
  const invited = params.get("email") ?? "";
  const [name, setName] = useState("");
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  /** What's wrong, and where on the form it's said. */
  const [wrong, setWrong] = useState<{ at: "password" | "again" | "form"; why: ReactNode } | null>(null);
  const email = (invited || typed).trim().toLowerCase();
  const signInHere = `/sign-in${email ? `?email=${encodeURIComponent(email)}` : ""}`;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setWrong(null);
    if (password.length < 8) return setWrong({ at: "password", why: "It needs at least 8 characters." });
    if (password !== again) return setWrong({ at: "again", why: "The two passwords don't match." });

    setBusy(true);
    try {
      const { token } = await backendClient.localauth.signUp({ email, password, name: name.trim() });
      localStorage.setItem("auth_token", token);
      // A new account has to be switched on before it can open anything.
      const isIn = await backendClient.user.get("me").then(() => true, () => false);
      if (isIn) {
        window.location.href = "/";
        return;
      }
      localStorage.removeItem("auth_token");
      setWaiting(true);
    } catch (err) {
      const code = isAPIError(err) ? err.code : null;
      const said = err instanceof Error ? err.message : "";
      setWrong({
        at: "form",
        why: code === "already_exists" ? <>There's already an account for that email. <Link to={signInHere} className={LINK}>Sign in</Link></>
          : code === "failed_precondition" ? <>Your Watch Commander has already set you up. Use the link they sent you, or <Link to={`${signInHere}&forgot=1`} className={LINK}>ask for a new one</Link>.</>
          : said || "Your account wasn't made. Try again in a minute.",
      });
    }
    setBusy(false);
  };

  if (waiting) {
    return (
      <SignedOutPage title="Nearly there" about="Your account's made, but it isn't switched on yet.">
        <p className="text-sm">Ask your Watch Commander to send you a sign-in link. Opening it switches your account on.</p>
        <Button asChild variant="outline" className="mt-6 h-11 w-full text-base"><Link to="/sign-in">Back to sign in</Link></Button>
      </SignedOutPage>
    );
  }

  return (
    <SignedOutPage
      title={invited ? "Set up your account" : "Create an account"}
      about={invited
        ? "You've been invited to The Station Hub. Choose a password to get started."
        : "If your Watch Commander has already added you, use the link they sent you instead."}
    >
      <form onSubmit={save} className="space-y-5">
        <Field label="Full name">
          <Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required disabled={busy} autoFocus className="h-11" />
        </Field>
        {invited ? (
          <Field label="Email" group hint="Set by your Watch Commander.">
            <p className="break-words text-sm">{invited}</p>
          </Field>
        ) : (
          <div className="space-y-2">
            <Field label="Email">
              <Input type="email" autoComplete="email" placeholder="you@firescotland.gov.uk" value={typed} onChange={(e) => setTyped(e.target.value)} required disabled={busy} className="h-11" />
            </Field>
            <EmailTypoHint email={typed} onUse={setTyped} />
          </div>
        )}
        <Field label="Password" hint="At least 8 characters." error={wrong?.at === "password" && wrong.why}>
          <PasswordBox autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={busy} />
        </Field>
        <Field label="Password again" error={wrong?.at === "again" && wrong.why}>
          <PasswordBox autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required disabled={busy} />
        </Field>
        {wrong?.at === "form" && <FormProblem>{wrong.why}</FormProblem>}
        <Button type="submit" className="h-11 w-full text-base" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}{busy ? "Setting up…" : invited ? "Save and sign in" : "Create account"}
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          Already have an account? <Link to={signInHere} className="tap font-medium text-brand hover:underline">Sign in</Link>
        </p>
      </form>
    </SignedOutPage>
  );
}

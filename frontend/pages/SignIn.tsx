import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, Loader2 } from "lucide-react";
import { backendClient } from "@/lib/backend";
import { friendlyFetch, OFFLINE_MESSAGE } from "@/lib/friendlyFetch";
import { isAPIError } from "~backend/client";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormProblem, PasswordBox, SignedOutPage } from "@/components/SignedOutPage";

const EMAIL = { type: "email", autoComplete: "email", placeholder: "you@firescotland.gov.uk", required: true, className: "h-11" } as const;

/** What a refused sign-in means. `said` is the server's own words. */
function refused(status: number, said?: string) {
  if (status === 401) return "That email and password don't match. Check them both and try again.";
  if (status === 403) return "This account isn't switched on. Have a word with your Watch Commander.";
  // "Too many sign-in attempts. Please try again in 15 minutes."
  if (status === 429 && said) return said;
  return "The hub couldn't sign you in just now. Try again in a minute.";
}

export default function SignIn() {
  // /sign-in?forgot=1 is the "forgot your password?" page, so a phone's Back button leaves it.
  const [params, setParams] = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ emailed: boolean } | null>(null);
  const passwordBox = useRef<HTMLInputElement>(null);
  const forgot = params.has("forgot");

  useEffect(() => {
    setProblem(null);
    setAsked(null);
  }, [forgot]);

  // Ready to type the password again.
  useEffect(() => {
    if (problem && !forgot) passwordBox.current?.select();
  }, [problem, forgot]);

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const base = window.location.hostname === "localhost" ? "http://localhost:4000" : "";
      const res = await friendlyFetch((input, init) => fetch(input, init))(`${base}/auth/signin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const answer = await res.json().catch(() => ({}));
      if (res.ok && answer.token) {
        localStorage.setItem("auth_token", answer.token);
        window.location.href = "/"; // still busy while Home loads
        return;
      }
      setProblem(refused(res.status, answer.message));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : OFFLINE_MESSAGE);
    }
    setBusy(false);
  };

  const askForLink = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const { email_sent } = await backendClient.localauth.forgotPassword({ email });
      setAsked({ emailed: email_sent });
    } catch (err) {
      // Only what says nothing about the email. Any other trouble still says
      // "asked", so this can't be used to find out who's on the hub.
      if (err instanceof Error && err.message === OFFLINE_MESSAGE) setProblem(OFFLINE_MESSAGE);
      else if (isAPIError(err) && err.status === 429) setProblem("You've asked a few times already. Give it an hour, or have a word with your Watch Commander.");
      else setAsked({ emailed: false });
    }
    setBusy(false);
  };

  const back = (
    <Button type="button" variant="ghost" className="h-11 w-full" onClick={() => setParams({})}>
      <ChevronLeft />Back to sign in
    </Button>
  );

  if (forgot && asked) {
    return (
      <SignedOutPage title="Your Watch Commander's been asked" about="They'll send you a link to choose a new password.">
        <div className="space-y-3 text-sm">
          <p className="break-words">
            If <strong className="font-semibold">{email}</strong> is on The Station Hub, your Watch Commander has a message asking for your link. It comes by WhatsApp or text, and lasts 24 hours.
          </p>
          {asked.emailed && <p>We've emailed you a link too. Look in your inbox and spam folder: that one lasts an hour.</p>}
          <p className="text-muted-foreground">Nothing after a day or so? Have a word with them on shift.</p>
        </div>
        <Button type="button" variant="outline" className="mt-6 h-11 w-full" onClick={() => setParams({})}>Back to sign in</Button>
      </SignedOutPage>
    );
  }

  if (forgot) {
    return (
      <SignedOutPage title="Forgot your password?" about="Enter the email you sign in with. We'll ask your Watch Commander to send you a link to choose a new one.">
        <form onSubmit={askForLink} className="space-y-5">
          <Field label="Email">
            <Input {...EMAIL} value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} autoFocus={!email} />
          </Field>
          {problem && <FormProblem>{problem}</FormProblem>}
          <div className="space-y-2">
            <Button type="submit" className="h-11 w-full text-base" disabled={busy || !email.trim()}>
              {busy && <Loader2 className="animate-spin" />}{busy ? "Asking…" : "Ask for a link"}
            </Button>
            {back}
          </div>
        </form>
      </SignedOutPage>
    );
  }

  return (
    // What went wrong takes the place of the line under the title, so the button stays in view on a phone.
    <SignedOutPage title="Sign in" about={problem ? <div className="mt-3"><FormProblem>{problem}</FormProblem></div> : "Use the email your Watch Commander set up for you."} clockOnPhone>
      <form onSubmit={signIn} className="space-y-5">
        <Field label="Email">
          <Input {...EMAIL} value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} autoFocus={!email} />
        </Field>
        <Field label="Password">
          <PasswordBox ref={passwordBox} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={busy} />
        </Field>
        <div className="space-y-2">
          <Button type="submit" className="h-11 w-full text-base" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}{busy ? "Signing in…" : "Sign in"}
          </Button>
          <Button type="button" variant="ghost" className="h-11 w-full" onClick={() => setParams({ forgot: "1" })}>Forgot your password?</Button>
        </div>
      </form>
    </SignedOutPage>
  );
}

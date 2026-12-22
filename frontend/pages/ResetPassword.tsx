import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { backendClient } from "@/lib/backend";
import { isAPIError } from "~backend/client";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { FormProblem, PasswordBox, SignedOutPage } from "@/components/SignedOutPage";

/** Why a link can't be used, in words, for a reset and for an invite. */
const BAD_LINK = {
  cut: {
    title: "Part of this link is missing",
    reset: "It may have been cut short when it was sent. Open it again from the message, or ask for a new one.",
    invite: "It may have been cut short when it was sent. Open it again from the message, or ask for a new one.",
  },
  old: {
    title: "This link has run out",
    reset: "Ask for a new one, then use it the same day.",
    invite: "Invites last two weeks. Ask for a new one and you can carry on.",
  },
  used: {
    title: "This link doesn't work any more",
    reset: "It's been used already, or a newer one has taken its place.",
    invite: "If you've already chosen your password, just sign in. If you haven't, ask for a new link.",
  },
};

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  // Invite links from a WC use the same one-time code to set up a new account.
  const isInvite = params.get("invite") === "1";
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [badLink, setBadLink] = useState<keyof typeof BAD_LINK | null>(token ? null : "cut");
  /** What's wrong, and where on the form it's said. */
  const [wrong, setWrong] = useState<{ at: "password" | "again" | "form"; why: string } | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setWrong(null);
    if (password.length < 8) return setWrong({ at: "password", why: "It needs at least 8 characters." });
    if (password !== again) return setWrong({ at: "again", why: "The two passwords don't match." });

    setBusy(true);
    try {
      const res = await backendClient.localauth.resetPassword({ token, new_password: password });
      if (res.token) {
        // Straight into the app — the same two steps the sign-in page takes.
        localStorage.setItem("auth_token", res.token);
        window.location.href = "/";
        return;
      }
      setDone(true);
    } catch (err) {
      const said = err instanceof Error ? err.message : "";
      if (isAPIError(err) && err.code === "failed_precondition") setBadLink("old");
      else if (isAPIError(err) && err.code === "not_found") setBadLink("used");
      else setWrong({ at: "form", why: said || "Your password wasn't saved. Try again in a minute." });
    }
    setBusy(false);
  };

  if (done) {
    return (
      <SignedOutPage title={isInvite ? "You're all set" : "Password changed"} about="Sign in with your new password.">
        <Button asChild className="h-11 w-full text-base"><Link to="/sign-in">Sign in</Link></Button>
      </SignedOutPage>
    );
  }

  if (badLink) {
    const words = BAD_LINK[badLink];
    // Someone whose invite has been used most likely has a password already.
    const signInFirst = badLink === "used" && isInvite;
    const ask = <Button asChild variant={signInFirst ? "outline" : "default"} className="h-11 w-full text-base"><Link to="/sign-in?forgot=1">Ask for a new link</Link></Button>;
    const signIn = <Button asChild variant={signInFirst ? "default" : "outline"} className="h-11 w-full text-base"><Link to="/sign-in">Sign in</Link></Button>;
    return (
      <SignedOutPage title={words.title} about={isInvite ? words.invite : words.reset}>
        <div className="space-y-3">{signInFirst ? <>{signIn}{ask}</> : <>{ask}{signIn}</>}</div>
      </SignedOutPage>
    );
  }

  return (
    <SignedOutPage
      title={isInvite ? "Set up your account" : "Choose a new password"}
      about={isInvite
        ? "Your Watch Commander has added you to the hub. Choose a password and you're in."
        : "You'll be signed in here straight away. Any other phone or computer signed in as you will need the new one."}
    >
      <form onSubmit={save} className="space-y-5">
        <Field label={isInvite ? "Password" : "New password"} hint="At least 8 characters." error={wrong?.at === "password" && wrong.why}>
          <PasswordBox autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={busy} autoFocus />
        </Field>
        <Field label={isInvite ? "Password again" : "New password again"} error={wrong?.at === "again" && wrong.why}>
          <PasswordBox autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required disabled={busy} />
        </Field>
        {wrong?.at === "form" && <FormProblem>{wrong.why}</FormProblem>}
        <Button type="submit" className="h-11 w-full text-base" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />}{busy ? "Saving…" : "Save and sign in"}
        </Button>
      </form>
    </SignedOutPage>
  );
}

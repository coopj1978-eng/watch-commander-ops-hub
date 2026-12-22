import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Download, Loader2, Mail, RefreshCw } from "lucide-react";
import backend from "@/lib/backend";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";

// The parts of a form card: what goes in each box, who it's emailed to, and —
// once confirmed — the filled copy to download or email. The hub never sends
// the email: "Email it" hands the file to your own email app.

export interface FormCardPayload {
  document_id: number;
  title: string;
  kind: string;
  file_name: string;
  values: { box: string; label: string; type: string; shown: string }[];
  email: { to: string[]; cc: string[]; subject: string; message: string };
}

export const FORM_FILE_KEY = "assistant-form-file";
const SHORT_LIST = 10;

const errText = (e: unknown) => (e instanceof Error ? e.message : "It didn't work.").replace(/^.*?:\s(?=[A-Z])/, "");

/** Phones and tablets: share the file to an email app. */
const touchScreen = () =>
  typeof window !== "undefined" &&
  (!!window.matchMedia?.("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));

function toFile(f: { file_name: string; mime_type: string; data: string }): File {
  const bin = atob(f.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], f.file_name, { type: f.mime_type });
}

function saveFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function mailtoLink(email: FormCardPayload["email"]): string {
  const q = [
    email.cc.length ? `cc=${email.cc.join(",")}` : "",
    `subject=${encodeURIComponent(email.subject)}`,
    `body=${encodeURIComponent(email.message)}`,
  ].filter(Boolean).join("&");
  return `mailto:${email.to.join(",")}?${q}`;
}

function openLink(href: string) {
  const a = document.createElement("a");
  a.href = href;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Each box and what goes in it, then the file name and email. */
export function FormDetails({ payload, folded }: { payload: FormCardPayload; folded: boolean }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(!folded);
  // Folds away once confirmed, so Email it / Download sit under the summary.
  useEffect(() => { setOpen(!folded); }, [folded]);
  const [all, setAll] = useState(false);
  const values = payload.values ?? [];
  const long = values.length > SHORT_LIST + 2;
  const rows = all || !long ? values : values.slice(0, SHORT_LIST);
  const { to = [], cc = [], subject = "" } = payload.email ?? {};

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(to.join(", "));
      toast({ title: "Address copied" });
    } catch {
      toast({ title: "Couldn't copy it", description: to.join(", "), variant: "destructive" });
    }
  };

  if (!open) {
    return (
      <button type="button" className="tap mt-1 text-xs text-brand hover:underline" onClick={() => setOpen(true)}>
        Show what's in it ({values.length} box{values.length === 1 ? "" : "es"})
      </button>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <dl className="divide-y divide-border/50 rounded-lg border border-border/60 bg-muted/30 text-xs" aria-label="What goes in each box">
        {rows.map((v) => (
          <div key={v.box} className="flex flex-col gap-0.5 px-2.5 py-1.5 sm:flex-row sm:gap-3">
            <dt className="break-words text-muted-foreground sm:w-2/5 sm:shrink-0">{v.label}</dt>
            <dd className="min-w-0 whitespace-pre-wrap break-words font-medium text-foreground">{v.shown || <span className="font-normal italic text-muted-foreground">left empty</span>}</dd>
          </div>
        ))}
      </dl>
      {long && (
        <button type="button" className="tap text-xs text-brand hover:underline" onClick={() => setAll((a) => !a)}>
          {all ? "Show fewer" : `Show all ${values.length} boxes`}
        </button>
      )}
      <div className="space-y-0.5 text-xs">
        <p className="break-words"><span className="text-muted-foreground">Saved as </span><span className="font-medium">{payload.file_name}</span></p>
        {to.length ? (
          <p className="flex flex-wrap items-center gap-x-1.5 break-words">
            <span className="text-muted-foreground">Email to</span>
            <span className="font-medium">{to.join(", ")}</span>
            {cc.length > 0 && <><span className="text-muted-foreground">· CC</span><span className="font-medium">{cc.join(", ")}</span></>}
            <button type="button" className="tap inline-flex items-center gap-0.5 text-brand hover:underline" onClick={copyAddress} aria-label="Copy the email address">
              <Copy className="h-3 w-3" />Copy
            </button>
          </p>
        ) : (
          <p className="text-muted-foreground">No email address yet — tell the assistant who it goes to, or add it in your email app.</p>
        )}
        {subject && <p className="break-words"><span className="text-muted-foreground">Subject </span>{subject}</p>}
      </div>
      {folded && (
        <button type="button" className="tap text-xs text-brand hover:underline" onClick={() => setOpen(false)}>Hide</button>
      )}
    </div>
  );
}

/** Download / Email it, once the card's been confirmed. */
export function FormFileActions({ id, payload }: { id: number; payload: FormCardPayload }) {
  const { toast } = useToast();
  const email = payload.email ?? { to: [], cc: [], subject: payload.title, message: "" };
  // Fetched up front: a phone only opens the share sheet straight from a tap,
  // with no waiting in between.
  const file = useQuery({
    queryKey: [FORM_FILE_KEY, id],
    queryFn: async () => toFile(await backend.assistant.getFilledForm(id)),
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: 1,
  });
  const phone = touchScreen();

  const download = () => {
    if (!file.data) return;
    saveFile(file.data);
    toast({ title: "Downloaded", description: file.data.name });
  };

  const emailOnComputer = (f: File) => {
    saveFile(f);
    openLink(mailtoLink(email));
    toast({
      variant: "info",
      title: "Attach the form to the email",
      description: `${f.name} is in your Downloads. Your email app opens with the ${email.to.length ? "address and " : ""}subject filled in.`,
    });
  };

  const emailIt = () => {
    const f = file.data;
    if (!f) return;
    let canShare = false;
    try { canShare = phone && !!navigator.canShare?.({ files: [f] }); } catch { canShare = false; }
    if (!canShare) return emailOnComputer(f);
    // The share sheet can't fill in "To", so the address goes on the clipboard.
    if (email.to.length) navigator.clipboard?.writeText(email.to.join(", ")).catch(() => undefined);
    navigator.share({ files: [f], title: email.subject, text: email.message }).catch((e: unknown) => {
      if (e instanceof Error && e.name === "AbortError") return;
      emailOnComputer(f);
    });
  };

  if (file.isError) {
    return (
      <div className="mt-2 space-y-1.5 pl-6">
        <p role="alert" className="text-xs text-destructive">Couldn't make the file: {errText(file.error)}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => file.refetch()} disabled={file.isFetching}>
          <RefreshCw className="mr-1.5 h-4 w-4" />Try again
        </Button>
      </div>
    );
  }
  return (
    <div className="mt-2.5 space-y-1.5 pl-6">
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={!file.data} onClick={emailIt}>
          {file.isLoading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Mail className="mr-1.5 h-4 w-4" />}Email it
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!file.data} onClick={download}>
          <Download className="mr-1.5 h-4 w-4" />Download
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {phone
          ? `Opens your email app with the form attached${email.to.length ? ` — ${email.to.join(", ")} is copied so you can paste it into To` : ""}${email.cc.length ? `, and CC ${email.cc.join(", ")}` : ""}.`
          : "Downloads the form and opens a new email in your email app — attach the form from Downloads."}
        {" "}It's sent from your own email, not the hub.
      </p>
    </div>
  );
}

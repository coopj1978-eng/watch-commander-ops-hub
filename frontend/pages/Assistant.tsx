import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, BookOpen, History, ImagePlus, Loader2, MessageSquareText, Plus, RotateCcw, Search, Send, Trash2, X,
} from "lucide-react";
import backend from "@/lib/backend";
import type { assistant } from "@/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { parseReply, sourceTarget, sourceTitle, type ReplyBlock, type ReplyInline } from "@/lib/assistantText";
import { ProposalCard } from "@/components/assistant/ProposalCard";
import { KnowledgeDialog } from "@/components/assistant/KnowledgeDialog";

// ──────────────────────────────────────────────────────────────────────────────
// Station Assistant (John, Dec 2026) — a chat for WCs and CCs, like asking
// Claude with the SOPs open: "the process for a person returning to work",
// a screenshot to put in the calendar or book as H4H / flexi / training, a
// long email made short and saved, or a report from the hub ("what BA sets we
// have and what's missing on the J4, when it went missing and what watch was
// on"). Answers say which SOP and page they came from. Anything it would add
// comes up as a card and is only added when you press Confirm. It also fills
// in Word and Excel forms from Documents, ready to email from your own email.
// The route in App.tsx turns anyone else away; the server checks too.
// ──────────────────────────────────────────────────────────────────────────────

const CHATS_KEY = ["assistant-chats"];
const MAX_IMAGES = 4;
const MAX_SIDE = 2000;

const SUGGESTIONS = [
  "What's the process when someone returns to work after sickness?",
  "What BA sets do we have, and what's missing on the J4 — when did it go missing and which watch was on?",
  "Make this email short and save it to the knowledge base:",
  "Put this in my calendar with a reminder the day before (add a screenshot)",
  "Fill in the overtime claim form for my shift last Saturday, ready to email",
];

interface Pending { name: string; media_type: string; data: string; preview: string }

/** A screenshot as base64, made smaller if it's big (long side 2000px). */
async function readImage(file: File): Promise<Pending> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file isn't an image the browser can open."));
      i.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const keep = scale === 1 && file.size < 1_500_000 && ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type);
    let dataUrl: string;
    if (keep) {
      dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error("Couldn't read the image."));
        r.readAsDataURL(file);
      });
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext("2d")!;
      // web-design-ok: a white backing for pasted screenshots drawn on a canvas
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      dataUrl = canvas.toDataURL("image/jpeg", 0.88);
    }
    const [head, data] = dataUrl.split(",", 2);
    const media_type = /data:([^;]+);/.exec(head)?.[1] ?? "image/jpeg";
    return { name: file.name || "Screenshot", media_type, data, preview: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const ago = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

// ── A reply, drawn from its blocks ───────────────────────────────────────────

function Inlines({ parts, onCite }: { parts: ReplyInline[]; onCite: (n: number) => void }) {
  return (
    <>
      {parts.map((p, i) => {
        if (p.kind === "bold") return <strong key={i} className="font-semibold">{p.text}</strong>;
        if (p.kind === "link") return <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">{p.text}</a>;
        if (p.kind === "cite") {
          return (
            <button /* web-design-ok: a source number inside a sentence (WCAG 2.5.8 inline exception) */
              key={i} type="button" onClick={() => onCite(p.n)}
              className="mx-0.5 inline-flex h-4 min-w-4 -translate-y-1 items-center justify-center rounded bg-brand/15 px-1 align-baseline text-[10px] font-semibold text-brand hover:bg-brand/25"
              aria-label={`Source ${p.n}`}
            >
              {p.n}
            </button>
          );
        }
        return <span key={i}>{p.text}</span>;
      })}
    </>
  );
}

function Reply({ blocks, onCite }: { blocks: ReplyBlock[]; onCite: (n: number) => void }) {
  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-foreground">
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "heading":
            return <p key={i} className="pt-1 font-semibold"><Inlines parts={b.text} onCite={onCite} /></p>;
          case "steps":
            return (
              <ol key={i} start={b.start} className="list-decimal space-y-1 pl-5 marker:text-muted-foreground">
                {b.items.map((it, j) => <li key={j}><Inlines parts={it} onCite={onCite} /></li>)}
              </ol>
            );
          case "bullets":
            return (
              <ul key={i} className="list-disc space-y-1 pl-5 marker:text-muted-foreground">
                {b.items.map((it, j) => <li key={j}><Inlines parts={it} onCite={onCite} /></li>)}
              </ul>
            );
          case "quote":
            return (
              <blockquote key={i} className="border-l-2 border-brand/40 pl-3 text-muted-foreground">
                {b.lines.map((l, j) => <p key={j}><Inlines parts={l} onCite={onCite} /></p>)}
              </blockquote>
            );
          case "table":
            return (
              <div key={i} className="-mx-1 overflow-x-auto">
                <table className="w-full min-w-max border-collapse text-xs">
                  <thead>
                    <tr>{b.head.map((c, j) => <th key={j} className="border-b border-border px-2 py-1.5 text-left font-semibold"><Inlines parts={c} onCite={onCite} /></th>)}</tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j} className="align-top">
                        {r.map((c, k) => <td key={k} className="border-b border-border/50 px-2 py-1.5"><Inlines parts={c} onCite={onCite} /></td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return (
              <p key={i}>
                {b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}<Inlines parts={l} onCite={onCite} /></span>)}
              </p>
            );
        }
      })}
    </div>
  );
}

function AssistantMessage({ item, onChanged, onOpenNote }: { item: assistant.ChatItem; onChanged: () => void; onOpenNote: (id: number) => void }) {
  const { toast } = useToast();
  const [lit, setLit] = useState<number | null>(null);
  const [showActivity, setShowActivity] = useState(false);
  const blocks = useMemo(() => parseReply(item.text), [item.text]);
  const sources = item.sources ?? [];

  const open = async (s: assistant.SourceView) => {
    const t = sourceTarget(s.source);
    if (!t) return;
    if ("note" in t) { onOpenNote(t.note); return; }
    // Open the window first (phones block a window opened after a wait), then point it at the PDF.
    const win = window.open("", "_blank");
    try {
      const { download_url } = await backend.policy.getDownloadUrl(t.document);
      const url = `${download_url}${t.page ? `#page=${t.page}` : ""}`;
      if (win) win.location.href = url; else window.location.href = url;
    } catch {
      win?.close();
      toast({ title: "Couldn't open the document", description: "It may have been removed from Documents.", variant: "destructive" });
    }
  };
  const cite = (n: number) => {
    setLit(n);
    document.getElementById(`src-${item.text.length}-${n}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  return (
    <div className="space-y-2.5">
      {item.activity?.length ? (
        <button type="button" onClick={() => setShowActivity((v) => !v)} className="tap flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground" aria-expanded={showActivity}>
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          {showActivity ? "Hide what it checked" : `Checked ${item.activity.length} thing${item.activity.length === 1 ? "" : "s"}`}
        </button>
      ) : null}
      {showActivity && (
        <ul className="space-y-0.5 border-l-2 border-border pl-3 text-xs text-muted-foreground">
          {item.activity!.map((a, i) => <li key={i}>{a}</li>)}
        </ul>
      )}
      {item.text && <Reply blocks={blocks} onCite={cite} />}
      {item.proposals?.length ? (
        <div className="space-y-2">
          {item.proposals.map((p) => <ProposalCard key={p.id} proposal={p} onChanged={onChanged} />)}
        </div>
      ) : null}
      {sources.length > 0 && (
        <div className="rounded-xl border border-border/70 bg-muted/30 p-2.5">
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Sources</p>
          <ol className="space-y-1">
            {sources.map((s) => (
              <li key={s.n} id={`src-${item.text.length}-${s.n}`}>
                <button
                  type="button" onClick={() => open(s)} title={s.quote}
                  className={cn("tap flex w-full items-start gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-muted", lit === s.n && "bg-brand/10")}
                >
                  <span className="mt-px inline-flex h-4 min-w-4 items-center justify-center rounded bg-brand/15 px-1 text-[10px] font-semibold text-brand">{s.n}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium text-foreground">{sourceTitle(s.title)}</span>
                    {lit === s.n && s.quote && <span className="mt-0.5 block text-muted-foreground">“{s.quote}”</span>}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      {item.backup_model && (
        <p className="text-[11px] text-muted-foreground">Answered by Claude's backup model — the main one declined this request.</p>
      )}
    </div>
  );
}

// ── The page ─────────────────────────────────────────────────────────────────

export default function AssistantPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const chatId = Number(params.get("chat")) || null;
  const [text, setText] = useState("");
  const [images, setImages] = useState<Pending[]>([]);
  const [sentPreview, setSentPreview] = useState<{ text: string; images: string[] } | null>(null);
  const [chatsOpen, setChatsOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [focusNote, setFocusNote] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  const status = useQuery({ queryKey: ["assistant-status"], queryFn: () => backend.assistant.status(), staleTime: 5 * 60_000 });
  const chats = useQuery({ queryKey: CHATS_KEY, queryFn: async () => (await backend.assistant.listChats()).chats });
  const chat = useQuery({
    queryKey: ["assistant-chat", chatId],
    queryFn: () => backend.assistant.getChat(chatId!),
    enabled: !!chatId,
    refetchInterval: (q) => (q.state.data?.chat.status === "working" ? 2000 : false),
  });
  const working = chat.data?.chat.status === "working";

  // When a reply lands, refresh the list of chats and drop the local copy of what was sent.
  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !working) qc.invalidateQueries({ queryKey: CHATS_KEY });
    wasWorking.current = working;
  }, [working, qc]);
  const items = chat.data?.items ?? [];
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [items.length, working, sentPreview]);

  const send = useMutation({
    mutationFn: (body: { text: string; images: Pending[] }) =>
      backend.assistant.send({ chat_id: chatId ?? undefined, text: body.text, images: body.images.map(({ media_type, data }) => ({ media_type, data })) }),
    onMutate: (body) => setSentPreview({ text: body.text, images: body.images.map((i) => i.preview) }),
    onSuccess: (view) => {
      qc.setQueryData(["assistant-chat", view.chat.id], view);
      if (view.chat.id !== chatId) setParams({ chat: String(view.chat.id) });
      setText("");
      setImages([]);
      setSentPreview(null);
      qc.invalidateQueries({ queryKey: CHATS_KEY });
    },
    onError: (e: Error) => {
      setSentPreview(null);
      toast({ title: "Couldn't send that", description: e.message, variant: "destructive" });
    },
  });
  const retry = useMutation({
    mutationFn: () => backend.assistant.retry(chatId!),
    onSuccess: (view) => qc.setQueryData(["assistant-chat", view.chat.id], view),
    onError: (e: Error) => toast({ title: "Couldn't try again", description: e.message, variant: "destructive" }),
  });
  const removeChat = useMutation({
    mutationFn: (id: number) => backend.assistant.deleteChat(id),
    onSuccess: (_r, id) => {
      qc.invalidateQueries({ queryKey: CHATS_KEY });
      if (id === chatId) setParams({});
    },
  });

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!list.length) {
      toast({ title: "Only images for now", description: "Add a screenshot, or paste an email's text into the box." });
      return;
    }
    const room = MAX_IMAGES - images.length;
    if (list.length > room) toast({ title: `Up to ${MAX_IMAGES} screenshots at a time` });
    try {
      const read = await Promise.all(list.slice(0, Math.max(0, room)).map(readImage));
      setImages((cur) => [...cur, ...read].slice(0, MAX_IMAGES));
    } catch (e) {
      toast({ title: "Couldn't add that image", description: (e as Error).message, variant: "destructive" });
    }
  };

  const canSend = !send.isPending && !working && (text.trim().length > 0 || images.length > 0) && status.data?.switched_on !== false;
  const submit = () => { if (canSend) send.mutate({ text: text.trim(), images }); };
  const newChat = () => { setParams({}); setText(""); setImages([]); setTimeout(() => boxRef.current?.focus(), 0); };
  const refreshChat = () => qc.invalidateQueries({ queryKey: ["assistant-chat", chatId] });
  const openNote = (id: number) => { setFocusNote(id); setKnowledgeOpen(true); };

  const empty = !chatId && !sentPreview;

  let body: ReactNode;
  if (empty) {
    body = (
      <div className="mx-auto max-w-xl space-y-4 py-6 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand/10 text-brand"><MessageSquareText className="h-6 w-6" /></span>
        <div>
          <h2 className="text-lg font-semibold">Ask about SOPs, send a screenshot or an email, fill in a form, or ask for a report</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Answers say which SOP and page they're from. Anything to add — calendar entries, H4H, flexi, training, notes, filled-in forms — comes up as a card, and nothing's done until you press Confirm.
          </p>
        </div>
        <div className="grid gap-2 text-left sm:grid-cols-2">
          {SUGGESTIONS.map((s, i) => (
            <button
              key={s} type="button"
              onClick={() => { setText(s.endsWith(":") ? `${s}\n\n` : s); boxRef.current?.focus(); }}
              className={cn(
                "tap rounded-xl border border-border/70 bg-card px-3 py-2.5 text-sm text-foreground hover:border-brand/50 hover:bg-muted/40",
                i === SUGGESTIONS.length - 1 && SUGGESTIONS.length % 2 === 1 && "sm:col-span-2",
              )}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
    );
  } else {
    body = (
      <div className="space-y-5 pb-2">
        {chat.isLoading && chatId && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading the chat…</p>}
        {chat.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">Couldn't load that chat. It may have been removed.</p>}
        {items.map((it, i) =>
          it.role === "user" ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-brand-foreground">
                {it.images ? <p className="mb-1 text-xs opacity-80">📎 {it.images} screenshot{it.images === 1 ? "" : "s"}</p> : null}
                {it.text && <p className="whitespace-pre-wrap break-words">{it.text}</p>}
              </div>
            </div>
          ) : (
            <div key={i} className="max-w-full sm:pr-8">
              <AssistantMessage item={it} onChanged={refreshChat} onOpenNote={openNote} />
            </div>
          ),
        )}
        {sentPreview && (
          <div className="flex justify-end">
            <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand/80 px-3.5 py-2 text-sm text-brand-foreground">
              {sentPreview.images.length > 0 && (
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                  {sentPreview.images.map((src, i) => <img key={i} src={src} alt="" className="h-16 w-16 rounded-lg object-cover" />)}
                </div>
              )}
              {sentPreview.text && <p className="whitespace-pre-wrap break-words">{sentPreview.text}</p>}
            </div>
          </div>
        )}
        {(working || send.isPending) && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {send.isPending ? "Sending…" : "Thinking — checking the SOPs and the hub…"}
          </p>
        )}
        {chat.data?.chat.status === "failed" && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-300/70 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1">{chat.data.chat.error || "The assistant couldn't answer. Try again."}</span>
            <Button size="sm" variant="outline" disabled={retry.isPending} onClick={() => retry.mutate()}>
              <RotateCcw className="mr-1.5 h-4 w-4" />Try again
            </Button>
          </div>
        )}
        {chat.data?.chat.status === "idle" && chat.data.chat.error && (
          <p className="rounded-xl bg-muted/50 px-3 py-2 text-xs text-muted-foreground">{chat.data.chat.error}</p>
        )}
        {/* Scrolled to after each message; the margin keeps it clear of the message box (and the phone's bottom bar). */}
        <div ref={endRef} className="scroll-mb-44 md:scroll-mb-28" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-3 text-3xl font-bold text-foreground">
            <MessageSquareText className="h-7 w-7 shrink-0 text-brand" aria-hidden="true" />
            Assistant
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">For WCs and CCs. Answers from the SOPs and the hub's own records.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setKnowledgeOpen(true)}><BookOpen className="mr-1.5 h-4 w-4" />Knowledge</Button>
          <Button variant="outline" size="sm" onClick={() => setChatsOpen(true)}><History className="mr-1.5 h-4 w-4" />Chats</Button>
          <Button size="sm" onClick={newChat} disabled={empty}><Plus className="mr-1.5 h-4 w-4" />New chat</Button>
        </div>
      </div>

      {status.data?.switched_on === false && (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
          <p className="font-medium">Not switched on yet</p>
          <p className="mt-0.5 text-xs">An Anthropic API key needs adding in Encore Cloud as the secret <code className="font-mono">AnthropicApiKey</code>. Until then you can still upload SOPs and get them read.</p>
        </div>
      )}

      <div className="min-h-[40vh]">{body}</div>

      <form
        className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 rounded-2xl border border-border/80 bg-background/95 p-2 shadow-lg backdrop-blur md:bottom-3"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files); }}
      >
        {images.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-2 px-1">
            {images.map((img, i) => (
              <div key={i} className="relative">
                <img src={img.preview} alt={img.name} className="h-16 w-16 rounded-lg border border-border object-cover" />
                <button
                  type="button" onClick={() => setImages((cur) => cur.filter((_, j) => j !== i))}
                  className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-foreground text-background before:absolute before:-inset-2.5 before:content-['']"
                  aria-label={`Remove ${img.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <input
            ref={fileRef} type="file" accept="image/*" multiple className="hidden"
            onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }}
          />
          <Button type="button" variant="ghost" size="icon" className="shrink-0" onClick={() => fileRef.current?.click()} disabled={images.length >= MAX_IMAGES} aria-label="Add a screenshot">
            <ImagePlus className="h-5 w-5" />
          </Button>
          <Textarea
            ref={boxRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            // web-design-ok: only a pasted IMAGE is taken over (attached); text pastes normally
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files ?? []).filter((f) => f.type.startsWith("image/"));
              if (files.length) { e.preventDefault(); addFiles(files); }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            maxLength={30000}
            placeholder={working ? "Wait for the reply…" : "Ask a question, paste an email, or add a screenshot"}
            aria-label="Message"
            className="max-h-48 min-h-10 flex-1 resize-none border-0 bg-transparent px-2 py-2 text-base shadow-none focus-visible:ring-0 sm:text-sm"
          />
          <Button type="submit" size="icon" className="shrink-0" disabled={!canSend} aria-label="Send">
            {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </form>

      <Dialog open={chatsOpen} onOpenChange={setChatsOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Your chats</DialogTitle>
            <DialogDescription>Only you see these. They're kept for 90 days.</DialogDescription>
          </DialogHeader>
          {(chats.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No chats yet.</p>
          ) : (
            <ul className="-mx-2 max-h-[60vh] divide-y divide-border/60 overflow-y-auto">
              {(chats.data ?? []).map((c) => (
                <li key={c.id} className="flex items-center gap-2 px-2">
                  <button
                    type="button"
                    className={cn("min-w-0 flex-1 py-2.5 text-left", c.id === chatId && "font-semibold")}
                    onClick={() => { setParams({ chat: String(c.id) }); setChatsOpen(false); }}
                  >
                    <span className="block truncate text-sm">{c.title}</span>
                    <span className="block text-xs text-muted-foreground">{ago(c.updated_at)}{c.status === "working" ? " · replying…" : c.status === "failed" ? " · didn't finish" : ""}</span>
                  </button>
                  <Button
                    size="icon" variant="ghost" className="shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Delete the chat ${c.title}`}
                    onClick={() => { if (confirm("Delete this chat?")) removeChat.mutate(c.id); }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <KnowledgeDialog open={knowledgeOpen} onOpenChange={(o) => { setKnowledgeOpen(o); if (!o) setFocusNote(null); }} focusNote={focusNote} />
    </div>
  );
}

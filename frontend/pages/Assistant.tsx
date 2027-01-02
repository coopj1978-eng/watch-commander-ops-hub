import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, FileSpreadsheet, FileText, History, Loader2, MessageSquareText, Paperclip, Plus, RotateCcw, Search, Send, Trash2, X,
} from "lucide-react";
import backend from "@/lib/backend";
import type { assistant } from "@/client";
import { DidntLoad } from "@/components/DidntLoad";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/App";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { didntLoad, useRefusal } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { parseReply, sourceTarget, sourceTitle, type ReplyBlock, type ReplyInline } from "@/lib/assistantText";
import { ProposalCard } from "@/components/assistant/ProposalCard";
import { SaveShortcut, ShortcutButtons, ShortcutDialog, type ShortcutDraft } from "@/components/assistant/Shortcuts";
import { NoteDialog } from "@/components/library/SavedNote";
import { isPictureFile, loadImageFile } from "@/lib/loadImage";
import {
  DOCUMENT_ACCEPT, MAX_DOCS, MAX_SEND_CHARS, documentKind, documentProblem, fileSizeLabel, readAsBase64,
} from "@/lib/assistantFiles";
import { DOC_CATEGORIES } from "@/lib/docCategories";
import { glide } from "@/lib/glide";
import { refreshLibrary } from "@/lib/useLibrary";
import { toBox } from "@/lib/useShortcuts";

// ──────────────────────────────────────────────────────────────────────────────
// Station Assistant (John, Dec 2026) — a chat for WCs and CCs, like asking
// Claude with the SOPs open: "the process for a person returning to work",
// a screenshot to put in the calendar or book as H4H / TOIL / flexi / training, a
// paper TOIL sheet to make someone's record match, a long email made short and
// saved, or a report from the hub ("what BA sets we have and what's missing on
// the J4, when it went missing and what watch was on"). Answers say which SOP
// and page they came from. Anything it would add or change comes up as a card
// and is only done when you press Confirm. It also fills in Word and Excel
// forms from Documents, ready to email from your own email.
// A PDF, Word or Excel file can be added to a message too: it's read for the
// chat and (ticked, for a WC) kept in Documents for everyone. Library →
// Documents is where all it answers from is kept, your own saved notes included.
// A chat is only its own person's; a useful question can be saved in general
// terms as a shortcut for the others (components/assistant/Shortcuts.tsx).
// The route in App.tsx turns anyone else away; the server checks too.
// ──────────────────────────────────────────────────────────────────────────────

const CHATS_KEY = ["assistant-chats"];
const MAX_IMAGES = 4;
const MAX_SIDE = 2000;

interface Pending { name: string; media_type: string; data: string; preview: string }
/** A PDF, Word or Excel file waiting to be sent. */
interface PendingDoc { name: string; size: number; data: string; save: boolean; category: string }

// What's typed or attached and not sent yet, and the chat it's for. It stays
// while you look something up on another page and come back, and goes when the
// hub is closed.
interface Unsent { who?: string; chat: number | null; text: string; images: Pending[]; docs: PendingDoc[] }
const NOTHING: Unsent = { chat: null, text: "", images: [], docs: [] };
let unsent = NOTHING;

/** A red icon for a PDF, blue for Word, green for Excel. */
function FileKindIcon({ name, className }: { name: string; className?: string }) {
  if (/\.(xlsx|xlsm|xls)$/i.test(name)) return <FileSpreadsheet className={cn("h-4 w-4 shrink-0 text-success", className)} aria-hidden="true" />;
  return <FileText className={cn("h-4 w-4 shrink-0", /\.(docx|docm|doc)$/i.test(name) ? "text-info" : "text-destructive", className)} aria-hidden="true" />;
}

/** A file in a sent message; one kept in Documents opens from there. */
function SentFile({ file }: { file: assistant.AttachedFileView }) {
  const { toast } = useToast();
  const open = async () => {
    if (!file.document) return;
    // Open the window first (phones block a window opened after a wait), then point it at the file.
    const win = window.open("", "_blank");
    try {
      const { download_url } = await backend.policy.getDownloadUrl(file.document);
      if (win) win.location.href = download_url; else window.location.href = download_url;
    } catch {
      win?.close();
      toast({ title: "Couldn't open the file", description: "It may have been removed from Documents.", variant: "destructive" });
    }
  };
  const inner = (
    <>
      <FileKindIcon name={file.name} className="text-current" />
      <span className="min-w-0 truncate">{file.name}</span>
      <span className="shrink-0 opacity-80">{file.document ? "· in Documents" : "· this chat only"}</span>
    </>
  );
  return file.document ? (
    <button type="button" onClick={open} className="tap flex max-w-full items-center gap-1.5 rounded-lg bg-white/15 px-2 py-1 text-left text-xs underline-offset-2 hover:underline">
      {inner}
    </button>
  ) : (
    <span className="flex max-w-full items-center gap-1.5 rounded-lg bg-white/15 px-2 py-1 text-xs">{inner}</span>
  );
}

/** A screenshot as base64, made smaller if it's big (long side 2000px). */
async function readImage(file: File): Promise<Pending> {
  const { img, dataUrl: original } = await loadImageFile(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const keep = scale === 1 && file.size < 1_500_000 && ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type);
  let dataUrl = original;
  if (!keep) {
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
    // A file only in the chat has nowhere to open: show the quote instead.
    if (!t) { setLit(s.n); return; }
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
    document.getElementById(`src-${item.text.length}-${n}`)?.scrollIntoView({ block: "nearest", behavior: glide() });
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
        <p className="text-[11px] text-muted-foreground">Answered by Claude's backup model, because the main one declined this request.</p>
      )}
    </div>
  );
}

// ── The page ─────────────────────────────────────────────────────────────────

export default function AssistantPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const chatId = Number(params.get("chat")) || null;
  const { user } = useAuth();
  const [left] = useState(() => (unsent.who === user?.id ? unsent : NOTHING));
  useEffect(() => {
    if (left.chat && !chatId) setParams({ chat: String(left.chat) }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on coming back
  }, []);
  const [text, setText] = useState(left.text);
  // Saving into Documents is for WCs, as on the Documents page (the server checks too).
  const canSaveDocs = user?.role === "WC";
  const [images, setImages] = useState(left.images);
  const [docs, setDocs] = useState(left.docs);
  const [sentPreview, setSentPreview] = useState<{ text: string; images: string[]; files: string[] } | null>(null);
  const [chatsOpen, setChatsOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState<number | null>(null);
  const [shortcut, setShortcut] = useState<ShortcutDraft | null>(null);
  // Questions saved as shortcuts on this visit. Put another way they'd still be offered: the hub keeps no link to where a shortcut came from.
  const [saved, setSaved] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // Nothing on the page is missing without these two: the chats are behind their button, which says so itself.
  const status = useQuery({ queryKey: ["assistant-status"], queryFn: () => backend.assistant.status(), staleTime: 5 * 60_000, meta: { extra: true } });
  const chats = useQuery({ queryKey: CHATS_KEY, queryFn: async () => (await backend.assistant.listChats()).chats, meta: { extra: true } });
  const chat = useQuery({
    queryKey: ["assistant-chat", chatId],
    queryFn: () => backend.assistant.getChat(chatId!),
    enabled: !!chatId,
    refetchInterval: (q) => (q.state.data?.chat.status === "working" ? 2000 : false),
  });
  const working = chat.data?.chat.status === "working";
  const noChat = useRefusal(chat);

  // When a reply lands, refresh the list of chats and drop the local copy of what was sent.
  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !working) qc.invalidateQueries({ queryKey: CHATS_KEY });
    wasWorking.current = working;
  }, [working, qc]);
  const items = chat.data?.items ?? [];
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [items.length, working, sentPreview]);

  const send = useMutation({
    mutationFn: (body: { text: string; images: Pending[]; docs: PendingDoc[] }) =>
      backend.assistant.send({
        chat_id: chatId ?? undefined,
        text: body.text,
        images: body.images.map(({ media_type, data }) => ({ media_type, data })),
        ...(body.docs.length ? {
          files: body.docs.map((d) => ({ name: d.name, data: d.data, save: canSaveDocs && d.save, ...(d.save && d.category ? { category: d.category } : {}) })),
        } : {}),
      }),
    onMutate: (body) => {
      setSentPreview({ text: body.text, images: body.images.map((i) => i.preview), files: body.docs.map((d) => d.name) });
      return { from: window.location.href };
    },
    onSuccess: (view, sent, { from }) => {
      qc.setQueryData(["assistant-chat", view.chat.id], view);
      if (sent.docs.some((d) => d.save)) refreshLibrary(qc);
      // Unless they've gone to another page or chat while it was on its way.
      if (view.chat.id !== chatId && window.location.href === from) setParams({ chat: String(view.chat.id) });
      setText("");
      setImages([]);
      setDocs([]);
      setSentPreview(null);
      qc.invalidateQueries({ queryKey: CHATS_KEY });
    },
    onError: (e: Error, notSent) => {
      // Kept for them if they've gone to another page meanwhile.
      unsent = { who: user?.id, chat: chatId, ...notSent };
      setSentPreview(null);
      toast({ title: "Couldn't send that", description: e.message, variant: "destructive" });
    },
  });
  // On its way, it isn't unsent: coming back mustn't offer to send it twice.
  const waiting = !send.isPending && (text.trim() !== "" || images.length > 0 || docs.length > 0);
  useEffect(() => {
    unsent = waiting ? { who: user?.id, chat: chatId, text, images, docs } : NOTHING;
  }, [waiting, chatId, text, images, docs, user?.id]);
  const retry = useMutation({
    mutationFn: () => backend.assistant.retry(chatId!),
    onSuccess: (view) => qc.setQueryData(["assistant-chat", view.chat.id], view),
    onError: (e: Error) => toast({ title: "Couldn't try again", description: e.message, variant: "destructive" }),
  });
  const removeChat = useMutation({
    mutationFn: (id: number) => backend.assistant.deleteChat(id),
    onSuccess: (_r, id) => {
      qc.invalidateQueries({ queryKey: CHATS_KEY });
      if (new URLSearchParams(window.location.search).get("chat") === String(id)) setParams({});
    },
  });

  const addPictures = async (list: File[]) => {
    const room = MAX_IMAGES - images.length;
    if (list.length > room) toast({ variant: "info", title: `Up to ${MAX_IMAGES} screenshots at a time` });
    // Each on its own, so one picture the browser can't open doesn't lose the rest.
    const results = await Promise.allSettled(list.slice(0, Math.max(0, room)).map(readImage));
    const read = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (read.length) setImages((cur) => [...cur, ...read].slice(0, MAX_IMAGES));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) {
      toast({ title: "Couldn't add that picture", description: (failed.reason as Error)?.message ?? "Try a screenshot instead.", variant: "destructive" });
    }
  };

  const addDocuments = async (list: File[]) => {
    const room = MAX_DOCS - docs.length;
    if (list.length > room) toast({ variant: "info", title: `Up to ${MAX_DOCS} files at a time` });
    const read: PendingDoc[] = [];
    for (const file of list.slice(0, Math.max(0, room))) {
      const problem = documentProblem(documentKind(file.name, file.type)!, file.size);
      if (problem) {
        toast({ title: `Couldn't add ${file.name}`, description: problem, variant: "destructive" });
        continue;
      }
      try {
        read.push({ name: file.name, size: file.size, data: await readAsBase64(file), save: canSaveDocs, category: "" });
      } catch (e) {
        toast({ title: `Couldn't add ${file.name}`, description: (e as Error).message, variant: "destructive" });
      }
    }
    if (read.length) setDocs((cur) => [...cur, ...read].slice(0, MAX_DOCS));
  };

  const addFiles = async (files: FileList | File[]) => {
    const all = Array.from(files);
    const pictures = all.filter(isPictureFile);
    const documents = all.filter((f) => !isPictureFile(f) && documentKind(f.name, f.type));
    if (!pictures.length && !documents.length) {
      toast({ variant: "info", title: "That kind of file can't be added", description: "Add a screenshot or photo, or a PDF, Word (.docx) or Excel (.xlsx) file. Or paste an email's text into the box." });
      return;
    }
    if (pictures.length) await addPictures(pictures);
    if (documents.length) await addDocuments(documents);
  };
  const updateDoc = (i: number, change: Partial<PendingDoc>) => setDocs((cur) => cur.map((d, j) => (j === i ? { ...d, ...change } : d)));

  const canSend = !send.isPending && !working && (text.trim().length > 0 || images.length > 0 || docs.length > 0) && status.data?.switched_on !== false;
  const submit = () => {
    if (!canSend) return;
    const size = [...images, ...docs].reduce((n, f) => n + f.data.length, 0);
    if (size > MAX_SEND_CHARS) {
      toast({ title: "That's too much to send at once", description: "Send the files in separate messages, or upload big ones in Documents.", variant: "destructive" });
      return;
    }
    send.mutate({ text: text.trim(), images, docs });
  };
  /** A shortcut or an example in the message box, to finish and send. All in the one press, or a phone's keyboard stays down. */
  const startWith = (question: string) => {
    const { text: words, from, to } = toBox(question);
    flushSync(() => setText(words));
    boxRef.current?.focus();
    boxRef.current?.setSelectionRange(from, to);
  };
  const newChat = () => { setParams({}); setText(""); setImages([]); setDocs([]); setTimeout(() => boxRef.current?.focus(), 0); };
  const refreshChat = () => qc.invalidateQueries({ queryKey: ["assistant-chat", chatId] });

  const empty = !chatId && !sentPreview;

  let body: ReactNode;
  if (empty) {
    body = (
      <div className="mx-auto max-w-xl space-y-4 py-6 text-center">
        <ShortcutButtons onPick={startWith} onChange={(s) => setShortcut({ id: s.id, question: s.question })}>
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand/10 text-brand"><MessageSquareText className="h-6 w-6" /></span>
          <div>
            <h2 className="text-lg font-semibold">Ask about SOPs, send a screenshot or an email, fill in a form, or ask for a report</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Answers say which SOP and page they're from. Anything to add or put right (calendar entries, H4H, TOIL and TOIL records, flexi, training, notes, filled-in forms) comes up as a card, and nothing's done until you press Confirm.
            </p>
          </div>
        </ShortcutButtons>
      </div>
    );
  } else {
    body = (
      <div className="space-y-5 pb-2">
        {noChat ? (
          <p role="alert" className="text-sm text-muted-foreground">That chat isn't here any more. They're kept for 90 days.</p>
        ) : didntLoad(chat) ? <DidntLoad what="The chat" of={chat} /> : !chat.data && chatId && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading the chat…</p>}
        {items.map((it, i) =>
          it.role === "user" ? (
            <div key={i} className="flex flex-col items-end gap-1.5">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-brand-foreground">
                {it.images ? <p className="mb-1 text-xs opacity-80">📎 {it.images} screenshot{it.images === 1 ? "" : "s"}</p> : null}
                {it.files?.length ? (
                  <div className="mb-1 flex flex-col items-start gap-1">
                    {it.files.map((f, j) => <SentFile key={j} file={f} />)}
                  </div>
                ) : null}
                {it.text && <p className="whitespace-pre-wrap break-words">{it.text}</p>}
              </div>
              <SaveShortcut question={it.shortcut} saved={saved} onSave={(question) => setShortcut({ id: null, question })} />
            </div>
          ) : (
            <div key={i} className="max-w-full sm:pr-8">
              <AssistantMessage item={it} onChanged={refreshChat} onOpenNote={setNoteOpen} />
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
              {sentPreview.files.length > 0 && (
                <div className="mb-1.5 flex flex-col items-start gap-1">
                  {sentPreview.files.map((name, i) => (
                    <span key={i} className="flex max-w-full items-center gap-1.5 rounded-lg bg-white/15 px-2 py-1 text-xs">
                      <FileKindIcon name={name} className="text-current" /><span className="min-w-0 truncate">{name}</span>
                    </span>
                  ))}
                </div>
              )}
              {sentPreview.text && <p className="whitespace-pre-wrap break-words">{sentPreview.text}</p>}
            </div>
          </div>
        )}
        {(working || send.isPending) && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {send.isPending ? "Sending…" : "Checking the SOPs and the hub…"}
          </p>
        )}
        {chat.data?.chat.status === "failed" && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-foreground">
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
      <PageHeader
        title="Assistant"
        actions={
          <>
            <Button asChild variant="outline" size="sm"><Link to="/policies"><FileText />Documents</Link></Button>
            <Button variant="outline" size="sm" onClick={() => setChatsOpen(true)}><History />Chats</Button>
            <Button size="sm" onClick={newChat} disabled={empty}><Plus />New chat</Button>
          </>
        }
      >
        For WCs and CCs. Answers from everything in Documents and the hub's own records.
      </PageHeader>

      {status.data?.switched_on === false && (
        <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-foreground">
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
        {docs.length > 0 && (
          <ul className="mb-2 space-y-1.5 px-1" aria-label="Files to send">
            {docs.map((d, i) => (
              <li key={i} className="rounded-lg border border-border bg-muted/30 px-2.5 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <FileKindIcon name={d.name} />
                  <span className="min-w-0 flex-1 truncate font-medium">{d.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{fileSizeLabel(d.size)}</span>
                  <button
                    type="button" onClick={() => setDocs((cur) => cur.filter((_, j) => j !== i))}
                    className="relative grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground before:absolute before:-inset-2.5 before:content-['']"
                    aria-label={`Remove ${d.name}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {canSaveDocs ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-6 text-xs">
                    <label className="flex cursor-pointer items-center gap-2 py-1 pointer-coarse:min-h-11 pointer-coarse:py-0">
                      <Checkbox checked={d.save} onCheckedChange={(v) => updateDoc(i, { save: v === true })} />
                      Save to Documents for everyone
                    </label>
                    {d.save && (
                      <Select value={d.category || "none"} onValueChange={(v) => { if (v) updateDoc(i, { category: v === "none" ? "" : v }); }}>
                        <SelectTrigger size="sm" aria-label={`Category for ${d.name}`} className="max-w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No category</SelectItem>
                          {DOC_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                    {!d.save && <span className="text-muted-foreground">Only read in this chat</span>}
                  </div>
                ) : (
                  <p className="mt-1 pl-6 text-xs text-muted-foreground">Read in this chat only. A WC can save files to Documents.</p>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-1.5">
          <input
            ref={fileRef} type="file" accept={`image/*,${DOCUMENT_ACCEPT}`} multiple className="hidden"
            onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }}
          />
          <Button
            type="button" variant="ghost" size="icon" className="shrink-0" onClick={() => fileRef.current?.click()}
            disabled={images.length >= MAX_IMAGES && docs.length >= MAX_DOCS} aria-label="Add a screenshot or file (PDF, Word, Excel)" title="Add a screenshot or file (PDF, Word, Excel)"
          >
            <Paperclip className="h-5 w-5" />
          </Button>
          <Textarea
            ref={boxRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            // web-design-ok: only a pasted picture or file is taken over (attached); text pastes normally
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files ?? []).filter((f) => isPictureFile(f) || documentKind(f.name, f.type));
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
            placeholder={working ? "Wait for the reply…" : "Ask a question, paste an email, or add a screenshot or file"}
            aria-label="Message"
            className="max-h-48 min-h-10 flex-1 resize-none border-0 bg-transparent dark:bg-transparent px-2 py-2 text-base shadow-none focus-visible:ring-0 sm:text-sm"
          />
          <Button type="submit" size="icon" className="shrink-0" disabled={!canSend} aria-label="Send">
            {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </form>

      <Dialog open={chatsOpen} onOpenChange={setChatsOpen}>
        <DialogContent pinned className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Your chats</DialogTitle>
            <DialogDescription>Only you see these. They're kept for 90 days.</DialogDescription>
          </DialogHeader>
          <DialogBody className="p-0">
            {didntLoad(chats) ? (
              <DidntLoad what="Your chats" of={chats} className="px-5 py-10 text-center" />
            ) : !chats.data?.length ? (
              <p className="px-5 py-10 text-center text-sm text-muted-foreground">{chats.data ? "No chats yet." : "Loading…"}</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {chats.data.map((c) => (
                  <li key={c.id} className={cn("flex items-center gap-1 pr-2", c.id === chatId && "bg-brand-soft/60")}>
                    <button
                      type="button"
                      aria-current={c.id === chatId || undefined}
                      className="min-w-0 flex-1 py-2.5 pl-5 text-left hover:bg-muted/50"
                      onClick={() => { setParams({ chat: String(c.id) }); setChatsOpen(false); }}
                    >
                      <span className="block truncate text-sm font-medium">{c.title}</span>
                      <span className={cn("block text-xs text-muted-foreground", c.status === "failed" && "text-warning")}>
                        {c.status === "working" ? "Replying now" : c.status === "failed" ? `Didn't finish, ${ago(c.updated_at)}` : ago(c.updated_at)}
                      </span>
                    </button>
                    <Button
                      size="icon" variant="ghost" className="shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Delete the chat ${c.title}`}
                      onClick={async () => { if (await confirm({ title: "Delete this chat?", body: c.title, yes: "Delete" })) removeChat.mutate(c.id); }}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>

      <NoteDialog id={noteOpen} onClose={() => setNoteOpen(null)} />
      <ShortcutDialog draft={shortcut} onClose={() => setShortcut(null)} onSaved={(from) => setSaved((all) => [...all, from])} next={boxRef} />
    </div>
  );
}

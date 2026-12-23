import { useRef, useState, type ReactNode, type RefObject } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Zap } from "lucide-react";
import type { assistant } from "@/client";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { onTouchScreen } from "@/lib/touchPopupFocus";
import { useKept } from "@/lib/useKept";
import { refreshShortcuts, useShortcuts, withBlanks } from "@/lib/useShortcuts";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmBox";
import { LineForm } from "@/components/library/SectionBoxes";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";

// Shortcuts: questions the WCs and CCs have kept for each other, as buttons on
// the Assistant's new-chat screen (John, 23 Dec 2026). Nobody sees anyone's
// chat. A useful question of your own can be saved "in a similar form": the
// hub puts it in general terms, you change it as you like, and only the words
// in the box are kept. Where it says [name] or [date], that's filled in each
// time it's used.

/** Some of what it can do, for a first go. */
const EXAMPLES = [
  "What's the process when someone returns to work after sickness?",
  "What BA sets do we have, and what's missing on the J4? When did it go missing, and which watch was on?",
  "Make this email short and save it to Documents:",
  "Put this in my calendar with a reminder the day before (add a screenshot)",
  "Fill in the overtime claim form for my shift last Saturday, ready to email",
];

/** The longest one can be (as in the server's shortcutRules). */
const MAX = 200;

const CARD = "tap rounded-xl border border-border/70 bg-card px-3 py-2.5 text-left text-sm text-foreground hover:border-brand/50 hover:bg-muted/40";
const GRID = "grid gap-2 sm:grid-cols-2";
/** The last of an odd number has the row to itself. */
const wide = (i: number, all: unknown[]) => i === all.length - 1 && all.length % 2 === 1 && "sm:col-span-2";

/** The new-chat screen: the shortcuts first, since they're there to save time, then what it's for with some examples. */
export function ShortcutButtons({ onPick, onChange, children }: {
  onPick: (question: string) => void;
  onChange: (shortcut: assistant.Shortcut) => void;
  /** What it's for. It goes with the examples: both are for a first go. */
  children: ReactNode;
}) {
  const saved = useShortcuts();
  // Everything comes up together, so nothing moves from under a finger.
  if (!saved.data && !didntLoad(saved)) {
    return <div aria-busy="true" className={GRID}>{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>;
  }
  const shortcuts = saved.data ?? [];
  return (
    <>
      {shortcuts.length > 0 && (
        <section className="mb-10 text-left">
          <h2 className="mb-2 text-sm font-semibold">Shortcuts <span className="font-normal text-muted-foreground">for every WC and CC</span></h2>
          <ul className={GRID}>
            {shortcuts.map((s, i) => (
              <li key={s.id} className={cn("relative", wide(i, shortcuts))}>
                <button type="button" onClick={() => onPick(s.question)} className={cn(CARD, "h-full w-full break-words", s.can_change && "pr-12")}>
                  {withBlanks(s.question).map((part, j) => (j % 2 ? <span key={j} className="font-medium text-brand">{part}</span> : part))}
                </button>
                {s.can_change && (
                  <button
                    type="button" onClick={() => onChange(s)} aria-label={`Change the shortcut “${s.question}”`} title="Change this shortcut"
                    className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:h-10 pointer-coarse:w-10"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {children}
      <ul className={GRID}>
        {EXAMPLES.map((q, i) => (
          <li key={q} className={cn(wide(i, EXAMPLES))}>
            <button type="button" onClick={() => onPick(q)} className={cn(CARD, "h-full w-full")}>{q}</button>
          </li>
        ))}
      </ul>
      {saved.data?.length === 0 && (
        <p className="text-[13px] text-muted-foreground">
          Asked something useful? Press “Save as a shortcut” under your message, and every WC and CC gets it as a button here.
        </p>
      )}
    </>
  );
}

/** Under a question of your own in a chat, until it's been saved as one. */
export function SaveShortcut({ question, saved, onSave }: { question: string | undefined; saved: string[]; onSave: (question: string) => void }) {
  if (!question || saved.includes(question) || EXAMPLES.includes(question)) return null;
  return (
    <button type="button" onClick={() => onSave(question)} className="tap flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
      <Zap className="h-3.5 w-3.5" aria-hidden="true" />Save as a shortcut
    </button>
  );
}

/** What the box opens with: words to save (no id yet), or the shortcut to change. */
export interface ShortcutDraft { id: number | null; question: string }

export function ShortcutDialog({ draft, onClose, onSaved, next }: {
  draft: ShortcutDraft | null;
  onClose: () => void;
  /** A new one's saved, however it was put in the end: `from` is what the box started with. */
  onSaved: (from: string) => void;
  /** Has the keyboard next when the button that opened the box has done its job and gone. */
  next: RefObject<HTMLElement | null>;
}) {
  const shown = useKept(draft);
  const openerGone = useRef(false);
  return (
    <Dialog open={!!draft} onOpenChange={(open) => { if (!open) onClose(); }}>
      {/* web-design-ok: its title is in LineForm */}
      <DialogContent
        pinned className="sm:max-w-md"
        onCloseAutoFocus={(e) => {
          const gone = openerGone.current;
          openerGone.current = false;
          if (!gone || onTouchScreen()) return;
          e.preventDefault();
          next.current?.focus({ preventScroll: true });
        }}
      >
        {shown && <ShortcutForm start={shown} onClose={onClose} onSaved={onSaved} onGone={() => { openerGone.current = true; }} />}
      </DialogContent>
    </Dialog>
  );
}

function ShortcutForm({ start, onClose, onSaved, onGone }: {
  start: ShortcutDraft; onClose: () => void; onSaved: (from: string) => void; onGone: () => void;
}) {
  const client = useQueryClient();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [question, setQuestion] = useState(start.question);
  const [why, setWhy] = useState<string | null>(null);
  const { id } = start;

  const done = (title: string, description?: string) => { refreshShortcuts(client); onClose(); toast({ title, description }); };
  const save = useMutation({
    mutationFn: () => (id === null ? backend.assistant.addShortcut({ question }) : backend.assistant.updateShortcut(id, { question })),
    onSuccess: () => {
      if (id !== null) return done("Shortcut changed");
      onGone();
      onSaved(start.question);
      done("Shortcut saved", "It's on the new-chat screen for every WC and CC.");
    },
    // Said by the box, where it's put right. One that's gone comes off the page too.
    onError: (e: Error) => { setWhy(e.message); if (id !== null) refreshShortcuts(client); },
  });
  const remove = useMutation({
    mutationFn: (gone: number) => backend.assistant.removeShortcut(gone),
    onSuccess: () => { onGone(); done("Shortcut removed"); },
    onError: (e: Error) => { refreshShortcuts(client); toast({ title: "Couldn't remove it", description: e.message, variant: "destructive" }); },
  });
  const askRemove = async (gone: number) => {
    if (await confirm({ title: "Remove this shortcut?", body: `“${start.question}” comes off the new-chat screen for everyone.`, yes: "Remove" })) remove.mutate(gone);
  };

  return (
    <LineForm
      title={id === null ? "Save as a shortcut" : "Change this shortcut"}
      about={id === null
        ? "It becomes a button on the new-chat screen for every WC and CC. They only see the words below, never your message or your chat."
        : "It's on the new-chat screen for every WC and CC."}
      valid={question.trim() !== ""}
      busy={save.isPending || remove.isPending}
      yes={id === null ? "Save shortcut" : "Save"}
      onSave={() => save.mutate()}
      onRemove={id === null ? undefined : () => askRemove(id)}
      onClose={onClose}
    >
      <Field label="Question" error={why} hint="Keep it general, so it works for anyone. Put [name] or [date] for what changes, to fill in each time.">
        <Textarea value={question} onChange={(e) => { setQuestion(e.target.value); setWhy(null); }} maxLength={MAX} rows={3} />
      </Field>
    </LineForm>
  );
}

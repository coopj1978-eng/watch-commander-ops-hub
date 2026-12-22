import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// The one "are you sure?" box (Dec 2026). It replaced the browser's own, which
// on a phone puts the site's address above the question and has an OK that
// looks no different from Cancel. Here the button says what it does.

export interface Question {
  /** The question itself: "Delete this chat?" */
  title: string;
  /** What happens if they go ahead. */
  body?: ReactNode;
  /** The button, named after what it does: "Delete", "Mark fit". */
  yes: string;
  /** False when nothing is lost by saying yes, so the button isn't red. */
  danger?: boolean;
}

type Ask = (question: Question) => Promise<boolean>;

const ConfirmContext = createContext<Ask>(() => Promise.resolve(false));

/** `if (await confirm({ title: "Delete this chat?", yes: "Delete" })) …` */
export const useConfirm = () => useContext(ConfirmContext);

/** Where to put the keyboard back afterwards. A menu's own line is gone by then, so its button. */
function cameFrom(): HTMLElement | null {
  const el = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const menu = el?.closest("[role=menu]");
  return menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : el;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);
  const answer = useRef<((yes: boolean) => void) | null>(null);
  const back = useRef<HTMLElement | null>(null);

  const reply = useCallback((yes: boolean) => {
    setOpen(false);
    answer.current?.(yes);
    answer.current = null;
  }, []);

  const ask = useCallback<Ask>((q) => {
    // A second question before the first is answered: the first one is a no.
    answer.current?.(false);
    back.current = cameFrom();
    setQuestion(q);
    setOpen(true);
    return new Promise((resolve) => { answer.current = resolve; });
  }, []);

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {/* The question stays set once answered, so the words don't vanish while the box fades. */}
      <AlertDialog open={open} onOpenChange={(o) => { if (!o) reply(false); }}>
        {question && (
          <AlertDialogContent
            className="max-w-md"
            // Escape closes this box only, not the panel under it.
            onEscapeKeyDown={(e) => e.stopPropagation()}
            onCloseAutoFocus={(e) => { e.preventDefault(); if (back.current?.isConnected) back.current.focus(); }}
            {...(question.body ? {} : { "aria-describedby": undefined })}
          >
            <AlertDialogHeader>
              <AlertDialogTitle className="text-pretty break-words">{question.title}</AlertDialogTitle>
              {question.body && <AlertDialogDescription>{question.body}</AlertDialogDescription>}
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant={question.danger === false ? "default" : "destructive"} onClick={() => reply(true)}>
                {question.yes}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </ConfirmContext.Provider>
  );
}

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { XIcon } from "lucide-react"
import { focusBoxOrPopupItself, giveKeyboardBack, openerNow } from "@/lib/touchPopupFocus"

import { cn } from "@/lib/utils"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-[var(--cal-scrim)]",
        className
      )}
      {...props}
    />
  )
}

/** Notes what had the keyboard as a pop-up opens, for `giveKeyboardBack`. Put it
 *  inside the pop-up: its first render is the opening, before a box in there can
 *  take the keyboard. */
function NoteOpener({ in: opener }: { in: React.RefObject<HTMLElement | null> }) {
  React.useState(() => { opener.current = openerNow() })
  return null
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  phoneSheet = true,
  pinned = false,
  beside,
  style,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  /** False for one that keeps its own shape on a phone (the notifications panel). */
  phoneSheet?: boolean
  /** For a form longer than a phone's screen: the heading and the buttons stay
   *  put and the DialogBody between them scrolls, so Save is always in reach. */
  pinned?: boolean
  /** Beside what was clicked, on a computer (left, top, width, maxHeight), with
   *  the page behind still easy to read. Leave it out on a phone. */
  beside?: React.CSSProperties
}) {
  const opener = React.useRef<HTMLElement | null>(null)
  // What gets the focus as it opens: see lib/touchPopupFocus.
  const handleOpenAutoFocus = (e: Event) => {
    onOpenAutoFocus?.(e)
    focusBoxOrPopupItself(e)
  }
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={cn(beside && "bg-[var(--cal-scrim-faint)]")} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-pinned={pinned || undefined}
        style={beside ? { ...beside, maxWidth: beside.width, translate: "none", ...style } : style}
        onOpenAutoFocus={handleOpenAutoFocus}
        onCloseAutoFocus={(e) => { onCloseAutoFocus?.(e); giveKeyboardBack(e, opener.current) }}
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[calc(var(--vvt,0px)+var(--vvh,100dvh)/2)] left-[50%] z-50 grid max-h-[calc(var(--vvh,100dvh)-2rem-env(safe-area-inset-top))] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto overscroll-contain rounded-2xl border p-6 shadow-lg duration-200 outline-none sm:max-w-lg",
          // On a phone it's a sheet: the screen's full width, up from the bottom
          // and in reach of a thumb, like a task or the event form (Dec 2026).
          // Its foot is the bottom of what's visible, so it stands on the
          // keyboard. The bottom border is the strip beside the iPhone's home
          // bar, in the sheet's own colour: whatever padding or sticky buttons
          // a pop-up has, they end above it.
          phoneSheet && "max-sm:top-[calc(var(--vvt,0px)+var(--vvh,100dvh))] max-sm:left-0 max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-[-100%] max-sm:rounded-t-3xl max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-[length:var(--home-bar)] max-sm:border-b-background max-sm:duration-300 max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=open]:zoom-in-100",
          pinned && "flex flex-col gap-0 overflow-hidden p-0",
          className
        )}
        {...props}
      >
        <NoteOpener in={opener} />
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="ring-offset-background focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-2 right-2 rounded-md p-2 opacity-70 transition-opacity hover:opacity-100 focus-visible:ring-2 focus-visible:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      // The space on the right keeps a long title clear of the close button.
      className={cn(
        "flex flex-col gap-1.5 pr-8 text-left",
        "in-data-pinned:shrink-0 in-data-pinned:border-b in-data-pinned:border-border in-data-pinned:pt-5 in-data-pinned:pr-12 in-data-pinned:pb-3.5 in-data-pinned:pl-5",
        className
      )}
      {...props}
    />
  )
}

/** The part that scrolls, in a pinned pop-up. */
function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      // "relative" keeps words that are only for screen readers inside it. They
      // sit out of the flow, and without it they made the pop-up itself taller
      // than its frame, so reaching one could scroll the heading out of sight.
      className={cn("relative min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        // A phone's buttons share the width, and wrap if their words don't fit.
        "flex flex-wrap items-center gap-2 max-sm:[&>*]:flex-1 sm:justify-end sm:pt-1",
        "in-data-pinned:shrink-0 in-data-pinned:border-t in-data-pinned:border-border in-data-pinned:px-5 in-data-pinned:py-3 sm:in-data-pinned:pt-3",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-snug font-semibold tracking-tight text-pretty [overflow-wrap:anywhere]", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm [overflow-wrap:anywhere]", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  NoteOpener,
  DialogTrigger,
}

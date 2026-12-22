import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react"

import { useToast } from "@/components/ui/use-toast"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"
import { cn } from "@/lib/utils"

/** What kind of message it is, at a glance (`toastVariants` says when to use which). */
const MARKS = {
  default: { Icon: CircleCheck, colour: "text-success" },
  info: { Icon: Info, colour: "text-white/70" },
  warning: { Icon: TriangleAlert, colour: "text-warning" },
  destructive: { Icon: CircleAlert, colour: "text-white" },
}

export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider>
      {toasts.map(function ({ id, title, description, action, variant, ...props }) {
        const { Icon, colour } = MARKS[variant ?? "default"]
        return (
          // Something that went wrong stays a little longer: there's more to take in.
          <Toast key={id} variant={variant} duration={variant === "destructive" ? 8000 : undefined} {...props}>
            <Icon className={cn("mt-px h-[18px] w-[18px] shrink-0", colour)} aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-0.5 [overflow-wrap:anywhere]">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action}
            <ToastClose />
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}

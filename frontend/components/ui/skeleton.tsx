import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      // web-design-ok: the loading skeleton
      className={cn("bg-track animate-pulse rounded-md", className)}
      {...props}
    />
  )
}

export { Skeleton }

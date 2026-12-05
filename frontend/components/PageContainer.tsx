import { ReactNode } from "react";

interface PageContainerProps {
  children: ReactNode;
  className?: string;
  title?: string;
  sidebarExpanded?: boolean;
}

export function PageContainer({ children, className = "", title, sidebarExpanded = false }: PageContainerProps) {
  return (
    <main className={`${sidebarExpanded ? "md:ml-56" : "md:ml-20"} print:ml-0 min-h-dvh bg-muted/40 dark:bg-background transition duration-300 ease-in-out ${className}`}>
      {/* Phones: room to scroll the last card clear of the bottom bar and the "+" above it. */}
      <div className="p-4 md:p-8 pb-[calc(10rem+env(safe-area-inset-bottom))] md:pb-8 space-y-6">
        {title && (
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">{title}</h1>
          </div>
        )}
        {children}
      </div>
    </main>
  );
}

export default PageContainer;

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { useAuth } from "@/App";
import { DidntLoad } from "@/components/DidntLoad";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { useToast } from "@/components/ui/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Camera, FileImage, Loader2, Thermometer, X,
} from "lucide-react";
import { compressImage } from "@/lib/imageCompress";
import { invalidateAbsenceViews } from "@/lib/absences";

// ──────────────────────────────────────────────────────────────────────────────
// FFSickLineUpload
//
// Firefighter-facing view of their own sickness absences, with a sick-line
// upload / replace action per row. Read-only on everything else:
//   • Dates are NOT editable here (policy: only WC/CC adjust sick dates).
//   • New sickness bookings are NOT created here (policy: WC/CC record the
//     booking via the Log Sick flow). This widget only attaches evidence
//     to bookings the WC/CC already logged.
//
// Uses backend.absence.updateAbsence — the endpoint permits the FF to write
// `sick_line_document` on their own rows. Because this UI never sends
// `start_date` or `end_date` in the mutation payload, the FF genuinely can
// only upload a photo through this surface, even though the endpoint would
// technically accept date fields too.
//
// When the sick line goes from null → set, the backend fires a "Sick Line
// Uploaded" notification to the WC + CCs on the firefighter's watch.
// ──────────────────────────────────────────────────────────────────────────────

type SickAbsence = {
  id: number;
  firefighter_id: string;
  type: string;
  status: string;
  start_date: string;
  end_date: string;
  reason?: string;
  sick_line_document?: string;
};

export default function FFSickLineUpload() {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const q = useQuery({
    queryKey: ["my-absences", user?.id],
    queryFn: () => backend.absence.list({ user_id: user!.id, limit: 20 }),
    enabled: !!user?.id,
  });
  const { data, isLoading } = q;

  // Only sickness rows — AbsenceRequest handles everything else.
  const absences = ((data?.absences ?? []) as SickAbsence[]).filter(
    (a) => a.type === "sickness"
  );

  // Newest first, bounded to what a FF would plausibly need to attach a
  // retrospective sick line for.
  const sorted = absences
    .slice()
    .sort(
      (a, b) =>
        new Date(b.start_date).getTime() - new Date(a.start_date).getTime()
    )
    .slice(0, 10);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <Thermometer className="h-4 w-4 text-muted-foreground" />
          Sick lines
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Your Watch or Crew Commander books you sick. Add a photo of your sick line here and it goes straight to them.
        </p>

        {didntLoad(q) ? (
          <DidntLoad what="Your sick days" of={q} />
        ) : isLoading ? (
          <div className="space-y-2">
            {[...Array(3)].map((_, i) => (
              <Skeleton key={i} className="h-16 w-full rounded-lg" />
            ))}
          </div>
        ) : sorted.length === 0 ? (
          <p className="py-2 text-sm">You've no sick days on record.</p>
        ) : (
          <ul className="space-y-2">
            {sorted.map((absence) => (
              <SickAbsenceRow
                key={absence.id}
                absence={absence}
                onUpdated={() => {
                  invalidateAbsenceViews(queryClient);
                  toast({
                    title: "Sick line uploaded",
                    description: "Your Watch Commander has been notified.",
                  });
                }}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// ──────────────────────────────────────────────────────────────────────────────
// Per-absence row — shows dates / reason / status, plus upload or replace
// action for the sick line photo.
// ──────────────────────────────────────────────────────────────────────────────
function SickAbsenceRow({
  absence,
  onUpdated,
}: {
  absence: SickAbsence;
  onUpdated: () => void;
}) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  const mutation = useMutation({
    mutationFn: (sickLineDoc: string) =>
      // Only send sick_line_document — dates stay as they are, so the FF
      // can't inadvertently or maliciously shift their own sick dates
      // through this surface. (The backend would allow it, but we don't
      // expose the field.)
      (backend.absence as any).updateAbsence({
        id: absence.id,
        sick_line_document: sickLineDoc,
      }),
    onSuccess: onUpdated,
    onError: () =>
      toast({ title: "Failed to upload sick line", variant: "destructive" }),
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const compressed = await compressImage(file);
      await mutation.mutateAsync(compressed);
    } catch (err) {
      toast({ title: "Couldn't process that image", description: err instanceof Error ? err.message : undefined, variant: "destructive" });
    } finally {
      setUploading(false);
      // Let the same file be re-selected later if the user changes their mind.
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const startFmt = format(parseISO(absence.start_date), "d MMM yyyy");
  const endFmt = format(parseISO(absence.end_date), "d MMM yyyy");
  const dateLabel = startFmt === endFmt ? startFmt : `${startFmt} to ${endFmt}`;
  const hasSickLine = !!absence.sick_line_document;

  return (
    <li className="overflow-hidden rounded-xl border bg-background">
      <div className="flex items-start gap-3 p-3">
        {/* Thumbnail or placeholder — click to preview full-size if present */}
        {hasSickLine ? (
          <button
            type="button"
            onClick={() => setPreviewOpen((o) => !o)}
            className="shrink-0 h-12 w-12 rounded border overflow-hidden bg-muted flex items-center justify-center"
            aria-label="Preview uploaded sick line"
          >
            <img
              src={absence.sick_line_document}
              alt="Sick line"
              className="h-full w-full object-cover"
            />
          </button>
        ) : (
          <div className="shrink-0 h-12 w-12 rounded border bg-muted flex items-center justify-center text-muted-foreground">
            <FileImage className="h-5 w-5 opacity-40" />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">{dateLabel}</p>
          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
            <Badge variant={absence.status === "approved" ? "success" : absence.status === "rejected" ? "danger" : "warning"}>
              {absence.status === "approved" ? "Booked" : absence.status === "rejected" ? "Turned down" : "Waiting"}
            </Badge>
            <span className={hasSickLine ? "text-xs text-muted-foreground" : "text-xs font-medium text-warning"}>
              {hasSickLine ? "Sick line added" : "No sick line yet"}
            </span>
          </div>
          {absence.reason && (
            <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
              {absence.reason}
            </p>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handleFileChange}
        />

        <Button
          size="sm"
          variant={hasSickLine ? "outline" : "default"}
          className="shrink-0"
          disabled={uploading || mutation.isPending}
          onClick={() => fileRef.current?.click()}
        >
          {uploading || mutation.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <>
              <Camera />
              {hasSickLine ? "Replace" : "Add photo"}
            </>
          )}
        </Button>
      </div>

      {/* Expandable full-size preview — collapses on second click so the user
          can hide a sensitive document quickly on a shared screen. */}
      {hasSickLine && previewOpen && (
        <div className="relative border-t bg-muted/20 p-3">
          <button
            type="button"
            onClick={() => setPreviewOpen(false)}
            className="absolute top-2 right-2 z-10 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 before:absolute before:-inset-2.5 before:content-['']"
            aria-label="Close preview"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <img
            src={absence.sick_line_document}
            alt="Sick line document"
            className="mx-auto max-h-96 rounded border bg-background object-contain"
          />
        </div>
      )}
    </li>
  );
}

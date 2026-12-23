import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, ClipboardList, Clock, Download, FileSpreadsheet, Loader2, Plus, Upload } from "lucide-react";
import { useAuth } from "@/App";
import type { quarterly_report } from "@/client";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { currentFyQuarter, fyQuarter, type FyQuarter, type QuarterNo } from "@/lib/quarters";
import { DidntLoad } from "@/components/DidntLoad";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { PageTabs } from "@/components/PageTabs";
import { WATCHES, useWatchRoster } from "@/components/WatchPerson";
import { WatchBadge } from "@/components/WatchBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";

type Summary = quarterly_report.QuarterlyReportSummary;

// ── helpers ───────────────────────────────────────────────────────────────────

const periodKey = (fy: number, q: number) => `${fy}-${q}`;

/** Next quarter, this one, and the two and a half years before it. */
function quartersToPick(): FyQuarter[] {
  const now = currentFyQuarter();
  return Array.from({ length: 12 }, (_, i) => {
    const n = now.fy * 4 + (now.q - 1) + 1 - i;
    return fyQuarter(Math.floor(n / 4), (n % 4 + 1) as QuarterNo);
  });
}

const EXPORT_TABLES = [
  { value: "users", label: "Accounts" },
  { value: "firefighter_profiles", label: "Firefighter profiles" },
  { value: "absences", label: "Absences" },
  { value: "tasks", label: "Tasks" },
  { value: "inspections", label: "Inspections" },
  { value: "targets", label: "Targets" },
  { value: "policy_docs", label: "Documents" },
  { value: "calendar_events", label: "Calendar" },
  { value: "activity_log", label: "Activity log" },
];

// ── New report ────────────────────────────────────────────────────────────────

function NewReportDialog({ open, onClose, reports }: { open: boolean; onClose: () => void; reports: Summary[] }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New quarterly report</DialogTitle>
          <DialogDescription>One watch's checklist for one quarter.</DialogDescription>
        </DialogHeader>
        <NewReportForm reports={reports} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function NewReportForm({ reports, onClose }: { reports: Summary[]; onClose: () => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const own = WATCHES.find((w) => w === user?.watch_unit);
  const quarters = useMemo(quartersToPick, []);
  const now = currentFyQuarter();

  const [watch, setWatch] = useState<string>(own ?? "");
  const [period, setPeriod] = useState(periodKey(now.fy, now.q));
  // Their name goes on the report. It fills itself in from the watch until someone types over it.
  const [typed, setTyped] = useState<string | null>(null);
  const roster = useWatchRoster(watch);
  const wc = user?.role === "WC" && watch === own ? user.name : roster.data?.members.find((m) => m.system_role === "WC")?.name;
  const name = typed ?? wc ?? "";

  const picked = quarters.find((q) => periodKey(q.fy, q.q) === period)!;
  const has = (q: FyQuarter) => reports.some((r) => r.watch === watch && r.quarter === q.q && r.financial_year === q.fy);
  const valid = !!watch && !!name.trim() && !has(picked);

  const create = useMutation({
    mutationFn: () => backend.quarterly_report.create({
      watch, watch_commander_name: name.trim(), quarter: picked.q, financial_year: picked.fy,
    }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["quarterly-reports"] });
      onClose();
      navigate(`/reports/quarterly/${data.report.id}`);
    },
    onError: (err: Error) => toast({
      title: "Couldn't start the report",
      description: err.message?.includes("already exists") ? "That watch already has one for that quarter." : err.message,
      variant: "destructive",
    }),
  });

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !create.isPending) create.mutate(); }}>
      <DialogBody>
        <Field label="Watch">
          <Select value={watch} onValueChange={(w) => { setWatch(w); setTyped(null); }}>
            <SelectTrigger><SelectValue placeholder="Pick a watch" /></SelectTrigger>
            <SelectContent>{WATCHES.map((w) => <SelectItem key={w} value={w}>{w} Watch</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field label="Quarter" error={watch && has(picked) ? `${watch} Watch already has one for this quarter.` : undefined}>
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {quarters.map((q) => <SelectItem key={periodKey(q.fy, q.q)} value={periodKey(q.fy, q.q)}>{q.label}, {q.months}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Watch commander" hint="Their name goes on the report.">
          <Input value={name} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={create.isPending}>Cancel</Button>
        <Button type="submit" disabled={!valid || create.isPending}>
          {create.isPending && <Loader2 className="animate-spin" />}
          {create.isPending ? "Starting…" : "Start the report"}
        </Button>
      </DialogFooter>
    </form>
  );
}

// ── The list ──────────────────────────────────────────────────────────────────

/** `mixed`: more than one watch in it, so each line says whose it is. */
function ReportList({ title, reports, mixed = false }: { title: string; reports: Summary[]; mixed?: boolean }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <h2 className="px-4 py-3.5 text-sm font-semibold sm:px-5">{title}</h2>
      <ul className="divide-y divide-border/60 border-t border-border/60">
        {reports.map((r) => <ReportRow key={r.id} report={r} mixed={mixed} />)}
      </ul>
    </section>
  );
}

function ReportRow({ report: r, mixed }: { report: Summary; mixed: boolean }) {
  const period = fyQuarter(r.financial_year, r.quarter as QuarterNo);
  const sent = r.status === "submitted";
  return (
    <li>
      <Link to={`/reports/quarterly/${r.id}`} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50 sm:px-5">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm font-medium">
            {period.label}, {period.months}
            {mixed && <WatchBadge watch={r.watch} className="text-[13px] font-normal text-muted-foreground" />}
          </span>
          <span className="mt-0.5 block text-[13px] text-muted-foreground">
            {r.items_met} of {r.items_total} met. {r.watch_commander_name}{r.station_name && `, ${r.station_name}`}
          </span>
        </span>
        <Badge variant={sent ? "success" : "warning"}>
          {sent ? <CheckCircle2 /> : <Clock />}
          {sent ? "Submitted" : "Draft"}
        </Badge>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground group-hover:text-foreground" aria-hidden="true" />
      </Link>
    </li>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Reports() {
  const { toast } = useToast();
  const { user } = useAuth();
  // Importing staff is user management — the admin only.
  const isAdmin = user?.is_admin === true;
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [selectedTable, setSelectedTable] = useState("");
  const [csvData, setCsvData] = useState("");
  const [activeTab, setActiveTab] = useState<"quarterly" | "data">("quarterly");

  const isWcOrCc = user?.role === "WC" || user?.role === "CC";
  const userWatch: string = (user as unknown as { watch_unit?: string })?.watch_unit ?? "";

  const reportsQ = useQuery({
    queryKey: ["quarterly-reports"],
    queryFn: async () => backend.quarterly_report.list({}),
  });

  const allReports = reportsQ.data?.reports ?? [];
  const isOwn = (r: Summary) => !!userWatch && r.watch.toLowerCase() === userWatch.toLowerCase();
  const myReports = allReports.filter(isOwn);
  const otherReports = allReports.filter((r) => !isOwn(r));

  const exportMutation = useMutation({
    mutationFn: async (table: string) =>
      backend.report.exportCsv(table, { user_id: user?.id ?? "" }),
    onSuccess: (data, table) => {
      const blob = new Blob([data.csv], { type: "text/csv" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${table}-export-${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toast({ title: "Downloaded", description: "Open it in Excel." });
    },
    onError: () =>
      toast({ title: "It didn't download", description: "Check your connection and try again.", variant: "destructive" }),
  });

  const importMutation = useMutation({
    mutationFn: async (d: string) =>
      backend.report.importStaffCsv({ csv_data: d, user_id: user?.id ?? "" }),
    onSuccess: (data) => {
      toast({
        title: `${data.imported_count} ${data.imported_count === 1 ? "person" : "people"} added`,
        description: data.errors.length ? `These lines didn't go in: ${data.errors.slice(0, 5).join("; ")}` : undefined,
        variant: data.errors.length ? "destructive" : undefined,
      });
      setCsvData("");
    },
    onError: () =>
      toast({ title: "The file didn't go in", description: "Check it has the four columns, then try again.", variant: "destructive" }),
  });

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => setCsvData(e.target?.result as string);
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Reports">The quarterly checklists, and the hub's records as spreadsheets.</PageHeader>

      <PageTabs
        label="Reports"
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { key: "quarterly", label: "Quarterly checklist", icon: <ClipboardList /> },
          { key: "data", label: "Spreadsheets", icon: <FileSpreadsheet /> },
        ]}
      />

      {/* ── QUARTERLY TAB ─────────────────────────────────────────── */}
      {activeTab === "quarterly" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-[1_1_10rem] text-sm text-muted-foreground">
              City of Glasgow's quarterly checklist, one for each watch.
            </p>
            {/* With none yet, the empty screen below has the button. */}
            {isWcOrCc && allReports.length > 0 && (
              <Button onClick={() => setShowNewDialog(true)}><Plus />New report</Button>
            )}
          </div>

          {didntLoad(reportsQ) ? (
            <DidntLoad what="The reports" of={reportsQ} variant="card" />
          ) : !reportsQ.data ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full rounded-2xl" />
              ))}
            </div>
          ) : allReports.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No quarterly reports yet"
              description={isWcOrCc ? "Start one and it's kept here, ready to print." : "A WC or CC starts them, and they're kept here."}
              action={isWcOrCc && <Button onClick={() => setShowNewDialog(true)}><Plus />New report</Button>}
            />
          ) : (
            <div className="space-y-4">
              {myReports.length > 0 && <ReportList title={`${userWatch} Watch`} reports={myReports} />}
              {otherReports.length > 0 && <ReportList title={myReports.length > 0 ? "Other watches" : "All watches"} reports={otherReports} mixed />}
            </div>
          )}
        </div>
      )}

      {/* ── DATA EXPORT TAB ───────────────────────────────────────── */}
      {activeTab === "data" && (
        <div className="grid gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Download className="h-4 w-4 text-muted-foreground" />
                Download records
              </CardTitle>
              <CardDescription>As a spreadsheet you can open in Excel</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="What to download">
                <Select value={selectedTable} onValueChange={setSelectedTable}>
                  <SelectTrigger>
                    <SelectValue placeholder="Choose what you need" />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPORT_TABLES.map((table) => (
                      <SelectItem key={table.value} value={table.value}>
                        {table.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Button
                onClick={() => exportMutation.mutate(selectedTable)}
                disabled={!selectedTable || exportMutation.isPending}
                className="w-full"
              >
                <FileSpreadsheet />
                {exportMutation.isPending ? "Downloading…" : "Download"}
              </Button>
            </CardContent>
          </Card>

          {isAdmin && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-muted-foreground" />
                Add people from a file
              </CardTitle>
              <CardDescription>A CSV with one person on each line</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field label="CSV file" hint="It needs these columns: id, email, name, role (WC, CC or FF).">
                <Input type="file" accept=".csv" onChange={handleFileUpload} />
              </Field>
              <Button
                onClick={() => importMutation.mutate(csvData)}
                disabled={!csvData.trim() || importMutation.isPending}
                className="w-full"
              >
                <Upload />
                {importMutation.isPending ? "Adding…" : "Add them"}
              </Button>
            </CardContent>
          </Card>
          )}
        </div>
      )}

      <NewReportDialog
        open={showNewDialog}
        onClose={() => setShowNewDialog(false)}
        reports={allReports}
      />
    </div>
  );
}

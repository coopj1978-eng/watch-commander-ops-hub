// web-design-palette-file: the printed report uses fixed colours so it prints the same from dark mode
import { Fragment } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Loader2, Printer } from "lucide-react";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";
import { DidntLoad } from "@/components/DidntLoad";
import { Button } from "@/components/ui/button";

// ── Helpers ───────────────────────────────────────────────────────────────────

function quarterLabel(q: number, fy: number): string {
  const periods = ["Apr–Jun", "Jul–Sep", "Oct–Dec", "Jan–Mar"];
  return `Q${q} ${periods[q - 1]} ${fy}/${String(fy + 1).slice(2)}`;
}

// Category colour legend (matches Word doc exactly)
const CATEGORY_LEGEND = [
  { color: "#8EAADB", label: "Operational" },
  { color: "#F4B083", label: "CS Engagement" },
  { color: "#0070C0", label: "Training" },
  { color: "#C00000", label: "FS Enforcement" },
  { color: "#FFD966", label: "Safety & Assurance" },
  { color: "#A8D08D", label: "Preparedness" },
];

export default function QuarterlyReportPrint() {
  const { id } = useParams<{ id: string }>();
  const reportId = Number(id);

  const reportQ = useQuery({
    queryKey: ["quarterly-report", reportId], // the report page's own copy, so a change made there prints
    queryFn: async () => backend.quarterly_report.get(reportId),
    enabled: !!reportId,
  });

  const back = (
    <Button variant="ghost" asChild className="-ml-2">
      <Link to={`/reports/quarterly/${reportId}`}><ChevronLeft />Back to the report</Link>
    </Button>
  );

  const report = reportQ.data?.report;
  if (!report) {
    return (
      <div className="grid min-h-dvh place-items-center bg-page p-4 text-sm text-muted-foreground">
        {didntLoad(reportQ) || !reportId ? (
          <div className="flex flex-col items-center gap-3">
            <DidntLoad what="The report" of={reportQ} variant="plain" />
            {back}
          </div>
        ) : (
          <p className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Loading the report…</p>
        )}
      </div>
    );
  }

  const metCount = report.items.filter((i) => i.met).length +
    report.custom_items.filter((i) => i.met).length;
  const totalCount = report.items.length + report.custom_items.length;

  return (
    <div className="min-h-dvh bg-page print:bg-white">
      {/* The paper form's own look. Its row colours print too, whatever the browser's setting. */}
      <style>{`
        .print-page { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; line-height: 1.35; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
        .print-page table { border-collapse: collapse; width: 100%; }
        .print-page td, .print-page th { border: 1px solid #999; padding: 4px 8px; }
        .print-page th { font-weight: bold; }
        /* A small phone: smaller words, or the tables run off the side. */
        @media screen and (max-width: 400px) {
          .print-page { font-size: 9.5pt; }
          .print-page td, .print-page th { padding: 3px 5px; }
        }
        /* On paper: the whole form on one sheet of A4. */
        @page { size: A4; margin: 12mm; }
        @media print {
          .no-print { display: none !important; }
          body { margin: 0; padding: 0; background: #fff; }
          .print-page { padding: 0 1px !important; font-size: 9.5pt; } /* 1px, or the tables' right-hand line is cut off */
          .print-page td, .print-page th { padding: 3px 6px; }
        }
      `}</style>

      <div className="no-print sticky top-0 z-10 border-b border-border bg-background pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-2">
          {back}
          <Button onClick={() => window.print()}><Printer /><span>Print<span className="max-sm:sr-only"> or save as PDF</span></span></Button>
        </div>
      </div>

      <div className="mx-auto max-w-4xl sm:p-6 print:max-w-none print:p-0">
      <div className="print-page bg-white p-4 text-black sm:p-8 sm:shadow-card print:shadow-none">

        {/* SFRS Logo */}
        <img
          src="/sfrs-logo.png"
          alt="Scottish Fire and Rescue Service"
          style={{ width: "100%", maxHeight: 70, objectFit: "cover", marginBottom: 16 }}
        />

        {/* Document Title */}
        <div style={{ textAlign: "center", marginBottom: 12 }}>
          <div style={{ fontWeight: "bold", fontSize: "14pt" }}>
            CITY OF GLASGOW LSO AREA PERFORMANCE
          </div>
          <div style={{ fontWeight: "bold", fontSize: "13pt", marginTop: 4 }}>
            WATCH BASED QUARTERLY CHECKLIST
          </div>
        </div>

        {/* Header table: Station / Watch / WC / Quarter */}
        <table style={{ marginBottom: 10 }}>
          <tbody>
            <tr>
              <td style={{ backgroundColor: "#BFBFBF", fontWeight: "bold", width: "18%" }}>Station</td>
              <td style={{ width: "32%" }}>{report.station_name}</td>
              <td style={{ backgroundColor: "#BFBFBF", fontWeight: "bold", width: "18%" }}>Watch</td>
              <td style={{ width: "32%" }}>{report.watch}</td>
            </tr>
            <tr>
              <td style={{ backgroundColor: "#BFBFBF", fontWeight: "bold" }}>Watch Commander</td>
              <td>{report.watch_commander_name}</td>
              <td style={{ backgroundColor: "#BFBFBF", fontWeight: "bold" }}>Quarter / Year</td>
              <td>{quarterLabel(report.quarter, report.financial_year)}</td>
            </tr>
          </tbody>
        </table>

        {/* Category legend */}
        <table style={{ marginBottom: 10 }}>
          <tbody>
            <tr>
              {CATEGORY_LEGEND.slice(0, 2).map((c) => (
                <Fragment key={c.label}>
                  <td style={{ backgroundColor: c.color, width: "6%" }}>&nbsp;</td>
                  <td style={{ width: "44%" }}>{c.label}</td>
                </Fragment>
              ))}
            </tr>
            <tr>
              {CATEGORY_LEGEND.slice(2, 4).map((c) => (
                <Fragment key={c.label}>
                  <td style={{ backgroundColor: c.color }}>&nbsp;</td>
                  <td>{c.label}</td>
                </Fragment>
              ))}
            </tr>
            <tr>
              {CATEGORY_LEGEND.slice(4, 6).map((c) => (
                <Fragment key={c.label}>
                  <td style={{ backgroundColor: c.color }}>&nbsp;</td>
                  <td>{c.label}</td>
                </Fragment>
              ))}
            </tr>
          </tbody>
        </table>

        {/* KPI table */}
        <table style={{ marginBottom: 10 }}>
          <thead>
            <tr style={{ backgroundColor: "#BFBFBF" }}>
              <th style={{ width: "8%" }}>KPI</th>
              <th style={{ width: "62%" }}>Description</th>
              <th style={{ width: "22%" }}>Target</th>
              <th style={{ width: "8%", textAlign: "center" }}>✓</th>
            </tr>
          </thead>
          <tbody>
            {report.items.map((item) => (
              <tr key={item.id} style={{ backgroundColor: `#${item.row_color}` }}>
                <td style={{ fontWeight: "bold", whiteSpace: "nowrap" }}>{item.kpi_code}</td>
                <td>{item.description}</td>
                <td>{item.target_text}</td>
                <td style={{ textAlign: "center", fontSize: "125%", lineHeight: 1 }}>
                  {item.met ? "✓" : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Other Actions */}
        <table style={{ marginBottom: 10 }}>
          <thead>
            <tr style={{ backgroundColor: "#BFBFBF" }}>
              <th colSpan={4} style={{ textAlign: "left" }}>
                OTHER ACTIONS AS DESIGNATED BY STATION COMMANDER (e.g. CybSafe Modules, Driving License Checks etc.)
              </th>
            </tr>
            <tr style={{ backgroundColor: "#BFBFBF" }}>
              <th style={{ width: "8%" }}>KPI</th>
              <th style={{ width: "62%" }}>Description</th>
              <th style={{ width: "22%" }}>Target</th>
              <th style={{ width: "8%", textAlign: "center" }}>✓</th>
            </tr>
          </thead>
          <tbody>
            {report.custom_items.length === 0 ? (
              // Render 5 blank rows matching the Word template
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                  <td>&nbsp;</td>
                </tr>
              ))
            ) : (
              <>
                {report.custom_items.map((item) => (
                  <tr key={item.id}>
                    <td>&nbsp;</td>
                    <td>{item.description}</td>
                    <td>{item.target_text ?? ""}</td>
                    <td style={{ textAlign: "center", fontSize: "125%", lineHeight: 1 }}>
                      {item.met ? "✓" : ""}
                    </td>
                  </tr>
                ))}
                {/* Pad to at least 5 rows */}
                {report.custom_items.length < 5 &&
                  Array.from({ length: 5 - report.custom_items.length }).map((_, i) => (
                    <tr key={`pad-${i}`}>
                      <td>&nbsp;</td>
                      <td>&nbsp;</td>
                      <td>&nbsp;</td>
                      <td>&nbsp;</td>
                    </tr>
                  ))}
              </>
            )}
          </tbody>
        </table>

        {/* Notes */}
        <table style={{ marginBottom: 10 }}>
          <tbody>
            <tr style={{ backgroundColor: "#BFBFBF" }}>
              <td style={{ fontWeight: "bold" }}>NOTES:</td>
            </tr>
            <tr>
              <td style={{ height: 120, verticalAlign: "top" }}>
                {report.notes ?? ""}
              </td>
            </tr>
          </tbody>
        </table>

      </div>
      <p className="no-print px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 text-center text-xs text-muted-foreground">
        {metCount} of {totalCount} met. {report.status === "submitted" ? "Marked as submitted" : "Still a draft"}.
      </p>
      </div>
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { DidntLoad } from "@/components/DidntLoad";
import { didntLoad } from "@/lib/loads";
import { useBackend } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertTriangle, CheckCircle2, XCircle, ChevronRight } from "lucide-react";

export function WCSkillsExpiryWidget() {
  const backend = useBackend();

  const q = useQuery({
    queryKey: ["wc-skills-expiring"],
    queryFn: async () => backend.skill.listExpiring(),
    refetchInterval: 5 * 60 * 1000, // refresh every 5 minutes
  });
  const { data } = q;
  const failed = didntLoad(q);

  if (!data && !failed) {
    return (
      <Card className="col-span-full">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-4 w-4" />
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-4">
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-8 w-16" />
          </div>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-3/4" />
        </CardContent>
      </Card>
    );
  }

  const skills = data?.skills ?? [];
  const expiredCount = data?.expired_count ?? 0;
  const warningCount = data?.warning_count ?? 0;
  const total = expiredCount + warningCount;

  const allClear = total === 0;

  return (
    <Card className={cn("col-span-full", expiredCount > 0 ? "border-t-2 border-t-red-500" : warningCount > 0 && "border-t-2 border-t-amber-500")}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <CardTitle className="text-sm font-medium">Skills and certificates running out</CardTitle>
          {!allClear && (
            <div className="flex gap-2">
              {expiredCount > 0 && (
                <Badge variant="danger"><XCircle />{expiredCount} expired</Badge>
              )}
              {warningCount > 0 && (
                <Badge variant="warning"><AlertTriangle />{warningCount} soon</Badge>
              )}
            </div>
          )}
        </div>
        <AlertTriangle
          className={`h-4 w-4 flex-shrink-0 ${
            expiredCount > 0
              ? "text-destructive"
              : warningCount > 0
              ? "text-warning"
              : "text-muted-foreground"
          }`}
        />
      </CardHeader>

      <CardContent>
        {failed ? (
          <DidntLoad what="The skills" of={q} />
        ) : allClear ? (
          <div className="flex items-center gap-2 text-sm">
            <CheckCircle2 className="h-4 w-4 text-success" />
            Everything is in date
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="plain w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-2 pr-4 text-left font-medium">Person</th>
                  <th className="py-2 pr-4 text-left font-medium">Skill or certificate</th>
                  <th className="py-2 pr-4 text-left font-medium">Runs out</th>
                  <th className="py-2 text-left font-medium">Status</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {skills.map((entry) => {
                  const isExpired = entry.status === "expired";
                  const daysAbs = Math.abs(entry.days_until_expiry ?? 0);

                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-muted/40 transition-colors"
                    >
                      <td className="py-2.5 pr-4 font-medium">
                        <Link
                          to={`/people/${entry.user_id}?tab=skills`}
                          className="hover:underline hover:text-primary transition-colors"
                        >
                          {entry.user_name}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-4 text-muted-foreground">
                        {entry.skill_name}
                      </td>
                      <td className="py-2.5 pr-4 text-muted-foreground">
                        {entry.expiry_date
                          ? new Date(entry.expiry_date).toLocaleDateString("en-GB", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })
                          : "—"}
                      </td>
                      <td className="py-2.5">
                        {isExpired ? (
                          <Badge variant="danger">
                            {entry.days_until_expiry !== undefined
                              ? `Expired ${daysAbs} day${daysAbs === 1 ? "" : "s"} ago`
                              : "Expired"}
                          </Badge>
                        ) : (
                          <Badge variant="warning">
                            {entry.days_until_expiry !== undefined
                              ? entry.days_until_expiry === 0
                                ? "Expires today"
                                : `${entry.days_until_expiry} day${entry.days_until_expiry === 1 ? "" : "s"} left`
                              : "Due for renewal"}
                          </Badge>
                        )}
                      </td>
                      <td className="py-2.5 pl-2">
                        <Link
                          to={`/people/${entry.user_id}?tab=skills`}
                          className="text-muted-foreground hover:text-primary transition-colors"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

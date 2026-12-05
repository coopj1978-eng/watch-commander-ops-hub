import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/lib/rbac";
import { useCanEditProfiles } from "@/lib/rbac";
import type { SkillRenewal, SkillStatus } from "~backend/skill/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { Plus, Edit, Trash2, AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { drivingSkill } from "@/lib/qualifications";
import { ukDate } from "@/lib/ukDate";

interface SkillsTabProps {
  profileId: number;
  userId?: string;
}

export default function SkillsTab({ profileId, userId }: SkillsTabProps) {
  const backend = useBackend();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canEdit = useCanEditProfiles();
  
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [editingSkill, setEditingSkill] = useState<SkillRenewal | null>(null);
  const [selectedSkill, setSelectedSkill] = useState("");
  const [customSkillName, setCustomSkillName] = useState("");
  const [acquiredDate, setAcquiredDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [reminderDate, setReminderDate] = useState("");
  const [notes, setNotes] = useState("");

  const { data: skillsData, isLoading } = useQuery({
    queryKey: ["skill-renewals", profileId],
    queryFn: async () => backend.skill.list({ profile_id: profileId }),
    enabled: !!profileId,
  });

  const { data: availableSkillsData } = useQuery({
    queryKey: ["dictionaries", "skills"],
    queryFn: async () => backend.dictionary.list({ type: "skill" }),
  });

  const { data: availableCertsData } = useQuery({
    queryKey: ["dictionaries", "certs"],
    queryFn: async () => backend.dictionary.list({ type: "cert" }),
  });

  // LGV and ERD are set on the driver pathway, so they aren't offered here.
  const availableSkills = (availableSkillsData?.items || []).filter((s) => !drivingSkill(s.value));
  const availableCerts = availableCertsData?.items || [];
  const allDictionaryItems = [...availableSkills, ...availableCerts];
  // A crewing qualification's skill also ticks it on Overview, and the People list shows skills.
  const invalidateSkills = () => {
    queryClient.invalidateQueries({ queryKey: ["skill-renewals", profileId] });
    queryClient.invalidateQueries({ queryKey: ["profile"] });
    queryClient.invalidateQueries({ queryKey: ["people"] });
  };
  const skills = (skillsData?.skills || []) as unknown as SkillRenewal[];

  const createSkillMutation = useMutation({
    mutationFn: async (data: { skill_name: string; acquired_date?: string; expiry_date?: string; reminder_date?: string; notes?: string }) => {
      const result = await backend.skill.create({
        profile_id: profileId,
        ...data,
      });

      if (data.reminder_date && userId) {
        try {
          await backend.calendar.create({
            title: `Skill Renewal Reminder: ${data.skill_name}`,
            description: `Reminder to renew ${data.skill_name} skill. Expires on ${data.expiry_date || 'N/A'}.`,
            event_type: "training",
            start_time: data.reminder_date,
            end_time: data.reminder_date,
            all_day: true,
            user_id: userId,
            is_watch_event: false,
            created_by: userId,
          });
        } catch (error) {
          console.error("Failed to create calendar reminder:", error);
        }
      }

      return result;
    },
    onSuccess: () => {
      invalidateSkills();
      toast({ title: "Skill added successfully" });
      handleCloseAddDialog();
    },
    onError: (error) => {
      console.error("Failed to create skill:", error);
      toast({
        title: "Failed to add skill",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
  });

  const updateSkillMutation = useMutation({
    mutationFn: async (data: { id: number; skill_name?: string; acquired_date?: string; expiry_date?: string; reminder_date?: string; notes?: string }) => {
      const { id, ...updates } = data;
      return await backend.skill.update(id, { ...updates });
    },
    onSuccess: () => {
      invalidateSkills();
      toast({ title: "Skill updated successfully" });
      handleCloseEditDialog();
    },
    onError: (error) => {
      console.error("Failed to update skill:", error);
      toast({
        title: "Failed to update skill",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
  });

  const deleteSkillMutation = useMutation({
    mutationFn: async (id: number) => {
      return await backend.skill.deleteSkillRenewal(id);
    },
    onSuccess: () => {
      invalidateSkills();
      toast({ title: "Skill deleted successfully" });
    },
    onError: (error) => {
      console.error("Failed to delete skill:", error);
      toast({
        title: "Failed to delete skill",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
  });

  const handleCloseAddDialog = () => {
    setShowAddDialog(false);
    setSelectedSkill("");
    setCustomSkillName("");
    setAcquiredDate("");
    setExpiryDate("");
    setReminderDate("");
    setNotes("");
  };

  const handleCloseEditDialog = () => {
    setShowEditDialog(false);
    setEditingSkill(null);
    setSelectedSkill("");
    setCustomSkillName("");
    setAcquiredDate("");
    setExpiryDate("");
    setReminderDate("");
    setNotes("");
  };

  const handleAddSkill = () => {
    const skillName = selectedSkill === "custom" ? customSkillName : selectedSkill;
    
    if (!skillName.trim()) {
      toast({
        title: "Skill name required",
        description: "Please enter a skill name",
        variant: "destructive",
      });
      return;
    }

    createSkillMutation.mutate({
      skill_name: skillName,
      acquired_date: acquiredDate || undefined,
      expiry_date: expiryDate || undefined,
      reminder_date: reminderDate || undefined,
      notes: notes || undefined,
    });
  };

  const handleEditSkill = () => {
    if (!editingSkill) return;

    const skillName = selectedSkill === "custom" ? customSkillName : selectedSkill;

    updateSkillMutation.mutate({
      id: editingSkill.id,
      skill_name: skillName || undefined,
      acquired_date: acquiredDate || undefined,
      expiry_date: expiryDate || undefined,
      reminder_date: reminderDate || undefined,
      notes: notes || undefined,
    });
  };

  const openEditDialog = (skill: SkillRenewal) => {
    setEditingSkill(skill);
    const isAvailableSkill = allDictionaryItems.some(s => s.value === skill.skill_name);
    setSelectedSkill(isAvailableSkill ? skill.skill_name : "custom");
    setCustomSkillName(isAvailableSkill ? "" : skill.skill_name);
    setAcquiredDate(skill.acquired_date ? new Date(skill.acquired_date).toISOString().split("T")[0] : "");
    setExpiryDate(skill.expiry_date ? new Date(skill.expiry_date).toISOString().split("T")[0] : "");
    setReminderDate(skill.reminder_date ? new Date(skill.reminder_date).toISOString().split("T")[0] : "");
    setNotes(skill.notes || "");
    setShowEditDialog(true);
  };

  const getStatusBadge = (status?: SkillStatus, daysUntilExpiry?: number) => {
    if (!status) return null;

    if (status === "expired") {
      return (
        <Badge className="bg-red-500/10 text-destructive">
          <XCircle className="h-3 w-3 mr-1" />
          Expired
        </Badge>
      );
    } else if (status === "warning") {
      return (
        <Badge className="bg-yellow-500/10 text-warning">
          <AlertTriangle className="h-3 w-3 mr-1" />
          Expires in {daysUntilExpiry} days
        </Badge>
      );
    } else {
      return (
        <Badge className="bg-green-500/10 text-success">
          <CheckCircle2 className="h-3 w-3 mr-1" />
          Valid
        </Badge>
      );
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">Skills & Certifications</h3>
        {canEdit && (
          <Button onClick={() => setShowAddDialog(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Add Skill / Cert
          </Button>
        )}
      </div>

      {isLoading ? (
        <div>Loading skills…</div>
      ) : skills.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-muted-foreground">No skills recorded</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          {/* On a phone each skill is a few stacked lines (same cells, placed
              on a small grid: name and status on top, dates under, buttons
              down the right) so nothing scrolls sideways. */}
          <div className="overflow-x-auto">
          <Table className="max-sm:block">
            <TableHeader className="max-sm:hidden">
              <TableRow>
                <TableHead>Skill</TableHead>
                <TableHead>Acquired</TableHead>
                <TableHead>Expiry</TableHead>
                <TableHead>Reminder</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Notes</TableHead>
                {canEdit && <TableHead>Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody className="max-sm:block">
              {skills.map((skill) => (
                <TableRow key={skill.id} className="max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto_auto] max-sm:items-center max-sm:gap-x-2 max-sm:gap-y-0.5 max-sm:px-4 max-sm:py-3">
                  <TableCell className="font-medium max-sm:col-start-1 max-sm:row-start-1 max-sm:whitespace-normal max-sm:p-0">
                    {skill.skill_name}
                    {drivingSkill(skill.skill_name) && <span className="block text-[11px] font-normal text-muted-foreground">Set on the driver pathway</span>}
                  </TableCell>
                  <TableCell className={`max-sm:col-span-2 max-sm:col-start-1 max-sm:p-0 max-sm:text-xs max-sm:text-muted-foreground max-sm:before:content-['Acquired_'] ${skill.acquired_date ? "" : "max-sm:hidden"}`}>
                    {ukDate(skill.acquired_date, "-")}
                  </TableCell>
                  <TableCell className={`max-sm:col-span-2 max-sm:col-start-1 max-sm:p-0 max-sm:text-xs max-sm:text-muted-foreground max-sm:before:content-['Expires_'] ${skill.expiry_date ? "" : "max-sm:hidden"}`}>
                    {ukDate(skill.expiry_date, "-")}
                  </TableCell>
                  <TableCell className="max-sm:hidden">
                    {ukDate(skill.reminder_date, "-")}
                  </TableCell>
                  <TableCell className="max-sm:col-start-2 max-sm:row-start-1 max-sm:p-0">
                    {getStatusBadge(skill.status, skill.days_until_expiry)}
                  </TableCell>
                  <TableCell className={`max-w-xs truncate max-sm:col-span-3 max-sm:col-start-1 max-sm:max-w-none max-sm:whitespace-normal max-sm:p-0 max-sm:text-xs max-sm:text-muted-foreground ${skill.notes ? "" : "max-sm:hidden"}`}>{skill.notes || "-"}</TableCell>
                  {canEdit && (
                    <TableCell className="max-sm:col-start-3 max-sm:row-span-3 max-sm:row-start-1 max-sm:self-center max-sm:p-0">
                      <div className="flex gap-2 max-sm:gap-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditDialog(skill)}
                          aria-label={`Change ${skill.skill_name}`}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        {!drivingSkill(skill.skill_name) && <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            if (confirm(`Delete skill "${skill.skill_name}"?`)) {
                              deleteSkillMutation.mutate(skill.id);
                            }
                          }}
                          aria-label={`Delete ${skill.skill_name}`}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        </Card>
      )}

      <Dialog open={showAddDialog} onOpenChange={handleCloseAddDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Skill / Certification</DialogTitle>
            <DialogDescription>Add a new skill or certification with optional renewal tracking</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Skill / Certification</Label>
              <Select value={selectedSkill} onValueChange={setSelectedSkill}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select skill or certification" />
                </SelectTrigger>
                <SelectContent>
                  {availableSkills.length > 0 && (
                    <>
                      <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Skills
                      </div>
                      {availableSkills.map((skill) => (
                        <SelectItem key={`skill-${skill.value}`} value={skill.value}>
                          {skill.value}
                        </SelectItem>
                      ))}
                    </>
                  )}
                  {availableCerts.length > 0 && (
                    <>
                      <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider border-t mt-1 pt-2">
                        Certifications
                      </div>
                      {availableCerts.map((cert) => (
                        <SelectItem key={`cert-${cert.value}`} value={cert.value}>
                          {cert.value}
                        </SelectItem>
                      ))}
                    </>
                  )}
                  {availableSkills.length === 0 && availableCerts.length === 0 && (
                    <div className="px-2 py-2 text-sm text-muted-foreground">
                      No dictionary entries yet. Add skills/certs in Settings → Dictionaries.
                    </div>
                  )}
                  <div className="border-t mt-1" />
                  <SelectItem value="custom">+ Custom Entry</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {selectedSkill === "custom" && (
              <div>
                <Label>Custom Name</Label>
                <Input aria-label="Skill or certification name"
                  value={customSkillName}
                  onChange={(e) => setCustomSkillName(e.target.value)}
                  placeholder="Enter skill or certification name"
                  className="mt-1"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Acquired Date</Label>
                <Input aria-label="Date acquired"
                  type="date"
                  value={acquiredDate}
                  onChange={(e) => setAcquiredDate(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label>Expiry Date</Label>
                <Input aria-label="Expiry date"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => {
                    const newExpiryDate = e.target.value;
                    setExpiryDate(newExpiryDate);
                    if (newExpiryDate) {
                      const expiry = new Date(newExpiryDate);
                      const reminder = new Date(expiry);
                      reminder.setDate(reminder.getDate() - 30);
                      setReminderDate(reminder.toISOString().split('T')[0]);
                    } else {
                      setReminderDate('');
                    }
                  }}
                  className="mt-1"
                />
              </div>
              <div>
                <Label>Reminder Date (auto: 30 days before expiry)</Label>
                <Input aria-label="Reminder date"
                  type="date"
                  value={reminderDate}
                  onChange={(e) => setReminderDate(e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>

            <div>
              <Label>Notes</Label>
              <Textarea aria-label="Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional notes"
                className="mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={handleCloseAddDialog}>
              Cancel
            </Button>
            <Button onClick={handleAddSkill} disabled={createSkillMutation.isPending}>
              {createSkillMutation.isPending ? "Adding…" : "Add"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showEditDialog} onOpenChange={handleCloseEditDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Skill / Certification</DialogTitle>
            <DialogDescription>Update skill or certification information and renewal dates</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Skill / Certification</Label>
              <Select value={selectedSkill} onValueChange={setSelectedSkill} disabled={!!editingSkill && !!drivingSkill(editingSkill.skill_name)}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select skill or certification" />
                </SelectTrigger>
                <SelectContent>
                  {availableSkills.length > 0 && (
                    <>
                      <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Skills
                      </div>
                      {availableSkills.map((skill) => (
                        <SelectItem key={`skill-${skill.value}`} value={skill.value}>
                          {skill.value}
                        </SelectItem>
                      ))}
                    </>
                  )}
                  {availableCerts.length > 0 && (
                    <>
                      <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider border-t mt-1 pt-2">
                        Certifications
                      </div>
                      {availableCerts.map((cert) => (
                        <SelectItem key={`cert-${cert.value}`} value={cert.value}>
                          {cert.value}
                        </SelectItem>
                      ))}
                    </>
                  )}
                  <div className="border-t mt-1" />
                  <SelectItem value="custom">+ Custom Entry</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {selectedSkill === "custom" && (
              <div>
                <Label>Custom Name</Label>
                <Input aria-label="Skill or certification name"
                  value={customSkillName}
                  onChange={(e) => setCustomSkillName(e.target.value)}
                  placeholder="Enter skill or certification name"
                  className="mt-1"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Acquired Date</Label>
                <Input aria-label="Date acquired"
                  type="date"
                  value={acquiredDate}
                  onChange={(e) => setAcquiredDate(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label>Expiry Date</Label>
                <Input aria-label="Expiry date"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => {
                    const newExpiryDate = e.target.value;
                    setExpiryDate(newExpiryDate);
                    if (newExpiryDate) {
                      const expiry = new Date(newExpiryDate);
                      const reminder = new Date(expiry);
                      reminder.setDate(reminder.getDate() - 30);
                      setReminderDate(reminder.toISOString().split('T')[0]);
                    } else {
                      setReminderDate('');
                    }
                  }}
                  className="mt-1"
                />
              </div>
              <div>
                <Label>Reminder Date (auto: 30 days before expiry)</Label>
                <Input aria-label="Reminder date"
                  type="date"
                  value={reminderDate}
                  onChange={(e) => setReminderDate(e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>

            <div>
              <Label>Notes</Label>
              <Textarea aria-label="Notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional notes"
                className="mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={handleCloseEditDialog}>
              Cancel
            </Button>
            <Button onClick={handleEditSkill} disabled={updateSkillMutation.isPending}>
              {updateSkillMutation.isPending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

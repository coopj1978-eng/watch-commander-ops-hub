import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useBackend } from "@/lib/rbac";
import type { DictionaryType } from "~backend/dictionary/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import { useConfirm } from "@/components/ConfirmBox";
import { useIsWC } from "@/lib/rbac";
import { useAuth } from "@/App";
import { Loader2, Plus, Pencil, Trash2, X, Check, BookOpen, Award, Lock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { ukDate } from "@/lib/ukDate";

interface DictionaryManagerProps {
  type: DictionaryType;
  title?: string;
  description?: string;
  icon?: React.ReactNode;
  isOpen?: boolean;
  onClose?: () => void;
}

export function DictionaryManager({ type, title, description, icon, isOpen, onClose }: DictionaryManagerProps) {
  const backend = useBackend();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const isWC = useIsWC();
  const { user } = useAuth();

  const [newValue, setNewValue] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");

  const { data: dictionaries, isLoading } = useQuery({
    queryKey: ["dictionaries", type],
    queryFn: async () => {
      const response = await backend.dictionary.list({ type });
      return response.items;
    },
  });

  const createMutation = useMutation({
    mutationFn: async (value: string) => {
      return await backend.dictionary.create({ type, value });
    },
    onSuccess: async (data) => {
      if (user?.id) {
        try {
          await backend.admin.createActivityLog({
            actor_user_id: user.id,
            action: "create_dictionary",
            entity_type: "dictionary",
            entity_id: data.id.toString(),
            metadata: { type, value: data.value },
          });
        } catch (error) {
          console.error("Failed to log activity:", error);
        }
      }

      toast({
        title: `${type === "skill" ? "Skill" : "Certification"} added`,
        description: "Dictionary entry has been created successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["dictionaries", type] });
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      setNewValue("");
    },
    onError: (error) => {
      console.error("Failed to create dictionary entry:", error);
      toast({
        title: "Failed to add entry",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, value }: { id: number; value: string }) => {
      return await backend.dictionary.update(id, { value });
    },
    onSuccess: async (data) => {
      if (user?.id) {
        try {
          await backend.admin.createActivityLog({
            actor_user_id: user.id,
            action: "update_dictionary",
            entity_type: "dictionary",
            entity_id: data.id.toString(),
            metadata: { type, value: data.value },
          });
        } catch (error) {
          console.error("Failed to log activity:", error);
        }
      }

      toast({
        title: "Entry updated",
        description: "Dictionary entry has been updated successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["dictionaries", type] });
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      setEditingId(null);
      setEditValue("");
    },
    onError: (error) => {
      console.error("Failed to update dictionary entry:", error);
      toast({
        title: "Failed to update entry",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      return await backend.dictionary.deleteDictionary(id);
    },
    onSuccess: async (_, id) => {
      if (user?.id) {
        try {
          await backend.admin.createActivityLog({
            actor_user_id: user.id,
            action: "delete_dictionary",
            entity_type: "dictionary",
            entity_id: id.toString(),
            metadata: { type },
          });
        } catch (error) {
          console.error("Failed to log activity:", error);
        }
      }

      toast({
        title: "Entry deleted",
        description: "Dictionary entry has been removed successfully",
      });
      queryClient.invalidateQueries({ queryKey: ["dictionaries", type] });
      queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (error) => {
      console.error("Failed to delete dictionary entry:", error);
      toast({
        title: "Failed to delete entry",
        description: error instanceof Error ? error.message : "Check your connection and try again.",
        variant: "destructive",
      });
    },
  });

  const handleCreate = () => {
    if (!newValue.trim()) return;
    createMutation.mutate(newValue.trim());
  };

  const handleStartEdit = (id: number, value: string) => {
    setEditingId(id);
    setEditValue(value);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditValue("");
  };

  const handleSaveEdit = (id: number) => {
    if (!editValue.trim()) return;
    updateMutation.mutate({ id, value: editValue.trim() });
  };

  const handleDelete = async (id: number, name: string) => {
    if (await confirm({ title: `Delete “${name}”?`, body: "It may still be on someone's profile.", yes: "Delete" })) {
      deleteMutation.mutate(id);
    }
  };

  const defaultTitle = type === "skill" ? "Skills" : "Certifications";
  const defaultDescription = type === "skill" 
    ? "The skills that can go on a firefighter's profile"
    : "The certifications that can go on a firefighter's profile";
  const defaultIcon = type === "skill" ? <BookOpen className="h-5 w-5" /> : <Award className="h-5 w-5" />;

  const content = (
    <>
      {isWC && (
        <div className="flex gap-2 mb-4">
          <div className="flex-1">
            <Input aria-label={type === "skill" ? "New skill" : "New certification"}
              placeholder={type === "skill" ? "A new skill" : "A new certification"}
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleCreate();
                }
              }}
            />
          </div>
          <Button
            onClick={handleCreate}
            disabled={!newValue.trim() || createMutation.isPending}
          >
            {createMutation.isPending ? <Loader2 className="animate-spin" /> : <Plus />}Add
          </Button>
        </div>
      )}

      {!isWC && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground mb-4">
          <Lock className="h-4 w-4" />
          <span>Read-only (Watch Commander access required)</span>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : (
        <div className="min-w-0 overflow-hidden rounded-xl border">
          <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{type === "skill" ? "Skill" : "Certification"}</TableHead>
                <TableHead>Status</TableHead>
                {/* A phone hasn't room for the date and the buttons; the buttons win. */}
                <TableHead className="hidden sm:table-cell">Added</TableHead>
                {isWC && <TableHead className="w-[100px]"><span className="sr-only">Change or delete</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {!dictionaries || dictionaries.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={isWC ? 4 : 3} className="text-center py-8 text-muted-foreground">
                    No entries yet. {isWC && "Add one above to get started."}
                  </TableCell>
                </TableRow>
              ) : (
                dictionaries.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      {editingId === item.id ? (
                        <Input aria-label="Name"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleSaveEdit(item.id);
                            }
                            if (e.key === "Escape") {
                              handleCancelEdit();
                            }
                          }}
                          autoFocus
                        />
                      ) : (
                        <span className="font-medium">{item.value}</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {item.active ? <span className="text-sm text-muted-foreground">Active</span> : <Badge variant="outline">Inactive</Badge>}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground text-sm sm:table-cell">
                      {ukDate(item.created_at)}
                    </TableCell>
                    {isWC && (
                      <TableCell>
                        {editingId === item.id ? (
                          <div className="flex justify-end gap-1">
                            <Button aria-label="Save changes"
                              size="sm"
                              variant="ghost"
                              onClick={() => handleSaveEdit(item.id)}
                              disabled={!editValue.trim() || updateMutation.isPending}
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button aria-label="Cancel editing"
                              size="sm"
                              variant="ghost"
                              onClick={handleCancelEdit}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <div className="flex justify-end gap-1">
                            <Button aria-label="Edit"
                              size="sm"
                              variant="ghost"
                              onClick={() => handleStartEdit(item.id, item.value)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button aria-label="Delete"
                              size="sm"
                              variant="ghost"
                              onClick={() => handleDelete(item.id, item.value)}
                              disabled={deleteMutation.isPending}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          </div>
        </div>
      )}
    </>
  );
  
  if (isOpen !== undefined && onClose) {
    return (
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {icon || defaultIcon}
              {title || defaultTitle}
            </DialogTitle>
            <DialogDescription>{description || defaultDescription}</DialogDescription>
          </DialogHeader>
          {content}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {icon || defaultIcon}
          {title || defaultTitle}
        </CardTitle>
        <CardDescription>{description || defaultDescription}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {content}
      </CardContent>
    </Card>
  );
}

export default DictionaryManager;

export function DictionariesManager() {
  return (
    <div className="space-y-6">
      <DictionaryManager
        type="skill"
        title="Skills"
        description="The skills that can go on a firefighter's profile."
        icon={<BookOpen className="h-5 w-5" />}
      />
      <DictionaryManager
        type="cert"
        title="Certifications"
        description="The certifications that can go on a firefighter's profile."
        icon={<Award className="h-5 w-5" />}
      />
    </div>
  );
}

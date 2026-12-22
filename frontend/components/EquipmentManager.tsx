import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Loader2, MoreHorizontal, Package, Pencil, Plus, Trash2 } from "lucide-react";
import type { appliance } from "@/client";
import backend from "@/lib/backend";
import { CATEGORY_LABELS, kitSections, lockersOf, moveItem, moveSection, shelvesOf } from "@/lib/kitList";
import { useIsWatchCommander } from "@/lib/rbac";
import { useConfirm } from "@/components/ConfirmBox";
import { EmptyState } from "@/components/EmptyState";
import { KitLocker, KitLockers, KitShelf } from "@/components/KitLocker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/use-toast";

// The kit list editor (Nov 2026): an appliance's kit by locker (or cab) and
// shelf, as the J4 folder has it and as the J4 check walks it. A WC or CC
// adds, changes and reorders; headings can be renamed; a WC removes.

type Item = appliance.EquipmentItem;

interface EquipmentManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applianceId: number;
  applianceName: string;
}

/** More kit than this and the list shows one locker at a time. */
const LONG_LIST = 30;

interface ItemForm {
  /** The item being changed; none when adding. */
  id?: number;
  name: string;
  category: string;
  serial_number: string;
  quantity: number;
  locker: string;
  shelf: string;
}
const BLANK: ItemForm = { name: "", category: "Other", serial_number: "", quantity: 1, locker: "", shelf: "" };

/** A heading being renamed or removed: a locker, or one shelf of it. */
interface Heading {
  locker: string;
  shelf?: string;
  count: number;
}
const lockerKey = (name: string) => `locker:${name.trim().toLowerCase()}`;

export default function EquipmentManager({ open, onOpenChange, applianceId, applianceName }: EquipmentManagerProps) {
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const isWC = useIsWatchCommander();
  const [form, setForm] = useState<ItemForm | null>(null);
  const [renaming, setRenaming] = useState<Heading | null>(null);
  // Which lockers are open; null until one is opened or closed by hand.
  const [opened, setOpened] = useState<ReadonlySet<string> | null>(null);

  const { data, isError, refetch } = useQuery({
    queryKey: ["equipment", applianceId],
    queryFn: () => backend.appliance.listEquipment({ appliance_id: applianceId }),
    enabled: open,
  });
  const items = data?.items ?? [];
  const sections = kitSections(items);
  const lockerSections = sections.filter((s) => s.isLocker);
  const longList = items.length > LONG_LIST;
  const startsOpen = longList ? [] : sections.map((s) => s.key);
  const isOpen = (key: string) => (opened ? opened.has(key) : !longList);
  const toggle = (key: string) =>
    setOpened((was) => {
      const next = new Set(was ?? startsOpen);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["equipment", applianceId] });
  const failed = (title: string) => (e: unknown) =>
    toast({ title, description: e instanceof Error ? e.message : "Check your connection and try again.", variant: "destructive" });

  const saveItem = useMutation({
    mutationFn: async (f: ItemForm) => {
      const fields = {
        name: f.name.trim(),
        category: f.category as any,
        quantity: f.quantity,
        // "" takes an item out of its locker, or off its shelf.
        locker: f.locker.trim(),
        shelf: f.locker.trim() ? f.shelf.trim() : "",
      };
      return f.id
        ? backend.appliance.updateEquipment(f.id, { ...fields, serial_number: f.serial_number.trim() })
        : backend.appliance.createEquipment({ appliance_id: applianceId, ...fields, serial_number: f.serial_number.trim() || undefined });
    },
    onSuccess: (_d, f) => {
      refresh();
      toast({ title: f.id ? "Item changed" : `${f.name.trim()} added` });
      // Show the locker it went into.
      if (f.locker.trim()) setOpened((was) => new Set([...(was ?? startsOpen), lockerKey(f.locker)]));
      setForm(null);
    },
    onError: failed("Couldn't save it"),
  });

  const removeItem = useMutation({
    mutationFn: (id: number) => backend.appliance.deleteEquipment(id),
    onSuccess: () => { refresh(); toast({ title: "Item removed" }); setForm(null); },
    onError: failed("Couldn't remove it"),
  });
  const askRemoveItem = async (item: { id?: number; name: string }) => {
    const sure = await confirm({
      title: `Remove ${item.name}?`,
      body: "It comes off the kit list and stops being checked. Past checks keep their record of it.",
      yes: "Remove",
    });
    if (sure && item.id) removeItem.mutate(item.id);
  };

  const renameHeading = useMutation({
    mutationFn: ({ heading, to }: { heading: Heading; to: string }) =>
      backend.appliance.renameSection({
        appliance_id: applianceId, locker: heading.locker, ...(heading.shelf !== undefined ? { shelf: heading.shelf } : {}), new_name: to,
      }),
    onSuccess: (_d, { heading, to }) => {
      refresh();
      toast({ title: "Renamed" });
      // Keep a renamed locker open.
      if (heading.shelf === undefined) {
        setOpened((was) => {
          if (!was?.has(lockerKey(heading.locker))) return was;
          const next = new Set(was);
          next.delete(lockerKey(heading.locker));
          return next.add(lockerKey(to));
        });
      }
      setRenaming(null);
    },
    onError: failed("Couldn't rename it"),
  });

  const removeHeading = useMutation({
    mutationFn: (h: Heading) =>
      backend.appliance.removeSection({ appliance_id: applianceId, locker: h.locker, ...(h.shelf !== undefined ? { shelf: h.shelf } : {}) }),
    onSuccess: (d) => { refresh(); toast({ title: `${d.removed} ${d.removed === 1 ? "item" : "items"} removed` }); },
    onError: failed("Couldn't remove it"),
  });
  const askRemoveHeading = async (h: Heading) => {
    const sure = await confirm({
      title: `Remove ${h.shelf !== undefined ? `${h.shelf} in ${h.locker}` : h.locker}?`,
      body: h.count === 1
        ? "This takes its one item off the kit list, so it stops being checked. Past checks keep their record of it."
        : `This takes all ${h.count} of its items off the kit list, so they stop being checked. Past checks keep their record of them.`,
      yes: "Remove",
    });
    if (sure) removeHeading.mutate(h);
  };

  const reorder = useMutation({
    mutationFn: (ids: number[]) => backend.appliance.reorderEquipment({ appliance_id: applianceId, ids }),
    onSuccess: refresh,
    onError: failed("Couldn't move it"),
  });
  const move = (ids: number[] | null) => { if (ids && !reorder.isPending) reorder.mutate(ids); };

  const editItem = (item: Item) =>
    setForm({
      id: item.id, name: item.name, category: item.category, serial_number: item.serial_number || "",
      quantity: item.quantity, locker: item.locker || "", shelf: item.shelf || "",
    });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent pinned className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{applianceName} kit list</DialogTitle>
            <DialogDescription>By locker and shelf, in the order the J4 check goes round. Changes count from the next check.</DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-3">
            {isError ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                The kit list didn't load. <button type="button" className="tap font-medium text-brand hover:underline" onClick={() => refetch()}>Try again</button>
              </p>
            ) : !data ? (
              <div className="space-y-2">{[...Array(7)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
            ) : items.length === 0 ? (
              <EmptyState
                icon={Package}
                variant="plain"
                title="Nothing on the kit list yet"
                description="Add the first item, and say which locker or cab it's kept in."
                action={<Button onClick={() => setForm(BLANK)}><Plus />Add an item</Button>}
              />
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">
                    {items.length} {items.length === 1 ? "item" : "items"}
                    {lockerSections.length > 0 && ` in ${lockerSections.length} ${lockerSections.length === 1 ? "locker" : "lockers and cabs"}`}
                  </p>
                  <Button onClick={() => setForm(BLANK)}><Plus />Add an item</Button>
                </div>
                <KitLockers>
                  {sections.map((section) => {
                    const at = lockerSections.findIndex((s) => s.key === section.key);
                    const whole: Heading = { locker: section.name, count: section.count };
                    return (
                      <KitLocker
                        key={section.key}
                        name={section.name}
                        about={section.isLocker
                          ? `${section.count} ${section.count === 1 ? "item" : "items"}`
                          : `${section.count} with no locker yet. Change an item to say where it's kept.`}
                        open={isOpen(section.key)}
                        onToggle={() => toggle(section.key)}
                        menu={section.isLocker && (
                          <RowMenu label={`More for ${section.name}`}>
                            <DropdownMenuItem onSelect={() => setForm({ ...BLANK, locker: section.name })}><Plus /> Add an item here</DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setRenaming(whole)}><Pencil /> Rename</DropdownMenuItem>
                            <DropdownMenuItem disabled={at <= 0} onSelect={() => move(moveSection(sections, section.key, -1))}><ArrowUp /> Move up</DropdownMenuItem>
                            <DropdownMenuItem disabled={at >= lockerSections.length - 1} onSelect={() => move(moveSection(sections, section.key, 1))}><ArrowDown /> Move down</DropdownMenuItem>
                            {isWC && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onSelect={() => askRemoveHeading(whole)}><Trash2 /> Remove with its items…</DropdownMenuItem>
                              </>
                            )}
                          </RowMenu>
                        )}
                      >
                        {section.shelves.map((shelf) => {
                          const part: Heading = { locker: section.name, shelf: shelf.name, count: shelf.items.length };
                          return (
                            <KitShelf
                              key={shelf.name || "_"}
                              name={section.isLocker ? shelf.name || (section.shelves.length > 1 ? "No shelf" : undefined) : undefined}
                              menu={shelf.name && (
                                <RowMenu label={`More for ${shelf.name} in ${section.name}`} small>
                                  <DropdownMenuItem onSelect={() => setForm({ ...BLANK, locker: section.name, shelf: shelf.name })}><Plus /> Add an item here</DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => setRenaming(part)}><Pencil /> Rename</DropdownMenuItem>
                                  {isWC && (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem variant="destructive" onSelect={() => askRemoveHeading(part)}><Trash2 /> Remove with its items…</DropdownMenuItem>
                                    </>
                                  )}
                                </RowMenu>
                              )}
                            >
                              {shelf.items.map((item, n) => (
                                <li key={item.id} className="flex min-h-11 items-center gap-2 py-1 pl-4 pr-2 text-sm">
                                  <span className="min-w-0 flex-1 break-words">
                                    <span className="font-medium">{item.name}</span>
                                    {item.quantity > 1 && <span className="text-muted-foreground"> × {item.quantity}</span>}
                                    {item.serial_number && !item.name.includes(item.serial_number) && (
                                      <span className="block text-xs text-muted-foreground">Serial {item.serial_number}</span>
                                    )}
                                  </span>
                                  <RowMenu label={`Change or move ${item.name}`}>
                                    <DropdownMenuItem onSelect={() => editItem(item)}><Pencil /> Change</DropdownMenuItem>
                                    <DropdownMenuItem disabled={n === 0} onSelect={() => move(moveItem(sections, item.id, -1))}><ArrowUp /> Move up</DropdownMenuItem>
                                    <DropdownMenuItem disabled={n === shelf.items.length - 1} onSelect={() => move(moveItem(sections, item.id, 1))}><ArrowDown /> Move down</DropdownMenuItem>
                                    {isWC && (
                                      <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem variant="destructive" onSelect={() => askRemoveItem(item)}><Trash2 /> Remove…</DropdownMenuItem>
                                      </>
                                    )}
                                  </RowMenu>
                                </li>
                              ))}
                            </KitShelf>
                          );
                        })}
                      </KitLocker>
                    );
                  })}
                </KitLockers>
              </>
            )}
          </DialogBody>

          <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent pinned className="sm:max-w-md">
          {form && (
            <ItemBox
              start={form}
              items={items}
              saving={saveItem.isPending}
              onCancel={() => setForm(null)}
              onSave={(f) => saveItem.mutate(f)}
              onRemove={form.id && isWC ? () => askRemoveItem(form) : undefined}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent pinned className="sm:max-w-sm">
          {renaming && (
            <RenameBox
              heading={renaming}
              saving={renameHeading.isPending}
              onCancel={() => setRenaming(null)}
              onSave={(to) => renameHeading.mutate({ heading: renaming, to })}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The "…" at the end of a row. */
function RowMenu({ label, small, children }: { label: string; small?: boolean; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={label} className={small ? "h-8 w-9 text-muted-foreground" : "text-muted-foreground"}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Add or change one item. */
function ItemBox({ start, items, saving, onCancel, onSave, onRemove }: {
  start: ItemForm;
  items: Item[];
  saving: boolean;
  onCancel: () => void;
  onSave: (form: ItemForm) => void;
  onRemove?: () => void;
}) {
  const [form, setForm] = useState(start);
  const set = (changes: Partial<ItemForm>) => setForm((was) => ({ ...was, ...changes }));
  const valid = form.name.trim().length > 0 && form.quantity >= 1;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{form.id ? "Change this item" : "Add an item"}</DialogTitle>
        <DialogDescription>
          {form.id ? "Changing the locker or shelf moves it there." : "To start a new locker, cab or shelf, type its name."}
        </DialogDescription>
      </DialogHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !saving) onSave(form); }}>
        <DialogBody>
          <Field label="Name">
            <Input value={form.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Salvage Sheets" autoComplete="off" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="How many">
              <Input type="number" inputMode="numeric" min={1} value={form.quantity} onFocus={(e) => e.target.select()} onChange={(e) => set({ quantity: parseInt(e.target.value) || 0 })} />
            </Field>
            <Field label="Type">
              <Select value={form.category} onValueChange={(category) => set({ category })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(CATEGORY_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>
          <Field label="Locker or cab">
            <Input list="kit-lockers" value={form.locker} maxLength={80} onChange={(e) => set({ locker: e.target.value })} placeholder="e.g. Front Cab" autoComplete="off" />
          </Field>
          <datalist id="kit-lockers">{lockersOf(items).map((l) => <option key={l} value={l} />)}</datalist>
          <Field label="Shelf" optional>
            <Input list="kit-shelves" value={form.shelf} maxLength={80} disabled={!form.locker.trim()} onChange={(e) => set({ shelf: e.target.value })} placeholder="e.g. Shelf 3" autoComplete="off" />
          </Field>
          <datalist id="kit-shelves">{shelvesOf(items, form.locker).map((s) => <option key={s} value={s} />)}</datalist>
          <Field label="Serial or set number" optional>
            <Input value={form.serial_number} maxLength={60} onChange={(e) => set({ serial_number: e.target.value })} autoComplete="off" />
          </Field>
        </DialogBody>
        <DialogFooter>
          {onRemove && <Button type="button" variant="destructive-ghost" className="sm:mr-auto" onClick={onRemove}>Remove</Button>}
          <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          <Button type="submit" disabled={!valid || saving}>{saving && <Loader2 className="animate-spin" />}{form.id ? "Save" : "Add"}</Button>
        </DialogFooter>
      </form>
    </>
  );
}

/** Rename a locker, a cab or a shelf. */
function RenameBox({ heading, saving, onCancel, onSave }: { heading: Heading; saving: boolean; onCancel: () => void; onSave: (to: string) => void }) {
  const now = heading.shelf ?? heading.locker;
  const [to, setTo] = useState(now);
  const valid = to.trim().length > 0 && to.trim() !== now;
  return (
    <>
      <DialogHeader>
        <DialogTitle>Rename {now}</DialogTitle>
        <DialogDescription>Its items stay as they are.</DialogDescription>
      </DialogHeader>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); if (valid && !saving) onSave(to.trim()); }}>
        <DialogBody>
          <Field label="New name"><Input value={to} maxLength={80} onChange={(e) => setTo(e.target.value)} autoComplete="off" /></Field>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          <Button type="submit" disabled={!valid || saving}>{saving && <Loader2 className="animate-spin" />}Save</Button>
        </DialogFooter>
      </form>
    </>
  );
}

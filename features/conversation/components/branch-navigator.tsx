"use client";

import * as React from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  GitBranchIcon,
  GitBranchPlusIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BranchSummary } from "@/features/branches/types";
import { cn } from "@/lib/utils";

type BranchNavigatorProps = {
  branches: BranchSummary[];
  activeBranchId: string;
  latestMessageId?: string;
  isBusy?: boolean;
  onSwitchBranch: (branchId: string) => void;
  onCreateBranch: (messageId: string, name?: string) => void;
  onRenameBranch: (branchId: string, name: string) => void;
  onDeleteBranch: (branchId: string) => void;
};

/** Computes indentation depth for a branch inside its conversation tree. */
function getBranchDepth(
  branch: BranchSummary,
  branchMap: Map<string, BranchSummary>
): number {
  let depth = 0;
  const visited = new Set<string>([branch.id]);
  let parentId = branch.parentBranchId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    depth += 1;
    parentId = branchMap.get(parentId)?.parentBranchId ?? null;
  }
  return Math.min(depth, 4);
}

/**
 * Header branch switcher and management menu (switch, create, rename, delete).
 */
export function BranchNavigator({
  branches,
  activeBranchId,
  latestMessageId,
  isBusy = false,
  onSwitchBranch,
  onCreateBranch,
  onRenameBranch,
  onDeleteBranch,
}: BranchNavigatorProps) {
  const [renameTarget, setRenameTarget] = React.useState<BranchSummary | null>(
    null
  );
  const [renameValue, setRenameValue] = React.useState("");
  const [deleteTarget, setDeleteTarget] = React.useState<BranchSummary | null>(
    null
  );

  const branchMap = React.useMemo(
    () => new Map(branches.map((branch) => [branch.id, branch])),
    [branches]
  );

  const activeBranch =
    branchMap.get(activeBranchId) ??
    branches.find((b) => b.isDefault) ??
    branches[0];

  function openRename(branch: BranchSummary) {
    setRenameTarget(branch);
    setRenameValue(branch.name);
  }

  function submitRename(event: React.FormEvent) {
    event.preventDefault();
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    onRenameBranch(renameTarget.id, trimmed);
    setRenameTarget(null);
  }

  return (
    <>
      <div className="flex items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy || branches.length === 0}
                className="h-8 gap-1.5 rounded-full px-3 text-xs font-medium"
                aria-label={`Current branch: ${activeBranch?.name ?? "Main"}`}
              />
            }
          >
            <GitBranchIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className="max-w-32 truncate">
              {activeBranch?.name ?? "Main"}
            </span>
            {branches.length > 1 ? (
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                {branches.length}
              </Badge>
            ) : null}
            <ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
          </DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex items-center justify-between">
                <span>Conversation branches</span>
                <span className="text-[11px] font-normal text-muted-foreground">
                  {branches.length} total
                </span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>

            <DropdownMenuSeparator />

            <div className="max-h-64 space-y-0.5 overflow-y-auto py-0.5">
              {branches.map((branch) => {
                const isActive = branch.id === activeBranch?.id;
                const depth = getBranchDepth(branch, branchMap);
                const parentName = branch.parentBranchId
                  ? branchMap.get(branch.parentBranchId)?.name
                  : null;

                return (
                  <div
                    key={branch.id}
                    className={cn(
                      "flex items-center justify-between gap-1 rounded-xl px-2 py-1.5 text-xs transition-colors",
                      isActive
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-muted/70"
                    )}
                    style={{ paddingLeft: `${8 + depth * 12}px` }}
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onSwitchBranch(branch.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <GitBranchIcon
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 shrink-0",
                          isActive ? "text-primary" : "text-muted-foreground"
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate font-medium">
                            {branch.name}
                          </span>
                          {isActive ? (
                            <CheckIcon
                              aria-hidden="true"
                              className="size-3 shrink-0 text-primary"
                            />
                          ) : null}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {branch.messageCount}{" "}
                          {branch.messageCount === 1 ? "message" : "messages"}
                          {parentName ? ` · from ${parentName}` : ""}
                        </span>
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Rename ${branch.name}`}
                        onClick={() => openRename(branch)}
                      >
                        <PencilIcon className="size-3" />
                      </Button>
                      {!branch.isDefault ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Delete ${branch.name}`}
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleteTarget(branch)}
                        >
                          <Trash2Icon className="size-3" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            {latestMessageId ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={isBusy}
                  onClick={() => onCreateBranch(latestMessageId)}
                >
                  <GitBranchPlusIcon />
                  New branch from latest message
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Rename Branch Dialog */}
      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <form onSubmit={submitRename} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Rename branch</DialogTitle>
              <DialogDescription>
                Give this conversation branch a descriptive name.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="rename-branch-input">Branch name</Label>
              <Input
                id="rename-branch-input"
                value={renameValue}
                onChange={(event) => setRenameValue(event.target.value)}
                maxLength={60}
                autoFocus
                placeholder="e.g. Alternative approach"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!renameValue.trim() || isBusy}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Branch Confirmation */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete “{deleteTarget?.name}”?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Messages unique to this branch will be permanently deleted. Shared
              history before the branch point and any child branches will stay
              intact.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteTarget) {
                  onDeleteBranch(deleteTarget.id);
                  setDeleteTarget(null);
                }
              }}
            >
              Delete branch
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

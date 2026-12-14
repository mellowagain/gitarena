"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronLeft, Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export function ListError({ what, onRetry }: { what: string; onRetry: () => void }) {
    return (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 px-4 py-3">
            <p className="text-sm">Couldn&apos;t load {what}.</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
                Try again
            </Button>
        </div>
    );
}

type ConfirmRemoveProps = {
    title: string;
    description: ReactNode;
    confirmLabel: string;
    onConfirm: () => Promise<unknown>;
} & ({ trigger: ReactNode } | { triggerLabel: string; triggerText?: string });

export function ConfirmRemove({ title, description, confirmLabel, onConfirm, ...triggerProps }: ConfirmRemoveProps) {
    const [open, setOpen] = useState(false);
    const [pending, setPending] = useState(false);

    async function confirm() {
        setPending(true);
        const succeeded = await onConfirm().then(
            () => true,
            () => false
        );
        setPending(false);

        if (succeeded) {
            setOpen(false);
        }
    }

    return (
        <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
            <AlertDialogTrigger asChild>
                {"trigger" in triggerProps ? (
                    triggerProps.trigger
                ) : (
                    <Button variant="outline" size="sm" aria-label={triggerProps.triggerLabel} className="shrink-0">
                        <Trash2 />
                        <span className="hidden sm:inline">{triggerProps.triggerText ?? "Remove"}</span>
                    </Button>
                )}
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{title}</AlertDialogTitle>
                    <AlertDialogDescription asChild>
                        <div>{description}</div>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={(e) => {
                            e.preventDefault();
                            void confirm();
                        }}
                        disabled={pending}
                        className={buttonVariants({ variant: "destructive" })}
                    >
                        {pending && <Spinner />}
                        {confirmLabel}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

interface CopyButtonProps {
    value: string;
    label: string;
}

export function CopyButton({ value, label }: CopyButtonProps) {
    const [copied, setCopied] = useState(false);

    async function copy() {
        try {
            await navigator.clipboard.writeText(value);
        } catch {
            toast.error("Couldn't copy to the clipboard. Select the text and copy it manually.");
            return;
        }

        setCopied(true);
        toast.success("Copied to the clipboard");
        setTimeout(() => setCopied(false), 2000);
    }

    return (
        <Button variant="ghost" size="icon-sm" onClick={copy} aria-label={label} className="shrink-0 text-muted-foreground">
            {copied ? <Check className="text-success" /> : <Copy />}
        </Button>
    );
}

export function InfoRow({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
    return (
        <div className="grid gap-1 border-t border-border py-4 text-sm sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:gap-6">
            <span className="text-muted-foreground">{label}</span>
            <span className="min-w-0">{children}</span>
            {note && <span className="text-muted-foreground">{note}</span>}
        </div>
    );
}

export function BackLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
    return (
        <Link
            href={href}
            className={cn(
                "mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground",
                className
            )}
        >
            <ChevronLeft className="size-4" />
            {children}
        </Link>
    );
}

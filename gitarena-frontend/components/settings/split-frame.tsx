"use client";

import { useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { findSettingsSection } from "@/lib/settings-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { GroupTabs } from "@/components/settings/group-tabs";
import { BackLink, ListError } from "@/components/settings/parts";

interface SplitFrameProps {
    slug: string;
    action?: ReactNode;
    toolbar?: ReactNode;
    list: ReactNode;
    detail: ReactNode;
    detailOpen: boolean;
    onBack: () => void;
}

export function SplitFrame({ slug, action, toolbar, list, detail, detailOpen, onBack }: SplitFrameProps) {
    const section = findSettingsSection(slug);

    return (
        <div className="mx-auto max-w-6xl border-border lg:grid lg:grid-cols-[22rem_minmax(0,1fr)] lg:border-x">
            <div
                className={cn(
                    "flex-col border-border pt-6 lg:sticky lg:top-14 lg:flex lg:h-[calc(100dvh-3.5rem)] lg:border-r",
                    detailOpen ? "hidden" : "flex"
                )}
            >
                <div className="px-4 sm:px-6">
                    <BackLink href="/settings" className="lg:hidden">
                        All settings
                    </BackLink>
                    <GroupTabs slug={slug} compact />
                    <div className="flex items-center justify-between gap-3 pb-3 pt-5">
                        <h1 className="min-w-0 text-xl font-semibold tracking-tight">{section?.title}</h1>
                        {action}
                    </div>
                    {toolbar}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto pb-6">{list}</div>
            </div>

            <div className={cn("min-w-0 px-4 py-6 sm:px-6 lg:block lg:px-12 lg:py-10", detailOpen ? "block" : "hidden")}>
                <button
                    type="button"
                    onClick={onBack}
                    className="mb-5 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground lg:hidden"
                >
                    <ChevronLeft className="size-4" />
                    {section?.title}
                </button>
                {detail}
            </div>
        </div>
    );
}

interface SplitItemProps {
    selected: boolean;
    onSelect: () => void;
    children: ReactNode;
}

export function SplitItem({ selected, onSelect, children }: SplitItemProps) {
    return (
        <button
            type="button"
            onClick={onSelect}
            aria-current={selected || undefined}
            className={cn(
                "block w-full px-4 py-3 text-left transition-colors sm:px-6",
                selected ? "bg-card shadow-[inset_2px_0_0_var(--foreground)]" : "hover:bg-accent/40"
            )}
        >
            {children}
        </button>
    );
}

export function SplitItemSkeletons({ rows }: { rows: number }) {
    return Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2 px-4 py-3.5 sm:px-6">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-48" />
        </div>
    ));
}

interface ListStatusProps {
    isLoading: boolean;
    error: unknown;
    what: string;
    onRetry: () => void;
    rows?: number;
    empty?: string | false;
}

export function ListStatus({ isLoading, error, what, onRetry, rows = 2, empty }: ListStatusProps) {
    if (isLoading) {
        return <SplitItemSkeletons rows={rows} />;
    }

    if (error) {
        return (
            <div className="px-4 sm:px-6">
                <ListError what={what} onRetry={onRetry} />
            </div>
        );
    }

    return empty ? <p className="px-4 py-3 text-sm text-muted-foreground sm:px-6">{empty}</p> : null;
}

export function DetailHeader({ title, badges, actions }: { title: ReactNode; badges?: ReactNode; actions?: ReactNode }) {
    return (
        <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                <h2 className="break-all text-2xl font-semibold tracking-tight">{title}</h2>
                {badges}
            </div>
            {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
    );
}

export function DetailFacts({ facts }: { facts: [string, ReactNode][] }) {
    return (
        <dl className="mt-6 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-y-3">
            {facts.map(([key, value]) => (
                <div key={key} className="contents">
                    <dt className="pt-2 text-muted-foreground first-letter:uppercase sm:pt-0">{key}</dt>
                    <dd className="min-w-0 break-words">{value}</dd>
                </div>
            ))}
        </dl>
    );
}

export function useSplitSelection() {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [detailOpen, setDetailOpen] = useState(false);

    return {
        selectedId,
        detailOpen,
        select: (id: string) => {
            setSelectedId(id);
            setDetailOpen(true);
        },
        back: () => setDetailOpen(false),
    };
}

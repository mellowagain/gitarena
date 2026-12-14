"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { findSettingsSection, settingsSections } from "@/lib/settings-sections";

export function GroupTabs({ slug, compact = false, className }: { slug: string; compact?: boolean; className?: string }) {
    const section = findSettingsSection(slug);
    const siblings = section?.group ? settingsSections.filter((entry) => entry.group === section.group) : [];

    if (siblings.length < 2) {
        return null;
    }

    return (
        <nav
            aria-label={`${section?.group} settings`}
            className={cn("-mx-4 flex overflow-x-auto border-b border-border px-4 sm:mx-0 sm:px-0", compact ? "gap-4" : "gap-6", className)}
        >
            {siblings.map((entry) => {
                const active = entry.slug === slug;
                return (
                    <Link
                        key={entry.slug}
                        href={`/settings/${entry.slug}`}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                            "shrink-0 whitespace-nowrap py-2.5 transition-colors",
                            compact ? "text-xs" : "text-sm",
                            active
                                ? "font-medium text-foreground shadow-[inset_0_-2px_0_var(--foreground)]"
                                : "text-muted-foreground hover:text-foreground"
                        )}
                    >
                        {entry.title}
                    </Link>
                );
            })}
        </nav>
    );
}

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import useSWR from "swr";
import { formatDistanceToNow } from "date-fns";
import { ChevronRight } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Skeleton } from "@/components/ui/skeleton";
import { WipBadge } from "@/components/wip-badge";
import { isDiscouragedKey } from "@/lib/ssh-algorithms";
import { settingsGroups, settingsSections, type SettingsGroup } from "@/lib/settings-sections";
import { TokenResponse, tokenListKey } from "@/lib/tokens";
import { cn, uuidToDate } from "@/lib/utils";
import type { EventResponse } from "@/components/activity-event";
import {
    EMAILS_KEY,
    PASSKEYS_KEY,
    SECURITY_LOG_KEY,
    SESSIONS_KEY,
    SSH_KEYS_KEY,
    type EmailResponse,
    type PasskeyItem,
    type SessionResponse,
    type SshKeyResponse,
} from "@/components/settings/api";

interface Status {
    text?: ReactNode;
    warning?: boolean;
    loading: boolean;
    failed: boolean;
}

function plural(count: number, one: string, many: string) {
    return `${count} ${count === 1 ? one : many}`;
}

const TOKEN_PAGE_SIZE = 20;

function useStatuses(): Record<string, Status> {
    const { user: me, isLoading: meLoading } = useAuth();
    const emails = useSWR<EmailResponse[]>(EMAILS_KEY);
    const sshKeys = useSWR<SshKeyResponse[]>(SSH_KEYS_KEY);
    const tokens = useSWR<TokenResponse[]>(me ? tokenListKey({ kind: "user", username: me.username }, false) : null);
    const passkeys = useSWR<PasskeyItem[]>(PASSKEYS_KEY);
    const sessions = useSWR<SessionResponse[]>(SESSIONS_KEY);
    const latestEvent = useSWR<EventResponse[]>(`${SECURITY_LOG_KEY}?limit=1`);

    const unverified = emails.data?.filter((email) => email.verifiedAt === null).length ?? 0;
    const discouraged = sshKeys.data?.filter((key) => isDiscouragedKey(key.algorithm, key.pubkey)).length ?? 0;
    const activeTokens =
        tokens.data?.filter((token) => token.revokedAt === null && (token.expiresAt === null || new Date(token.expiresAt) > new Date()))
            .length ?? 0;
    const lastEvent = latestEvent.data?.[0];

    return {
        profile: { text: me?.username, loading: meLoading, failed: false },
        emails: {
            text:
                emails.data &&
                (unverified > 0
                    ? `${plural(emails.data.length, "address", "addresses")}, ${unverified} unverified`
                    : plural(emails.data.length, "address", "addresses")),
            warning: unverified > 0,
            loading: emails.isLoading,
            failed: !!emails.error,
        },
        "ssh-keys": {
            text:
                sshKeys.data &&
                (discouraged > 0
                    ? `${plural(sshKeys.data.length, "key", "keys")}, ${discouraged} with a discouraged algorithm`
                    : sshKeys.data.length === 0
                      ? "No keys yet"
                      : plural(sshKeys.data.length, "key", "keys")),
            warning: discouraged > 0,
            loading: sshKeys.isLoading,
            failed: !!sshKeys.error,
        },
        tokens: {
            text:
                tokens.data &&
                (tokens.data.length >= TOKEN_PAGE_SIZE
                    ? `${activeTokens}+ active tokens`
                    : activeTokens === 0
                      ? "No active tokens"
                      : plural(activeTokens, "active token", "active tokens")),
            loading: tokens.isLoading || meLoading,
            failed: !!tokens.error,
        },
        "sign-in": {
            text: passkeys.data && (passkeys.data.length === 0 ? "No passkeys" : plural(passkeys.data.length, "passkey", "passkeys")),
            loading: passkeys.isLoading,
            failed: !!passkeys.error,
        },
        sessions: {
            text: sessions.data && plural(sessions.data.length, "session signed in", "sessions signed in"),
            loading: sessions.isLoading,
            failed: !!sessions.error,
        },
        "security-log": {
            text:
                latestEvent.data &&
                (lastEvent ? `Last event ${formatDistanceToNow(uuidToDate(lastEvent.id), { addSuffix: true })}` : "No events yet"),
            loading: latestEvent.isLoading,
            failed: !!latestEvent.error,
        },
        appearance: { text: "Saved in this browser", loading: false, failed: false },
    };
}

const comingSoon: Partial<Record<SettingsGroup, string[]>> = {
    Access: ["GPG keys"],
    Preferences: ["Repository defaults"],
};

function StatusLine({ status }: { status: Status | undefined }) {
    if (!status) {
        return null;
    }

    if (status.loading) {
        return <Skeleton className="mt-1 h-3.5 w-28" />;
    }

    if (status.failed) {
        return <span className="mt-0.5 block text-xs text-muted-foreground">Status unavailable</span>;
    }

    return <span className={cn("mt-0.5 block text-xs", status.warning ? "text-warning" : "text-muted-foreground")}>{status.text}</span>;
}

export function SettingsOverview() {
    const statuses = useStatuses();

    return (
        <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10">
            <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>

            <div className="mt-8 grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
                {settingsGroups.map((group) => (
                    <section key={group} aria-labelledby={`settings-group-${group}`} className="bg-background p-4 sm:p-5">
                        <h2
                            id={`settings-group-${group}`}
                            className="mb-2 text-xs font-medium uppercase tracking-widest text-muted-foreground"
                        >
                            {group}
                        </h2>
                        <ul className="-mx-2 space-y-0.5">
                            {settingsSections
                                .filter((section) => section.group === group)
                                .map((section) => (
                                    <li key={section.slug}>
                                        <Link
                                            href={`/settings/${section.slug}`}
                                            className="group flex items-center gap-2 rounded-md px-2 py-2 transition-colors hover:bg-accent"
                                        >
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-sm font-medium underline-offset-4 group-hover:underline">
                                                    {section.title}
                                                </span>
                                                <StatusLine status={statuses[section.slug]} />
                                            </span>
                                            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                                        </Link>
                                    </li>
                                ))}
                            {comingSoon[group]?.map((title) => (
                                <li key={title} className="px-2 py-2">
                                    <span className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                                        {title}
                                        <WipBadge />
                                    </span>
                                    <span className="mt-0.5 block text-xs text-muted-foreground">Coming soon</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
        </div>
    );
}

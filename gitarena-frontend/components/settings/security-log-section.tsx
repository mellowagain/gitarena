"use client";

import { useState, type ReactNode } from "react";
import { formatDistanceToNow } from "date-fns";
import useSWRInfinite from "swr/infinite";
import { AuditIcon, auditEventDetails, auditEventIpAddress, describeSecurity, getEventStyle } from "@/components/audit-log-event";
import { cn, uuidToDate } from "@/lib/utils";
import type { EventResponse } from "@/components/activity-event";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { SECURITY_LOG_KEY } from "@/components/settings/api";
import { ListError } from "@/components/settings/parts";
import { DetailFacts, DetailHeader, SplitFrame, SplitItem, SplitItemSkeletons, useSplitSelection } from "@/components/settings/split-frame";

const PAGE_SIZE = 20;
const ALL = "all";

const eventTypes: { value: string; label: string }[] = [
    { value: "auth.login", label: "Signed in" },
    { value: "auth.login_failed", label: "Failed sign-in attempts" },
    { value: "auth.logout", label: "Signed out" },
    { value: "session.revoked", label: "Session revoked" },
    { value: "session.revoked_all", label: "All other sessions revoked" },
    { value: "ssh_key.added", label: "SSH key added" },
    { value: "ssh_key.removed", label: "SSH key removed" },
    { value: "passkey.added", label: "Passkey added" },
    { value: "passkey.removed", label: "Passkey removed" },
    { value: "email.added", label: "Email added" },
    { value: "email.removed", label: "Email removed" },
    { value: "email.verified", label: "Email verified" },
    { value: "email.primary_changed", label: "Primary email changed" },
    { value: "email.updated", label: "Email settings updated" },
];

export function SecurityLogSection() {
    const [type, setType] = useState(ALL);
    const { selectedId, detailOpen, select, back } = useSplitSelection();

    const { data, error, isLoading, isValidating, size, setSize, mutate } = useSWRInfinite<EventResponse[]>((index, previous) => {
        if (previous && previous.length < PAGE_SIZE) {
            return null;
        }

        const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(index * PAGE_SIZE) });
        if (type !== ALL) {
            params.set("type", type);
        }

        return `${SECURITY_LOG_KEY}?${params}`;
    });

    const events = data?.flat() ?? [];
    const hasMore = data !== undefined && data.at(-1)?.length === PAGE_SIZE;
    const loadingMore = isValidating && size > (data?.length ?? 0);
    const filterLabel = eventTypes.find((entry) => entry.value === type)?.label;

    const selected = events.find((event) => event.id === selectedId) ?? events[0];

    return (
        <SplitFrame
            slug="security-log"
            toolbar={
                <div className="pb-3">
                    <Select value={type} onValueChange={setType}>
                        <SelectTrigger aria-label="Filter events by type" className="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL}>All events</SelectItem>
                            {eventTypes.map((entry) => (
                                <SelectItem key={entry.value} value={entry.value}>
                                    {entry.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            }
            list={
                <>
                    {isLoading && <SplitItemSkeletons rows={6} />}
                    {!isLoading && error && !data && (
                        <div className="px-4 sm:px-6">
                            <ListError what="your security log" onRetry={() => mutate()} />
                        </div>
                    )}
                    {!isLoading && data && events.length === 0 && (
                        <p className="px-4 py-3 text-sm text-muted-foreground sm:px-6">
                            {type === ALL ? "No security events yet." : `No “${filterLabel}” events on your account.`}
                        </p>
                    )}
                    {events.map((event) => (
                        <SplitItem key={event.id} selected={event.id === selected?.id} onSelect={() => select(event.id)}>
                            <span className="flex items-start gap-3">
                                <AuditIcon type={event.type} className={cn("mt-0.5 size-4 shrink-0", getEventStyle(event.type).color)} />
                                <span className="min-w-0">
                                    <span className="block truncate text-sm font-medium [&_a]:pointer-events-none">
                                        {describeSecurity(event)}
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        {[auditEventIpAddress(event), formatDistanceToNow(uuidToDate(event.id), { addSuffix: true })]
                                            .filter(Boolean)
                                            .join(" · ")}
                                    </span>
                                </span>
                            </span>
                        </SplitItem>
                    ))}
                    {events.length > 0 && (
                        <div className="space-y-2 px-4 pt-4 sm:px-6">
                            <p className="text-xs text-muted-foreground" aria-live="polite">
                                Showing the {events.length} most recent {events.length === 1 ? "event" : "events"}
                            </p>
                            {error && data && (
                                <p role="alert" className="text-sm">
                                    Couldn&apos;t load older events.
                                </p>
                            )}
                            {hasMore && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => (error ? mutate() : setSize(size + 1))}
                                    disabled={loadingMore}
                                >
                                    {loadingMore && <Spinner />}
                                    {error ? "Try again" : "Load older events"}
                                </Button>
                            )}
                        </div>
                    )}
                </>
            }
            detailOpen={detailOpen}
            onBack={back}
            detail={
                isLoading ? (
                    <Skeleton className="h-40 w-full" />
                ) : (
                    selected && (
                        <>
                            <DetailHeader title={describeSecurity(selected)} />
                            <DetailFacts
                                facts={[
                                    ...(auditEventIpAddress(selected)
                                        ? [
                                              [
                                                  "IP address",
                                                  <span key="ip" className="font-mono">
                                                      {auditEventIpAddress(selected)}
                                                  </span>,
                                              ] as [string, ReactNode],
                                          ]
                                        : []),
                                    ...auditEventDetails(selected).map(([key, value]): [string, ReactNode] => [
                                        key,
                                        <span key={key} className={key === "Time" ? undefined : "break-all font-mono text-xs"}>
                                            {value}
                                        </span>,
                                    ]),
                                ]}
                            />
                        </>
                    )
                )
            }
        />
    );
}

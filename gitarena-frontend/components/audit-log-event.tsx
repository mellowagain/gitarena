"use client";

import { useState, type ReactNode } from "react";
import { format, formatDistanceToNow } from "date-fns";
import { uuidToDate } from "@/lib/utils";
import { Shield, Key, LogIn, LogOut, Mail, User, Lock, ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import type { EventResponse } from "@/components/activity-event";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export function getEventStyle(type: string): { bg: string; color: string } {
    if (type === "auth.login_failed" || type.startsWith("privilege.") || ["user.disabled", "user.deleted"].includes(type)) {
        return { bg: "bg-destructive/10", color: "text-destructive" };
    }
    return { bg: "bg-secondary", color: "text-muted-foreground" };
}

export function AuditIcon({ type, className }: { type: string; className?: string }) {
    const cls = className ?? "h-4 w-4 text-muted-foreground";
    if (type === "auth.logout") return <LogOut className={cls} />;
    if (type.startsWith("auth.")) return <LogIn className={cls} />;
    if (type.startsWith("session.")) return <LogOut className={cls} />;
    if (type.startsWith("ssh_key.") || type.startsWith("passkey.")) return <Key className={cls} />;
    if (type.startsWith("email.")) return <Mail className={cls} />;
    if (type.startsWith("privilege.") || ["user.disabled", "user.deleted"].includes(type)) return <Shield className={cls} />;
    if (type.startsWith("repo.")) return <Lock className={cls} />;
    return <User className={cls} />;
}

function subjectLink(event: EventResponse, link: boolean): ReactNode {
    const { subjectName, subjectIdRepo, subjectNamespace } = event;
    if (!subjectName) return null;
    const href = subjectIdRepo && subjectNamespace ? `/${subjectNamespace}/${subjectName}` : `/${subjectName}`;
    const label = subjectIdRepo && subjectNamespace ? `${subjectNamespace}/${subjectName}` : subjectName;

    if (!link) {
        return <span className="font-medium">{label}</span>;
    }

    return (
        <Link href={href} className="font-medium hover:underline">
            {label}
        </Link>
    );
}

const labelledEvents: Record<string, [label: string, key: string, fallback: string]> = {
    "ssh_key.added": ["Added SSH key", "title", "a key"],
    "ssh_key.removed": ["Removed SSH key", "title", "a key"],
    "passkey.added": ["Added passkey", "name", "a passkey"],
    "passkey.removed": ["Removed passkey", "name", "a passkey"],
    "email.added": ["Added email", "email", "an email"],
    "email.removed": ["Removed email", "email", "an email"],
    "email.verified": ["Verified email", "email", "an email"],
    "email.updated": ["Updated email settings", "email", "an email"],
    "email.primary_changed": ["Changed primary email to", "email", "an email"],
};

function payloadString(payload: Record<string, unknown>, key: string, fallback: string): string {
    const value = payload[key];
    return typeof value === "string" ? value : fallback;
}

export function describeSecurity(event: EventResponse, { link = true }: { link?: boolean } = {}): ReactNode {
    const { type, payload } = event;
    const subject = subjectLink(event, link);

    if (Object.hasOwn(labelledEvents, type)) {
        const [label, key, fallback] = labelledEvents[type];
        return `${label}: ${payloadString(payload, key, fallback)}`;
    }

    switch (type) {
        case "auth.login":
            return "Signed in";
        case "auth.login_failed":
            return "Failed sign-in attempt";
        case "auth.logout":
            return "Signed out";
        case "session.revoked":
            return "Session revoked";
        case "session.revoked_all":
            return "All other sessions revoked";
        case "user.disabled":
            return subject ? <>Account disabled: {subject}</> : "Account disabled";
        case "user.deleted": {
            const username = payloadString(payload, "username", "an account");
            return `Deleted account ${username}`;
        }
        case "privilege.granted": {
            const level = payloadString(payload, "new_level", "access");
            return subject ? (
                <>
                    Granted {level} access to {subject}
                </>
            ) : (
                `Granted ${level} access`
            );
        }
        case "privilege.changed": {
            const oldLevel = payloadString(payload, "old_level", "?");
            const newLevel = payloadString(payload, "new_level", "?");
            return subject ? (
                <>
                    Changed access from {oldLevel} to {newLevel} for {subject}
                </>
            ) : (
                `Changed access from ${oldLevel} to ${newLevel}`
            );
        }
        case "privilege.revoked":
            return subject ? <>Revoked access from {subject}</> : "Revoked access";
        case "repo.visibility_changed": {
            const visibility = payloadString(payload, "visibility", "unknown");
            return subject ? (
                <>
                    Changed {subject} visibility to {visibility}
                </>
            ) : (
                `Changed repository visibility to ${visibility}`
            );
        }
        case "repo.transferred":
            return subject ? <>Transferred {subject}</> : "Transferred repository";
        case "repo.deleted": {
            const name = payloadString(payload, "name", "a repository");
            const namespace = typeof payload.namespace === "string" ? `${payload.namespace}/` : "";
            return `Deleted repository ${namespace}${name}`;
        }
        default:
            return type;
    }
}

interface AuditLogEventProps {
    event: EventResponse;
    showActor?: boolean;
}

function formatValue(value: unknown): string {
    return typeof value === "string" ? value : JSON.stringify(value);
}

export function auditEventIpAddress(event: EventResponse): string | null {
    return event.ipAddress?.replace(/\/(32|128)$/, "") ?? null;
}

export function auditEventDetails(event: EventResponse): [string, string][] {
    return [
        ["Event", event.type],
        ["Time", format(uuidToDate(event.id), "PPpp")],
        ...Object.entries(event.payload).map(([key, value]): [string, string] => [key.replaceAll("_", " "), formatValue(value)]),
        ...(event.userAgent ? [["User agent", event.userAgent] as [string, string]] : []),
        ...(event.traceId ? [["Trace", event.traceId] as [string, string]] : []),
    ];
}

export function AuditLogEvent({ event, showActor = false }: AuditLogEventProps) {
    const [expanded, setExpanded] = useState(false);
    const date = uuidToDate(event.id);
    const timeAgo = formatDistanceToNow(date, { addSuffix: true });
    const description = describeSecurity(event);
    const { bg, color } = getEventStyle(event.type);
    const ipAddress = auditEventIpAddress(event);
    const details = auditEventDetails(event);

    return (
        <Collapsible open={expanded} onOpenChange={setExpanded}>
            <div className="flex items-start gap-3 px-4 py-3.5">
                <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${bg}`}>
                    <AuditIcon type={event.type} className={`h-4 w-4 ${color}`} />
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-4">
                        <span className="text-sm font-medium">
                            {showActor && <span className="text-muted-foreground font-normal">{event.actorUsername ?? "anonymous"}: </span>}
                            {description}
                        </span>
                        <time dateTime={date.toISOString()} className="text-xs text-muted-foreground shrink-0 mt-0.5">
                            {timeAgo}
                        </time>
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {ipAddress && <span className="text-xs text-muted-foreground font-mono">{ipAddress}</span>}
                        <CollapsibleTrigger className="flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground transition-colors ml-auto">
                            {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            {expanded ? "Hide details" : "Details"}
                        </CollapsibleTrigger>
                    </div>
                </div>
            </div>
            <CollapsibleContent className="px-4 pb-3.5 pl-[60px]">
                <dl className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-xs">
                    {details.map(([key, value]) => (
                        <div key={key} className="contents">
                            <dt className="text-muted-foreground first-letter:uppercase">{key}</dt>
                            <dd className="font-mono break-all">{value}</dd>
                        </div>
                    ))}
                </dl>
            </CollapsibleContent>
        </Collapsible>
    );
}

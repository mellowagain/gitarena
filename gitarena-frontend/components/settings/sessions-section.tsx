"use client";

import { useState } from "react";
import useSWR, { mutate } from "swr";
import useSWRMutation from "swr/mutation";
import { format, formatDistanceToNow } from "date-fns";
import { LogOut, Monitor, Smartphone, Terminal } from "lucide-react";
import { toast } from "sonner";
import DeviceDetector from "device-detector-js";
import { deleteFetcher } from "@/lib/fetchers";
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
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { SESSIONS_KEY, type SessionResponse } from "@/components/settings/api";
import { ListError } from "@/components/settings/parts";
import { DetailFacts, DetailHeader, SplitFrame, SplitItem, SplitItemSkeletons, useSplitSelection } from "@/components/settings/split-frame";

const deviceDetector = new DeviceDetector();

function parseDevice(userAgent: string) {
    try {
        const result = deviceDetector.parse(userAgent);
        const client = result.client?.name ?? "Unknown browser";
        const os = (result.os?.name ?? "").replaceAll("GNU/Linux", "Linux");
        const deviceType = result.device?.type;
        const isMobile = deviceType === "smartphone" || deviceType === "tablet" || deviceType === "phablet";
        const isBrowser = result.client?.type === "browser";

        return { label: os ? `${client} on ${os}` : client, isMobile, isBrowser };
    } catch {
        return { label: userAgent.slice(0, 60), isMobile: false, isBrowser: true };
    }
}

function SessionDetail({ session }: { session: SessionResponse }) {
    const { trigger: revoke, isMutating } = useSWRMutation(SESSIONS_KEY, () => deleteFetcher(`/api/sessions/${session.hash}`), {
        onError: (err: Error) => toast.error(err.message),
    });

    const device = parseDevice(session.userAgent);
    const lastActive = new Date(session.updatedAt);

    async function signOut() {
        await revoke();
        await mutate(SESSIONS_KEY);
        toast.success(`Signed out ${device.label}`);
    }

    return (
        <>
            <DetailHeader
                title={device.label}
                badges={session.isCurrent && <Badge variant="secondary">This device</Badge>}
                actions={
                    !session.isCurrent && (
                        <Button variant="outline" size="sm" onClick={() => signOut().catch(() => undefined)} disabled={isMutating}>
                            {isMutating ? <Spinner /> : <LogOut />}
                            Sign out
                        </Button>
                    )
                }
            />
            <DetailFacts
                facts={[
                    [
                        "IP address",
                        <span key="ip" className="font-mono">
                            {session.ipAddress}
                        </span>,
                    ],
                    ["Location", sessionLocation(session)],
                    ["Last active", `${format(lastActive, "PPpp")} · ${formatDistanceToNow(lastActive, { addSuffix: true })}`],
                    ["Client", device.isBrowser ? "Browser" : "API or command-line client"],
                    [
                        "User agent",
                        <span key="user-agent" className="break-all font-mono text-xs text-muted-foreground">
                            {session.userAgent}
                        </span>,
                    ],
                ]}
            />
            {session.isCurrent && (
                <p className="mt-8 text-sm text-muted-foreground">
                    This is the session you are using right now. Sign out from the account menu.
                </p>
            )}
        </>
    );
}

function sessionLocation(session: SessionResponse) {
    return [session.city, session.country].filter(Boolean).join(", ") || "Unknown location";
}

function SignOutOthers({ count }: { count: number }) {
    const [open, setOpen] = useState(false);
    const { trigger: revokeAll, isMutating } = useSWRMutation(SESSIONS_KEY, deleteFetcher, {
        onError: (err: Error) => toast.error(err.message),
    });

    async function confirm() {
        await revokeAll();
        await mutate(SESSIONS_KEY);
        setOpen(false);
        toast.success(`Signed out ${count === 1 ? "1 other session" : `${count} other sessions`}`);
    }

    return (
        <AlertDialog open={open} onOpenChange={(next) => !isMutating && setOpen(next)}>
            <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm">
                    <LogOut />
                    Sign out others
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Sign out {count === 1 ? "1 other session" : `${count} other sessions`}?</AlertDialogTitle>
                    <AlertDialogDescription>
                        Every device except this one will have to sign in again. This device stays signed in.
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={isMutating}>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={(e) => {
                            e.preventDefault();
                            confirm().catch(() => undefined);
                        }}
                        disabled={isMutating}
                        className={buttonVariants({ variant: "destructive" })}
                    >
                        {isMutating && <Spinner />}
                        Sign out others
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

export function SessionsSection() {
    const { data: sessions, isLoading, error } = useSWR<SessionResponse[]>(SESSIONS_KEY);
    const { selectedId, detailOpen, select, back } = useSplitSelection();
    const others = sessions?.filter((session) => !session.isCurrent).length ?? 0;
    const sorted = sessions && [...sessions].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));
    const selected = sorted?.find((session) => session.hash === selectedId) ?? sorted?.[0];

    return (
        <SplitFrame
            slug="sessions"
            action={others > 0 ? <SignOutOthers count={others} /> : undefined}
            list={
                <>
                    {isLoading && <SplitItemSkeletons rows={3} />}
                    {!isLoading && error && (
                        <div className="px-4 sm:px-6">
                            <ListError what="your sessions" onRetry={() => mutate(SESSIONS_KEY)} />
                        </div>
                    )}
                    {sorted?.map((session) => {
                        const device = parseDevice(session.userAgent);
                        const DeviceIcon = !device.isBrowser ? Terminal : device.isMobile ? Smartphone : Monitor;
                        return (
                            <SplitItem key={session.hash} selected={session.hash === selected?.hash} onSelect={() => select(session.hash)}>
                                <span className="flex items-start gap-3">
                                    <DeviceIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm font-medium">{device.label}</span>
                                        <span className="block text-xs text-muted-foreground">
                                            {session.isCurrent
                                                ? "This device"
                                                : formatDistanceToNow(new Date(session.updatedAt), { addSuffix: true })}
                                            {" · "}
                                            {sessionLocation(session)}
                                        </span>
                                    </span>
                                </span>
                            </SplitItem>
                        );
                    })}
                    <p className="mt-4 px-4 text-xs text-muted-foreground sm:px-6">
                        Geolocation data provided by{" "}
                        <a
                            href="https://www.maxmind.com"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-2 hover:text-foreground"
                        >
                            MaxMind
                        </a>
                        .
                    </p>
                </>
            }
            detailOpen={detailOpen}
            onBack={back}
            detail={isLoading ? <Skeleton className="h-40 w-full" /> : selected && <SessionDetail session={selected} />}
        />
    );
}

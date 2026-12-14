"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR, { mutate } from "swr";
import { ChevronLeft, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { DeleteUserDialog } from "@/components/delete-user-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { InfoRow } from "@/components/settings/parts";

interface ProfileResponse {
    repos: { id: string; name: string }[];
}

const SHOWN_REPOS = 8;

export function DeleteAccountSection() {
    const { user: me } = useAuth();
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const { data: profile, isLoading, error } = useSWR<ProfileResponse>(me ? `/api/users/${me.username}` : null);
    const repos = profile?.repos ?? [];

    return (
        <div className="mx-auto min-h-[calc(100dvh-3.5rem)] max-w-6xl border-border px-4 pb-10 pt-6 sm:px-6 lg:border-x">
            <Link
                href="/settings/profile"
                className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
                <ChevronLeft className="size-4" />
                Profile
            </Link>
            <h1 className="text-3xl font-semibold tracking-tight">Delete account</h1>

            <div className="mt-10 border-b border-border">
                <InfoRow label="Account">{me ? me.username : <Skeleton className="h-4 w-24" />}</InfoRow>
                <InfoRow label="Repositories">
                    {isLoading || !me ? (
                        <Skeleton className="h-4 w-48" />
                    ) : error ? (
                        "Every repository you own"
                    ) : repos.length === 0 ? (
                        <span className="text-muted-foreground">You don&apos;t own any</span>
                    ) : (
                        <span className="flex flex-col gap-1">
                            {repos.slice(0, SHOWN_REPOS).map((repo) => (
                                <Link
                                    key={repo.id}
                                    href={`/${me.username}/${repo.name}`}
                                    className="w-fit font-mono text-xs hover:underline"
                                >
                                    {me.username}/{repo.name}
                                </Link>
                            ))}
                            {repos.length > SHOWN_REPOS && (
                                <span className="text-xs text-muted-foreground">and {repos.length - SHOWN_REPOS} more</span>
                            )}
                        </span>
                    )}
                </InfoRow>
                <InfoRow label="Also deleted">Your profile, avatar, emails, SSH keys, passkeys and access tokens.</InfoRow>
                <InfoRow label="Kept">
                    <span className="text-muted-foreground">
                        Issues and comments you created on other repositories remain, but are no longer attributed to you.
                    </span>
                </InfoRow>
                <InfoRow label="Organizations">
                    <span className="text-muted-foreground">
                        If you are the only owner of an organization, transfer ownership or delete the organization first.
                    </span>
                </InfoRow>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-4">
                <DeleteUserDialog
                    open={open}
                    onOpenChange={setOpen}
                    url="/api/users/me"
                    username={me?.username ?? ""}
                    title="Delete your account?"
                    description="Your profile, repositories, SSH keys and access tokens will be permanently removed. Issues and comments you created on other repositories remain but are no longer attributed to you."
                    onDeleted={async () => {
                        await mutate("/api/auth/me", null, { revalidate: false });
                        router.push("/");
                    }}
                    trigger={
                        <Button variant="destructive" disabled={!me}>
                            <Trash2 />
                            Delete account…
                        </Button>
                    }
                />
                <p className="text-sm text-muted-foreground">This cannot be undone.</p>
            </div>
        </div>
    );
}

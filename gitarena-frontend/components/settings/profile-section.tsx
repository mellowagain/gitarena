"use client";

import Link from "next/link";
import useSWR from "swr";
import { format } from "date-fns";
import { ChevronLeft, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { uuidToDate } from "@/lib/utils";
import { AvatarManagement } from "@/components/avatar-management";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { InfoRow } from "@/components/settings/parts";
import { GroupTabs } from "@/components/settings/group-tabs";

interface ProfileResponse {
    repos: { id: string }[];
}

export function ProfileSection() {
    const { user: me, isLoading } = useAuth();
    const { data: profile, isLoading: profileLoading } = useSWR<ProfileResponse>(me ? `/api/users/${me.username}` : null);

    return (
        <div className="mx-auto min-h-[calc(100dvh-3.5rem)] max-w-6xl border-border px-4 pb-10 pt-6 sm:px-6 lg:border-x">
            <Link
                href="/settings"
                className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground lg:hidden"
            >
                <ChevronLeft className="size-4" />
                All settings
            </Link>
            <h1 className="sr-only">Profile</h1>
            <GroupTabs slug="profile" compact className="sm:w-fit" />

            <div className="mt-8">
                {isLoading || !me ? (
                    <div className="flex items-center gap-8">
                        <Skeleton className="size-24 rounded-full sm:size-32" />
                        <div className="space-y-3">
                            <Skeleton className="h-8 w-40" />
                            <Skeleton className="h-4 w-56" />
                        </div>
                    </div>
                ) : (
                    <AvatarManagement
                        userId={me.id}
                        username={me.username}
                        heading={
                            <div>
                                <p className="text-3xl font-semibold tracking-tight">{me.username}</p>
                                <div className="mt-1 text-sm text-muted-foreground">
                                    Joined {format(uuidToDate(me.id), "MMMM yyyy")}
                                    {profileLoading ? (
                                        <Skeleton className="ml-2 inline-block h-3.5 w-24 align-middle" />
                                    ) : (
                                        profile &&
                                        ` · ${profile.repos.length} ${profile.repos.length === 1 ? "repository" : "repositories"}`
                                    )}
                                </div>
                            </div>
                        }
                        actions={
                            <Button variant="outline" size="sm" asChild>
                                <Link href={`/${me.username}`}>View profile</Link>
                            </Button>
                        }
                    />
                )}
            </div>

            <div className="mt-10 border-b border-border">
                <InfoRow label="Username" note="Changing it is coming soon">
                    {me ? me.username : <Skeleton className="h-4 w-24" />}
                </InfoRow>
                <InfoRow label="Bio and links">
                    <span className="text-muted-foreground">Bio, website and location are coming soon.</span>
                </InfoRow>
                <InfoRow label="Account">
                    <Button variant="outline" size="sm" asChild>
                        <Link href="/settings/delete-account">
                            <Trash2 className="text-destructive" />
                            Delete account…
                        </Link>
                    </Button>
                </InfoRow>
            </div>
        </div>
    );
}

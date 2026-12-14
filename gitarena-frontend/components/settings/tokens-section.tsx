"use client";

import { useState } from "react";
import useSWR, { mutate } from "swr";
import useSWRMutation from "swr/mutation";
import { format, formatDistanceToNow } from "date-fns";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { deleteFetcher } from "@/lib/fetchers";
import { uuidToDate } from "@/lib/utils";
import {
    tokenListKey,
    tokenScopeLabels,
    tokenTypeLabels,
    type CreateTokenResponse,
    type TokenOwner,
    type TokenResponse,
} from "@/lib/tokens";
import { SecretPanel } from "@/components/token-manager";
import { TokenForm } from "@/components/token-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ConfirmRemove, ListError } from "@/components/settings/parts";
import { DetailFacts, DetailHeader, SplitFrame, SplitItem, SplitItemSkeletons, useSplitSelection } from "@/components/settings/split-frame";

const NEW = "new";

function tokenStatus(token: TokenResponse) {
    if (token.revokedAt) {
        return "Revoked";
    }
    if (token.expiresAt && new Date(token.expiresAt) < new Date()) {
        return "Expired";
    }
    return null;
}

interface TokenDetailProps {
    token: TokenResponse;
    onRevoked: () => Promise<unknown>;
    secret: CreateTokenResponse | null;
    onDismissSecret: () => void;
    onEdit: () => void;
}

function TokenDetail({ token, onRevoked, secret, onDismissSecret, onEdit }: TokenDetailProps) {
    const { trigger: revoke } = useSWRMutation(`/api/tokens/${token.id}`, deleteFetcher, {
        onError: (err: Error) => toast.error(err.message),
    });
    const status = tokenStatus(token);
    const created = uuidToDate(token.id);
    const scopeTargets = [...token.scopeOrgs, ...token.scopeRepos];

    return (
        <>
            {secret && <SecretPanel result={secret} onDismiss={onDismissSecret} />}
            <DetailHeader
                title={token.name}
                badges={status && <Badge variant="destructive">{status}</Badge>}
                actions={
                    !token.revokedAt && (
                        <>
                            <Button variant="outline" size="sm" onClick={onEdit}>
                                <Pencil />
                                Edit
                            </Button>
                            <ConfirmRemove
                                title={`Revoke token “${token.name}”?`}
                                description="Anything still authenticating with this token will stop working immediately. This cannot be undone."
                                confirmLabel="Revoke token"
                                triggerLabel={`Revoke token ${token.name}`}
                                triggerText="Revoke"
                                onConfirm={async () => {
                                    await revoke();
                                    await onRevoked();
                                    toast.success(`Revoked token ${token.name}`);
                                }}
                            />
                        </>
                    )
                }
            />
            <DetailFacts
                facts={[
                    ["Type", tokenTypeLabels[token.tokenType]],
                    [
                        "Scope",
                        scopeTargets.length > 0
                            ? `${tokenScopeLabels[token.scope]}: ${scopeTargets.join(", ")}`
                            : tokenScopeLabels[token.scope],
                    ],
                    ["Created", `${format(created, "PP")} · ${formatDistanceToNow(created, { addSuffix: true })}`],
                    ["Last used", token.lastUsedAt ? formatDistanceToNow(new Date(token.lastUsedAt), { addSuffix: true }) : "Never"],
                    ["Expires", token.expiresAt ? format(new Date(token.expiresAt), "PP") : "Never"],
                    ...(token.revokedAt ? [["Revoked", format(new Date(token.revokedAt), "PP")] as [string, string]] : []),
                ]}
            />
            <h3 className="mt-8 text-sm font-medium">
                {token.permissions.length} {token.permissions.length === 1 ? "permission" : "permissions"}
            </h3>
            <ul className="mt-3 flex flex-wrap gap-1.5">
                {token.permissions.map((permission) => (
                    <li key={permission}>
                        <Badge variant="secondary" className="font-mono font-normal">
                            {permission}
                        </Badge>
                    </li>
                ))}
            </ul>
        </>
    );
}

function TokensSplit({ owner }: { owner: TokenOwner }) {
    const [includeRevoked, setIncludeRevoked] = useState(false);
    const [editing, setEditing] = useState(false);
    const [created, setCreated] = useState<CreateTokenResponse | null>(null);
    const listKey = tokenListKey(owner, includeRevoked);
    const { data: tokens, isLoading, error } = useSWR<TokenResponse[]>(listKey);
    const refreshTokens = () => Promise.all([mutate(tokenListKey(owner, false)), mutate(tokenListKey(owner, true))]);
    const { selectedId, detailOpen, select, back } = useSplitSelection();
    const selected = selectedId === NEW ? undefined : (tokens?.find((token) => token.id === selectedId) ?? tokens?.[0]);
    const showForm = editing || (!isLoading && !selected);

    function pick(id: string) {
        setEditing(false);
        select(id);
    }

    return (
        <SplitFrame
            slug="tokens"
            action={
                <Button variant="outline" size="sm" onClick={() => pick(NEW)}>
                    <Plus />
                    New
                </Button>
            }
            toolbar={
                <label className="flex w-fit cursor-pointer items-center gap-2.5 pb-3">
                    <Switch checked={includeRevoked} onCheckedChange={setIncludeRevoked} />
                    <span className="text-xs text-muted-foreground">Show revoked tokens</span>
                </label>
            }
            list={
                <>
                    {isLoading && <SplitItemSkeletons rows={2} />}
                    {!isLoading && error && (
                        <div className="px-4 sm:px-6">
                            <ListError what="your tokens" onRetry={() => mutate(listKey)} />
                        </div>
                    )}
                    {!isLoading && !error && tokens?.length === 0 && (
                        <p className="px-4 py-3 text-sm text-muted-foreground sm:px-6">No tokens yet.</p>
                    )}
                    {tokens?.map((token) => {
                        const status = tokenStatus(token);
                        return (
                            <SplitItem key={token.id} selected={token.id === selected?.id} onSelect={() => pick(token.id)}>
                                <span className="flex items-center justify-between gap-2">
                                    <span className="truncate text-sm font-medium">{token.name}</span>
                                    {status && <span className="shrink-0 text-xs text-muted-foreground">{status}</span>}
                                </span>
                                <span className="block text-xs text-muted-foreground">
                                    {token.permissions.length} {token.permissions.length === 1 ? "permission" : "permissions"} ·{" "}
                                    {token.lastUsedAt
                                        ? `used ${formatDistanceToNow(new Date(token.lastUsedAt), { addSuffix: true })}`
                                        : "never used"}
                                </span>
                            </SplitItem>
                        );
                    })}
                    <p className="mt-4 px-4 text-xs leading-relaxed text-muted-foreground sm:px-6">
                        Treat tokens like passwords. Do not share them or include them in version-controlled code.
                    </p>
                </>
            }
            detailOpen={detailOpen}
            onBack={back}
            detail={
                isLoading ? (
                    <Skeleton className="h-40 w-full" />
                ) : showForm ? (
                    <>
                        <DetailHeader title={editing && selected ? `Edit ${selected.name}` : "New token"} />
                        <p className="mb-6 mt-1 text-sm text-muted-foreground">
                            {editing
                                ? "Permissions and scope take effect immediately. The secret itself stays the same."
                                : "The secret is shown once after creation and cannot be retrieved later."}
                        </p>
                        <TokenForm
                            key={editing && selected ? selected.id : NEW}
                            owner={owner}
                            token={editing && selected ? selected : null}
                            onCancel={() => {
                                setEditing(false);
                                if (selectedId === NEW && tokens?.[0]) {
                                    select(tokens[0].id);
                                }
                                back();
                            }}
                            onCreated={(result) => {
                                setCreated(result);
                                void mutate<TokenResponse[]>(listKey, (current) => [result.token, ...(current ?? [])]);
                                void mutate(tokenListKey(owner, !includeRevoked));
                                pick(result.token.id);
                            }}
                            onUpdated={() => {
                                setEditing(false);
                                void refreshTokens();
                                toast.success("Token updated");
                            }}
                        />
                    </>
                ) : (
                    selected && (
                        <TokenDetail
                            token={selected}
                            onRevoked={refreshTokens}
                            secret={created?.token.id === selected.id ? created : null}
                            onDismissSecret={() => setCreated(null)}
                            onEdit={() => setEditing(true)}
                        />
                    )
                )
            }
        />
    );
}

export function TokensSection() {
    const { user: me } = useAuth();

    return me ? <TokensSplit owner={{ kind: "user", username: me.username }} /> : <SplitItemSkeletons rows={2} />;
}

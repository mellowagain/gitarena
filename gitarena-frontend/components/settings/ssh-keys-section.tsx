"use client";

import { useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import useSWR, { mutate } from "swr";
import useSWRMutation from "swr/mutation";
import { format, formatDistanceToNow } from "date-fns";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { deleteFetcher, putJsonFetcher } from "@/lib/fetchers";
import { NSA_ADVISORY_URL, isDiscouragedKey, sshAlgorithms, type SshAlgorithmStatus } from "@/lib/ssh-algorithms";
import { uuidToDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { SSH_KEYS_KEY, type SshKeyResponse } from "@/components/settings/api";
import { ConfirmRemove, CopyButton, ListError } from "@/components/settings/parts";
import { DetailFacts, DetailHeader, SplitFrame, SplitItem, SplitItemSkeletons, useSplitSelection } from "@/components/settings/split-frame";

const SSH_DOCS_URL = "/docs/features/authentication#ssh-keys";
const NEW = "new";

const statusStyles: Record<SshAlgorithmStatus, string> = {
    recommended: "font-medium text-foreground",
    accepted: "text-muted-foreground",
    discouraged: "text-warning",
    rejected: "text-destructive",
    unsupported: "text-muted-foreground line-through",
};

function SupportedAlgorithms() {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    className="w-fit text-sm text-muted-foreground underline decoration-dashed underline-offset-4 hover:text-foreground"
                >
                    Which key types are accepted?
                </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto max-w-[calc(100vw-2rem)] p-0" align="start" side="bottom">
                <table className="text-xs">
                    <thead>
                        <tr className="border-b border-border">
                            <th className="px-3 py-2 text-left font-medium text-muted-foreground">Algorithm</th>
                            <th className="px-3 py-2 text-right font-medium text-muted-foreground">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        {sshAlgorithms.map(({ type, status, advisory }) => (
                            <tr key={type}>
                                <td className="px-3 py-1 font-mono">{type}</td>
                                <td className="whitespace-nowrap px-3 py-1 text-right">
                                    {advisory ? (
                                        <a
                                            href={NSA_ADVISORY_URL}
                                            target="_blank"
                                            rel="noreferrer"
                                            className={`${statusStyles[status]} underline underline-offset-2`}
                                        >
                                            {status}*
                                        </a>
                                    ) : (
                                        <span className={statusStyles[status]}>{status}</span>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <p className="max-w-sm border-t border-border px-3 py-2 text-xs text-muted-foreground">
                    * Discouraged as a precaution: the latest NSA guidance flags EdDSA and every elliptic curve below P-384, and some
                    cryptographers suspect 256-bit curves like Ed25519 and P-256 are weaker than assumed. Consider switching to
                    ssh-mldsa44-ed25519 (OpenSSH 10.6+).
                </p>
            </PopoverContent>
        </Popover>
    );
}

function SshKeyDetail({ sshKey, onRemoved }: { sshKey: SshKeyResponse; onRemoved: () => void }) {
    const { trigger: deleteKey } = useSWRMutation(SSH_KEYS_KEY, () => deleteFetcher(`/api/ssh-keys/${sshKey.id}`), {
        onError: (err: Error) => toast.error(err.message),
    });
    const added = uuidToDate(sshKey.id);
    const discouraged = isDiscouragedKey(sshKey.algorithm, sshKey.pubkey);

    return (
        <>
            <DetailHeader
                title={sshKey.title}
                badges={discouraged && <Badge variant="warning">Discouraged algorithm</Badge>}
                actions={
                    <>
                        <ConfirmRemove
                            title={`Remove SSH key “${sshKey.title}”?`}
                            description={
                                <>
                                    <p>Pulls and pushes over SSH with this key will stop working immediately.</p>
                                    <p className="mt-2 break-all font-mono text-xs">SHA256:{sshKey.fingerprint}</p>
                                </>
                            }
                            confirmLabel="Remove key"
                            triggerLabel={`Remove SSH key ${sshKey.title}`}
                            onConfirm={async () => {
                                await deleteKey();
                                await mutate(SSH_KEYS_KEY);
                                onRemoved();
                                toast.success(`Removed SSH key ${sshKey.title}`);
                            }}
                        />
                    </>
                }
            />
            <DetailFacts
                facts={[
                    [
                        "Algorithm",
                        <span key="algorithm" className="font-mono">
                            {sshKey.algorithm}
                        </span>,
                    ],
                    [
                        "Fingerprint",
                        <span key="fingerprint" className="break-all font-mono">
                            SHA256:{sshKey.fingerprint}
                        </span>,
                    ],
                    ["Added", `${format(added, "PP")} · ${formatDistanceToNow(added, { addSuffix: true })}`],
                    ["Expires", sshKey.expiresAt ? format(new Date(sshKey.expiresAt), "PP") : "Never"],
                ]}
            />
            <h3 className="mt-8 text-sm font-medium">Public key</h3>
            <div className="mt-3 flex items-start gap-2 rounded-md border border-border bg-card py-1.5 pl-3 pr-1.5">
                <code className="min-w-0 flex-1 break-all py-1 font-mono text-xs leading-relaxed text-secondary-foreground">
                    {sshKey.algorithm} {sshKey.pubkey}
                </code>
                <CopyButton value={`${sshKey.algorithm} ${sshKey.pubkey}`} label={`Copy public key of ${sshKey.title}`} />
            </div>
            {discouraged && (
                <p className="mt-8 text-sm text-warning">
                    <span className="font-mono">{sshKey.algorithm}</span> is discouraged as a precaution. Consider replacing this key with
                    ssh-mldsa44-ed25519 (OpenSSH 10.6+).
                </p>
            )}
        </>
    );
}

function parsePublicKey(value: string) {
    const [algorithm = "", keyData = "", ...comment] = value.trim().split(/\s+/);
    return { algorithm, keyData, comment: comment.join(" ") };
}

function AddSshKeyForm({ onAdded }: { onAdded: (id: string) => void }) {
    const [key, setKey] = useState("");
    const [title, setTitle] = useState("");
    const [titleEdited, setTitleEdited] = useState(false);
    const [serverError, setServerError] = useState<string | null>(null);

    const { trigger: addKey, isMutating: adding } = useSWRMutation(
        "/api/ssh-key",
        putJsonFetcher<{ title: string; key: string }, { id: string }>,
        {
            onError: (err: Error) => setServerError(err.message),
        }
    );

    const isPrivateKey = key.includes("PRIVATE KEY");
    const { algorithm, keyData, comment } = parsePublicKey(key);
    const keyError = isPrivateKey
        ? "This is a private key. Paste the contents of the matching .pub file instead, and keep the private key to yourself."
        : serverError;

    function changeKey(next: string) {
        setKey(next);
        setServerError(null);

        if (!titleEdited) {
            setTitle(parsePublicKey(next).comment);
        }
    }

    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();

        if (isPrivateKey || key.trim() === "" || title.trim() === "") {
            return;
        }

        const added = await addKey({ title: title.trim(), key: key.trim() });
        await mutate(SSH_KEYS_KEY);
        onAdded(added.id);
        toast.success(`Added SSH key ${title.trim()}`);
        setKey("");
        setTitle("");
        setTitleEdited(false);
    }

    return (
        <form noValidate onSubmit={(e) => submit(e).catch(() => undefined)} className="space-y-5">
            <div className="flex flex-col items-start gap-2">
                <Field className="gap-1.5" data-invalid={keyError !== null || undefined}>
                    <FieldLabel htmlFor="settings-ssh-key">Public key</FieldLabel>
                    <Textarea
                        id="settings-ssh-key"
                        rows={4}
                        value={key}
                        spellCheck={false}
                        aria-invalid={keyError !== null || undefined}
                        aria-describedby="settings-ssh-key-help"
                        onChange={(e) => changeKey(e.target.value)}
                        placeholder="ssh-mldsa44-ed25519 AAAA… you@machine"
                        className="font-mono text-xs"
                    />
                    <div id="settings-ssh-key-help" className="space-y-1">
                        {keyError && <FieldError>{keyError}</FieldError>}
                        {!keyError && isDiscouragedKey(algorithm, keyData) && (
                            <p className="text-sm text-warning">
                                <span className="font-mono">{algorithm}</span> is accepted but discouraged. It still works for pulling and
                                pushing.
                            </p>
                        )}
                        {!keyError && !isDiscouragedKey(algorithm, keyData) && (
                            <FieldDescription>
                                Usually in <code className="font-mono">~/.ssh/</code>, in a file ending in{" "}
                                <code className="font-mono">.pub</code>.
                            </FieldDescription>
                        )}
                    </div>
                </Field>
                <SupportedAlgorithms />
            </div>

            <Field className="gap-1.5">
                <FieldLabel htmlFor="settings-ssh-title">Title</FieldLabel>
                <Input
                    id="settings-ssh-title"
                    value={title}
                    onChange={(e) => {
                        setTitle(e.target.value);
                        setTitleEdited(true);
                    }}
                    placeholder="e.g. Personal laptop"
                />
                {comment && !titleEdited && <FieldDescription>Taken from the key&apos;s comment. Change it if you like.</FieldDescription>}
            </Field>

            <Button type="submit" disabled={adding || isPrivateKey || key.trim() === "" || title.trim() === ""}>
                {adding ? <Spinner /> : <Plus />}
                Add SSH key
            </Button>
        </form>
    );
}

export function SshKeysSection() {
    const { data: sshKeys, isLoading, error } = useSWR<SshKeyResponse[]>(SSH_KEYS_KEY);
    const { selectedId, detailOpen, select, back } = useSplitSelection();
    const addButtonRef = useRef<HTMLButtonElement>(null);
    const selectedKey = selectedId === NEW ? undefined : (sshKeys?.find((sshKey) => sshKey.id === selectedId) ?? sshKeys?.[0]);

    return (
        <SplitFrame
            slug="ssh-keys"
            action={
                <Button ref={addButtonRef} variant="outline" size="sm" onClick={() => select(NEW)}>
                    <Plus />
                    Add
                </Button>
            }
            list={
                <>
                    {isLoading && <SplitItemSkeletons rows={2} />}
                    {!isLoading && error && (
                        <div className="px-4 sm:px-6">
                            <ListError what="your SSH keys" onRetry={() => mutate(SSH_KEYS_KEY)} />
                        </div>
                    )}
                    {!isLoading && !error && sshKeys?.length === 0 && (
                        <p className="px-4 py-3 text-sm text-muted-foreground sm:px-6">No SSH keys yet.</p>
                    )}
                    {sshKeys?.map((sshKey) => (
                        <SplitItem key={sshKey.id} selected={sshKey.id === selectedKey?.id} onSelect={() => select(sshKey.id)}>
                            <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-medium">{sshKey.title}</span>
                                {isDiscouragedKey(sshKey.algorithm, sshKey.pubkey) && (
                                    <span className="shrink-0 text-xs text-warning">Discouraged</span>
                                )}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                                <span className="font-mono">{sshKey.algorithm}</span> · added{" "}
                                {formatDistanceToNow(uuidToDate(sshKey.id), { addSuffix: true })}
                            </span>
                        </SplitItem>
                    ))}
                    <p className="mt-4 px-4 text-xs text-muted-foreground sm:px-6">GPG keys for signed commits are coming soon.</p>
                </>
            }
            detailOpen={detailOpen}
            onBack={back}
            detail={
                isLoading ? (
                    <Skeleton className="h-40 w-full" />
                ) : selectedKey ? (
                    <SshKeyDetail
                        key={selectedKey.id}
                        sshKey={selectedKey}
                        onRemoved={() => {
                            flushSync(back);
                            addButtonRef.current?.focus();
                        }}
                    />
                ) : (
                    <>
                        <DetailHeader title="Add an SSH key" />
                        <p className="mt-1 text-sm text-muted-foreground">
                            Paste a public key to pull and push over SSH.{" "}
                            <a href={SSH_DOCS_URL} className="underline underline-offset-2 hover:text-foreground">
                                How SSH keys work on GitArena
                            </a>
                        </p>
                        <div className="mt-6">
                            <AddSshKeyForm onAdded={select} />
                        </div>
                    </>
                )
            }
        />
    );
}

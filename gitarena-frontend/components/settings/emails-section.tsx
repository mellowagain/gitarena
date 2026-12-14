"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { format } from "date-fns";
import useSWR, { mutate } from "swr";
import useSWRMutation from "swr/mutation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { deleteFetcher, patchJsonFetcher, postJsonFetcher, postJsonVoidFetcher } from "@/lib/fetchers";
import { forgeEmail } from "@/lib/utils";
import type { InstanceConfig } from "@/lib/instance-config";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { EMAILS_KEY, type EmailResponse } from "@/components/settings/api";
import { ConfirmRemove, CopyButton, ListError } from "@/components/settings/parts";
import { DetailFacts, DetailHeader, SplitFrame, SplitItem, SplitItemSkeletons, useSplitSelection } from "@/components/settings/split-frame";

const NEW = "new";
const COMMIT = "commit";

type EmailPatch = { primary?: boolean; notification?: boolean; public?: boolean };

function useEmailMutations() {
    const { trigger: patchEmail } = useSWRMutation(
        EMAILS_KEY,
        (_url: string, { arg }: { arg: { id: string; patch: EmailPatch } }) =>
            patchJsonFetcher<EmailPatch, EmailResponse>(`/api/emails/${arg.id}`, { arg: arg.patch }),
        { onError: (err: Error) => toast.error(err.message) }
    );

    const { trigger: deleteEmail } = useSWRMutation(
        EMAILS_KEY,
        (_url: string, { arg }: { arg: EmailResponse }) => deleteFetcher(`/api/emails/${arg.id}`),
        { onError: (err: Error) => toast.error(err.message) }
    );

    const { trigger: resendVerification, isMutating: resending } = useSWRMutation(
        EMAILS_KEY,
        (_url: string, { arg }: { arg: EmailResponse }) =>
            postJsonVoidFetcher<Record<string, never>>(`/api/emails/${arg.id}/verify`, { arg: {} }),
        { onError: (err: Error) => toast.error(err.message), revalidate: false }
    );

    return { patchEmail, deleteEmail, resendVerification, resending };
}

function EmailDetail({ email }: { email: EmailResponse }) {
    const { patchEmail, deleteEmail, resendVerification, resending } = useEmailMutations();
    const verified = email.verifiedAt !== null;

    async function resend() {
        await resendVerification(email);
        toast.success(`Verification email sent to ${email.email}`);
    }

    async function setFlag(patch: EmailPatch, message: string) {
        const updated = await patchEmail({ id: email.id, patch });
        await mutate(EMAILS_KEY);

        if (updated) {
            toast.success(message);
        }
    }

    return (
        <>
            <DetailHeader
                title={email.email}
                badges={
                    <>
                        {email.primary && <Badge variant="secondary">Primary</Badge>}
                        {verified ? <Badge variant="success">Verified</Badge> : <Badge variant="warning">Unverified</Badge>}
                    </>
                }
                actions={
                    <>
                        {!verified && (
                            <Button variant="outline" size="sm" disabled={resending} onClick={() => resend().catch(() => undefined)}>
                                {resending && <Spinner />}
                                Resend verification
                            </Button>
                        )}
                        {!email.primary && (
                            <ConfirmRemove
                                title={`Remove ${email.email}?`}
                                description="You can add it again later, but it will need to be verified again."
                                confirmLabel="Remove address"
                                triggerLabel={`Remove ${email.email}`}
                                onConfirm={async () => {
                                    await deleteEmail(email);
                                    await mutate(EMAILS_KEY);
                                    toast.success(`Removed ${email.email}`);
                                }}
                            />
                        )}
                    </>
                }
            />
            <DetailFacts facts={[["Verified", email.verifiedAt ? format(new Date(email.verifiedAt), "PP") : "Not yet"]]} />

            <div className="mt-8 divide-y divide-border border-y border-border">
                <EmailOption id={`${email.id}-primary`} title="Primary address" description="Used for signing in and for account email.">
                    {email.primary ? (
                        <span className="text-sm text-muted-foreground">Current</span>
                    ) : (
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={!verified}
                            onClick={() => setFlag({ primary: true }, `${email.email} is now your primary address`).catch(() => undefined)}
                        >
                            Make primary
                        </Button>
                    )}
                </EmailOption>
                <EmailOption id={`${email.id}-public`} title="Profile address" description="Not used by GitArena yet.">
                    <Switch
                        checked={email.public}
                        aria-labelledby={`${email.id}-public-label`}
                        onCheckedChange={(checked) =>
                            setFlag(
                                { public: checked },
                                checked ? `Profile address set to ${email.email}` : "Profile address cleared"
                            ).catch(() => undefined)
                        }
                    />
                </EmailOption>
                <EmailOption id={`${email.id}-notification`} title="Notification address" description="Not used by GitArena yet.">
                    <Switch
                        checked={email.notification}
                        aria-labelledby={`${email.id}-notification-label`}
                        onCheckedChange={(checked) =>
                            setFlag(
                                { notification: checked },
                                checked ? `Notification address set to ${email.email}` : "Notification address cleared"
                            ).catch(() => undefined)
                        }
                    />
                </EmailOption>
            </div>
            {!verified && <p className="mt-4 text-sm text-muted-foreground">Verify this address before making it your primary one.</p>}
        </>
    );
}

interface EmailOptionProps {
    id: string;
    title: string;
    description: string;
    children: ReactNode;
}

function EmailOption({ id, title, description, children }: EmailOptionProps) {
    return (
        <div className="flex items-center justify-between gap-6 py-4">
            <div>
                <p id={`${id}-label`} className="text-sm font-medium">
                    {title}
                </p>
                <p className="text-xs text-muted-foreground">{description}</p>
            </div>
            {children}
        </div>
    );
}

function AddEmailForm({ onAdded }: { onAdded: (id: string) => void }) {
    const [value, setValue] = useState("");
    const [error, setError] = useState<string | null>(null);

    const {
        trigger: addEmail,
        reset,
        isMutating: adding,
    } = useSWRMutation(EMAILS_KEY, postJsonFetcher<{ email: string }, EmailResponse>, {
        onSuccess: (added) => {
            setValue("");
            void mutate<EmailResponse[]>(EMAILS_KEY, (current) => [...(current ?? []), added]);
            onAdded(added.id);
            toast.success(`Added ${added.email}. A verification email will be sent if SMTP is configured.`);
        },
        onError: (err: Error) => setError(err.message),
    });

    useEffect(() => reset, [reset]);

    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const input = e.currentTarget.elements.namedItem("email") as HTMLInputElement;

        if (!input.checkValidity()) {
            setError("Enter a full email address, like you@example.com.");
            return;
        }

        addEmail({ email: value.trim() }).catch(() => undefined);
    }

    return (
        <form noValidate onSubmit={submit}>
            <Field className="gap-1.5" data-invalid={error !== null || undefined}>
                <FieldLabel htmlFor="settings-new-email">Email address</FieldLabel>
                <div className="flex gap-2">
                    <Input
                        id="settings-new-email"
                        name="email"
                        type="email"
                        required
                        autoComplete="email"
                        value={value}
                        aria-invalid={error !== null || undefined}
                        aria-describedby={error ? "settings-new-email-error" : "settings-new-email-hint"}
                        onChange={(e) => {
                            setValue(e.target.value);
                            setError(null);
                        }}
                        placeholder="you@example.com"
                        className="flex-1"
                    />
                    <Button type="submit" disabled={adding || value.trim() === ""}>
                        {adding ? <Spinner /> : <Plus />}
                        Add
                    </Button>
                </div>
                {error ? (
                    <FieldError id="settings-new-email-error">{error}</FieldError>
                ) : (
                    <FieldDescription id="settings-new-email-hint">A verification email will be sent to this address.</FieldDescription>
                )}
            </Field>
        </form>
    );
}

function CommitEmail() {
    const { user: me, isLoading: meLoading } = useAuth();
    const { data: instanceConfig, isLoading: configLoading } = useSWR<InstanceConfig>("/api");
    const address = me && instanceConfig ? forgeEmail(me.id, instanceConfig.userEmailDomain) : null;
    const command = address ? `git config --global user.email ${address}` : null;

    return (
        <div>
            <DetailHeader title="Commit email" />
            <p className="mb-6 mt-1 text-sm text-muted-foreground">
                Commits made with this address are linked to your account without revealing your real email.
            </p>
            {meLoading || configLoading || !address || !command ? (
                <div className="space-y-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                </div>
            ) : (
                <div className="space-y-2">
                    <div className="flex items-center gap-2 rounded-md border border-border bg-card py-1 pl-3 pr-1">
                        <code className="min-w-0 flex-1 truncate font-mono text-sm">{address}</code>
                        <CopyButton value={address} label="Copy commit email" />
                    </div>
                    <div className="flex items-center gap-2 rounded-md border border-border bg-card py-1 pl-3 pr-1">
                        <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs text-secondary-foreground">
                            {command}
                        </code>
                        <CopyButton value={command} label="Copy git config command" />
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Run the command once to use this address in every repository on your machine.
                    </p>
                </div>
            )}
        </div>
    );
}

export function EmailsSection() {
    const { data: emails, isLoading, error } = useSWR<EmailResponse[]>(EMAILS_KEY);
    const { selectedId, detailOpen, select, back } = useSplitSelection();
    const selectedEmail =
        selectedId === NEW || selectedId === COMMIT ? undefined : (emails?.find((email) => email.id === selectedId) ?? emails?.[0]);

    return (
        <SplitFrame
            slug="emails"
            action={
                <Button variant="outline" size="sm" onClick={() => select(NEW)}>
                    <Plus />
                    Add
                </Button>
            }
            list={
                <>
                    {isLoading && <SplitItemSkeletons rows={2} />}
                    {!isLoading && error && (
                        <div className="px-4 sm:px-6">
                            <ListError what="your email addresses" onRetry={() => mutate(EMAILS_KEY)} />
                        </div>
                    )}
                    {emails?.map((email) => (
                        <SplitItem key={email.id} selected={email.id === selectedEmail?.id} onSelect={() => select(email.id)}>
                            <span className="block truncate text-sm font-medium">{email.email}</span>
                            <span className={email.verifiedAt ? "block text-xs text-muted-foreground" : "block text-xs text-warning"}>
                                {[email.primary && "Primary", email.verifiedAt ? "Verified" : "Unverified"].filter(Boolean).join(" · ")}
                            </span>
                        </SplitItem>
                    ))}
                    <div className="mt-3 border-t border-border pt-3">
                        <SplitItem selected={selectedId === COMMIT} onSelect={() => select(COMMIT)}>
                            <span className="block text-sm font-medium">Commit email</span>
                            <span className="block text-xs text-muted-foreground">Links your commits without revealing an address</span>
                        </SplitItem>
                    </div>
                </>
            }
            detailOpen={detailOpen}
            onBack={back}
            detail={
                selectedId === COMMIT ? (
                    <CommitEmail />
                ) : isLoading ? (
                    <Skeleton className="h-40 w-full" />
                ) : selectedEmail ? (
                    <EmailDetail key={selectedEmail.id} email={selectedEmail} />
                ) : (
                    <>
                        <DetailHeader title="Add an email address" />
                        <div className="mt-6">
                            <AddEmailForm onAdded={select} />
                        </div>
                    </>
                )
            }
        />
    );
}

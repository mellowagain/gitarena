"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
    User,
    Mail,
    KeyRound,
    Monitor,
    Key,
    GitBranch,
    Code2,
    Plus,
    Trash2,
    X,
    Eye,
    EyeOff,
    Smartphone,
    LogOut,
    Info,
    Palette,
    Activity,
    Copy,
    ChevronDown,
} from "lucide-react";
import { TopBar } from "@/components/top-bar";
import { DeleteUserDialog } from "@/components/delete-user-dialog";
import useSWR, { mutate } from "swr";
import useSWRMutation from "swr/mutation";
import {
    postEmptyFetcher,
    postJsonVoidFetcher,
    postJsonFetcher,
    patchJsonFetcher,
    putJsonFetcher,
    deleteFetcher,
    authFetcher,
} from "@/lib/fetchers";
import { useAuth } from "@/hooks/use-auth";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { useLigatures } from "@/hooks/use-ligatures";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { LanguageBar } from "@/components/language-bar";
import { gitarenaTheme } from "@/components/code-block";
import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { startRegistration } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { formatDistanceToNow } from "date-fns";
import { forgeEmail, uuidToDate } from "@/lib/utils";
import type { InstanceConfig } from "@/lib/instance-config";
import { toast } from "sonner";
import DeviceDetector from "device-detector-js";
import { AuditLogEvent } from "@/components/audit-log-event";
import type { EventResponse } from "@/components/activity-event";
import { AvatarManagement } from "@/components/avatar-management";
import { TokenManager } from "@/components/token-manager";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { Field, FieldDescription, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { WipBadge } from "@/components/wip-badge";
import { Badge } from "@/components/ui/badge";

// ── Types ──────────────────────────────────────────────────────────────────────

interface EmailResponse {
    id: string;
    email: string;
    primary: boolean;
    commit: boolean;
    notification: boolean;
    public: boolean;
    verifiedAt: string | null;
}

interface SessionResponse {
    hash: string;
    ipAddress: string;
    userAgent: string;
    city: string | null;
    country: string | null;
    isCurrent: boolean;
    updatedAt: string;
}

interface SshKeyResponse {
    id: string;
    title: string;
    fingerprint: string;
    algorithm: string;
    pubkey: string;
    expiresAt: string | null;
}

interface PasskeyItem {
    id: string;
    name: string;
}

interface RegisterStartOptions {
    publicKey: PublicKeyCredentialCreationOptionsJSON;
}

interface RegisterStartResponse {
    challenge_id: string;
    options: RegisterStartOptions;
}

const PASSKEYS_KEY = "/api/auth/passkey";
const EMAILS_KEY = "/api/emails";
const SESSIONS_KEY = "/api/sessions";
const SSH_KEYS_KEY = "/api/ssh-keys";
const NSA_ADVISORY_URL = "https://words.filippo.io/nsa-advisory/";

const deviceDetector = new DeviceDetector();

function uuidv7ToDate(uuid: string): Date {
    const ms = Number.parseInt(uuid.replace(/-/g, "").slice(0, 12), 16);
    return new Date(ms);
}

function parseDevice(userAgent: string): { label: string; isMobile: boolean } {
    try {
        const result = deviceDetector.parse(userAgent);
        const client = result.client?.name ?? "Unknown browser";
        const os = (result.os?.name ?? "Unknown OS").replaceAll("GNU/Linux", "Linux");
        const isMobile = result.device?.type === "smartphone" || result.device?.type === "tablet" || result.device?.type === "phablet";
        return { label: `${client} on ${os}`, isMobile };
    } catch {
        return { label: userAgent.slice(0, 60), isMobile: false };
    }
}

type Tab = "profile" | "emails" | "authentication" | "sessions" | "keys" | "repositories" | "api-keys" | "appearance" | "security-log";

// ── Nav items ──────────────────────────────────────────────────────────────────

const navItems: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: "profile", label: "Profile", icon: User },
    { id: "appearance", label: "Appearance", icon: Palette },
    { id: "emails", label: "Emails", icon: Mail },
    { id: "authentication", label: "Authentication", icon: KeyRound },
    { id: "sessions", label: "Sessions", icon: Monitor },
    { id: "keys", label: "SSH & GPG Keys", icon: Key },
    { id: "security-log", label: "Security Log", icon: Activity },
    { id: "repositories", label: "Repository Settings", icon: GitBranch },
    { id: "api-keys", label: "API Keys", icon: Code2 },
];

// ── Small helpers ──────────────────────────────────────────────────────────────

function SectionHeader({ title, description }: { title: string; description?: string }) {
    return (
        <div className="mb-6">
            <h2 className="text-lg font-semibold">{title}</h2>
            {description && <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">{description}</p>}
        </div>
    );
}

function SaveButton({ children = "Save changes" }: { children?: React.ReactNode }) {
    return <Button>{children}</Button>;
}

function DangerButton({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
    return (
        <Button
            variant="outline"
            size="sm"
            onClick={onClick}
            className="border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
            {children}
        </Button>
    );
}

function Tag({ children }: { children: React.ReactNode }) {
    return (
        <Badge variant="outline" className="px-1.5 text-[10px] uppercase tracking-wider text-muted-foreground bg-secondary">
            {children}
        </Badge>
    );
}

function Divider() {
    return <Separator className="my-8" />;
}

// ── Tab panels ─────────────────────────────────────────────────────────────────

function ProfileTab() {
    const { user: me, isLoading } = useAuth();
    const [deleteOpen, setDeleteOpen] = useState(false);
    const router = useRouter();

    if (isLoading) {
        return (
            <div className="space-y-0">
                <SectionHeader title="Profile" description="This information will be visible to other users on GitArena." />
                <div className="mb-6">
                    <FieldTitle className="mb-1.5">Avatar</FieldTitle>
                    <div className="flex items-center gap-4">
                        <Skeleton className="h-16 w-16 rounded-full" />
                        <div className="flex flex-col gap-2">
                            <Skeleton className="h-8 w-28 rounded-md" />
                        </div>
                    </div>
                </div>
                {[180, 120, 160, 140].map((w, i) => (
                    <div key={i} className="mb-6">
                        <Skeleton className="h-3 w-16 rounded mb-2" />
                        <Skeleton className="h-9 rounded-md" style={{ width: `${w}px` }} />
                    </div>
                ))}
            </div>
        );
    }

    const username = me?.username ?? "";
    return (
        <div className="space-y-0">
            <SectionHeader title="Profile" description="This information will be visible to other users on GitArena." />

            {/* Avatar */}
            <div className="mb-6">
                <FieldTitle className="mb-1.5">Avatar</FieldTitle>
                {me && <AvatarManagement userId={me.id} username={me.username} />}
            </div>

            <Divider />

            {/* Username (read-only) */}
            <Field className="mb-4 gap-1.5">
                <FieldLabel htmlFor="settings-username">Username</FieldLabel>
                <Input id="settings-username" value={username} readOnly className="opacity-60 cursor-not-allowed" />
                <FieldDescription className="text-xs">Username changes are not yet supported.</FieldDescription>
            </Field>

            {/* Bio / website / location — WIP */}
            <Field className="mb-4 gap-1.5">
                <FieldLabel htmlFor="settings-bio">
                    Bio
                    <span className="text-xs text-muted-foreground font-normal">optional</span>
                    <WipBadge />
                </FieldLabel>
                <Textarea id="settings-bio" rows={3} disabled placeholder="Bio editing coming soon" />
            </Field>

            <div className="grid grid-cols-2 gap-4 mb-6">
                <Field className="gap-1.5">
                    <FieldLabel htmlFor="settings-website">
                        Website
                        <span className="text-xs text-muted-foreground font-normal">optional</span>
                        <WipBadge />
                    </FieldLabel>
                    <Input id="settings-website" disabled placeholder="Coming soon" type="url" />
                </Field>
                <Field className="gap-1.5">
                    <FieldLabel htmlFor="settings-location">
                        Location
                        <span className="text-xs text-muted-foreground font-normal">optional</span>
                        <WipBadge />
                    </FieldLabel>
                    <Input id="settings-location" disabled placeholder="Coming soon" />
                </Field>
            </div>

            <Divider />

            {/* Danger zone */}
            <div className="border border-destructive/30 rounded-md overflow-hidden">
                <div className="px-4 py-3 border-b border-destructive/20 bg-destructive/5">
                    <h3 className="text-sm font-medium text-destructive">Danger zone</h3>
                </div>
                <div className="px-4 py-4 flex items-center justify-between gap-4">
                    <div>
                        <p className="text-sm font-medium">Delete account</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Permanently delete your account and all associated data. This cannot be undone.
                        </p>
                    </div>
                    <DangerButton onClick={() => setDeleteOpen(true)}>
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete account
                    </DangerButton>
                </div>
            </div>

            <DeleteUserDialog
                open={deleteOpen}
                onOpenChange={setDeleteOpen}
                url="/api/users/me"
                username={username}
                title="Delete your account?"
                description="Your profile, repositories, SSH keys and access tokens will be permanently removed. Issues and comments you created on other repositories remain but are no longer attributed to you."
                onDeleted={async () => {
                    await mutate("/api/auth/me", null, { revalidate: false });
                    router.push("/");
                }}
            />
        </div>
    );
}

function EmailsTab() {
    const { data: emails, isLoading } = useSWR<EmailResponse[]>(EMAILS_KEY);
    const { user: me, isLoading: meLoading } = useAuth();
    const { data: instanceConfig, isLoading: configLoading } = useSWR<InstanceConfig>("/api");
    const forgeAddress = me && instanceConfig ? forgeEmail(me.id, instanceConfig.userEmailDomain) : null;
    const [newEmail, setNewEmail] = useState("");

    const { trigger: addEmail, isMutating: adding } = useSWRMutation(EMAILS_KEY, postJsonFetcher<{ email: string }, EmailResponse>, {
        onSuccess: () => {
            setNewEmail("");
            mutate(EMAILS_KEY);
            toast.success("Email added. A verification email will be sent if SMTP is configured.");
        },
        onError: (err: Error) => toast.error(err.message),
    });

    const { trigger: deleteEmail } = useSWRMutation(
        EMAILS_KEY,
        (_url: string, { arg }: { arg: string }) => deleteFetcher(`/api/emails/${arg}`),
        {
            onSuccess: () => mutate(EMAILS_KEY),
            onError: (err: Error) => toast.error(err.message),
        }
    );

    const { trigger: patchEmail } = useSWRMutation(
        EMAILS_KEY,
        (_url: string, { arg }: { arg: { id: string; patch: { primary?: boolean; notification?: boolean; public?: boolean } } }) =>
            patchJsonFetcher<typeof arg.patch, EmailResponse>(`/api/emails/${arg.id}`, { arg: arg.patch }),
        {
            onSuccess: () => mutate(EMAILS_KEY),
            onError: (err: Error) => toast.error(err.message),
        }
    );

    const { trigger: resendVerify } = useSWRMutation(
        EMAILS_KEY,
        (_url: string, { arg }: { arg: string }) => postJsonVoidFetcher<Record<string, never>>(`/api/emails/${arg}/verify`, { arg: {} }),
        {
            onSuccess: () => toast.success("Verification email sent"),
            onError: (err: Error) => toast.error(err.message),
        }
    );

    return (
        <div>
            <SectionHeader title="Emails" description="Manage email addresses associated with your account." />

            <div className="border border-border rounded-md overflow-hidden mb-6">
                {isLoading &&
                    [0, 1, 2].map((i) => (
                        <div key={i} className={`flex items-start gap-3 px-4 py-4 ${i > 0 ? "border-t border-border" : ""}`}>
                            <Skeleton className="mt-1 h-2 w-2 rounded-full shrink-0" />
                            <div className="flex-1 min-w-0 space-y-2">
                                <div className="flex items-center gap-2">
                                    <Skeleton className="h-4 w-48 rounded" />
                                    <Skeleton className="h-4 w-14 rounded" />
                                </div>
                                <Skeleton className="h-3 w-32 rounded" />
                            </div>
                            <Skeleton className="h-7 w-16 rounded shrink-0" />
                        </div>
                    ))}
                {!isLoading && emails && emails.length === 0 && (
                    <div className="px-4 py-8 text-center text-sm text-muted-foreground">No email addresses added.</div>
                )}
                {!isLoading &&
                    emails &&
                    emails.map((email, i) => {
                        const verified = email.verifiedAt !== null;
                        return (
                            <div key={email.id} className={`flex items-start gap-3 px-4 py-4 ${i > 0 ? "border-t border-border" : ""}`}>
                                {/* Status dot */}
                                <div
                                    className={`mt-1 h-2 w-2 rounded-full shrink-0 ${verified ? "bg-green-500" : "bg-muted-foreground/40"}`}
                                />

                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap mb-1.5">
                                        <span className="text-sm font-medium">{email.email}</span>
                                        {email.primary && <Tag>Primary</Tag>}
                                        {verified ? <Tag>Verified</Tag> : <Tag>Unverified</Tag>}
                                        {email.notification && <Tag>Notifications</Tag>}
                                        {email.public && <Tag>Public</Tag>}
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        {!email.primary && verified && (
                                            <button
                                                onClick={() => patchEmail({ id: email.id, patch: { primary: true } })}
                                                className="text-xs text-muted-foreground hover:text-foreground transition-colors underline underline-offset-2"
                                            >
                                                Make primary
                                            </button>
                                        )}
                                        {!verified && (
                                            <button
                                                onClick={() => resendVerify(email.id)}
                                                className="text-xs text-muted-foreground hover:text-foreground transition-colors underline underline-offset-2"
                                            >
                                                Resend verification
                                            </button>
                                        )}
                                        <button
                                            onClick={() => patchEmail({ id: email.id, patch: { notification: !email.notification } })}
                                            className="text-xs text-muted-foreground hover:text-foreground transition-colors underline underline-offset-2"
                                        >
                                            {email.notification ? "Disable notifications" : "Enable notifications"}
                                        </button>
                                        <button
                                            onClick={() => patchEmail({ id: email.id, patch: { public: !email.public } })}
                                            className="text-xs text-muted-foreground hover:text-foreground transition-colors underline underline-offset-2"
                                        >
                                            {email.public ? "Make private" : "Make public"}
                                        </button>
                                    </div>
                                </div>

                                {!email.primary && (
                                    <button
                                        onClick={() => deleteEmail(email.id)}
                                        className="text-muted-foreground hover:text-destructive transition-colors mt-0.5"
                                        title="Remove email"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                )}
                            </div>
                        );
                    })}
            </div>

            {/* Add email */}
            <Field className="gap-1.5">
                <FieldLabel htmlFor="settings-new-email">Add email address</FieldLabel>
                <div className="flex gap-2">
                    <Input
                        id="settings-new-email"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        type="email"
                        placeholder="you@example.com"
                        className="flex-1"
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && newEmail) {
                                addEmail({ email: newEmail });
                            }
                        }}
                    />
                    <Button
                        onClick={() => {
                            if (newEmail) {
                                addEmail({ email: newEmail });
                            }
                        }}
                        disabled={adding || !newEmail}
                    >
                        {adding ? <Spinner /> : <Plus className="h-4 w-4" />}
                        Add
                    </Button>
                </div>
                <FieldDescription className="text-xs">A verification email will be sent to this address.</FieldDescription>
            </Field>

            <div className="border-t border-border mt-8 pt-8">
                <SectionHeader
                    title="Commit email"
                    description="Use this address in Git to link commits to your account without revealing your real email."
                />
                {(meLoading || configLoading) && <div className="h-10 bg-muted rounded-md" />}
                {forgeAddress && (
                    <div className="flex items-center rounded-md bg-card border border-border">
                        <code className="flex-1 truncate px-3 py-2 text-sm font-mono text-foreground">{forgeAddress}</code>
                        <button
                            onClick={async () => {
                                try {
                                    await navigator.clipboard.writeText(forgeAddress);
                                } catch {
                                    toast.error("Failed to copy commit email");
                                    return;
                                }
                                toast.success("Commit email copied");
                            }}
                            aria-label="Copy commit email"
                            className="p-2 text-muted-foreground hover:text-foreground transition-colors"
                        >
                            <Copy className="h-4 w-4" />
                        </button>
                    </div>
                )}
                <p className="text-xs text-muted-foreground mt-1.5">
                    Set it for all repositories with <code className="font-mono">git config --global user.email</code>
                </p>
            </div>
        </div>
    );
}

function PasskeyRow({ item: pk, index }: { item: PasskeyItem; index: number }) {
    const { trigger: deletePasskey, isMutating: deleting } = useSWRMutation(`/api/auth/passkey/${pk.id}`, deleteFetcher, {
        onSuccess: () => mutate(PASSKEYS_KEY),
    });

    return (
        <div className={`flex items-center gap-3 px-4 py-3 ${index > 0 ? "border-t border-border" : ""}`}>
            <Smartphone className="h-4 w-4 text-muted-foreground shrink-0" />
            <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{pk.name}</p>
                <p className="text-xs text-muted-foreground">Added {formatDistanceToNow(uuidv7ToDate(pk.id), { addSuffix: true })}</p>
            </div>
            <button
                onClick={() => deletePasskey()}
                disabled={deleting}
                className="text-muted-foreground hover:text-destructive transition-colors disabled:opacity-50"
            >
                {deleting ? <Spinner /> : <Trash2 className="h-4 w-4" />}
            </button>
        </div>
    );
}

function AuthenticationTab() {
    const [showCurrent, setShowCurrent] = useState(false);
    const [showNew, setShowNew] = useState(false);
    const [showConfirm, setShowConfirm] = useState(false);

    const { data: passkeys, isLoading: passkeysLoading } = useSWR<PasskeyItem[]>(PASSKEYS_KEY);

    const { trigger: startRegister, isMutating: registering } = useSWRMutation(
        "/api/auth/passkey/register/start",
        postEmptyFetcher<RegisterStartResponse>
    );

    const { trigger: finishRegister } = useSWRMutation(
        "/api/auth/passkey/register/finish",
        postJsonVoidFetcher<{ challenge_id: string; credential: object }>
    );

    async function handleAddPasskey() {
        try {
            const startResult = await startRegister();
            const { challenge_id, options } = startResult!;
            const credential = await startRegistration({ optionsJSON: options.publicKey });
            await finishRegister({ challenge_id, credential });
            await mutate(PASSKEYS_KEY);
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to register passkey");
        }
    }

    return (
        <div>
            <SectionHeader title="Authentication" />

            {/* Change password — WIP */}
            <div className="flex items-center gap-2 mb-4">
                <h3 className="text-sm font-semibold">Password</h3>
                <WipBadge />
            </div>
            <div className="space-y-4 mb-6 opacity-50 pointer-events-none select-none">
                <Field className="gap-1.5">
                    <FieldLabel htmlFor="settings-current-password">Current password</FieldLabel>
                    <InputGroup>
                        <InputGroupInput
                            id="settings-current-password"
                            type={showCurrent ? "text" : "password"}
                            placeholder="Current password"
                        />
                        <InputGroupAddon align="inline-end">
                            <InputGroupButton size="icon-xs" onClick={() => setShowCurrent((v) => !v)}>
                                {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </InputGroupButton>
                        </InputGroupAddon>
                    </InputGroup>
                </Field>
                <div className="grid grid-cols-2 gap-4">
                    <Field className="gap-1.5">
                        <FieldLabel htmlFor="settings-new-password">New password</FieldLabel>
                        <InputGroup>
                            <InputGroupInput id="settings-new-password" type={showNew ? "text" : "password"} placeholder="New password" />
                            <InputGroupAddon align="inline-end">
                                <InputGroupButton size="icon-xs" onClick={() => setShowNew((v) => !v)}>
                                    {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </InputGroupButton>
                            </InputGroupAddon>
                        </InputGroup>
                    </Field>
                    <Field className="gap-1.5">
                        <FieldLabel htmlFor="settings-confirm-new-password">Confirm new password</FieldLabel>
                        <InputGroup>
                            <InputGroupInput
                                id="settings-confirm-new-password"
                                type={showConfirm ? "text" : "password"}
                                placeholder="Confirm password"
                            />
                            <InputGroupAddon align="inline-end">
                                <InputGroupButton size="icon-xs" onClick={() => setShowConfirm((v) => !v)}>
                                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </InputGroupButton>
                            </InputGroupAddon>
                        </InputGroup>
                    </Field>
                </div>
            </div>
            <SaveButton>Update password</SaveButton>

            <Divider />

            {/* Passkeys */}
            <div className="flex items-center justify-between mb-4">
                <div>
                    <h3 className="text-sm font-semibold">Passkeys</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">Sign in without a password using biometrics or a hardware key.</p>
                </div>
                <Button variant="outline" size="sm" onClick={handleAddPasskey} disabled={registering}>
                    {registering ? <Spinner className="size-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    Add passkey
                </Button>
            </div>

            <div className="border border-border rounded-md overflow-hidden mb-0">
                {passkeysLoading &&
                    [0, 1].map((i) => (
                        <div key={i} className={`flex items-center gap-3 px-4 py-4 ${i > 0 ? "border-t border-border" : ""}`}>
                            <Skeleton className="h-4 w-4 rounded shrink-0" />
                            <div className="flex-1 min-w-0 space-y-1.5">
                                <Skeleton className="h-4 w-40 rounded" />
                                <Skeleton className="h-3 w-24 rounded" />
                            </div>
                            <Skeleton className="h-7 w-16 rounded shrink-0" />
                        </div>
                    ))}
                {!passkeysLoading &&
                    passkeys &&
                    passkeys.length > 0 &&
                    passkeys.map((pk, i) => <PasskeyRow key={pk.id} item={pk} index={i} />)}
                {!passkeysLoading && (!passkeys || passkeys.length === 0) && (
                    <div className="px-4 py-8 text-center text-sm text-muted-foreground">No passkeys configured.</div>
                )}
            </div>

            <Divider />

            {/* 2FA — WIP */}
            <div className="flex items-start gap-4">
                <div className="flex-1">
                    <div className="flex items-center gap-2 mb-0.5">
                        <h3 className="text-sm font-semibold">Two-factor authentication</h3>
                        <WipBadge />
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                        Add an extra layer of security to your account. When enabled you will be prompted for a one-time code in addition to
                        your password.
                    </p>
                </div>
                <Switch disabled className="mt-0.5" />
            </div>
        </div>
    );
}

function SessionsTab() {
    const { data: sessions, isLoading } = useSWR<SessionResponse[]>(SESSIONS_KEY);

    const { trigger: revokeSession, isMutating: revoking } = useSWRMutation(
        SESSIONS_KEY,
        (_url: string, { arg }: { arg: string }) => deleteFetcher(`/api/sessions/${arg}`),
        {
            onSuccess: () => mutate(SESSIONS_KEY),
            onError: (err: Error) => toast.error(err.message),
        }
    );

    const { trigger: revokeAll, isMutating: revokingAll } = useSWRMutation(SESSIONS_KEY, deleteFetcher, {
        onSuccess: () => mutate(SESSIONS_KEY),
        onError: (err: Error) => toast.error(err.message),
    });

    const hasOtherSessions = sessions ? sessions.some((s) => !s.isCurrent) : false;

    return (
        <div>
            <SectionHeader title="Sessions" description="Devices and clients currently signed in to your account." />

            <div className="border border-border rounded-md overflow-hidden mb-6">
                {isLoading &&
                    [0, 1].map((i) => (
                        <div key={i} className={`flex items-start gap-3 px-4 py-4 ${i > 0 ? "border-t border-border" : ""}`}>
                            <Skeleton className="h-4 w-4 rounded shrink-0 mt-0.5" />
                            <div className="flex-1 min-w-0 space-y-1.5">
                                <Skeleton className="h-4 w-36 rounded" />
                                <Skeleton className="h-3 w-56 rounded" />
                            </div>
                        </div>
                    ))}
                {!isLoading && sessions && sessions.length === 0 && (
                    <div className="px-4 py-8 text-center text-sm text-muted-foreground">No active sessions.</div>
                )}
                {!isLoading &&
                    sessions &&
                    sessions.map((session, i) => {
                        const device = parseDevice(session.userAgent);
                        const location = [session.city, session.country].filter(Boolean).join(", ") || "Unknown location";
                        const lastActive = formatDistanceToNow(new Date(session.updatedAt), { addSuffix: true });
                        const DeviceIcon = device.isMobile ? Smartphone : Monitor;

                        return (
                            <div
                                key={session.hash}
                                className={`flex items-start gap-3 px-4 py-4 ${i > 0 ? "border-t border-border" : ""} ${session.isCurrent ? "bg-secondary/40" : ""}`}
                            >
                                <DeviceIcon className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                                <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-0.5">
                                        <span className="text-sm font-medium">{device.label}</span>
                                        {session.isCurrent && <Tag>Current session</Tag>}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        {session.ipAddress} · {location} · Last active {lastActive}
                                    </p>
                                </div>
                                {!session.isCurrent && (
                                    <button
                                        onClick={() => revokeSession(session.hash)}
                                        disabled={revoking}
                                        className="text-muted-foreground hover:text-destructive transition-colors text-xs flex items-center gap-1 shrink-0 mt-0.5 disabled:opacity-50"
                                    >
                                        <LogOut className="h-3.5 w-3.5" />
                                        Revoke
                                    </button>
                                )}
                            </div>
                        );
                    })}
            </div>

            {hasOtherSessions && (
                <Button
                    variant="outline"
                    onClick={() => revokeAll()}
                    disabled={revokingAll}
                    className="border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                    {revokingAll ? <Spinner /> : <LogOut className="h-4 w-4" />}
                    Revoke all other sessions
                </Button>
            )}

            <Alert variant="info" className="mt-4">
                <Info />
                <AlertDescription className="block text-xs leading-relaxed">
                    Geolocation data provided by{" "}
                    <a href="https://www.maxmind.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">
                        MaxMind
                    </a>
                    .
                </AlertDescription>
            </Alert>
        </div>
    );
}

function KeysTab() {
    const { data: sshKeys, isLoading: sshLoading } = useSWR<SshKeyResponse[]>(SSH_KEYS_KEY);
    const [newSSHTitle, setNewSSHTitle] = useState("");
    const [newSSHKey, setNewSSHKey] = useState("");

    const { trigger: addSSHKey, isMutating: addingKey } = useSWRMutation(
        "/api/ssh-key",
        putJsonFetcher<{ title: string; key: string }, { id: string; fingerprint: string }>,
        {
            onSuccess: () => {
                setNewSSHTitle("");
                setNewSSHKey("");
                mutate(SSH_KEYS_KEY);
                toast.success("SSH key added");
            },
            onError: (err: Error) => toast.error(err.message),
        }
    );

    const { trigger: deleteSSHKey } = useSWRMutation(
        SSH_KEYS_KEY,
        (_url: string, { arg }: { arg: string }) => deleteFetcher(`/api/ssh-keys/${arg}`),
        {
            onSuccess: () => mutate(SSH_KEYS_KEY),
            onError: (err: Error) => toast.error(err.message),
        }
    );

    return (
        <div>
            {/* SSH Keys */}
            <SectionHeader title="SSH Keys" description="SSH keys are used to authenticate your Git operations over SSH." />

            <div className="border border-border rounded-md overflow-hidden mb-4">
                {sshLoading &&
                    [0, 1].map((i) => (
                        <div key={i} className={`flex items-start gap-3 px-4 py-4 ${i > 0 ? "border-t border-border" : ""}`}>
                            <Skeleton className="h-4 w-4 rounded shrink-0 mt-0.5" />
                            <div className="flex-1 min-w-0 space-y-1.5">
                                <Skeleton className="h-4 w-32 rounded" />
                                <Skeleton className="h-3 w-64 rounded font-mono" />
                                <Skeleton className="h-3 w-28 rounded" />
                            </div>
                            <Skeleton className="h-4 w-4 rounded shrink-0" />
                        </div>
                    ))}
                {!sshLoading && sshKeys && sshKeys.length === 0 && (
                    <div className="px-4 py-8 text-center text-sm text-muted-foreground">No SSH keys added yet.</div>
                )}
                {!sshLoading &&
                    sshKeys &&
                    sshKeys.map((key, i) => (
                        <div key={key.id} className={`flex items-start gap-3 px-4 py-4 ${i > 0 ? "border-t border-border" : ""}`}>
                            <Key className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
                            <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium mb-0.5">{key.title}</p>
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <p className="font-mono text-xs text-muted-foreground truncate mb-0.5 cursor-default">
                                            SHA256:{key.fingerprint}
                                        </p>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                        <span className="font-mono">
                                            {key.algorithm} {key.pubkey}
                                        </span>
                                    </TooltipContent>
                                </Tooltip>
                                <p className="text-xs text-muted-foreground">
                                    Added {formatDistanceToNow(uuidToDate(key.id), { addSuffix: true })}
                                    {key.expiresAt && ` · Expires ${new Date(key.expiresAt).toLocaleDateString()}`}
                                </p>
                            </div>
                            <button
                                onClick={() => deleteSSHKey(key.id)}
                                className="text-muted-foreground hover:text-destructive transition-colors"
                            >
                                <Trash2 className="h-4 w-4" />
                            </button>
                        </div>
                    ))}
            </div>

            {/* Add SSH key */}
            <div className="space-y-4 mb-0">
                <Field className="gap-1.5">
                    <FieldLabel htmlFor="settings-ssh-title">Title</FieldLabel>
                    <Input
                        id="settings-ssh-title"
                        value={newSSHTitle}
                        onChange={(e) => setNewSSHTitle(e.target.value)}
                        placeholder="e.g. Personal MacBook"
                    />
                </Field>
                <Field className="gap-1.5">
                    <FieldLabel htmlFor="settings-ssh-key">Key</FieldLabel>
                    <Popover>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                className="text-left text-xs text-muted-foreground hover:text-foreground transition-colors underline decoration-dashed underline-offset-2 mb-2 w-fit"
                            >
                                Supported algorithms
                            </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0 text-xs" align="start">
                            <table className="text-xs">
                                <thead>
                                    <tr className="border-b border-border">
                                        <th className="px-3 py-1.5 text-left font-medium opacity-60">Algorithm</th>
                                        <th className="px-3 py-1.5 text-right font-medium opacity-60">Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[
                                        { type: "ssh-mldsa44-ed25519", status: "recommended" },
                                        { type: "ssh-mldsa87-p384", status: "recommended" },
                                        { type: "ssh-ed25519", status: "discouraged", link: NSA_ADVISORY_URL },
                                        { type: "sk-ssh-ed25519@openssh.com", status: "discouraged", link: NSA_ADVISORY_URL },
                                        { type: "ecdsa-sha2-nistp256", status: "discouraged", link: NSA_ADVISORY_URL },
                                        { type: "ecdsa-sha2-nistp384", status: "accepted" },
                                        { type: "ecdsa-sha2-nistp521", status: "accepted" },
                                        { type: "sk-ecdsa-sha2-nistp256@openssh.com", status: "discouraged", link: NSA_ADVISORY_URL },
                                        { type: "ssh-rsa ≥ 3072 bits", status: "accepted" },
                                        { type: "ssh-rsa 2048–3071 bits", status: "discouraged" },
                                        { type: "ssh-rsa < 2048 bits", status: "rejected" },
                                        { type: "ssh-dss", status: "unsupported" },
                                    ].map(({ type, status, link }) => (
                                        <tr key={type}>
                                            <td className="font-mono px-3 py-1">{type}</td>
                                            <td className="px-3 py-1 text-right whitespace-nowrap">
                                                {status === "recommended" && <span className="text-blue-500 font-bold">recommended</span>}
                                                {status === "accepted" && <span className="text-muted-foreground">accepted</span>}
                                                {status === "discouraged" &&
                                                    (link ? (
                                                        <a
                                                            href={link}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                            className="text-warning underline underline-offset-2"
                                                        >
                                                            discouraged*
                                                        </a>
                                                    ) : (
                                                        <span className="text-warning">discouraged</span>
                                                    ))}
                                                {status === "rejected" && <span className="text-destructive">rejected</span>}
                                                {status === "unsupported" && <span className="text-destructive">unsupported</span>}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <p className="max-w-sm border-t border-border px-3 py-1.5 opacity-60">
                                * Discouraged as a precaution: the latest NSA guidance flags EdDSA and every elliptic curve below P-384, and
                                some cryptographers suspect 256-bit curves like Ed25519 and P-256 are weaker than assumed. Consider
                                switching to ssh-mldsa44-ed25519 (OpenSSH 10.6+).
                            </p>
                        </PopoverContent>
                    </Popover>
                    <Textarea
                        id="settings-ssh-key"
                        rows={4}
                        value={newSSHKey}
                        onChange={(e) => setNewSSHKey(e.target.value)}
                        placeholder="Paste your public key here — begins with ssh-mldsa44-ed25519, ecdsa-sha2-nistp384, etc."
                        className="font-mono text-xs"
                    />
                </Field>
                <Button
                    onClick={() => {
                        if (newSSHTitle && newSSHKey) {
                            addSSHKey({ title: newSSHTitle, key: newSSHKey });
                        }
                    }}
                    disabled={addingKey || !newSSHTitle || !newSSHKey}
                >
                    {addingKey ? <Spinner /> : <Plus className="h-4 w-4" />}
                    Add SSH key
                </Button>
            </div>

            <Divider />

            {/* GPG Keys — WIP */}
            <div className="flex items-center gap-2 mb-1">
                <h2 className="text-lg font-semibold">GPG Keys</h2>
                <WipBadge />
            </div>
            <p className="text-sm text-muted-foreground mb-4">GPG key support is coming soon.</p>
        </div>
    );
}

function RepositoriesTab() {
    return (
        <div>
            <div className="flex items-center gap-2 mb-1">
                <h2 className="text-lg font-semibold">Repository Settings</h2>
                <WipBadge />
            </div>
            <p className="text-sm text-muted-foreground">Repository default settings are coming soon.</p>
        </div>
    );
}

function APIKeysTab() {
    const { user: me, isLoading } = useAuth();

    if (isLoading || !me) {
        return (
            <div>
                <Skeleton className="h-5 w-28 rounded mb-2" />
                <Skeleton className="h-4 w-80 rounded mb-6" />
                <Skeleton className="h-48 rounded-md" />
            </div>
        );
    }

    return (
        <TokenManager
            owner={{ kind: "user", username: me.username }}
            title="API Keys"
            description="Personal access tokens authenticate API requests and Git operations over HTTP on your behalf."
        />
    );
}

function SecurityLogTab() {
    const { data: events, isLoading } = useSWR<EventResponse[] | null>("/api/users/me/audit-log", authFetcher);

    return (
        <div>
            <SectionHeader
                title="Security Log"
                description="Recent security events for your account, including logins, session changes, and key management."
            />

            {isLoading && (
                <div className="space-y-3">
                    {[0, 1, 2, 3, 4].map((i) => (
                        <Skeleton key={i} className="h-12 rounded-md" />
                    ))}
                </div>
            )}
            {!isLoading && (!events || events.length === 0) && (
                <div className="border border-border rounded-md px-4 py-8 text-center text-sm text-muted-foreground">
                    No security events recorded yet.
                </div>
            )}
            {!isLoading && events && events.length > 0 && (
                <div className="border border-border rounded-md divide-y divide-border">
                    {events.map((event) => (
                        <AuditLogEvent key={event.id} event={event} />
                    ))}
                </div>
            )}
        </div>
    );
}

const PREVIEW_LANGUAGES: Record<string, number> = {
    TSX: 54420,
    Rust: 31500,
    Markdown: 4960,
    MDX: 3900,
    SQL: 2000,
    TypeScript: 800,
    HCL: 600,
    "Plain Text": 380,
    JSON: 380,
    CSS: 380,
    TOML: 300,
    JavaScript: 200,
    YAML: 100,
    Dockerfile: 40,
    HTML: 30,
    SVG: 10,
};

const PREVIEW_LIGATURES = `fn is_online(user: &User) -> bool {
    user.status == Status::Active && user.idle <= 5
}

let has_more = page != last || count >= 10;
let label = match idle { 0 => "online", _ => "away" };`;

function SettingPreview({ children }: { children: React.ReactNode }) {
    return (
        <Collapsible className="mt-2">
            <CollapsibleTrigger className="group flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
                <ChevronDown className="h-3 w-3 transition-transform group-data-[state=open]:rotate-180" />
                Preview
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-3 rounded-md border border-border p-4">{children}</CollapsibleContent>
        </Collapsible>
    );
}

function AppearanceTab() {
    const [allLanguages, setAllLanguages] = useLocalStorage<boolean>("gitarena:all-languages", false);
    const [ligatures, setLigatures] = useLigatures();

    return (
        <div>
            <SectionHeader title="Appearance" description="Customize how GitArena looks and behaves for you." />

            <div className="space-y-6">
                <div>
                    <div className="flex items-center justify-between gap-4">
                        <div>
                            <p className="text-sm font-medium">All languages</p>
                            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                                Show all detected languages in repository language bars, including data and prose files. When off, only
                                programming and markup languages are shown, with everything else grouped into &quot;Other&quot;.
                            </p>
                        </div>
                        <Switch checked={allLanguages} onCheckedChange={setAllLanguages} />
                    </div>
                    <SettingPreview>
                        <LanguageBar languages={PREVIEW_LANGUAGES} allLanguages={allLanguages} />
                    </SettingPreview>
                </div>
                <div>
                    <div className="flex items-center justify-between gap-4">
                        <div>
                            <p className="text-sm font-medium">Font ligatures</p>
                            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                                Combine character sequences like != and -&gt; into single symbols in code.
                            </p>
                        </div>
                        <Switch checked={ligatures} onCheckedChange={setLigatures} />
                    </div>
                    <SettingPreview>
                        <SyntaxHighlighter
                            language="rust"
                            style={gitarenaTheme}
                            customStyle={{ margin: 0, padding: 0, fontSize: "0.875rem", overflowX: "auto" }}
                        >
                            {PREVIEW_LIGATURES}
                        </SyntaxHighlighter>
                    </SettingPreview>
                </div>
            </div>
        </div>
    );
}

// ── Page ───────────────────────────────────────────────────────────────────────

export default function SettingsPage() {
    const [activeTab, setActiveTab] = useState<Tab>("profile");
    const { user: me } = useAuth();

    const username = me?.username ?? "Settings";

    const tabContent: Record<Tab, React.ReactNode> = {
        profile: <ProfileTab />,
        appearance: <AppearanceTab />,
        emails: <EmailsTab />,
        authentication: <AuthenticationTab />,
        sessions: <SessionsTab />,
        keys: <KeysTab />,
        "security-log": <SecurityLogTab />,
        repositories: <RepositoriesTab />,
        "api-keys": <APIKeysTab />,
    };

    return (
        <div className="flex flex-col h-screen overflow-hidden bg-background text-foreground font-sans">
            <TopBar breadcrumb={[{ label: username, href: `/${username}` }, { label: "Settings" }]} hasNotifications />

            <div className="flex-1 flex overflow-hidden">
                {/* Left sidebar nav */}
                <aside className="w-60 border-r border-border shrink-0 overflow-y-auto">
                    <div className="p-3">
                        <h3 className="px-3 mb-2 mt-2 text-xs font-medium uppercase tracking-widest text-muted-foreground">Settings</h3>
                        <nav className="space-y-0.5">
                            {navItems.map((item) => (
                                <button
                                    key={item.id}
                                    onClick={() => setActiveTab(item.id)}
                                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-md transition-colors text-left ${
                                        activeTab === item.id
                                            ? "bg-accent text-foreground"
                                            : "text-muted-foreground hover:text-foreground hover:bg-accent/50"
                                    }`}
                                >
                                    <item.icon className="h-4 w-4 shrink-0" />
                                    {item.label}
                                </button>
                            ))}
                        </nav>
                    </div>
                </aside>

                {/* Main content */}
                <main className="flex-1 overflow-y-auto">
                    <div className="max-w-2xl mx-auto px-8 py-8">{tabContent[activeTab]}</div>
                </main>
            </div>
        </div>
    );
}

"use client";

import { useRef, type Ref } from "react";
import { flushSync } from "react-dom";
import useSWR, { mutate } from "swr";
import useSWRMutation from "swr/mutation";
import { formatDistanceToNow } from "date-fns";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { startRegistration } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { deleteFetcher, postEmptyFetcher, postJsonVoidFetcher } from "@/lib/fetchers";
import { formatDateWithRelative, uuidToDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { PASSKEYS_KEY, type PasskeyItem } from "@/components/settings/api";
import { WipBadge } from "@/components/wip-badge";
import { ConfirmRemove } from "@/components/settings/parts";
import { DetailFacts, DetailHeader, ListStatus, SplitFrame, SplitItem, useSplitSelection } from "@/components/settings/split-frame";

const PASSWORD = "password";
const TWO_FACTOR = "two-factor";

interface RegisterStartResponse {
    challenge_id: string;
    options: { publicKey: PublicKeyCredentialCreationOptionsJSON };
}

function PasskeyDetail({ passkey, onRemoved }: { passkey: PasskeyItem; onRemoved: () => void }) {
    const { trigger: deletePasskey } = useSWRMutation(`/api/auth/passkey/${passkey.id}`, deleteFetcher, {
        onError: (err: Error) => toast.error(err.message),
    });
    const added = uuidToDate(passkey.id);

    return (
        <>
            <DetailHeader
                title={passkey.name}
                badges={<Badge variant="secondary">Passkey</Badge>}
                actions={
                    <ConfirmRemove
                        title={`Remove passkey “${passkey.name}”?`}
                        description="You won't be able to sign in with it anymore. Your other sign-in methods keep working."
                        confirmLabel="Remove passkey"
                        triggerLabel={`Remove passkey ${passkey.name}`}
                        onConfirm={async () => {
                            await deletePasskey();
                            await mutate(PASSKEYS_KEY);
                            onRemoved();
                            toast.success(`Removed passkey ${passkey.name}`);
                        }}
                    />
                }
            />
            <DetailFacts facts={[["Added", formatDateWithRelative(added)]]} />
            <p className="mt-8 text-sm text-muted-foreground">
                Sign in with this passkey using biometrics or a hardware key instead of your password.
            </p>
        </>
    );
}

function ComingSoonDetail({ title, children }: { title: string; children: string }) {
    return (
        <>
            <DetailHeader title={title} badges={<WipBadge />} />
            <p className="mt-4 text-sm text-muted-foreground">{children}</p>
        </>
    );
}

function AddPasskeyButton({ ref }: { ref: Ref<HTMLButtonElement> }) {
    const { trigger: startRegister, isMutating: starting } = useSWRMutation(
        "/api/auth/passkey/register/start",
        postEmptyFetcher<RegisterStartResponse>
    );
    const { trigger: finishRegister, isMutating: finishing } = useSWRMutation(
        "/api/auth/passkey/register/finish",
        postJsonVoidFetcher<{ challenge_id: string; credential: object }>
    );

    async function addPasskey() {
        try {
            const { challenge_id, options } = await startRegister();
            const credential = await startRegistration({ optionsJSON: options.publicKey });
            await finishRegister({ challenge_id, credential });
            await mutate(PASSKEYS_KEY);
            toast.success("Passkey added. You can now sign in with it.");
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Couldn't add the passkey");
        }
    }

    return (
        <Button ref={ref} variant="outline" size="sm" aria-label="Add passkey" onClick={addPasskey} disabled={starting || finishing}>
            {starting || finishing ? <Spinner /> : <Plus />}
            Add
        </Button>
    );
}

export function SignInSection() {
    const { data: passkeys, isLoading, error } = useSWR<PasskeyItem[]>(PASSKEYS_KEY);
    const { selectedId, detailOpen, select, back } = useSplitSelection();
    const addButtonRef = useRef<HTMLButtonElement>(null);
    const selectedPasskey = passkeys?.find((passkey) => passkey.id === selectedId);
    const current = selectedPasskey?.id ?? (selectedId === TWO_FACTOR ? TWO_FACTOR : PASSWORD);

    return (
        <SplitFrame
            slug="sign-in"
            action={<AddPasskeyButton ref={addButtonRef} />}
            list={
                <>
                    <SplitItem selected={current === PASSWORD} onSelect={() => select(PASSWORD)}>
                        <span className="block text-sm font-medium">Password</span>
                        <span className="block text-xs text-muted-foreground">Changing it is coming soon</span>
                    </SplitItem>
                    <p className="px-4 pb-1 pt-4 text-xs font-medium uppercase tracking-widest text-muted-foreground sm:px-6">Passkeys</p>
                    <ListStatus isLoading={isLoading} error={error} what="your passkeys" onRetry={() => mutate(PASSKEYS_KEY)} rows={1} />
                    {!isLoading && !error && passkeys?.length === 0 && (
                        <p className="px-4 py-2 text-sm text-muted-foreground sm:px-6">No passkeys yet.</p>
                    )}
                    {passkeys?.map((passkey) => (
                        <SplitItem key={passkey.id} selected={passkey.id === current} onSelect={() => select(passkey.id)}>
                            <span className="block truncate text-sm font-medium">{passkey.name}</span>
                            <span className="block text-xs text-muted-foreground">
                                Added {formatDistanceToNow(uuidToDate(passkey.id), { addSuffix: true })}
                            </span>
                        </SplitItem>
                    ))}
                    <div className="mt-3 border-t border-border pt-3">
                        <SplitItem selected={current === TWO_FACTOR} onSelect={() => select(TWO_FACTOR)}>
                            <span className="block text-sm font-medium">Two-factor authentication</span>
                            <span className="block text-xs text-muted-foreground">Coming soon</span>
                        </SplitItem>
                    </div>
                </>
            }
            detailOpen={detailOpen}
            onBack={back}
            detail={
                selectedPasskey ? (
                    <PasskeyDetail
                        passkey={selectedPasskey}
                        onRemoved={() => {
                            flushSync(back);
                            addButtonRef.current?.focus();
                        }}
                    />
                ) : current === TWO_FACTOR ? (
                    <ComingSoonDetail title="Two-factor authentication">Two-factor authentication is coming soon.</ComingSoonDetail>
                ) : (
                    <ComingSoonDetail title="Password">
                        Changing your password from settings is coming soon. Git over HTTPS also signs in with this password.
                    </ComingSoonDetail>
                )
            }
        />
    );
}

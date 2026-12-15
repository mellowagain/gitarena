export const EMAILS_KEY = "/api/emails";
export const SSH_KEYS_KEY = "/api/ssh-keys";
export const PASSKEYS_KEY = "/api/auth/passkey";
export const SESSIONS_KEY = "/api/sessions";
export const SECURITY_LOG_KEY = "/api/users/me/audit-log";

export interface EmailResponse {
    id: string;
    email: string;
    primary: boolean;
    commit: boolean;
    notification: boolean;
    public: boolean;
    verifiedAt: string | null;
}

export interface SessionResponse {
    hash: string;
    ipAddress: string;
    userAgent: string;
    city: string | null;
    country: string | null;
    isCurrent: boolean;
    updatedAt: string;
}

export interface SshKeyResponse {
    id: string;
    title: string;
    fingerprint: string;
    algorithm: string;
    pubkey: string;
    expiresAt: string | null;
}

export interface ProfileResponse {
    repos: { id: string; name: string }[];
}

export interface PasskeyItem {
    id: string;
    name: string;
}

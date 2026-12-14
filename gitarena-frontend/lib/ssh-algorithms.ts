export type SshAlgorithmStatus = "recommended" | "accepted" | "discouraged" | "rejected" | "unsupported";

export const NSA_ADVISORY_URL = "https://words.filippo.io/nsa-advisory/";

export const sshAlgorithms: { type: string; status: SshAlgorithmStatus; advisory?: boolean }[] = [
    { type: "ssh-mldsa44-ed25519", status: "recommended" },
    { type: "ssh-mldsa87-p384", status: "recommended" },
    { type: "ssh-ed25519", status: "discouraged", advisory: true },
    { type: "sk-ssh-ed25519@openssh.com", status: "discouraged", advisory: true },
    { type: "ecdsa-sha2-nistp256", status: "discouraged", advisory: true },
    { type: "ecdsa-sha2-nistp384", status: "accepted" },
    { type: "ecdsa-sha2-nistp521", status: "accepted" },
    { type: "sk-ecdsa-sha2-nistp256@openssh.com", status: "discouraged", advisory: true },
    { type: "ssh-rsa ≥ 3072 bits", status: "accepted" },
    { type: "ssh-rsa 2048–3071 bits", status: "discouraged" },
    { type: "ssh-rsa < 2048 bits", status: "rejected" },
    { type: "ssh-dss", status: "unsupported" },
];

export function isDiscouragedAlgorithm(algorithm: string): boolean {
    return sshAlgorithms.some((entry) => entry.type === algorithm && entry.status === "discouraged");
}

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

function rsaModulusBits(keyData: string): number | null {
    try {
        const bytes = Uint8Array.from(atob(keyData), (char) => char.charCodeAt(0));
        const view = new DataView(bytes.buffer);
        let offset = 0;
        const nextField = () => {
            const start = offset + 4;
            offset = start + view.getUint32(offset);
            return bytes.subarray(start, offset);
        };

        nextField();
        nextField();
        const modulus = nextField();
        const first = modulus.findIndex((byte) => byte !== 0);

        return first === -1 ? 0 : (modulus.length - first) * 8 - (Math.clz32(modulus[first]) - 24);
    } catch {
        return null;
    }
}

export function isDiscouragedKey(algorithm: string, keyData: string): boolean {
    if (algorithm === "ssh-rsa") {
        const bits = rsaModulusBits(keyData);
        return bits !== null && bits >= 2048 && bits < 3072;
    }

    return sshAlgorithms.some((entry) => entry.type === algorithm && entry.status === "discouraged");
}

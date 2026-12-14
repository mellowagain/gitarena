export type SettingsGroup = "Identity" | "Access" | "Activity" | "Preferences";

export interface SettingsSection {
    slug: string;
    title: string;
    group: SettingsGroup | null;
    wide?: boolean;
    parent?: string;
}

export const settingsGroups: SettingsGroup[] = ["Identity", "Access", "Activity", "Preferences"];

export const settingsSections = [
    {
        slug: "profile",
        title: "Profile",
        group: "Identity",
        wide: true,
    },
    {
        slug: "emails",
        title: "Emails",
        group: "Identity",
        wide: true,
    },
    {
        slug: "ssh-keys",
        title: "SSH keys",
        group: "Access",
        wide: true,
    },
    {
        slug: "tokens",
        title: "Access tokens",
        group: "Access",
        wide: true,
    },
    {
        slug: "sign-in",
        title: "Password and passkeys",
        group: "Access",
        wide: true,
    },
    {
        slug: "sessions",
        title: "Sessions",
        group: "Activity",
        wide: true,
    },
    {
        slug: "security-log",
        title: "Security log",
        group: "Activity",
        wide: true,
    },
    {
        slug: "appearance",
        title: "Appearance",
        group: "Preferences",
        wide: true,
    },
    {
        slug: "delete-account",
        title: "Delete account",
        group: null,
        wide: true,
        parent: "profile",
    },
] as const satisfies readonly SettingsSection[];

export type SettingsSlug = (typeof settingsSections)[number]["slug"];

export function findSettingsSection(slug: string): SettingsSection | undefined {
    return (settingsSections as readonly SettingsSection[]).find((section) => section.slug === slug);
}

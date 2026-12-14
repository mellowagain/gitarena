export type SettingsGroup = "Identity" | "Access" | "Activity" | "Preferences";

export interface SettingsSection {
    slug: string;
    title: string;
    group: SettingsGroup | null;
    parent?: string;
}

export const settingsGroups: SettingsGroup[] = ["Identity", "Access", "Activity", "Preferences"];

export const settingsSections = [
    { slug: "profile", title: "Profile", group: "Identity" },
    { slug: "emails", title: "Emails", group: "Identity" },
    { slug: "ssh-keys", title: "SSH keys", group: "Access" },
    { slug: "tokens", title: "Access tokens", group: "Access" },
    { slug: "sign-in", title: "Password and passkeys", group: "Access" },
    { slug: "sessions", title: "Sessions", group: "Activity" },
    { slug: "security-log", title: "Security log", group: "Activity" },
    { slug: "appearance", title: "Appearance", group: "Preferences" },
    { slug: "delete-account", title: "Delete account", group: null, parent: "profile" },
] as const satisfies readonly SettingsSection[];

export type SettingsSlug = (typeof settingsSections)[number]["slug"];

export function findSettingsSection(slug: string): SettingsSection | undefined {
    return (settingsSections as readonly SettingsSection[]).find((section) => section.slug === slug);
}

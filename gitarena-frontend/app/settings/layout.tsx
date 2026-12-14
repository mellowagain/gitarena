"use client";

import { Activity, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { TopBar } from "@/components/top-bar";
import { useAuth } from "@/hooks/use-auth";
import { findSettingsSection } from "@/lib/settings-sections";
import { cn } from "@/lib/utils";
import { SettingsOverview } from "@/components/settings/overview";
import { ProfileSection } from "@/components/settings/profile-section";
import { EmailsSection } from "@/components/settings/emails-section";
import { SshKeysSection } from "@/components/settings/ssh-keys-section";
import { TokensSection } from "@/components/settings/tokens-section";
import { SignInSection } from "@/components/settings/sign-in-section";
import { SessionsSection } from "@/components/settings/sessions-section";
import { SecurityLogSection } from "@/components/settings/security-log-section";
import { AppearanceSection } from "@/components/settings/appearance-section";
import { DeleteAccountSection } from "@/components/settings/delete-account-section";

const sectionComponents: Record<string, () => ReactNode> = {
    "": () => <SettingsOverview />,
    profile: () => <ProfileSection />,
    emails: () => <EmailsSection />,
    "ssh-keys": () => <SshKeysSection />,
    tokens: () => <TokensSection />,
    "sign-in": () => <SignInSection />,
    sessions: () => <SessionsSection />,
    "security-log": () => <SecurityLogSection />,
    appearance: () => <AppearanceSection />,
    "delete-account": () => <DeleteAccountSection />,
};

export default function SettingsLayout({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    const { user: me } = useAuth();
    const slug = pathname.split("/")[2] ?? "";
    const section = findSettingsSection(slug);
    const parent = section?.parent ? findSettingsSection(section.parent) : undefined;

    const [visited, setVisited] = useState<string[]>([slug]);
    if (!visited.includes(slug)) {
        setVisited([...visited, slug]);
    }

    const breadcrumb = [
        ...(me ? [{ label: me.username, href: `/${me.username}` }] : []),
        section ? { label: "Settings", href: "/settings" } : { label: "Settings" },
        ...(parent ? [{ label: parent.title, href: `/settings/${parent.slug}` }] : []),
        ...(section ? [{ label: section.title }] : []),
    ];

    return (
        <div className="flex min-h-screen flex-col bg-background text-foreground font-sans">
            <TopBar breadcrumb={breadcrumb} />

            <main className="flex-1">
                {visited
                    .filter((entry) => Object.hasOwn(sectionComponents, entry))
                    .map((entry) => (
                        <Activity key={entry} mode={entry === slug ? "visible" : "hidden"}>
                            <div className={cn(!findSettingsSection(entry)?.wide && "mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10")}>
                                {sectionComponents[entry]()}
                            </div>
                        </Activity>
                    ))}
                {children}
            </main>
        </div>
    );
}

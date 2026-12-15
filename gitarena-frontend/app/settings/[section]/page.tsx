import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findSettingsSection, settingsSections } from "@/lib/settings-sections";

interface SettingsSectionPageProps {
    params: Promise<{ section: string }>;
}

export function generateStaticParams() {
    return settingsSections.map((section) => ({ section: section.slug }));
}

export async function generateMetadata({ params }: SettingsSectionPageProps): Promise<Metadata> {
    const { section } = await params;

    return {
        title: `${findSettingsSection(section)?.title ?? "Settings"} · Settings · GitArena`,
    };
}

export default async function SettingsSectionPage({ params }: SettingsSectionPageProps) {
    const { section } = await params;

    if (!findSettingsSection(section)) {
        notFound();
    }

    return null;
}

"use client";

import { PrismLight as SyntaxHighlighter } from "react-syntax-highlighter";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { useLigatures } from "@/hooks/use-ligatures";
import { LanguageBar } from "@/components/language-bar";
import { gitarenaTheme } from "@/components/code-block";
import { Switch } from "@/components/ui/switch";
import { DetailHeader, SplitFrame, SplitItem, useSplitSelection } from "@/components/settings/split-frame";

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

const ALL_LANGUAGES = "all-languages";
const LIGATURES = "ligatures";

export function AppearanceSection() {
    const [allLanguages, setAllLanguages] = useLocalStorage<boolean>("gitarena:all-languages", false);
    const [ligatures, setLigatures] = useLigatures();
    const { selectedId, detailOpen, select, back } = useSplitSelection();
    const current = selectedId ?? ALL_LANGUAGES;

    const preferences = [
        {
            id: ALL_LANGUAGES,
            title: "All languages",
            description:
                "Show all detected languages in repository language bars, including data and prose files. When off, only programming and markup languages are shown, with everything else grouped into “Other”.",
            checked: allLanguages,
            onCheckedChange: setAllLanguages,
            preview: <LanguageBar languages={PREVIEW_LANGUAGES} allLanguages={allLanguages} />,
        },
        {
            id: LIGATURES,
            title: "Font ligatures",
            description: "Combine character sequences like != and -> into single symbols in code.",
            checked: ligatures,
            onCheckedChange: setLigatures,
            preview: (
                <SyntaxHighlighter
                    language="rust"
                    style={gitarenaTheme}
                    customStyle={{ margin: 0, padding: 0, background: "transparent", fontSize: "0.875rem", overflowX: "auto" }}
                >
                    {PREVIEW_LIGATURES}
                </SyntaxHighlighter>
            ),
        },
    ];
    const selected = preferences.find((preference) => preference.id === current) ?? preferences[0];

    return (
        <SplitFrame
            slug="appearance"
            list={preferences.map((preference) => (
                <SplitItem key={preference.id} selected={preference.id === selected.id} onSelect={() => select(preference.id)}>
                    <span className="block text-sm font-medium">{preference.title}</span>
                    <span className="block text-xs text-muted-foreground">{preference.checked ? "On" : "Off"}</span>
                </SplitItem>
            ))}
            detailOpen={detailOpen}
            onBack={back}
            detail={
                <>
                    <DetailHeader
                        title={<span id={`appearance-${selected.id}-label`}>{selected.title}</span>}
                        actions={
                            <Switch
                                checked={selected.checked}
                                onCheckedChange={selected.onCheckedChange}
                                aria-labelledby={`appearance-${selected.id}-label`}
                                aria-describedby={`appearance-${selected.id}-description`}
                            />
                        }
                    />
                    <p id={`appearance-${selected.id}-description`} className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {selected.description}
                    </p>
                    <p className="mt-8 text-xs font-medium uppercase tracking-widest text-muted-foreground">Preview</p>
                    <div className="mt-3 rounded-md border border-border bg-card p-4" aria-hidden>
                        {selected.preview}
                    </div>
                </>
            }
        />
    );
}

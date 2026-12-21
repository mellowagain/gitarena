"use client";

import { bundledThemesInfo } from "shiki/themes";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { useLigatures } from "@/hooks/use-ligatures";
import { SYNTAX_THEMES, useSyntaxTheme, type SyntaxTheme } from "@/hooks/use-syntax-theme";
import { LanguageBar } from "@/components/language-bar";
import { CodeSnippet } from "@/components/code-block";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { DetailHeader, SplitFrame, SplitItem, useSplitSelection } from "@/components/settings/split-frame";
import { cn } from "@/lib/utils";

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

const PREVIEW_THEME = `fn main() {
    let name = "GitArena";
    if stars > 100 {
        println!("{name}");
    }
}`;

const THEME_NAMES = new Map(bundledThemesInfo.map((theme) => [theme.id, theme.displayName]));

const THEME_USED_BY: Partial<Record<SyntaxTheme, string>> = {
	"dark-plus": "VS Code",
	monokai: "Sublime Text",
};

const ALL_LANGUAGES = "all-languages";
const LIGATURES = "ligatures";
const SYNTAX_THEME = "syntax-theme";

function themeName(theme: SyntaxTheme) {
	return theme === "gitarena" ? "GitArena" : THEME_NAMES.get(theme);
}

function PreferenceSwitch({ id, checked, onCheckedChange }: { id: string; checked: boolean; onCheckedChange: (checked: boolean) => void }) {
	return (
		<Switch
			checked={checked}
			onCheckedChange={onCheckedChange}
			aria-labelledby={`appearance-${id}-label`}
			aria-describedby={`appearance-${id}-description`}
		/>
	);
}

function ThemePicker({ value, onChange }: { value: SyntaxTheme; onChange: (theme: SyntaxTheme) => void }) {
	return (
		<RadioGroup
			value={value}
			onValueChange={(theme) => onChange(theme as SyntaxTheme)}
			aria-labelledby={`appearance-${SYNTAX_THEME}-label`}
			className="mt-6 sm:grid-cols-2 lg:grid-cols-3"
		>
			{SYNTAX_THEMES.map((theme) => (
				<label
					key={theme}
					className={cn(
						"flex cursor-pointer select-none flex-col overflow-hidden rounded-lg border transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
						value === theme ? "border-foreground bg-accent/30" : "border-border hover:bg-accent/20"
					)}
				>
					<RadioGroupItem value={theme} className="sr-only" />
					<div aria-hidden className="border-b border-border px-5 py-5">
						<CodeSnippet
							code={PREVIEW_THEME}
							language="rust"
							theme={theme}
							style={{ fontSize: "0.65rem", overflow: "hidden" }}
						/>
					</div>
					<div className="flex items-center justify-between gap-2 px-4 py-3">
						<span className={cn("text-sm font-medium", value === theme ? "text-foreground" : "text-muted-foreground")}>
							{themeName(theme)}
						</span>
						{THEME_USED_BY[theme] && <span className="text-xs text-muted-foreground">{THEME_USED_BY[theme]}</span>}
					</div>
				</label>
			))}
		</RadioGroup>
	);
}

export function AppearanceSection() {
	const [allLanguages, setAllLanguages] = useLocalStorage<boolean>("gitarena:all-languages", false);
	const [ligatures, setLigatures] = useLigatures();
	const [syntaxTheme, setSyntaxTheme] = useSyntaxTheme();
	const { selectedId, detailOpen, select, back } = useSplitSelection();
	const current = selectedId ?? ALL_LANGUAGES;
	const codePreview = (
		<CodeSnippet
			code={PREVIEW_LIGATURES}
			language="rust"
			style={{ margin: 0, padding: 0, background: "transparent", fontSize: "0.875rem", overflowX: "auto" }}
		/>
	);

	const preferences = [
		{
			id: ALL_LANGUAGES,
			title: "All languages",
			description:
				"Show all detected languages in repository language bars, including data and prose files. When off, only programming and markup languages are shown, with everything else grouped into “Other”.",
			status: allLanguages ? "On" : "Off",
			control: <PreferenceSwitch id={ALL_LANGUAGES} checked={allLanguages} onCheckedChange={setAllLanguages} />,
			preview: <LanguageBar languages={PREVIEW_LANGUAGES} allLanguages={allLanguages} />,
		},
		{
			id: LIGATURES,
			title: "Font ligatures",
			description: "Combine character sequences like != and -> into single symbols in code.",
			status: ligatures ? "On" : "Off",
			control: <PreferenceSwitch id={LIGATURES} checked={ligatures} onCheckedChange={setLigatures} />,
			preview: codePreview,
		},
		{
			id: SYNTAX_THEME,
			title: "Syntax theme",
			description: "Colors used to highlight code in files, blame, diffs, search results and Markdown.",
			status: themeName(syntaxTheme),
			options: <ThemePicker value={syntaxTheme} onChange={setSyntaxTheme} />,
			preview: codePreview,
		},
	];
	const selected = preferences.find((preference) => preference.id === current) ?? preferences[0];

	return (
		<SplitFrame
			slug="appearance"
			list={preferences.map((preference) => (
				<SplitItem key={preference.id} selected={preference.id === selected.id} onSelect={() => select(preference.id)}>
					<span className="block text-sm font-medium">{preference.title}</span>
					<span className="block text-xs text-muted-foreground">{preference.status}</span>
				</SplitItem>
			))}
			detailOpen={detailOpen}
			onBack={back}
			detail={
				<>
					<DetailHeader title={<span id={`appearance-${selected.id}-label`}>{selected.title}</span>} actions={selected.control} />
					<p id={`appearance-${selected.id}-description`} className="mt-2 text-sm leading-relaxed text-muted-foreground">
						{selected.description}
					</p>
					{selected.options}
					<p className="mt-8 text-xs font-medium uppercase tracking-widest text-muted-foreground">Preview</p>
					<div className="mt-3 rounded-md border border-border bg-card p-4" aria-hidden>
						{selected.preview}
					</div>
				</>
			}
		/>
	);
}

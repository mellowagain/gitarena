"use client";

import { useLocalStorage } from "@/hooks/use-local-storage";

export const SYNTAX_THEMES = [
	"gitarena",
	"aurora-x",
	"ayu-dark",
	"catppuccin-mocha",
	"dark-plus",
	"monokai",
	"nord",
	"solarized-dark",
	"vitesse-black",
] as const;

export type SyntaxTheme = (typeof SYNTAX_THEMES)[number];

export function useSyntaxTheme(): [SyntaxTheme, (theme: SyntaxTheme) => void] {
	const [theme, setTheme] = useLocalStorage<SyntaxTheme>("gitarena:syntax-theme", "gitarena");
	return [SYNTAX_THEMES.includes(theme) ? theme : "gitarena", setTheme];
}

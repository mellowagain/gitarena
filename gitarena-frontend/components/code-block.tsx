"use client";

import React, { useState, useEffect, useMemo, useSyncExternalStore } from "react";
import { useShikiHighlighter } from "react-shiki";
import { bundledLanguages } from "shiki/langs";
import { createCssVariablesTheme, getTokenStyleObject, type ThemedToken } from "shiki/core";
import * as linguistLanguages from "linguist-languages";
import type { Language } from "linguist-languages";
import { Skeleton } from "@/components/ui/skeleton";
import { useSyntaxTheme, type SyntaxTheme } from "@/hooks/use-syntax-theme";

const shikiTheme = createCssVariablesTheme();

export function useHighlightedLines(code: string, language: string, theme?: SyntaxTheme): ThemedToken[][] {
	const [storedTheme] = useSyntaxTheme();
	const selectedTheme = theme ?? storedTheme;
	const highlighted = useShikiHighlighter(code, language, selectedTheme === "gitarena" ? shikiTheme : selectedTheme, {
		outputFormat: "tokens",
		engine: "oniguruma",
	});
	return useMemo(() => {
		const lines = code.split(/\r?\n/);
		const tokens = highlighted?.tokens;
		// react-shiki keeps returning the previous result until the new code is highlighted
		const isCurrent =
			tokens?.length === lines.length && tokens.every((line, i) => line.map((token) => token.content).join("") === lines[i]);
		return isCurrent ? tokens : lines.map((content) => [{ content, offset: 0 }]);
	}, [code, highlighted]);
}

export function tokenStyle(token: ThemedToken): React.CSSProperties {
	const {
		color,
		"background-color": backgroundColor,
		"font-style": fontStyle,
		"font-weight": fontWeight,
		"text-decoration": textDecoration,
	} = getTokenStyleObject(token);
	return { color, backgroundColor, fontStyle, fontWeight, textDecoration };
}

export function renderTokens(line: ThemedToken[]): React.ReactNode {
	return line.map((token, i) => (
		<span key={i} style={tokenStyle(token)}>
			{token.content}
		</span>
	));
}

export function CodeSnippet({
	code,
	language,
	theme,
	style,
}: {
	code: string;
	language: string;
	theme?: SyntaxTheme;
	style?: React.CSSProperties;
}) {
	const lines = useHighlightedLines(code, language, theme);
	return (
		<pre style={style} className="text-foreground">
			<code>
				{lines.map((line, i) => (
					<React.Fragment key={i}>
						{i > 0 && "\n"}
						{renderTokens(line)}
					</React.Fragment>
				))}
			</code>
		</pre>
	);
}

const SHIKI_NAME_OVERRIDES: Record<string, string> = {
	"objective-c++": "objective-cpp",
	"java properties": "properties",
	soong: "json",
	xmake: "lua",
};

function shikiLanguage(lang: Language): string {
	const name = lang.name.toLowerCase();
	const scopeLanguage = lang.tmScope.split(".")[1];
	const candidates = [SHIKI_NAME_OVERRIDES[name], name, name.replaceAll(" ", "-"), ...(lang.aliases ?? []), scopeLanguage];
	return candidates.find((candidate) => candidate !== undefined && candidate in bundledLanguages) ?? name;
}

const TYPE_ORDER: Record<string, number> = { programming: 0, markup: 1, data: 2, prose: 3 };

function buildExtMap(): Map<string, string> {
	const byExt = new Map<string, Language[]>();

	for (const lang of Object.values(linguistLanguages) as Language[]) {
		for (const ext of lang.extensions ?? []) {
			const e = ext.slice(1).toLowerCase();
			const bucket = byExt.get(e);
			if (bucket) {
				bucket.push(lang);
			} else {
				byExt.set(e, [lang]);
			}
		}
	}

	const map = new Map<string, string>();

	for (const [ext, candidates] of byExt) {
		candidates.sort((a, b) => {
			const aAlias = (a.aliases ?? []).includes(ext) ? 0 : 1;
			const bAlias = (b.aliases ?? []).includes(ext) ? 0 : 1;
			if (aAlias !== bAlias) {
				return aAlias - bAlias;
			}

			const aPrimary = a.extensions?.[0]?.slice(1).toLowerCase() === ext ? 0 : 1;
			const bPrimary = b.extensions?.[0]?.slice(1).toLowerCase() === ext ? 0 : 1;
			if (aPrimary !== bPrimary) {
				return aPrimary - bPrimary;
			}

			return (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9);
		});

		map.set(ext, shikiLanguage(candidates[0]));
	}

	return map;
}

function buildFilenameMap(): Map<string, string> {
	const byFilename = new Map<string, Language[]>();

	for (const lang of Object.values(linguistLanguages) as Language[]) {
		for (const fn of lang.filenames ?? []) {
			const bucket = byFilename.get(fn);
			if (bucket) {
				bucket.push(lang);
			} else {
				byFilename.set(fn, [lang]);
			}
		}
	}

	const map = new Map<string, string>();

	for (const [fn, candidates] of byFilename) {
		candidates.sort((a, b) => {
			const aAlias = (a.aliases ?? []).map((s) => s.toLowerCase()).includes(fn.toLowerCase()) ? 0 : 1;
			const bAlias = (b.aliases ?? []).map((s) => s.toLowerCase()).includes(fn.toLowerCase()) ? 0 : 1;
			if (aAlias !== bAlias) {
				return aAlias - bAlias;
			}

			const aPrimary = a.filenames?.[0] === fn ? 0 : 1;
			const bPrimary = b.filenames?.[0] === fn ? 0 : 1;
			if (aPrimary !== bPrimary) {
				return aPrimary - bPrimary;
			}

			return (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9);
		});

		map.set(fn, shikiLanguage(candidates[0]));
	}

	return map;
}

const EXT_TO_LANGUAGE = buildExtMap();

const FILENAME_TO_LANGUAGE = buildFilenameMap();

export function detectLanguage(filename: string): string {
	const basename = filename.split("/").pop() ?? filename;
	const ext = basename.split(".").pop()?.toLowerCase() ?? "";
	return FILENAME_TO_LANGUAGE.get(basename) ?? EXT_TO_LANGUAGE.get(ext) ?? ext;
}

function parseLineHash(hash: string): { start: number; end: number } | null {
	const m = hash.match(/^#L(\d+)(?:-L(\d+))?$/);
	if (!m) return null;
	const start = Number.parseInt(m[1], 10);
	const end = m[2] ? Number.parseInt(m[2], 10) : start;
	return { start, end };
}

const LINE_HASH_EVENT = "urlhashchange";

function subscribeHash(cb: () => void) {
	window.addEventListener("popstate", cb);
	window.addEventListener(LINE_HASH_EVENT, cb);
	return () => {
		window.removeEventListener("popstate", cb);
		window.removeEventListener(LINE_HASH_EVENT, cb);
	};
}

export function CodeBlockContent({ content, filename, wrapLines = false }: { content: string; filename: string; wrapLines?: boolean }) {
	const basename = filename.split("/").pop() ?? filename;
	const ext = basename.split(".").pop()?.toLowerCase() ?? "";
	const language = FILENAME_TO_LANGUAGE.get(basename) ?? EXT_TO_LANGUAGE.get(ext) ?? ext;
	const lines = useHighlightedLines(content, language);

	const hash = useSyncExternalStore(
		subscribeHash,
		() => window.location.hash,
		() => ""
	);
	const highlightRange = parseLineHash(hash);
	const [anchorLine, setAnchorLine] = useState<number | null>(null);
	const skipScrollRef = React.useRef(false);

	useEffect(() => {
		if (highlightRange && !skipScrollRef.current) {
			document.getElementById(`L${highlightRange.start}`)?.scrollIntoView({ block: "center" });
		}
		skipScrollRef.current = false;
	}, [hash]); // eslint-disable-line react-hooks/exhaustive-deps

	function handleLineClick(e: React.MouseEvent, lineNum: number) {
		const effectiveAnchor = anchorLine ?? highlightRange?.start ?? null;
		skipScrollRef.current = true;
		if (e.shiftKey && effectiveAnchor !== null) {
			const start = Math.min(effectiveAnchor, lineNum);
			const end = Math.max(effectiveAnchor, lineNum);
			const h = start === end ? `L${start}` : `L${start}-L${end}`;
			history.pushState(null, "", `#${h}`);
		} else {
			setAnchorLine(lineNum);
			history.pushState(null, "", `#L${lineNum}`);
		}
		window.dispatchEvent(new Event(LINE_HASH_EVENT));
	}

	return (
		<div className={`font-mono text-sm leading-relaxed pr-6 text-foreground ${wrapLines ? "" : "min-w-max"}`}>
			{lines.map((line, i) => {
				const lineNum = i + 1;
				const isHighlighted = highlightRange !== null && lineNum >= highlightRange.start && lineNum <= highlightRange.end;
				return (
					<div
						key={i}
						id={`L${lineNum}`}
						className={`flex group py-0.5 ${isHighlighted ? "bg-yellow-500/10 hover:bg-yellow-500/15" : "hover:bg-accent/30"}`}
					>
						<button
							type="button"
							onClick={(e) => handleLineClick(e, lineNum)}
							className={`w-14 shrink-0 text-right pr-4 select-none sticky left-0 cursor-pointer hover:text-primary ${isHighlighted ? "bg-yellow-500/20 text-yellow-600/60 group-hover:text-yellow-600/80" : "bg-background text-muted-foreground/40 group-hover:text-muted-foreground/60"}`}
						>
							{lineNum}
						</button>
						<span className={`pl-2 ${wrapLines ? "whitespace-pre-wrap break-all" : "whitespace-pre"}`}>
							{renderTokens(line)}
						</span>
					</div>
				);
			})}
		</div>
	);
}

export function CodeBlockSkeleton() {
	return (
		<div className="font-mono text-sm leading-relaxed pr-6">
			{[52, 38, 65, 44, 71, 30, 58, 42, 67, 35, 60, 48, 73, 40, 55].map((w, i) => (
				<div key={i} className="flex items-center min-h-[1.625em] py-0.5">
					<div className="w-14 shrink-0 flex justify-end pr-4">
						<Skeleton className="h-[1em] w-5 rounded" />
					</div>
					<Skeleton className="h-[1em] rounded" style={{ width: `${w}%` }} />
				</div>
			))}
		</div>
	);
}

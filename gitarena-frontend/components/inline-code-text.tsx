import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface InlineCodeProps {
	children: ReactNode;
	className?: string;
}

export function InlineCode({ children, className }: InlineCodeProps) {
	return <code className={cn("font-mono text-[0.85em] bg-secondary px-1 py-0.5 rounded", className)}>{children}</code>;
}

interface InlineCodeTextProps {
	text: string;
}

export function InlineCodeText({ text }: InlineCodeTextProps) {
	return text.split(/`([^`]+)`/).map((part, i) => (i % 2 === 1 ? <InlineCode key={i}>{part}</InlineCode> : part));
}

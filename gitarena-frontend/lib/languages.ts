import * as allLangs from "linguist-languages";

export function languageColor(name: string): string {
    const color = (allLangs as Record<string, { color?: string }>)[name]?.color;
    if (color) {
        return color;
    }
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
        hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return `hsl(${Math.abs(hash) % 360}, 60%, 55%)`;
}

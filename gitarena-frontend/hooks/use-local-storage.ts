"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

const LOCAL_STORAGE_EVENT = "localstoragechange";

function subscribe(callback: () => void) {
	window.addEventListener("storage", callback);
	window.addEventListener(LOCAL_STORAGE_EVENT, callback);
	return () => {
		window.removeEventListener("storage", callback);
		window.removeEventListener(LOCAL_STORAGE_EVENT, callback);
	};
}

function readFromStorage(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

export function useLocalStorage<T>(key: string, defaultValue: T): [T, (value: T) => void] {
	const stored = useSyncExternalStore(
		subscribe,
		() => readFromStorage(key),
		() => null
	);

	const value = useMemo(() => {
		if (stored === null) {
			return defaultValue;
		}
		try {
			return JSON.parse(stored) as T;
		} catch {
			// ignore parse errors
			return defaultValue;
		}
	}, [stored, defaultValue]);

	const set = useCallback(
		(newValue: T) => {
			try {
				localStorage.setItem(key, JSON.stringify(newValue));
			} catch {
				// ignore storage errors
			}
			window.dispatchEvent(new Event(LOCAL_STORAGE_EVENT));
		},
		[key]
	);

	return [value, set];
}

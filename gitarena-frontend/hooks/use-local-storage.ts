"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

const LOCAL_STORAGE_EVENT = "localstoragechange";
const unsavedValues = new Map<string, string>();

function subscribe(callback: () => void) {
	const onStorage = (event: StorageEvent) => {
		if (event.key === null) {
			unsavedValues.clear();
		} else {
			unsavedValues.delete(event.key);
		}
		callback();
	};
	window.addEventListener("storage", onStorage);
	window.addEventListener(LOCAL_STORAGE_EVENT, callback);
	return () => {
		window.removeEventListener("storage", onStorage);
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
		() => unsavedValues.get(key) ?? readFromStorage(key),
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
			const serialized = JSON.stringify(newValue);
			try {
				localStorage.setItem(key, serialized);
				unsavedValues.delete(key);
			} catch {
				unsavedValues.set(key, serialized);
			}
			window.dispatchEvent(new Event(LOCAL_STORAGE_EVENT));
		},
		[key]
	);

	return [value, set];
}

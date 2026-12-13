import type { Annotation } from './clips';

export type Project = { sourceId: string; clips: Annotation[]; draft: Annotation; cuts?: number[] };

export type Slot = 'video' | 'exports' | 'validation';
export type Recent = { name: string; handle?: FileSystemHandle };
export function recent(slot: Slot, save?: Recent | null) {
	return record<Recent>(`recent:${slot}`, save);
}

export function project(file: File, save?: Project) {
	return record<Project>([file.name, file.size, file.lastModified], save);
}

let database: Promise<IDBDatabase>;
async function record<T>(key: IDBValidKey, save?: T | null) {
	const db = await (database ??= new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('allez-annotations', 1);
		request.onupgradeneeded = () => request.result.createObjectStore('projects');
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	}));
	return new Promise<T | undefined>((resolve, reject) => {
		const tx = db.transaction('projects', save !== undefined ? 'readwrite' : 'readonly');
		const store = tx.objectStore('projects');
		const request =
			save === null ? store.delete(key) : save ? store.put(save, key) : store.get(key);
		tx.oncomplete = () => resolve(save !== undefined ? undefined : request.result);
		tx.onabort = () => reject(tx.error);
	});
}

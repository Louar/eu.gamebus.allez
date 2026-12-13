import type { Annotation } from './clips';

export type Project = { sourceId: string; clips: Annotation[]; draft: Annotation };

let database: Promise<IDBDatabase>;
export async function project(file: File, save?: Project) {
	const db = await (database ??= new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('allez-annotations', 1);
		request.onupgradeneeded = () => request.result.createObjectStore('projects');
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	}));
	const key = [file.name, file.size, file.lastModified];
	return new Promise<Project | undefined>((resolve, reject) => {
		const tx = db.transaction('projects', save ? 'readwrite' : 'readonly');
		const store = tx.objectStore('projects');
		const request = save ? store.put(save, key) : store.get(key);
		tx.oncomplete = () => resolve(save ? undefined : request.result);
		tx.onabort = () => reject(tx.error);
	});
}

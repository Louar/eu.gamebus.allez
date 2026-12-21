export const scenarios = ['first', 'sample', 'returning', 'reached'] as const;
export type Scenario = (typeof scenarios)[number];

// randomUUID is secure-context only; getRandomValues also works on LAN HTTP.
export function randomId() {
	if (crypto.randomUUID) return crypto.randomUUID();
	return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
		byte.toString(16).padStart(2, '0')
	).join('');
}

export function scenarioLabel(scenario: Scenario, nl: boolean) {
	return {
		first: nl ? 'Eerste bezoek' : 'First visit',
		sample: nl ? 'Voorbeeldgeschiedenis (2 jaar)' : 'Sample history (2 years)',
		returning: nl ? 'Terug na een pauze' : 'Returning after a break',
		reached: nl ? 'Doel bereikt' : 'Goal reached'
	}[scenario];
}

const marker = 'alez.prototype';
function readScope() {
	try {
		const [name, id] = (localStorage.getItem(marker) ?? '').split(':');
		const scenario = scenarios.find((value) => value === name);
		if (scenario && /^[a-z0-9-]+$/.test(id ?? '')) return { scenario, id };
	} catch {
		// Storage can be disabled or unavailable during prerendering.
	}
}

// Pin the namespace for the lifetime of the document. Neither another tab nor a
// pending switch can redirect a live workout or a delayed write to real data.
const scope = readScope();
export const scenario = scope?.scenario;
export const isPrototype = () => !!scope;
export const scopeChanged = () => readScope()?.id !== scope?.id;
export const storageKey = (key: string) => (scope ? `${marker}.${scope.id}.${key}` : key);

// Let concurrent players finish before another window discards their sandbox.
// Browsers without Web Locks still pin each document to its original scope.
export function holdScenario() {
	let release: () => void;
	const finished = new Promise<void>((resolve) => (release = resolve));
	void navigator.locks?.request(marker, { mode: 'shared' }, () => finished);
	return () => release();
}

export function selectScenario(next?: Scenario) {
	const apply = () => reset(next);
	return navigator.locks ? navigator.locks.request(marker, apply) : apply();
}

function reset(next?: Scenario) {
	if (scopeChanged()) return;
	if (next) localStorage.setItem(marker, `${next}:${randomId()}`);
	else localStorage.removeItem(marker);
	if (scope) {
		const prefix = storageKey('');
		for (const key of Object.keys(localStorage)) {
			if (key.startsWith(prefix)) localStorage.removeItem(key);
		}
		indexedDB.deleteDatabase(storageKey('alez'));
	}
}

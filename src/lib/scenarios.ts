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
function readMarker(tab: boolean) {
	try {
		const store = tab ? sessionStorage : localStorage;
		const [name, id] = (store.getItem(marker) ?? '').split(':');
		const scenario = scenarios.find((value) => value === name);
		if (scenario && /^[a-z0-9-]+$/.test(id ?? '')) return { scenario, id, tab };
	} catch {
		// Storage can be disabled or unavailable during prerendering.
	}
}

// Pin the namespace for the lifetime of the document. Neither another tab nor a
// pending switch can redirect a live workout or a delayed write to real data.
const readScope = () => readMarker(true) ?? readMarker(false);
const scope = readScope();
export const tabOnly = !!scope?.tab;
export const scenario = scope?.scenario;
export const isPrototype = () => !!scope;
export const scopeChanged = () => readScope()?.id !== scope?.id;
export const storageKey = (key: string) => (scope ? `${marker}.${scope.id}.${key}` : key);

// Some embedded browsers expose Web Locks but reject requests. Never retry a
// callback that actually ran: its error may be a real storage failure.
async function withLock(mode: LockMode, action: () => void | Promise<void>) {
	let entered = false;
	try {
		if (navigator.locks) {
			await navigator.locks.request(marker, { mode }, () => {
				entered = true;
				return action();
			});
			return;
		}
	} catch (error) {
		if (entered) throw error;
	}
	await action();
}

const active = new Set<Promise<void>>();
export function holdScenario() {
	let release: () => void;
	const finished = new Promise<void>((resolve) => (release = resolve));
	active.add(finished);
	void withLock('shared', () => finished);
	return () => {
		active.delete(finished);
		release();
	};
}

export function selectScenario(next?: Scenario) {
	return withLock('exclusive', async () => {
		if (active.size) await Promise.all(active);
		reset(next);
	});
}

function reset(next?: Scenario) {
	if (scopeChanged()) return;
	if (next) {
		const value = `${next}:${randomId()}`;
		if (scope) {
			(scope.tab ? sessionStorage : localStorage).setItem(marker, value);
		} else {
			try {
				localStorage.setItem(marker, value);
			} catch {
				sessionStorage.setItem(marker, value);
			}
		}
	} else if (scope) {
		(scope.tab ? sessionStorage : localStorage).removeItem(marker);
	}
	if (!scope) return;
	// The switch is committed. Cleanup of the old sandbox is best effort.
	try {
		const prefix = storageKey('');
		for (const key of Object.keys(localStorage)) {
			if (key.startsWith(prefix)) localStorage.removeItem(key);
		}
		indexedDB.deleteDatabase(storageKey('alez'));
	} catch {
		// A future demo uses a fresh namespace even if deletion was blocked.
	}
}

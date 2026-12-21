import { hasEffort, verificationEligible, type ActivitySnapshot } from './lifecycle.ts';
import { parseWorkout } from './workout.ts';
import { isPrototype } from './scenarios.ts';

type Property = { template: string; obj: unknown };
type Write = {
	start: string;
	properties: Property[];
	end: string;
};

function seconds(value: number) {
	return { value: Math.round(value), unit: 'seconds' };
}

function properties(snapshot: ActivitySnapshot): Property[] {
	const results = snapshot.results.filter((result) => !result.partial);
	const qualities = results.flatMap(({ quality }) => (quality === null ? [] : [quality]));
	return [
		{ template: 'workoutDefinition', obj: snapshot.workout },
		{ template: 'duration', obj: seconds(snapshot.elapsed) },
		{ template: 'workoutRounds', obj: { value: snapshot.completedRounds } },
		{ template: 'isCompleted', obj: { value: snapshot.isCompleted } },
		{
			template: 'workoutQuality',
			obj: {
				value: qualities.length
					? Math.round(qualities.reduce((a, b) => a + b, 0) / qualities.length)
					: 0
			}
		},
		...results.map((result) => {
			const step = snapshot.workout.steps[result.stepIndex];
			return {
				template: 'workoutStep',
				obj: {
					round: result.round,
					step: result.stepIndex + 1,
					exercise: result.exercise,
					...(result.quality !== null ? { quality: result.quality } : {}),
					duration: seconds(result.elapsed),
					...('reps' in step || result.reps > 0 ? { repetitions: result.reps } : {})
				}
			};
		})
	];
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function connectGameBus(
	onVariables: (settings: Record<string, unknown>, source: 'TASK' | 'INPUT_COLLECTIONS') => void,
	onError?: (message: string) => void
) {
	const parent = window.parent;
	const embedded = parent !== window && !isPrototype();
	let origin: string | undefined;
	let collectionSettings: Record<string, unknown> = {};
	let taskWorkout: ReturnType<typeof parseWorkout> | false | undefined;
	let startedAt: string | undefined;
	const submitted = new Set<string>();
	let queue: Write[] = [];
	let pending: { requestId: string; timer: number } | undefined;
	let closed = false;

	function flush() {
		if (closed || !origin || pending) return;
		const write = queue.shift();
		if (!write) return;
		const requestId = crypto.randomUUID();
		const timer = window.setTimeout(() => {
			pending = undefined;
			onError?.('GameBus did not acknowledge the activity.');
			flush();
		}, 30_000);
		pending = { requestId, timer };
		parent.postMessage(
			{
				type: 'SILENT_ACTIVITY',
				requestId,
				data: {
					template: 'executeHomeWorkout',
					start: write.start,
					end: write.end,
					properties: write.properties
				}
			},
			origin
		);
	}

	function receive(event: MessageEvent<unknown>) {
		if (event.source !== parent || (origin && event.origin !== origin)) return;
		const message = event.data;
		if (!/^https?:\/\//.test(event.origin) || !record(message) || !record(message.data)) return;
		const data = message.data;
		if (message.type === 'INPUT_COLLECTIONS' || message.type === 'TASK') {
			origin ??= event.origin;
			if (message.type === 'INPUT_COLLECTIONS') {
				const settings = record(data.allez) ? data.allez.settings : undefined;
				collectionSettings = record(settings) ? settings : {};
			} else {
				const definition = record(data.configuration) ? data.configuration.workoutDefinition : null;
				try {
					// Resolve a random task only once, not again when collections arrive.
					taskWorkout = definition == null ? undefined : parseWorkout(definition);
				} catch {
					// A supplied but invalid definition uses the planner's existing invalid-workout UI.
					taskWorkout = false;
				}
			}
			onVariables(
				taskWorkout === undefined
					? collectionSettings
					: {
							workout: taskWorkout,
							model: collectionSettings.model,
							sound: collectionSettings.sound
						},
				message.type
			);
			flush();
			return;
		}
		if (message.type !== 'ACTIVITY_RESULT' || !pending || message.requestId !== pending.requestId)
			return;
		const { timer } = pending;
		if (data.operation !== 'create') return;
		window.clearTimeout(timer);
		pending = undefined;
		if (data.success !== true || typeof data.id !== 'string' || !data.id) {
			onError?.(
				typeof data.message === 'string' ? data.message : 'GameBus did not confirm the activity ID.'
			);
		}
		flush();
	}

	if (embedded) {
		window.addEventListener('message', receive);
		// Only the non-sensitive ready signal uses broadcast origin discovery.
		parent.postMessage({ type: 'IFRAME_READY' }, '*');
	}

	return {
		start() {
			if (embedded && !closed) startedAt = new Date().toISOString();
		},
		finish(snapshot: ActivitySnapshot) {
			if (!startedAt || closed) return;
			const start = startedAt;
			startedAt = undefined;
			// The create-only schema cannot distinguish verified segments in a mixed session.
			const { sessionId } = snapshot;
			if (!hasEffort(snapshot) || !verificationEligible(snapshot)) return;
			if (sessionId) {
				if (submitted.has(sessionId)) return;
				submitted.add(sessionId);
			}
			queue.push({
				start,
				end: new Date().toISOString(),
				properties: properties(snapshot)
			});
			flush();
		},
		destroy() {
			closed = true;
			window.removeEventListener('message', receive);
			if (pending) window.clearTimeout(pending.timer);
			pending = undefined;
			queue = [];
		}
	};
}

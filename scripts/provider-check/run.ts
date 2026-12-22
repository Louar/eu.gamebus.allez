import { loadDetector } from '../../src/lib/providers';
import { Tracker, type ExerciseId, type PoseFrame } from '../../src/lib/motion';

async function check(id: 'mediapipe' | 'movenet', exercises: ExerciseId[], capture = false) {
	const poses: PoseFrame[] | undefined = capture ? [] : undefined;
	const video = document.createElement('video');
	video.muted = true;
	video.preload = 'auto';
	await new Promise<void>((resolve, reject) => {
		video.onloadeddata = () => resolve();
		video.onerror = () => reject(new Error('Clip decode failed'));
		video.src = './clip.webm';
	});
	const startLoad = performance.now();
	const model = await loadDetector(id, '/allez.gamebus.eu');
	const loadMs = Math.round(performance.now() - startLoad);
	let firstPoseMs: number | undefined;
	const trials = exercises.map((exercise) => {
		const phases: Record<string, number> = {};
		return {
			exercise,
			tracker: new Tracker(exercise),
			repTimes: [] as number[],
			trackerLost: 0,
			held: 0,
			longestHold: 0,
			phases
		};
	});
	const latency: number[] = [];
	let missing = 0;
	try {
		for (let i = 0; i < Math.min(600, Math.floor(video.duration * 10)); i++) {
			const timestamp = i / 10 + 0.01;
			await new Promise<void>((resolve) => {
				video.onseeked = () => resolve();
				video.currentTime = timestamp;
			});
			const frame = await createImageBitmap(video);
			try {
				const start = performance.now();
				const pose = await model.estimate(frame, timestamp);
				latency.push(performance.now() - start);
				poses?.push(pose);
				if (!pose.missing) firstPoseMs ??= Math.round(performance.now() - startLoad);
				if (
					pose.width !== video.videoWidth ||
					pose.height !== video.videoHeight ||
					pose.timestamp !== timestamp ||
					pose.provider !== id
				)
					throw new Error('Frame metadata mismatch');
				if (
					!pose.missing &&
					(!pose.points.left_shoulder ||
						Object.values(pose.points).some((p) => !Number.isFinite(p.x + p.y + p.score)))
				)
					throw new Error('Invalid landmarks');
				missing += Number(pose.missing);
				for (const trial of trials) {
					const u = trial.tracker.update(pose);
					if (u.rep) trial.repTimes.push(timestamp);
					trial.trackerLost += Number(u.status === 'lost');
					trial.held += u.held;
					trial.longestHold = Math.max(trial.longestHold, u.continuous);
					trial.phases[u.phase] = (trial.phases[u.phase] || 0) + 1;
				}
			} finally {
				frame.close();
			}
		}
	} finally {
		await model.dispose();
		video.removeAttribute('src');
		video.load();
	}
	if (!latency.length) throw new Error('Empty clip');
	const coldMs = Math.round(latency.shift()!);
	latency.sort((a, b) => a - b);
	return {
		id,
		backend:
			id === 'movenet' ? (await import('../../src/lib/movenet-runtime')).getBackend() : 'wasm',
		loadMs,
		firstPoseMs,
		frames: latency.length + 1,
		poses,
		missing,
		trials: trials.map(
			({ exercise, tracker, repTimes, trackerLost, held, longestHold, phases }) => ({
				exercise,
				quality: tracker.roundQuality,
				reps: repTimes.length,
				repTimes,
				trackerLost,
				held,
				longestHold,
				phases
			})
		),
		coldMs,
		medianWarmMs: Math.round(latency[Math.floor(latency.length / 2)])
	};
}
Object.assign(window, { check });

import { resolve } from '$app/paths';
import { Tracker, type ExerciseId, type PoseFrame } from '../motion';
import { loadDetector } from '../providers';
import { isHold, type Annotation, type Model } from './clips';

type Progress = (fraction: number) => void;

function wait(video: HTMLVideoElement, event: string, signal: AbortSignal) {
	return new Promise<void>((resolve, reject) => {
		signal.throwIfAborted();
		const listeners = new AbortController();
		const options = { signal: listeners.signal };
		const timer = setTimeout(() => finish(new Error('Video decode timed out')), 15000);
		function finish(error?: unknown) {
			clearTimeout(timer);
			listeners.abort();
			if (error) reject(error);
			else resolve();
		}
		signal.addEventListener('abort', () => finish(signal.reason), options);
		video.addEventListener('error', () => finish(new Error('Cannot decode video')), options);
		video.addEventListener(event, () => finish(), options);
	});
}

// Match the provider evaluation cadence. Decode in presentation order when WebCodecs
// is available; on other browsers seek a paused player, never skip slow estimates.
async function scan(
	file: File,
	model: Model,
	signal: AbortSignal,
	progress: Progress,
	observe: (frame: PoseFrame) => void
) {
	const video = document.createElement('video');
	const url = URL.createObjectURL(file);
	let detector: Awaited<ReturnType<typeof loadDetector>> | undefined;
	let input: import('mediabunny').Input | undefined;
	try {
		video.src = url;
		video.muted = true;
		video.preload = 'auto';
		await wait(video, 'loadeddata', signal);
		const durationMs = Math.round(video.duration * 1000);
		if (!(durationMs > 0 && Number.isFinite(durationMs) && video.videoWidth))
			throw new Error('Invalid video duration or track');
		detector = await loadDetector(model, resolve('/'));
		signal.throwIfAborted();
		const { Input, ALL_FORMATS, BlobSource, CanvasSink } = await import('mediabunny');
		input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
		const track = await input.getPrimaryVideoTrack().catch(() => null);
		let time = 0;
		function* times() {
			for (let ms = 0; ms < durationMs; ms += 100) yield ms / 1000;
		}
		async function estimate(source: ImageBitmapSource) {
			signal.throwIfAborted();
			const bitmap = await createImageBitmap(source);
			try {
				observe(await detector!.estimate(bitmap, time));
			} finally {
				bitmap.close();
			}
			progress(Math.min(1, (time * 1000 + 100) / durationMs));
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
		let decoded = 0;
		if (track && (await track.canDecode())) {
			const sink = new CanvasSink(track, { poolSize: 2 });
			let index = 0;
			for await (const image of sink.canvasesAtTimestamps(times())) {
				signal.throwIfAborted();
				time = index++ / 10;
				if (!image) continue;
				await estimate(image.canvas);
				decoded++;
			}
		} else {
			for (time of times()) {
				video.currentTime = time;
				await wait(video, 'seeked', signal);
				await estimate(video);
				decoded++;
			}
		}
		if (!decoded) throw new Error('No decoded frames');
		return durationMs;
	} finally {
		input?.dispose();
		video.removeAttribute('src');
		video.load();
		URL.revokeObjectURL(url);
		await detector?.dispose();
	}
}

export async function measure(
	file: File,
	model: Model,
	exercise: ExerciseId,
	signal: AbortSignal,
	progress: Progress
) {
	const tracker = new Tracker(exercise);
	let detected = 0;
	const durationMs = await scan(file, model, signal, progress, (frame) => {
		const update = tracker.update(frame);
		detected += isHold(exercise) ? update.held * 1000 : Number(update.rep);
	});
	return { durationMs, detected: Math.round(detected) };
}

// Each tracker is a hypothesis, not a mutually exclusive exercise classifier.
// Split bouts on inactivity, retaining only intervals that earned credit.
export async function propose(
	file: File,
	model: Model,
	ids: ExerciseId[],
	signal: AbortSignal,
	progress: Progress,
	emit: (clip: Annotation) => void
) {
	const streams = ids.map((exercise) => {
		const tracker = new Tracker(exercise),
			hold = isHold(exercise);
		let start = 0,
			last = -1,
			value = 0,
			score = 0,
			samples = 0,
			form: number | undefined;
		function flush(limit: number) {
			if (value && (!hold || value >= 500))
				emit({
					id: crypto.randomUUID(),
					status: 'proposed',
					model,
					exercise,
					start,
					end: Math.min(limit, last + (hold ? 0 : 300)),
					value: Math.round(value),
					unit: hold ? 'ms' : 'x',
					confidence: samples ? Math.round((score * 100) / samples) : undefined,
					form
				});
			value = score = samples = 0;
			last = -1;
			form = undefined;
			tracker.reset(exercise);
		}
		return {
			flush,
			update(frame: PoseFrame, confidence: number | undefined) {
				const now = Math.round(frame.timestamp * 1000);
				if (last >= 0 && now - last > (hold ? 500 : 3500)) flush(now);
				const result = tracker.update(frame);
				const credit = hold ? result.held * 1000 : Number(result.rep);
				if (!credit) return;
				if (!value) start = Math.max(0, now - (hold ? Math.round(credit) : 2500));
				last = now;
				value += credit;
				form = tracker.roundQuality ?? undefined;
				if (confidence !== undefined) {
					score += confidence;
					samples++;
				}
			}
		};
	});
	let limit = 0;
	try {
		limit = await scan(file, model, signal, progress, (frame) => {
			limit = Math.round(frame.timestamp * 1000);
			const points = Object.values(frame.points);
			const confidence = points.length
				? points.reduce((sum, p) => sum + p.score, 0) / points.length
				: undefined;
			for (const stream of streams) stream.update(frame, confidence);
		});
	} finally {
		for (const stream of streams) stream.flush(limit);
	}
}

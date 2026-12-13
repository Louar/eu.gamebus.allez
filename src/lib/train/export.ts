export async function exportClip(
	file: File,
	start: number,
	end: number,
	signal: AbortSignal,
	progress: (fraction: number) => void
): Promise<Blob> {
	signal.throwIfAborted();
	if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
		throw new RangeError('Invalid clip interval');
	}
	const trim = { start: start / 1000, end: end / 1000 };
	let last = 0;
	progress(0);
	function report(fraction: number) {
		if (!signal.aborted && fraction > last && fraction < 1) {
			last = fraction;
			progress(fraction);
		}
	}

	let clip: Blob;
	try {
		const {
			Input,
			BlobSource,
			ALL_FORMATS,
			Output,
			Mp4OutputFormat,
			BufferTarget,
			Conversion,
			QUALITY_HIGH
		} = await import('mediabunny');
		signal.throwIfAborted();
		const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
		try {
			const target = new BufferTarget();
			const conversion = await Conversion.init({
				input,
				output: new Output({ format: new Mp4OutputFormat(), target }),
				tracks: 'primary',
				trim,
				video: { codec: 'avc', bitrate: QUALITY_HIGH, forceTranscode: true },
				audio: { discard: true }
			});
			signal.throwIfAborted();
			if (!conversion.isValid) throw new Error('Cannot encode H.264 with Mediabunny');
			conversion.onProgress = report;
			const cancel = () => void conversion.cancel().catch(() => {});
			signal.addEventListener('abort', cancel, { once: true });
			try {
				await conversion.execute();
			} finally {
				signal.removeEventListener('abort', cancel);
			}
			if (!target.buffer?.byteLength) throw new Error('Empty MP4 export');
			clip = new Blob([target.buffer], { type: 'video/mp4' });
		} finally {
			input.dispose();
		}
	} catch (error) {
		signal.throwIfAborted();
		if (typeof MediaRecorder === 'undefined') throw error;
		const mimeType = ['video/mp4;codecs=avc1', 'video/mp4;codecs=avc1.42E01E'].find((type) =>
			MediaRecorder.isTypeSupported(type)
		);
		if (!mimeType) throw error;
		clip = await recordClip(file, trim.start, trim.end, mimeType, signal, report);
	}
	signal.throwIfAborted();
	progress(1);
	return clip;
}

async function recordClip(
	file: File,
	start: number,
	end: number,
	mimeType: string,
	signal: AbortSignal,
	progress: (fraction: number) => void
): Promise<Blob> {
	const video = document.createElement('video');
	video.muted = true;
	video.playsInline = true;
	video.preload = 'auto';
	const url = URL.createObjectURL(file);
	let stream: MediaStream | undefined;
	let recorder: MediaRecorder | undefined;
	let frame: number | undefined;
	let animation: number | undefined;
	const abort = new AbortController();
	try {
		return await new Promise<Blob>((resolve, reject) => {
			signal.addEventListener('abort', () => reject(signal.reason), { signal: abort.signal });
			video.onerror = () => reject(video.error ?? new Error('Cannot play source video'));
			video.onloadedmetadata = () => {
				if (start >= video.duration) return reject(new RangeError('Clip starts beyond the video'));
				end = Math.min(end, video.duration);
				if (start > 0) video.currentTime = start;
			};
			video.onloadeddata = video.onseeked = () => {
				if (video.seeking || recorder) return;
				try {
					const canvas = document.createElement('canvas');
					canvas.width = video.videoWidth;
					canvas.height = video.videoHeight;
					const context = canvas.getContext('2d', { alpha: false });
					if (!context) throw new Error('Cannot capture video frames');
					// Capture only painted frames, without a fixed frame rate or audio track.
					stream = canvas.captureStream();
					const chunks: Blob[] = [];
					const writer = (recorder = new MediaRecorder(stream, {
						mimeType,
						videoBitsPerSecond: Math.max(5_000_000, canvas.width * canvas.height * 8)
					}));
					writer.ondataavailable = ({ data }) => {
						if (data.size) chunks.push(data);
					};
					writer.onerror = () => reject(new Error('MP4 recording failed'));
					writer.onstop = () => {
						if (!chunks.length) return reject(new Error('Empty MP4 recording'));
						resolve(new Blob(chunks, { type: 'video/mp4' }));
					};
					const stop = () => {
						video.pause();
						if (writer.state === 'recording') writer.stop();
					};
					video.onended = stop;
					video.ontimeupdate = () => {
						if (video.currentTime >= end) stop();
					};
					const draw = (time: number) => {
						if (writer.state !== 'recording') return;
						if (time >= end) return stop();
						context.drawImage(video, 0, 0);
						progress((time - start) / (end - start));
						if (typeof video.requestVideoFrameCallback === 'function') {
							frame = video.requestVideoFrameCallback((_, metadata) => draw(metadata.mediaTime));
						} else {
							animation = requestAnimationFrame(() => draw(video.currentTime));
						}
					};
					writer.start();
					draw(start);
					video.play().catch(reject);
				} catch (error) {
					reject(error);
				}
			};
			video.src = url;
		});
	} finally {
		abort.abort();
		if (frame !== undefined) video.cancelVideoFrameCallback(frame);
		if (animation !== undefined) cancelAnimationFrame(animation);
		if (recorder?.state === 'recording') recorder.stop();
		stream?.getTracks().forEach((track) => track.stop());
		video.pause();
		video.removeAttribute('src');
		video.load();
		URL.revokeObjectURL(url);
	}
}

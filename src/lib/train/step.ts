// Look up presentation timestamps instead of assuming constant 30 fps.
export async function stepFrame(file: File, time: number, direction: number) {
	const { Input, BlobSource, ALL_FORMATS, EncodedPacketSink } = await import('mediabunny');
	const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
	try {
		const track = await input.getPrimaryVideoTrack();
		if (!track) throw new Error('No video track');
		const sink = new EncodedPacketSink(track);
		const options = { metadataOnly: true };
		const packet = await sink.getPacket(time, options);
		if (!packet) return 0;
		if (direction > 0) return packet.timestamp + packet.duration;
		const previous = await sink.getPacket(packet.timestamp - 0.0001, options);
		return previous?.timestamp ?? 0;
	} finally {
		input.dispose();
	}
}

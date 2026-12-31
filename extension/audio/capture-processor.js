class CaptureProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.frameSize = 1024;
        this.frame = new Float32Array(this.frameSize);
        this.offset = 0;
    }

    process(inputs, outputs) {
        for (const channel of outputs[0] || []) {
            channel.fill(0);
        }

        const input = inputs[0]?.[0];
        if (input) {
            let sourceOffset = 0;
            while (sourceOffset < input.length) {
                const count = Math.min(
                    this.frameSize - this.offset,
                    input.length - sourceOffset
                );
                this.frame.set(
                    input.subarray(sourceOffset, sourceOffset + count),
                    this.offset
                );
                sourceOffset += count;
                this.offset += count;

                if (this.offset === this.frameSize) {
                    const completedFrame = this.frame;
                    this.frame = new Float32Array(this.frameSize);
                    this.offset = 0;
                    this.port.postMessage(
                        completedFrame,
                        [completedFrame.buffer]
                    );
                }
            }
        }

        return true;
    }
}

registerProcessor("capture-processor", CaptureProcessor);

class PCMCaptureProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        // 100 milliseconds of audio
        this.chunkSize = Math.round(sampleRate * 0.1);
        this.buffer = new Float32Array(this.chunkSize);
        this.offset = 0;
        this.finished = false;

        // Receive commands from the main thread
        this.port.onmessage = (event) => {
            if (event.data === "stop") {
                this.flush();
                this.finished = true;
                this.port.postMessage({
                    type: "stopped"
                });
            }
        };
    }

    flush() {
        if (this.offset === 0) {
            return;
        }
        const chunk = this.buffer.slice(0, this.offset);
        this.port.postMessage(
            {
                type: "pcm",
                samples: chunk
            },
            [chunk.buffer]
        );
        this.offset = 0;
    }

    process(inputs) {
        if (this.finished) {
            return false;
        }
        const input = inputs[0];
        if (!input || input.length === 0) {
            return true;
        }
        const channel = input[0];
        for (let i = 0; i < channel.length; i++) {
            this.buffer[this.offset] = channel[i];
            this.offset++;
            if (this.offset === this.chunkSize) {
                this.flush();
            }
        }
        return true;
    }
}

registerProcessor(
    "pcm-capture",
    PCMCaptureProcessor
);
class AudioEngine {
    constructor() {
        this.context = null;
        this.source = null;
        this.analyser = null;
        this.processor = null;
        this.silentGain = null;
        this.onChunk = null;
        this.onError = null;
        this.sampleRate = 16000;
    }

    async start(stream) {
        this.context = new AudioContext({
            sampleRate: this.sampleRate
        });
        if (this.context.state === "suspended") {
            await this.context.resume();
        }
        if (this.context.sampleRate !== 16000) {
            throw new Error(
                "Expected a 16000 Hz AudioContext"
            );
        }

        // Create microphone source
        this.source =
            this.context.createMediaStreamSource(stream);

        // Create analyser
        this.analyser = this.context.createAnalyser();
        this.analyser.fftSize = 2048;
        this.analyser.smoothingTimeConstant = 0.8;

        await this.context.audioWorklet.addModule(
            chrome.runtime.getURL("audio/capture-processor.js")
        );
        this.processor = new AudioWorkletNode(
            this.context,
            "capture-processor",
            {
                numberOfInputs: 1,
                numberOfOutputs: 1,
                outputChannelCount: [1]
            }
        );
        this.processor.port.onmessage = (event) => {
            try {
                this.onChunk?.(event.data);
            } catch (error) {
                this.onError?.(error);
            }
        };
        this.processor.onprocessorerror = () => {
            this.onError?.(new Error("AudioWorklet capture failed."));
        };

        // Create a silent output
        this.silentGain = this.context.createGain();
        this.silentGain.gain.value = 0;

        // Connect audio graph
        this.source.connect(this.analyser);
        this.source.connect(this.processor);
        this.processor.connect(this.silentGain);
        this.silentGain.connect(this.context.destination);
    }

    getAnalyser() {
        return this.analyser;
    }

    getSampleRate() {
        return this.context?.sampleRate ?? null;
    }

    async stop() {
        if (!this.context) {
            return;
        }
        this.source?.disconnect();
        this.analyser?.disconnect();
        this.processor?.disconnect();
        this.silentGain?.disconnect();

        if (this.context.state !== "closed") {
            await this.context.close();
        }

        this.context = null;
        this.source = null;
        this.analyser = null;
        this.processor = null;
        this.silentGain = null;
    }
}
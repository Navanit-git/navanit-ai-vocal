class AudioEngine {
    constructor() {
        this.context = null;
        this.source = null;
        this.analyser = null;
        this.worklet = null;
        this.silentGain = null;
        this.onChunk = null;
        this.onError = null;
        this.sampleRate = 16000;
        this.stopResolver = null;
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

        // Load custom audio processor
        const processorURL = chrome.runtime.getURL(
            "audio/capture-processor.js"
        );
        await this.context.audioWorklet.addModule(
            processorURL
        );

        // Create AudioWorklet node
        this.worklet = new AudioWorkletNode(
            this.context,
            "pcm-capture",
            {
                numberOfInputs: 1,
                numberOfOutputs: 1,
                outputChannelCount: [1],
                channelCount: 1,
                channelCountMode: "explicit"
            }
        );

        // Receive PCM data
        this.worklet.port.onmessage = (event) => {
            const message = event.data;
            if (message.type === "pcm") {
                if (this.onChunk) {
                    this.onChunk(message.samples);
                }
            }
            if (message.type === "stopped") {
                if (this.stopResolver) {
                    this.stopResolver();
                    this.stopResolver = null;
                }
            }
        };

        // Detect processor errors
        this.worklet.onprocessorerror = () => {
            const error = new Error(
                "AudioWorklet processor failed"
            );
            console.error(error);
            if (this.onError) {
                this.onError(error);
            }
        };

        // Create a silent output
        this.silentGain = this.context.createGain();
        this.silentGain.gain.value = 0;

        // Connect audio graph
        this.source.connect(this.analyser);
        this.source.connect(this.worklet);
        this.worklet.connect(this.silentGain);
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
        let flushError = null;
        if (this.worklet &&
            this.context.state === "running") {
            try {
                await new Promise((resolve, reject) => {
                    const timeout = setTimeout(() => {
                        this.stopResolver = null;
                        reject(
                            new Error("PCM flush timed out")
                        );
                    }, 2000);
                    this.stopResolver = () => {
                        clearTimeout(timeout);
                        resolve();
                    };
                    this.worklet.port.postMessage("stop");
                });
            } catch (error) {
                flushError = error;
            }
        }

        this.source?.disconnect();
        this.analyser?.disconnect();
        this.worklet?.disconnect();
        this.worklet?.port.close();
        this.silentGain?.disconnect();

        if (this.context.state !== "closed") {
            await this.context.close();
        }

        this.context = null;
        this.source = null;
        this.analyser = null;
        this.worklet = null;
        this.silentGain = null;
        if (flushError) {
            throw flushError;
        }
    }
}
class TinyASRStreamingTranscriber {
    constructor(runtime, memory, modelLoader) {
        this.runtime = runtime;
        this.api = runtime.api;
        this.memory = memory;
        this.modelLoader = modelLoader;
        this.session = 0;
        this.language = "en";
        this.beamSize = 1;
        this.sampleRate = 16000;
        this.totalSamples = 0;
        this.totalInferenceTime = 0;
        this.chunkCount = 0;
        this.committedWords = [];
        this.openWords = [];
        this.tailWords = [];
    }

    start() {
        if (!this.modelLoader.isLoaded) {
            throw new Error("TinyASR model is not loaded");
        }
        if (this.session) {
            throw new Error(
                "Streaming session already exists"
            );
        }
        this.totalSamples = 0;
        this.totalInferenceTime = 0;
        this.chunkCount = 0;
        this.committedWords = [];
        this.openWords = [];
        this.tailWords = [];
        let languagePointer = 0;
        let errorPointer = 0;
        const errorSize = 512;
        try {
            languagePointer = this.memory.writeString(
                this.language
            );
            errorPointer = this.memory.writeBytes(
                new Uint8Array(errorSize)
            );

            // Create native streaming session
            this.session = this.api.tinyasr_session_new(
                this.modelLoader.getHandle(),
                languagePointer,
                this.api.tinyasr_clock(),
                this.beamSize,
                0,
                errorPointer,
                errorSize
            );
            if (!this.session) {
                const message = this.memory.readString(
                    errorPointer,
                    errorSize
                );
                throw new Error(
                    message || "Streaming session failed"
                );
            }
        } finally {
            if (languagePointer) {
                this.memory.free(languagePointer);
            }
            if (errorPointer) {
                this.memory.free(errorPointer);
            }
        }
    }

    // Read JSON events returned by TinyASR
    readEvents(pointer) {
        if (!pointer) {
            throw new Error(
                "TinyASR returned a null event pointer"
            );
        }
        const json = this.memory.readString(
            pointer,
            4 * 1024 * 1024
        );
        const events = JSON.parse(json);
        if (!Array.isArray(events)) {
            throw new Error(
                "Unexpected TinyASR event format"
            );
        }
        return events;
    }

    // Convert word objects into readable text
    wordsToText(words) {
        return words.map((word, index) => {
            if (
                word.text === "\n" ||
                word.text === "\n\n"
            ) {
                return word.text;
            }
            const space =
                index > 0 && !word.join ? " " : "";
            return space + word.text;
        }).join("");
    }

    // Process native recognition events
    processEvents(events) {
        let changed = false;
        for (const event of events) {
            switch (event.type) {
                case "partial":
                    this.openWords = event.open ?? [];
                    this.tailWords = event.tail ?? [];
                    changed = true;
                    break;

                case "commit":
                    this.committedWords.push(
                        ...(event.words ?? [])
                    );
                    this.openWords = [];
                    this.tailWords = [];
                    changed = true;
                    break;

                case "replace":
                    this.committedWords = [
                        ...(event.words ?? [])
                    ];
                    this.openWords = [];
                    this.tailWords = [];
                    changed = true;
                    break;

                default:
            }
        }
        return changed;
    }

    // Generate the current transcript snapshot
    getTranscript() {
        const partialWords = [
            ...this.openWords,
            ...this.tailWords
        ];
        const allWords = [
            ...this.committedWords,
            ...partialWords
        ];
        return {
            text: this.wordsToText(allWords),
            committedText: this.wordsToText(
                this.committedWords
            ),
            partialText: this.wordsToText(
                partialWords
            ),
            committedCount: this.committedWords.length,
            partialCount: partialWords.length
        };
    }

    getMetrics() {
        const audioDuration =
            this.totalSamples / this.sampleRate;
        const inferenceSeconds =
            this.totalInferenceTime / 1000;
        return {
            audioDuration: audioDuration,
            inferenceTime: inferenceSeconds,
            chunkCount: this.chunkCount,
            realTimeFactor: audioDuration > 0
                ? inferenceSeconds / audioDuration
                : 0
        };
    }

    // Process a PCM chunk
    push(samples) {
        if (!this.session) {
            throw new Error("No active streaming session");
        }
        if (!(samples instanceof Float32Array)) {
            throw new Error("Expected Float32Array");
        }
        if (samples.length === 0) {
            return null;
        }
        const startTime = performance.now();
        const pcmPointer = this.memory.writeFloat32(
            samples
        );
        try {
            const resultPointer =
                this.api.tinyasr_session_push(
                    this.session,
                    pcmPointer,
                    samples.length
                );
            const events = this.readEvents(
                resultPointer
            );
            this.totalSamples += samples.length;
            this.chunkCount++;
            const changed = this.processEvents(events);
            this.totalInferenceTime +=
                performance.now() - startTime;
            return {
                changed: changed,
                events: events,
                metrics: this.getMetrics(),
                transcript: changed
                    ? this.getTranscript()
                    : null
            };
        } finally {
            this.memory.free(pcmPointer);
        }
    }

    // Finalize recognition
    finish() {
        if (!this.session) {
            throw new Error("No streaming session");
        }
        const startTime = performance.now();
        try {
            const resultPointer =
                this.api.tinyasr_session_finish(
                    this.session
                );
            const events = this.readEvents(
                resultPointer
            );
            this.processEvents(events);
            this.totalInferenceTime +=
                performance.now() - startTime;
            const transcript = this.getTranscript();
            const words = [
                ...this.committedWords,
                ...this.openWords,
                ...this.tailWords
            ];
            return {
                ...transcript,
                ...this.getMetrics(),
                language: this.language,
                words: words,
                wordCount: words.length,
                events: events
            };
        } finally {
            this.dispose();
        }
    }

    dispose() {
        if (this.session) {
            this.api.tinyasr_session_free(
                this.session
            );
            this.session = 0;
        }
    }
}
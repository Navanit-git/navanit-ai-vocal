class TinyASRWorkerClient {
    constructor() {
        this.worker = null;
        this.ready = false;
        this.state = "idle";
        this.sessionId = null;
        this.sequence = 0;
        this.processedChunks = 0;
        // 1,024 samples per frame at 16 kHz. Bound queued speech to 12 seconds.
        this.maxPendingChunks = Math.floor(12 * 16000 / 1024);
        this.pending = new Map();
        this.initPromise = null;
        this.onStatus = null;
        this.onTranscript = null;
        this.onMetrics = null;
        this.onError = null;
    }

    // Create a promise for a worker response
    waitFor(type, timeoutMs = 30000) {
        if (this.pending.has(type)) {
            throw new Error(
                `Already waiting for ${type}`
            );
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.fail(
                    new Error(`Worker timeout: ${type}`)
                );
            }, timeoutMs);
            this.pending.set(type, {
                resolve,
                reject,
                timer
            });
        });
    }

    resolvePending(type, value) {
        const pending = this.pending.get(type);
        if (!pending) {
            return;
        }
        clearTimeout(pending.timer);
        this.pending.delete(type);
        pending.resolve(value);
    }

    rejectAll(error) {
        for (const pending of this.pending.values()) {
            clearTimeout(pending.timer);
            pending.reject(error);
        }
        this.pending.clear();
    }

    fail(error) {
        this.rejectAll(error);
        this.worker?.terminate();
        this.worker = null;
        this.ready = false;
        this.sessionId = null;
        this.state = "error";
        this.onError?.(error);
    }

    // Initialize the worker
    async initialize() {
        if (this.ready) {
            return;
        }
        if (this.initPromise) {
            return this.initPromise;
        }
        this.initPromise = this.createWorker();
        try {
            return await this.initPromise;
        } finally {
            this.initPromise = null;
        }
    }

    async createWorker() {
        const url = chrome.runtime.getURL(
            "inference/inference-worker.js"
        );
        this.worker = new Worker(url);
        this.state = "loading";
        this.worker.onmessage = (event) => {
            this.handleMessage(event.data);
        };
        this.worker.onerror = (event) => {
            this.fail(
                new Error(
                    event.message || "Worker failed"
                )
            );
        };
        this.worker.onmessageerror = () => {
            this.fail(
                new Error("Worker message decoding failed")
            );
        };
        const response = this.waitFor(
            "ready",
            120000
        );
        this.worker.postMessage({
            type: "init"
        });
        return response;
    }

    // Process worker responses
    handleMessage(message) {
        if (
            message.sessionId !== undefined &&
            message.sessionId !== this.sessionId
        ) {
            return;
        }
        switch (message.type) {
            case "status":
                this.onStatus?.(message.message);
                break;

            case "ready":
                this.ready = true;
                this.state = "ready";
                this.resolvePending("ready", message);
                break;

            case "started":
                this.state = "recording";
                this.resolvePending("started", message);
                break;

            case "transcript":
                this.onTranscript?.(
                    message.transcript,
                    message.metrics
                );
                break;

            case "ack":
                this.processedChunks++;
                this.onMetrics?.({
                    ...message.metrics,
                    pendingChunks: this.getPendingChunks()
                });
                break;

            case "final":
                this.state = "ready";
                this.sessionId = null;
                this.resolvePending(
                    "final",
                    message.result
                );
                break;

            case "error":
                this.fail(
                    new Error(
                        `${message.operation}: ${message.message}`
                    )
                );
                break;
        }
    }

    // Start a new recognition session
    async start() {
        if (!this.ready) {
            await this.initialize();
        }
        if (this.state !== "ready") {
            throw new Error(
                `Cannot start from state: ${this.state}`
            );
        }
        this.sessionId = crypto.randomUUID();
        this.sequence = 0;
        this.processedChunks = 0;
        this.state = "starting";
        const response = this.waitFor("started");
        this.worker.postMessage({
            type: "start",
            sessionId: this.sessionId
        });
        return response;
    }

    getPendingChunks() {
        return this.sequence - this.processedChunks;
    }

    // Send microphone samples
    push(samples) {
        if (this.state !== "recording") {
            return;
        }
        if (!samples.length) {
            return;
        }
        if (this.getPendingChunks() >= this.maxPendingChunks) {
            this.fail(
                new Error(
                    "Inference is falling behind audio capture"
                )
            );
            return;
        }

        // Give the worker ownership of this PCM buffer
        const transferable = samples;
        this.sequence++;
        this.worker.postMessage(
            {
                type: "audio",
                sessionId: this.sessionId,
                sequence: this.sequence,
                samples: transferable
            },
            [transferable.buffer]
        );
    }

    // Complete recognition
    async stop() {
        if (this.state !== "recording") {
            throw new Error("No active recognition session");
        }
        this.state = "finishing";
        const response = this.waitFor(
            "final",
            120000
        );
        this.worker.postMessage({
            type: "stop",
            sessionId: this.sessionId
        });
        return response;
    }

    cancel() {
        if (!this.sessionId || !this.worker) {
            return;
        }
        this.worker.postMessage({
            type: "cancel",
            sessionId: this.sessionId
        });
        this.rejectAll(
            new Error("Recognition cancelled")
        );
        this.sessionId = null;
        this.state = "ready";
    }


    dispose() {
        this.rejectAll(
            new Error("Worker disposed")
        );
        this.worker?.terminate();
        this.worker = null;
        this.ready = false;
        this.sessionId = null;
        this.state = "idle";
    }
}
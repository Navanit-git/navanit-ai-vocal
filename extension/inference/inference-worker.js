// Load existing dependencies inside the worker
importScripts(
    "wasm-runtime.js",
    "wasm-memory.js",
    "model-loader.js",
    "streaming-transcriber.js"
);

let runtime = null;
let memory = null;
let modelLoader = null;
let streamingTranscriber = null;
let initialized = false;
let activeSessionId = null;

// Send messages to the main thread
function send(type, payload = {}) {
    self.postMessage({
        type,
        ...payload
    });
}

// Initialize WASM and model
async function initializeWorker() {
    if (initialized) {
        return;
    }
    const start = performance.now();
    send("status", {
        message: "Loading WASM runtime..."
    });

    // Step 1: Runtime
    runtime = new TinyASRRuntime();
    await runtime.initialize();

    // Step 2: WASM memory
    memory = new WasmMemory(runtime.api);

    // Step 3: Model weights
    send("status", {
        message: "Loading TinyASR model..."
    });
    modelLoader = new TinyASRModelLoader(
        runtime,
        memory
    );
    await modelLoader.load();

    // Step 4: Streaming transcriber
    streamingTranscriber =
        new TinyASRStreamingTranscriber(
            runtime,
            memory,
            modelLoader
        );
    initialized = true;
    send("ready", {
        version: runtime.getVersion(),
        loadTime: performance.now() - start,
        memory: runtime.getMemoryInfo()
    });
}

// Start streaming
function startSession(sessionId) {
    if (!initialized) {
        throw new Error("Worker is not initialized");
    }
    if (activeSessionId !== null) {
        throw new Error("A session is already active");
    }
    streamingTranscriber.start();
    activeSessionId = sessionId;
    send("started", {
        sessionId
    });
}

// Process incoming audio
function processAudio(message) {
    const {
        sessionId,
        samples,
        sequence
    } = message;
    if (sessionId !== activeSessionId) {
        throw new Error("Unexpected streaming session");
    }
    const result = streamingTranscriber.push(samples);

    // Send a transcript only when it changes
    if (result?.changed) {
        send("transcript", {
            sessionId,
            transcript: result.transcript,
            metrics: result.metrics
        });
    }

    // Notify the UI that this chunk was processed
    send("ack", {
        sessionId,
        sequence,
        metrics: result?.metrics
    });
}

// Finalize recognition
function finishSession(sessionId) {
    if (sessionId !== activeSessionId) {
        throw new Error("Invalid session ID");
    }
    try {
        const result = streamingTranscriber.finish();
        send("final", {
            sessionId,
            result,
            memory: memory.getAllocationStats()
        });
    } finally {
        activeSessionId = null;
    }
}

// Cancel recognition without finalizing
function cancelSession(sessionId) {
    if (sessionId === activeSessionId) {
        streamingTranscriber.dispose();
        activeSessionId = null;
    }
}

// Release all native resources
function disposeWorker() {
    streamingTranscriber?.dispose();
    modelLoader?.dispose();
    activeSessionId = null;
    initialized = false;
}

// Main message handler
self.onmessage = async (event) => {
    const message = event.data;
    try {
        switch (message.type) {
            case "init":
                await initializeWorker();
                break;

            case "start":
                startSession(message.sessionId);
                break;

            case "audio":
                processAudio(message);
                break;

            case "stop":
                finishSession(message.sessionId);
                break;

            case "cancel":
                cancelSession(message.sessionId);
                break;


            case "dispose":
                disposeWorker();
                self.close();
                break;

            default:
                throw new Error(
                    `Unknown message: ${message.type}`
                );
        }
    } catch (error) {
        console.error("Inference worker error:", error);
        if (
            message.sessionId !== undefined &&
            message.sessionId === activeSessionId
        ) {
            streamingTranscriber?.dispose();
            activeSessionId = null;
        }
        send("error", {
            operation: message.type,
            sessionId: message.sessionId,
            message: error.message,
            stack: error.stack
        });
    }
};
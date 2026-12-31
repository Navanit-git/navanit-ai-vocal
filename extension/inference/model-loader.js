class TinyASRModelLoader {
    constructor(runtime, memory) {
        this.runtime = runtime;
        this.memory = memory;
        this.api = runtime.api;
        this.modelHandle = 0;
        this.isLoaded = false;
        this.loadingPromise = null;
    }

    // Read and decompress a packaged model
    async loadAsset(path) {
        const url = new URL(
    "../" + path,
    self.location.href
).href;
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(
                `Failed to load ${path}: ${response.status}`
            );
        }
        const bytes = new Uint8Array(
            await response.arrayBuffer()
        );

        // Check gzip magic bytes
        const isGzip =
            bytes[0] === 0x1f &&
            bytes[1] === 0x8b;
        if (!isGzip) {
            return bytes;
        }

        // Decompress gzip
        const stream = new Blob([bytes])
            .stream()
            .pipeThrough(
                new DecompressionStream("gzip")
            );
        const decompressed = new Uint8Array(
            await new Response(stream).arrayBuffer()
        );
        return decompressed;
    }

    async load() {
        if (this.isLoaded) {
            return this.modelHandle;
        }
        if (this.loadingPromise) {
            return this.loadingPromise;
        }
        this.loadingPromise = this.initializeModel();
        try {
            return await this.loadingPromise;
        } finally {
            this.loadingPromise = null;
        }
    }

    async initializeModel() {
        let asrPointer = 0;
        let vadPointer = 0;
        let errorPointer = 0;
        const errorSize = 512;
        try {
            // Load English ASR model
            const asrModel = await this.loadAsset(
                "models/en-ru-uk.tzf.gz"
            );

            // Load Silero VAD model
            const vadModel = await this.loadAsset(
                "models/silero_vad.onnx.gz"
            );

            // Transfer models into WASM memory
            asrPointer = this.memory.writeBytes(
                asrModel
            );
            vadPointer = this.memory.writeBytes(
                vadModel
            );

            // Allocate error buffer
            errorPointer = this.memory.writeBytes(
                new Uint8Array(errorSize)
            );

            // Initialize native TinyASR model
            this.modelHandle = this.api.tinyasr_load(
                asrPointer,
                asrModel.byteLength,
                vadPointer,
                vadModel.byteLength,
                errorPointer,
                errorSize
            );
            if (!this.modelHandle) {
                const error = this.memory.readString(
                    errorPointer,
                    errorSize
                );
                throw new Error(
                    error || "TinyASR model loading failed"
                );
            }
            this.isLoaded = true;
            return this.modelHandle;
        } finally {
            // Release temporary input buffers.
            // TinyASR copies the model data during loading.
            if (asrPointer) {
                this.memory.free(asrPointer);
            }
            if (vadPointer) {
                this.memory.free(vadPointer);
            }
            if (errorPointer) {
                this.memory.free(errorPointer);
            }
        }
    }

    getHandle() {
        if (!this.isLoaded) {
            throw new Error("Model is not loaded");
        }
        return this.modelHandle;
    }

    dispose() {
        if (this.modelHandle) {
            this.api.tinyasr_free(this.modelHandle);
            this.modelHandle = 0;
            this.isLoaded = false;
        }
    }
}
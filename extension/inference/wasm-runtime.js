class TinyASRRuntime {
    constructor() {
        this.module = null;
        this.instance = null;
        this.api = null;
        this.isReady = false;
        this.loadingPromise = null;
    }

    async initialize() {
        if (this.isReady) {
            return this.api;
        }
        if (this.loadingPromise) {
            return this.loadingPromise;
        }
        this.loadingPromise = this.load();
        try {
            return await this.loadingPromise;
        } finally {
            this.loadingPromise = null;
        }
    }

    async load() {
        try {

            // Generate packaged resource URL
           const url = new URL(
                "../wasm/tinyasr.wasm",
                self.location.href
            ).href;
            // Fetch binary
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(
                    `WASM loading failed: ${response.status}`
                );
            }
            const bytes = await response.arrayBuffer();

            // Validate WASM
            if (!WebAssembly.validate(bytes)) {
                throw new Error("Invalid WASM binary");
            }

            // Compile module
            this.module = await WebAssembly.compile(
                bytes
            );


            // Define host functions
            const imports = {
                env: {
                    now: () => performance.now() / 1000
                }
            };

            // Instantiate WASM
            this.instance = await WebAssembly.instantiate(
                this.module,
                imports
            );
            this.api = this.instance.exports;

            // Verify expected functions
            const requiredFunctions = [
                "tinyasr_version",
                "tinyasr_alloc",
                "tinyasr_dealloc",
                "tinyasr_load",
                "tinyasr_session_new",
                "tinyasr_session_push",
                "tinyasr_session_finish",
                "tinyasr_session_free"
            ];
            for (const name of requiredFunctions) {
                if (typeof this.api[name] !== "function") {
                    throw new Error(
                        `Missing WASM export: ${name}`
                    );
                }
            }

            if (!(this.api.memory instanceof WebAssembly.Memory)) {
                throw new Error("WASM memory unavailable");
            }

            const version = this.api.tinyasr_version();
            if (version !== 10) {
                throw new Error(
                    `Expected TinyASR API 10, received ${version}`
                );
            }

            this.isReady = true;
            return this.api;
        } catch (error) {
            this.isReady = false;
            this.api = null;
            this.instance = null;
            this.module = null;
            console.error("WASM initialization failed:", error);
            throw error;
        }
    }

    getVersion() {
        if (!this.isReady) {
            return null;
        }
        return this.api.tinyasr_version();
    }

    getMemoryInfo() {
        if (!this.isReady) {
            return null;
        }
        const bytes = this.api.memory.buffer.byteLength;
        return {
            bytes: bytes,
            kibibytes: bytes / 1024,
            mebibytes: bytes / (1024 * 1024),
            pages: bytes / 65536
        };
    }

    getExports() {
        if (!this.module) {
            return [];
        }
        return WebAssembly.Module.exports(
            this.module
        );
    }
}
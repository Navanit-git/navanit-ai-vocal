class WasmMemory {
    constructor(api) {
        this.api = api;
        this.allocations = new Map();
    }

    allocate(byteLength) {
        if (
            !Number.isSafeInteger(byteLength) ||
            byteLength <= 0 ||
            byteLength > 0x7fffffff
        ) {
            throw new Error("Invalid allocation size");
        }
        const pointer =
            this.api.tinyasr_alloc(byteLength) >>> 0;
        if (pointer === 0) {
            throw new Error("WASM allocation failed");
        }
        this.allocations.set(
            pointer,
            byteLength
        );
        return pointer;
    }

    free(pointer) {
        const byteLength = this.allocations.get(pointer);
        if (byteLength === undefined) {
            throw new Error(
                `Unknown or released pointer: ${pointer}`
            );
        }
        this.api.tinyasr_dealloc(
            pointer,
            byteLength
        );
        this.allocations.delete(pointer);
    }

    writeBytes(bytes) {
        if (!(bytes instanceof Uint8Array)) {
            throw new TypeError("Expected Uint8Array");
        }
        const pointer = this.allocate(
            bytes.byteLength
        );
        try {
            const view = new Uint8Array(
                this.api.memory.buffer,
                pointer,
                bytes.length
            );
            view.set(bytes);
            return pointer;
        } catch (error) {
            this.free(pointer);
            throw error;
        }
    }

    writeFloat32(samples) {
        if (!(samples instanceof Float32Array)) {
            throw new TypeError("Expected Float32Array");
        }
        const pointer = this.allocate(
            samples.byteLength
        );
        try {
            const view = new Float32Array(
                this.api.memory.buffer,
                pointer,
                samples.length
            );
            view.set(samples);
            return pointer;
        } catch (error) {
            this.free(pointer);
            throw error;
        }
    }

    readFloat32(pointer, length) {
        const allocated = this.allocations.get(pointer);
        if (
            allocated === undefined ||
            !Number.isSafeInteger(length) ||
            length < 0 ||
            length * 4 > allocated
        ) {
            throw new Error("Invalid Float32 read");
        }
        const view = new Float32Array(
            this.api.memory.buffer,
            pointer,
            length
        );
        return view.slice();
    }

    writeString(text) {
        const encoder = new TextEncoder();
        const bytes = encoder.encode(text + "\0");
        return this.writeBytes(bytes);
    }

    readString(pointer, maxBytes = 65536) {
        const memory = new Uint8Array(
            this.api.memory.buffer
        );
        if (
            !Number.isSafeInteger(pointer) ||
            pointer <= 0 ||
            pointer >= memory.length ||
            !Number.isSafeInteger(maxBytes) ||
            maxBytes <= 0
        ) {
            throw new Error("Invalid string pointer or limit");
        }
        const limit = Math.min(
            pointer + maxBytes,
            memory.length
        );
        let end = pointer;
        while (end < limit && memory[end] !== 0) {
            end++;
        }
        if (end === limit) {
            throw new Error("Unterminated WASM string");
        }
        const bytes = memory.subarray(pointer, end);
        return new TextDecoder().decode(bytes);
    }

    getAllocationStats() {
        let totalBytes = 0;
        for (const size of this.allocations.values()) {
            totalBytes += size;
        }
        return {
            activeAllocations: this.allocations.size,
            activeBytes: totalBytes
        };
    }
}
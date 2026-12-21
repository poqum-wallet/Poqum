# PQSB spend search benchmark

Run from the extension repository root:

```sh
node benchmarks/pqsb-search/benchmark.mjs
```

By default this creates a deterministic, disposable level 72 testnet lock and
measures eight 500,000-attempt searches through the bundled WASM. Override the
workload with `--batches N` and `--attempts N`. The benchmark never connects to
an explorer, broadcasts a transaction, or reads wallet storage. It reports
throughput even when the fixture does not find a spend in the selected range.

Rebuild the WASM before benchmarking source changes:

```sh
npm run build:wasm
```

## Recorded comparison

On the development machine, the same deterministic fixture and eight-batch
workload measured:

| Engine | Attempts | Elapsed | Rate |
| --- | ---: | ---: | ---: |
| Before fixed-width match arithmetic | 4,000,000 | 8.95 s | 447,000 attempts/s |
| Fixed-width match arithmetic | 4,000,000 | 5.97 s | 670,000 attempts/s |

These are machine-specific observations, not performance guarantees. Compare
runs on the same machine and runtime; do not infer time-to-find from throughput
alone, since the search outcome depends on the fixture and starting sequence.
